-- What the pages of Souqak's team could not read: who a member is, one person by their email, the pictures and the store
-- of a product that waits, whether the check of products is on, the store in the money lists, and every waiting count in one call.
-- DRAFT: it gets its number when it is joined, after DRAFT-pictures-in-lists.sql.
BEGIN;

CREATE FUNCTION souqak.store_names(store text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('storeAr', n.name_ar, 'storeEn', n.name_en) FROM souqak.order_store_name(store) n
$$;

-- ---------------------------------------------------------------- The people of the team

-- A look changes nothing about a person, so it does not make the page of a colleague old.
CREATE OR REPLACE FUNCTION service_private.staff_version(target_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(max(h.id), 0)::text FROM service_private.history h
    WHERE h.about = 'staff' AND h.about_id = target_id AND h.action <> 'look'
$$;

-- The name is what the person wrote in their profile. The address is shown only while it is the one of the account.
CREATE FUNCTION service_private.staff_person(account text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('personId', i.user_id, 'name', p.full_name,
        'email', CASE WHEN souqak.owns_email(i.user_id, p.email) THEN p.email END,
        'active', coalesce(s.active, false), 'permissions', coalesce(s.permissions, '{}'),
        'version', service_private.staff_version(i.user_id))
    FROM souqak.identities i
    LEFT JOIN souqak.shopper_profiles p ON p.account_id = i.user_id
    LEFT JOIN souqak.staff s ON s.user_id = i.user_id
    WHERE i.user_id = account
$$;

-- With names and addresses the list is personal data, so opening it leaves a line first. '*' can be nobody's id: one line
-- for the whole list, and none in the history of each member.
CREATE OR REPLACE FUNCTION service_private.list_staff() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT service_private.staff_may('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    PERFORM service_private.add_line('staff', '*', 'look', NULL, NULL);
    RETURN jsonb_build_object('outcome', 'ok', 'people', (
        SELECT coalesce(jsonb_agg(service_private.staff_person(s.user_id)
            || jsonb_build_object('history', service_private.lines_of('staff', s.user_id)) ORDER BY s.user_id), '[]')
        FROM souqak.staff s));
END
$$;

-- The one confirmed account with exactly this address, by the digest that the accounts keep. This reaches every customer, so
-- every search leaves one line before its answer leaves: at whoever was found, or at '*' with the word "search" when nobody
-- was. Without that, trying addresses to learn who has an account would stay unseen. The address itself is never kept.
CREATE FUNCTION service_private.find_person(address_digest text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    found_id text;
BEGIN
    IF NOT service_private.staff_may('staff.rights.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT i.user_id INTO found_id FROM auth_private.accounts a JOIN souqak.identities i ON i.user_id = a.id
    WHERE a.email_key = address_digest;
    PERFORM service_private.add_line('staff', coalesce(found_id, '*'), 'look', NULL, CASE WHEN found_id IS NULL THEN 'search' END);
    RETURN jsonb_build_object('outcome', 'ok', 'person', service_private.staff_person(found_id));
END
$$;

-- ---------------------------------------------------------------- Products that wait for approval

-- As before, and the store's name and the pictures that shoppers would see, in their order.
CREATE OR REPLACE FUNCTION souqak.waiting_listings(after_id text, most integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    after_at timestamptz;
BEGIN
    IF NOT souqak.staff_allowed('staff.listing.review') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT p.sent_at INTO after_at FROM souqak.products p WHERE p.id = after_id;
    RETURN jsonb_build_object('outcome', 'ok', 'isOn', souqak.listing_review_on(), 'products', (
        SELECT coalesce(jsonb_agg(souqak.product_view(p) || souqak.store_names(p.merchant_id)
            || jsonb_build_object('storeId', p.merchant_id,
            'pictures', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'width', f.width, 'height', f.height)
                    ORDER BY f.position, f.id), '[]')
                FROM souqak.files f WHERE f.purpose = 'product-picture' AND f.parent_id = p.id AND f.scan = 'clean'),
            'sentAt', to_char(p.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'own', souqak.works_for(p.merchant_id)) ORDER BY p.sent_at, p.id), '[]')
        FROM (SELECT * FROM souqak.products x
              WHERE x.waiting AND (after_at IS NULL OR (x.sent_at, x.id) > (after_at, after_id))
              ORDER BY x.sent_at, x.id LIMIT least(greatest(most, 1), 100)) w
        JOIN souqak.products p ON p.id = w.id));
END
$$;

-- Who decides about a product opens its pictures for as long as it waits.
CREATE FUNCTION souqak.staff_sees_product(store_id text, product text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.staff_allowed('staff.listing.review') AND EXISTS (SELECT FROM souqak.products p
        WHERE p.id = product AND p.merchant_id = store_id AND p.waiting)
$$;
DO $$
DECLARE
    before text := pg_get_functiondef('souqak.product_files(text,text,text)'::regprocedure);
    place text := 'sourcing.trader_sees(store_id, parent)';
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in souqak.product_files';
    END IF;
    EXECUTE replace(before, place, place || ' OR souqak.staff_sees_product(store_id, parent)');
END
$$;
-- The server asks for one of these names before it opens a picture.
UPDATE souqak.file_purposes SET read_permissions = read_permissions || '{staff.listing.review}'::text[]
    WHERE name = 'product-picture';

-- Whoever turns the switch has to see how it stands.
CREATE FUNCTION souqak.read_listing_review() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT (souqak.staff_allowed('staff.listing.manage') OR souqak.staff_allowed('staff.listing.review')) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'isOn', souqak.listing_review_on());
END
$$;

-- ---------------------------------------------------------------- Money

DO $$
DECLARE
    before text := pg_get_functiondef('souqak.money_requests(text,integer,integer)'::regprocedure);
    place text := 'jsonb_build_object(''merchantId'', w.merchant_id)';
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in souqak.money_requests';
    END IF;
    EXECUTE replace(before, place, place || ' || souqak.store_names(w.merchant_id)');
END
$$;

-- What the last comparison of the ledger found. It reads every order there ever was, so a page that only shows the number
-- does not run it each time.
CREATE TABLE money.last_check (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    total bigint NOT NULL,
    at timestamptz NOT NULL
);
ALTER TABLE money.last_check ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON money.last_check FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

CREATE FUNCTION money.keep_check(total_found bigint) RETURNS money.last_check
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO money.last_check AS c (total, at) VALUES (total_found, clock_timestamp())
    ON CONFLICT (only_row) DO UPDATE SET total = excluded.total, at = excluded.at RETURNING c.*
$$;

-- As before, and the store's name. The start page shows this number from now on.
CREATE OR REPLACE FUNCTION souqak.money_differences() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    answer jsonb;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    SELECT jsonb_build_object('simulated', true, 'total', count(*), 'differences',
        coalesce(jsonb_agg(jsonb_build_object('problem', d.problem, 'orderId', d.order_id, 'merchantId', d.merchant_id)
            || souqak.store_names(d.merchant_id) ORDER BY d.place) FILTER (WHERE d.place <= 200), '[]'))
    INTO answer
    FROM (SELECT *, row_number() OVER (ORDER BY problem, order_id, merchant_id) AS place FROM money.differences()) d;
    PERFORM money.keep_check((answer->>'total')::bigint);
    RETURN jsonb_build_object('outcome', 'ok', 'check', answer);
END
$$;

-- ---------------------------------------------------------------- What waits, in one call

-- A count for each list this person may open, and none for the others. The comparison of the ledger is at most an hour
-- old, and `at` says from when it is.
CREATE FUNCTION service_private.waiting_work() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    counts jsonb := '{}';
    checked money.last_check%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT FROM souqak.staff s WHERE s.user_id = souqak.request_user() AND s.active) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF souqak.staff_allowed('staff.application.read') THEN
        counts := counts || jsonb_build_object('applications',
            (SELECT count(*) FROM service_private.applications a WHERE a.status = 'submitted'));
    END IF;
    IF souqak.staff_allowed('staff.listing.review') THEN
        counts := counts || jsonb_build_object('listings', (SELECT count(*) FROM souqak.products p WHERE p.waiting));
    END IF;
    IF souqak.staff_allowed('staff.support.read') THEN
        counts := counts || jsonb_build_object('support', (SELECT count(*) FROM service_private.cases c
            WHERE c.kind = 'support' AND c.outcome IS NULL AND c.waiting_since IS NOT NULL));
    END IF;
    IF souqak.staff_allowed('staff.dispute.read') THEN
        counts := counts || jsonb_build_object('disputes', (SELECT count(*) FROM service_private.cases c
            WHERE c.kind = 'dispute' AND c.outcome IS NULL AND c.waiting_since IS NOT NULL));
    END IF;
    IF souqak.staff_allowed('staff.money.read') THEN
        SELECT * INTO checked FROM money.last_check c WHERE c.at > clock_timestamp() - interval '1 hour';
        IF NOT FOUND THEN
            checked := money.keep_check((SELECT count(*) FROM money.differences()));
        END IF;
        counts := counts || jsonb_build_object(
            'withdrawals', (SELECT count(*) FROM money.withdrawals w WHERE w.state = 'in_transfer'),
            'latePayments', (SELECT count(*) FROM souqak.late_payments l WHERE l.state = 'to_return'),
            'differences', jsonb_build_object('total', checked.total, 'at', service_private.utc(checked.at)));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'counts', counts);
END
$$;

REVOKE ALL ON FUNCTION souqak.store_names(text), service_private.staff_person(text), service_private.find_person(text),
    souqak.staff_sees_product(text,text), souqak.read_listing_review(), money.keep_check(bigint),
    service_private.waiting_work() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.find_person(text), souqak.read_listing_review(),
    service_private.waiting_work() TO sq_app;

COMMIT;
