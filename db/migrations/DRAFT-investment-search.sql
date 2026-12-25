-- DRAFT: no number yet and not listed in db/pilot/migrations.json. The lead gives the number.
--
-- V033 draws a search for the investor and a filter by the expected amount. list_enquiries knew neither.
-- Apply after 2026-12-26-investors.sql, under the same owner. The signatures stay, so the rights stay too.
--   search    a part of the other side's name as the list shows it, in either language
--   from, to  halalas. The amount is the investor's own text and Souqak still reads no money out of it. So an investor may
--             also give two numbers, and a request without them is not found by an amount.
-- If nobody wants the two numbers: leave out part 1 and the lines marked "amount" in part 2. The search needs neither.
--
-- What follows in the server, or nothing of this can be reached:
--   lib/server/investor.ts  listEnquiries passes on search, from and to, and createStoreEnquiries lets them through;
--                           sendEnquiry takes amountFromMinor and amountToMinor, both or none
--   lib/investment.ts, components/store/investment.tsx  the search box and the choice of a range in the filter
--   the investor's form (T4.4)  two boxes for the numbers beside the text
BEGIN;

-- 1. amount
ALTER TABLE souqak.investor_enquiries
    ADD COLUMN amount_from_minor bigint CHECK (amount_from_minor > 0),
    ADD COLUMN amount_to_minor bigint,
    ADD CONSTRAINT investor_enquiries_amounts CHECK ((amount_from_minor IS NULL) = (amount_to_minor IS NULL)
        AND amount_to_minor >= amount_from_minor);

CREATE OR REPLACE FUNCTION souqak.send_enquiry(store text, key uuid, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.enquiry.write');
    low bigint := (wanted->>'amountFromMinor')::bigint;
    high bigint := (wanted->>'amountToMinor')::bigint;
    e souqak.investor_enquiries%ROWTYPE;
BEGIN
    IF investor IS NULL OR key IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- One at a time per investor, so that a double click writes once.
    PERFORM 1 FROM souqak.stores s WHERE s.id = investor FOR NO KEY UPDATE;
    SELECT * INTO e FROM souqak.investor_enquiries x WHERE x.investor_id = investor AND x.request_key = key;
    IF FOUND THEN
        IF (e.merchant_id, e.interest, e.amount, e.goal, e.message, e.amount_from_minor, e.amount_to_minor)
            IS DISTINCT FROM (store, wanted->>'interest', wanted->>'amount', wanted->>'goal', wanted->>'message',
                low, high) THEN
            RETURN jsonb_build_object('outcome', 'used');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, false));
    END IF;
    IF NOT souqak.investor_listed(store) THEN
        RETURN jsonb_build_object('outcome', 'missing', 'field', 'store');
    END IF;
    INSERT INTO souqak.investor_chats (merchant_id, investor_id) VALUES (store, investor)
        ON CONFLICT (investor_id, merchant_id) DO NOTHING;
    INSERT INTO souqak.investor_enquiries (investor_id, merchant_id, created_by, request_key, interest, amount,
            goal, message, amount_from_minor, amount_to_minor)
        VALUES (investor, store, souqak.request_user(), key, wanted->>'interest', wanted->>'amount',
            wanted->>'goal', wanted->>'message', low, high)
        RETURNING * INTO e;
    INSERT INTO souqak.investor_enquiry_history (enquiry_id, actor, state)
        VALUES (e.id, souqak.request_user(), 'new');
    PERFORM souqak.notify('vendor.investor.enquiry', e.id::text, business => store,
        permission => 'vendor.investment.read');
    RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, false));
END
$$;

-- 2. The list of one side. {"state","interest","search","from","to","page","size"}
--    'all' and 'investors' count everything, whatever is chosen, as before.
CREATE OR REPLACE FUNCTION souqak.list_enquiries(for_store boolean, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := CASE WHEN for_store THEN souqak.report_store('vendor.investment.read')
        ELSE souqak.investor_business('investor.enquiry.write') END;
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
    looked text := nullif(lower(btrim(wanted->>'search')), '');
    answer jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT e AS row, e.state, e.interest, e.investor_id, e.created_at, e.id,
            e.amount_from_minor AS low, e.amount_to_minor AS high, -- amount
            CASE WHEN for_store THEN e.investor_id ELSE e.merchant_id END AS other
        FROM souqak.investor_enquiries e
        WHERE CASE WHEN for_store THEN e.merchant_id ELSE e.investor_id END = business
    ), found AS (
        SELECT * FROM mine m WHERE (wanted->>'state' IS NULL OR m.state = wanted->>'state')
          AND (wanted->>'interest' IS NULL OR m.interest = wanted->>'interest')
          AND (wanted->>'from' IS NULL OR m.high >= (wanted->>'from')::bigint) -- amount: the two ranges meet
          AND (wanted->>'to' IS NULL OR m.low <= (wanted->>'to')::bigint) -- amount
          AND (looked IS NULL OR EXISTS (SELECT FROM souqak.stores s, jsonb_each_text(
                  coalesce(messaging.name_of(NULL, s.id), messaging.label(s.label, s.label))) name
              WHERE s.id = m.other AND strpos(lower(name.value), looked) > 0))
    ), part AS (
        SELECT * FROM found ORDER BY created_at DESC, id LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'enquiries', jsonb_build_object('page', page, 'size', size,
        'total', (SELECT count(*) FROM found), 'all', (SELECT count(*) FROM mine),
        'investors', (SELECT count(DISTINCT m.investor_id) FROM mine m WHERE m.state <> 'withdrawn'),
        'items', (SELECT coalesce(jsonb_agg(souqak.enquiry_view(p.row, for_store)
            ORDER BY p.created_at DESC, p.id), '[]') FROM part p)))
    INTO answer;
    RETURN answer;
END
$$;

COMMIT;
