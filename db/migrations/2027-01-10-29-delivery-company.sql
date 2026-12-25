-- A real delivery company can be connected. Until now a parcel took only an invented number, SIM-. Apply after
-- fulfilment and, where it is there, after the delivery notices, under the same owner. The contract with a
-- company is ShippingCompany in lib/server/shipping.ts, and lib/server/fulfilment.ts makes the calls.
--
-- The database never waits for a company. souqak.fulfil says what to ask it for and changes nothing on the
-- order. The server asks, and comes back with the answer. So a company that does not answer leaves the order
-- as it was.
BEGIN;

---------------------------------------------------------------------------------------------------
-- What a company was asked for. The id is also the key it gets, and the same key never makes a second
-- shipment there. No name, address or phone: those stand in the order alone.
--   asked      asked, and no parcel yet. The company may have it or not
--   used       it is a parcel of the order
--   unwanted   nobody needs it any more, and the company has not confirmed that yet
--   cancelled  the company confirmed it
--   too_late   the company had it already
CREATE TABLE souqak.shipments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id text NOT NULL,
    merchant_id text NOT NULL,
    company text NOT NULL CHECK (company COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(company) <= 64),
    lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
    state text NOT NULL DEFAULT 'asked' CHECK (state IN ('asked', 'used', 'unwanted', 'cancelled', 'too_late')),
    -- The company's own name for it.
    reference text CHECK (reference COLLATE "C" ~ '^[!-~]{1,200}$'),
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT answered_shipment CHECK (state = 'asked' OR reference IS NOT NULL)
);
CREATE INDEX shipments_by_part ON souqak.shipments (order_id, merchant_id);
CREATE INDEX shipments_to_end ON souqak.shipments (company, changed_at) WHERE state IN ('asked', 'unwanted');

-- No policy and no grant: the functions below are the only way in.
ALTER TABLE souqak.shipments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.shipments FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Every parcel made before this one was invented.
ALTER TABLE souqak.parcels
    ADD COLUMN company text NOT NULL DEFAULT 'simulated'
        CHECK (company COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(company) <= 64),
    ADD COLUMN shipment_id uuid UNIQUE REFERENCES souqak.shipments,
    DROP CONSTRAINT parcels_number_check,
    ADD CONSTRAINT parcels_number_check CHECK (number COLLATE "C" ~ '^[!-~]{4,64}$'),
    -- An invented parcel never looks real, and a real one never looks invented.
    ADD CONSTRAINT trial_number CHECK (starts_with(number, 'SIM-') = (company IN ('simulated', 'test')));
ALTER TABLE souqak.parcels ALTER COLUMN company DROP DEFAULT;

---------------------------------------------------------------------------------------------------
-- The lines of one new parcel, in order, so that the same wish is always the same value. wanted: [{line,
-- quantity}], or NULL for every piece that has no parcel yet. NULL: nothing is left, a line that is not there
-- or stands twice, or more pieces than are left. The caller holds the part.
CREATE FUNCTION souqak.new_parcel_lines(target text, store text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF wanted IS NULL THEN
        RETURN (SELECT jsonb_agg(jsonb_build_object('line', u.line, 'quantity', u.quantity) ORDER BY u.line)
                FROM souqak.unpacked_lines(target, store) u);
    END IF;
    IF jsonb_typeof(wanted) <> 'array' OR wanted = '[]' OR EXISTS (
        SELECT FROM jsonb_to_recordset(wanted) AS w(line integer, quantity integer)
        LEFT JOIN souqak.unpacked_lines(target, store) u ON u.line = w.line
        GROUP BY w.line
        HAVING count(*) > 1 OR count(u.line) = 0 OR (min(w.quantity) BETWEEN 1 AND max(u.quantity)) IS NOT TRUE
    ) THEN
        RETURN NULL;
    END IF;
    RETURN (SELECT jsonb_agg(jsonb_build_object('line', w.line, 'quantity', w.quantity) ORDER BY w.line)
            FROM jsonb_to_recordset(wanted) AS w(line integer, quantity integer));
END
$$;

-- What to ask the company for. An open question about the same pieces is asked again with the same key, whoever
-- presses the button and however often: that is why a second try makes no second shipment.
-- The answer has the buyer's phone. It is for the company alone, and never leaves the server for a store.
CREATE FUNCTION souqak.ask_shipment(side text, target text, store text, connected text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    asked_id uuid;
    goes_to jsonb;
BEGIN
    UPDATE souqak.shipments s SET changed_at = clock_timestamp()
    WHERE s.order_id = target AND s.merchant_id = store AND s.company = connected AND s.lines = wanted
        AND s.state = 'asked' RETURNING s.id INTO asked_id;
    IF asked_id IS NULL THEN
        INSERT INTO souqak.shipments (order_id, merchant_id, company, lines) VALUES (target, store, connected, wanted)
        RETURNING id INTO asked_id;
    END IF;
    IF side = 'vendor' THEN
        SELECT jsonb_build_object('name', o.ship_to->'name', 'address', o.ship_to->'fullAddress',
            'city', o.ship_to->'city', 'shortAddress', o.ship_to->'shortAddress', 'phone', o.ship_to->'phone')
        INTO goes_to FROM souqak.shopper_orders o WHERE o.id = target;
    ELSE
        -- A wholesale order has one text that the vendor wrote, and no phone.
        SELECT jsonb_build_object('name', coalesce(nullif(p.name->>'ar', ''), p.name->>'en'),
            'address', asked.delivery_address, 'city', NULL, 'shortAddress', NULL, 'phone', NULL)
        INTO goes_to FROM souqak.wholesale_orders w
        JOIN sourcing.quotes q ON q.id = w.quote_id
        JOIN sourcing.versions asked ON asked.quote_id = q.id AND asked.version = 0
        CROSS JOIN LATERAL (SELECT sourcing.partner_view(q, 'supplier')->'name' AS name) p
        WHERE w.order_id = target;
    END IF;
    RETURN jsonb_build_object('key', asked_id, 'order', '#' || upper(target), 'store', store, 'to', goes_to,
        'pieces', (SELECT sum(w.quantity) FROM jsonb_to_recordset(wanted) AS w(quantity integer)));
END
$$;

-- Makes one waiting parcel out of the company's answer. made: {company, key, number, reference}. False: the
-- question was given up meanwhile, or was about other pieces.
DROP FUNCTION souqak.make_parcel(text, text, text, jsonb);
CREATE FUNCTION souqak.make_parcel(target text, store text, wanted jsonb, made jsonb) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    new_parcel uuid;
BEGIN
    UPDATE souqak.shipments s SET state = 'used', reference = made->>'reference', changed_at = clock_timestamp()
    WHERE s.id = (made->>'key')::uuid AND s.order_id = target AND s.merchant_id = store
        AND s.company = made->>'company' AND s.lines = wanted AND s.state = 'asked';
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    INSERT INTO souqak.parcels (order_id, merchant_id, company, shipment_id, number, made_by)
    VALUES (target, store, made->>'company', (made->>'key')::uuid, made->>'number', souqak.request_user())
    RETURNING id INTO new_parcel;
    INSERT INTO souqak.parcel_lines (parcel_id, line, quantity)
    SELECT new_parcel, w.line, w.quantity FROM jsonb_to_recordset(wanted) AS w(line integer, quantity integer);
    RETURN true;
END
$$;

---------------------------------------------------------------------------------------------------
-- The seller's steps, from the fulfilment migration. New is given.shipment, which the server adds:
--   {company}                          the connected company, or null when delivery is off
--   {company, key, number, reference}  its answer to 'shipment'
--   {company, looked: true}            it has none of the waiting parcels yet: the answer to 'look'
-- New outcomes, and all of them leave the order as it was:
--   delivery_off  a parcel must be made, and no company is connected
--   shipment      ask the company for this one and come back
--   look          before a decline: ask the company whether it has these already, and come back
CREATE OR REPLACE FUNCTION souqak.fulfil(side text, target text, act text, expected bigint, attempt uuid, given jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    shipment jsonb := given->'shipment';
    connected text := given->'shipment'->>'company';
    digest text := encode(sha256(convert_to(jsonb_build_array(target, act, expected, given - 'shipment')::text, 'UTF8')), 'hex');
    was text;
    actual bigint;
    becomes text;
    wanted jsonb;
    waiting jsonb;
    prior souqak.fulfilment_actions%ROWTYPE;
BEGIN
    IF (side IN ('vendor', 'supplier') AND act IN ('accept', 'decline', 'pack', 'ship')) IS NOT TRUE
       OR NOT souqak.allowed(store, side || CASE WHEN act IN ('accept', 'decline')
              THEN '.order.accept' ELSE '.order.ship' END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF attempt IS NULL OR expected IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('key', 'required'));
    END IF;

    -- Every step locks the share first, so two people, or two clicks, come one after the other.
    IF side = 'vendor' THEN
        SELECT s.status, s.revision INTO was, actual FROM souqak.shopper_order_stores s
        WHERE s.order_id = target AND s.merchant_id = store AND s.status <> 'unpaid' FOR UPDATE;
    ELSE
        SELECT w.status, w.revision INTO was, actual FROM souqak.wholesale_orders w
        WHERE w.order_id = target AND w.supplier_id = store FOR UPDATE;
    END IF;
    IF was IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;

    SELECT * INTO prior FROM souqak.fulfilment_actions a WHERE a.merchant_id = store AND a.request_key = attempt;
    IF FOUND THEN
        IF prior.request_digest <> digest THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.seller_view(side, target, store));
    END IF;
    IF actual <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', actual::text);
    END IF;

    IF act = 'accept' THEN
        IF was <> 'new' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        becomes := 'accepted';
    ELSIF act = 'decline' THEN
        IF was NOT IN ('new', 'accepted') OR EXISTS (SELECT FROM souqak.parcels p
                WHERE p.order_id = target AND p.merchant_id = store AND p.shipped_at IS NOT NULL) THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        IF (btrim(given->>'reason') <> '' AND length(given->>'reason') <= 500) IS NOT TRUE THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('reason',
                CASE WHEN length(given->>'reason') > 500 THEN 'too_long' ELSE 'required' END));
        END IF;
        -- The buyer gets the money back, so the company must not have the goods. Only the connected one can be asked.
        SELECT jsonb_agg(jsonb_build_object('key', s.id, 'reference', s.reference) ORDER BY s.id) INTO waiting
        FROM souqak.parcels p JOIN souqak.shipments s ON s.id = p.shipment_id
        WHERE p.order_id = target AND p.merchant_id = store AND s.company = connected;
        IF waiting IS NOT NULL AND (shipment->'looked' = 'true') IS NOT TRUE THEN
            RETURN jsonb_build_object('outcome', 'look', 'shipments', waiting);
        END IF;
        INSERT INTO souqak.order_declines (order_id, merchant_id, reason, actor)
        VALUES (target, store, btrim(given->>'reason'), souqak.request_user());
        UPDATE souqak.shipments s SET state = 'unwanted', changed_at = clock_timestamp() FROM souqak.parcels p
        WHERE p.shipment_id = s.id AND p.order_id = target AND p.merchant_id = store;
        DELETE FROM souqak.parcels p WHERE p.order_id = target AND p.merchant_id = store;
        becomes := 'cancelled';
    ELSE
        IF was <> 'accepted' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        -- Ship without lines sends what waits. Only when nothing waits does it pack the rest itself.
        IF act = 'pack' OR given->'lines' IS NOT NULL OR NOT EXISTS (SELECT FROM souqak.parcels p
                WHERE p.order_id = target AND p.merchant_id = store AND p.shipped_at IS NULL) THEN
            wanted := souqak.new_parcel_lines(target, store, given->'lines');
            IF wanted IS NULL THEN
                RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('lines', 'invalid'));
            END IF;
            IF connected IS NULL THEN
                RETURN jsonb_build_object('outcome', 'delivery_off');
            END IF;
            IF shipment->>'number' IS NULL THEN
                RETURN jsonb_build_object('outcome', 'shipment',
                    'shipment', souqak.ask_shipment(side, target, store, connected, wanted));
            END IF;
            IF NOT souqak.make_parcel(target, store, wanted, shipment) THEN
                RETURN jsonb_build_object('outcome', 'stale', 'revision', actual::text);
            END IF;
        END IF;
        becomes := was;
        IF act = 'ship' THEN
            UPDATE souqak.parcels p SET shipped_at = clock_timestamp()
            WHERE p.order_id = target AND p.merchant_id = store AND p.shipped_at IS NULL;
            IF NOT EXISTS (SELECT FROM souqak.unpacked_lines(target, store)) THEN
                becomes := 'shipped';
            END IF;
        END IF;
    END IF;

    -- Also without a new state: the revision moves, so that the other person sees there was a change.
    IF side = 'vendor' THEN
        UPDATE souqak.shopper_order_stores s SET status = becomes WHERE s.order_id = target AND s.merchant_id = store;
    ELSE
        UPDATE souqak.wholesale_orders w SET status = becomes WHERE w.order_id = target;
    END IF;
    INSERT INTO souqak.fulfilment_actions (merchant_id, request_key, order_id, action, request_digest, actor)
    VALUES (store, attempt, target, act, digest, souqak.request_user());
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.seller_view(side, target, store));
END
$$;

-- word: unwanted (the company made it, and the order refused it), cancelled or too_late (what the company said to
-- the cancellation). A shipment that is a parcel by now stays as it is. True when the row was moved.
CREATE FUNCTION souqak.end_shipment(target uuid, word text, given_reference text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT (souqak.allowed(store, 'vendor.order.ship') OR souqak.allowed(store, 'vendor.order.accept')
        OR souqak.allowed(store, 'supplier.order.ship') OR souqak.allowed(store, 'supplier.order.accept'))
        OR (word IN ('unwanted', 'cancelled', 'too_late')) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    UPDATE souqak.shipments s SET state = word, reference = coalesce(s.reference, given_reference),
        changed_at = clock_timestamp()
    WHERE s.id = target AND s.merchant_id = store
        AND s.state = CASE word WHEN 'unwanted' THEN 'asked' ELSE 'unwanted' END;
    RETURN jsonb_build_object('outcome', 'ok', 'moved', FOUND);
END
$$;

-- The names a company needs for the label of one parcel of the store's own order.
CREATE FUNCTION souqak.read_shipment(side text, target text, parcel_number text, connected text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    found jsonb;
BEGIN
    IF side NOT IN ('vendor', 'supplier') OR NOT souqak.allowed(store, side || '.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT jsonb_build_object('key', s.id, 'reference', s.reference) INTO found
    FROM souqak.parcels p JOIN souqak.shipments s ON s.id = p.shipment_id
    WHERE p.number = parcel_number AND p.order_id = target AND p.merchant_id = store AND s.company = connected;
    RETURN CASE WHEN found IS NULL THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'shipment', found) END;
END
$$;

REVOKE ALL ON FUNCTION souqak.new_parcel_lines(text,text,jsonb), souqak.ask_shipment(text,text,text,text,jsonb),
    souqak.make_parcel(text,text,jsonb,jsonb), souqak.end_shipment(uuid,text,text),
    souqak.read_shipment(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.end_shipment(uuid,text,text), souqak.read_shipment(text,text,text,text) TO sq_app;

COMMIT;
