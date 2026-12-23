-- Accept, decline, ship and track: shopper parts and wholesale orders, parcels, "order received", and the
-- delivery price that knows the basket. Apply after orders, product options, quotes, store settings and
-- notifications, under the same owner. The shipping company is SIMULATED: see lib/server/shipping.ts.
--
-- ONE LIST OF STATES for both kinds: new, accepted, shipped, completed, cancelled (and unpaid, which no
-- seller ever sees). The words on the screens are worked out: see souqak.stage.
--
-- FOR PIECE 16: souqak.cancelled_amount(order_id, merchant_id) is what goes back for a cancelled part.
-- FOR PIECE 10: souqak.delivery_days(store) is the days of standard delivery, for "delivery speed".
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.order.accept', 'business'),
    ('vendor.order.ship', 'business'),
    ('vendor.order.receive', 'business'),
    ('supplier.order.accept', 'business'),
    ('supplier.order.ship', 'business'),
    ('shopper.order.receive', 'shopper');

---------------------------------------------------------------------------------------------------
-- Tables. No policy and no grant: the functions below are the only way in.

-- What happens to the order that an accepted quote made. Its lines are those of the accepted version.
CREATE TABLE souqak.wholesale_orders (
    order_id text PRIMARY KEY REFERENCES souqak.orders,
    supplier_id text NOT NULL REFERENCES souqak.stores,
    vendor_id text NOT NULL REFERENCES souqak.stores,
    quote_id text NOT NULL UNIQUE REFERENCES sourcing.quotes,
    status text NOT NULL DEFAULT 'new'
        CHECK (status IN ('new', 'accepted', 'shipped', 'completed', 'cancelled')),
    expected_on date NOT NULL,
    received_at timestamptz,
    placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    revision bigint NOT NULL DEFAULT 1,
    CHECK ((status = 'completed') = (received_at IS NOT NULL))
);
CREATE INDEX wholesale_by_supplier ON souqak.wholesale_orders (supplier_id, placed_at DESC, order_id);
CREATE INDEX wholesale_by_vendor ON souqak.wholesale_orders (vendor_id, placed_at DESC, order_id);
-- The same steps, revision and received_at as a shopper's part.
CREATE TRIGGER guard_wholesale BEFORE UPDATE ON souqak.wholesale_orders
    FOR EACH ROW EXECUTE FUNCTION souqak.guard_order_part();

-- One parcel of one seller's share of one order. order_id is a shopper order or a wholesale order.
CREATE TABLE souqak.parcels (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id text NOT NULL,
    merchant_id text NOT NULL,
    number text NOT NULL UNIQUE CHECK (number COLLATE "C" ~ '^SIM-[0-9A-Z]{12}$'),
    made_by text NOT NULL,
    made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    shipped_at timestamptz
);
CREATE INDEX parcels_by_part ON souqak.parcels (order_id, merchant_id);

CREATE TABLE souqak.parcel_lines (
    parcel_id uuid NOT NULL REFERENCES souqak.parcels ON DELETE CASCADE,
    line integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity >= 1),
    PRIMARY KEY (parcel_id, line)
);

CREATE TABLE souqak.order_declines (
    order_id text NOT NULL,
    merchant_id text NOT NULL,
    reason text NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 500),
    actor text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (order_id, merchant_id)
);

-- Who did what, when. The key is the page's, so that a double click does it once.
CREATE TABLE souqak.fulfilment_actions (
    merchant_id text NOT NULL,
    request_key uuid NOT NULL,
    order_id text NOT NULL,
    action text NOT NULL,
    request_digest text NOT NULL,
    actor text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (merchant_id, request_key)
);

ALTER TABLE souqak.wholesale_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.parcel_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.order_declines ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.fulfilment_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.wholesale_orders, souqak.parcels, souqak.parcel_lines, souqak.order_declines,
    souqak.fulfilment_actions FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

---------------------------------------------------------------------------------------------------
-- A wholesale order starts when its quote gets the order number.

CREATE FUNCTION souqak.open_wholesale(q sourcing.quotes) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.wholesale_orders (order_id, supplier_id, vendor_id, quote_id, expected_on, placed_at)
    SELECT q.order_id, q.supplier_id, q.vendor_id, q.id,
        (coalesce(q.closed_at, now()) AT TIME ZONE 'Asia/Riyadh')::date + v.delivery_days_max,
        coalesce(q.closed_at, now())
    FROM sourcing.versions v WHERE v.quote_id = q.id AND v.version = q.version
    ON CONFLICT DO NOTHING;
END
$$;

CREATE FUNCTION souqak.start_wholesale() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM souqak.open_wholesale(NEW);
    PERFORM souqak.notify('supplier.order.new', NEW.order_id, business => NEW.supplier_id,
        permission => 'supplier.order.read', vals => jsonb_build_object('number', NEW.order_id));
    RETURN NULL;
END
$$;
CREATE TRIGGER start_wholesale AFTER UPDATE ON sourcing.quotes
    FOR EACH ROW WHEN (NEW.order_id IS NOT NULL AND OLD.order_id IS NULL)
    EXECUTE FUNCTION souqak.start_wholesale();

-- Accepting a quote holds the stock of each line with a size or colour. The goods are sold when the whole
-- order has left, and given back when it is declined. A line without one holds nothing.
CREATE FUNCTION souqak.move_wholesale_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted record;
BEGIN
    FOR wanted IN
        SELECT l.option_id, l.quantity FROM sourcing.quotes q
        JOIN sourcing.lines l ON l.quote_id = q.id AND l.version = q.version
        WHERE q.id = NEW.quote_id AND l.option_id IS NOT NULL
        ORDER BY l.product_id COLLATE "C", l.option_id COLLATE "C"
    LOOP
        PERFORM souqak.move_option_stock(wanted.option_id, wanted.quantity,
            CASE NEW.status WHEN 'shipped' THEN 'sell' ELSE 'release' END);
    END LOOP;
    RETURN NULL;
END
$$;
CREATE TRIGGER move_wholesale_stock AFTER UPDATE ON souqak.wholesale_orders
    FOR EACH ROW WHEN (NEW.status <> OLD.status AND NEW.status IN ('shipped', 'cancelled'))
    EXECUTE FUNCTION souqak.move_wholesale_stock();

-- Money, reports and the dashboard read souqak.orders. A declined order is no sale there; a received one releases
-- the supplier's money (2026-12-25-money.sql).
CREATE FUNCTION souqak.close_wholesale() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE souqak.orders SET status = NEW.status WHERE id = NEW.order_id;
    RETURN NULL;
END
$$;
CREATE TRIGGER close_wholesale AFTER UPDATE ON souqak.wholesale_orders
    FOR EACH ROW WHEN (NEW.status <> OLD.status AND NEW.status IN ('completed', 'cancelled'))
    EXECUTE FUNCTION souqak.close_wholesale();

-- Quotes accepted before this migration.
SELECT souqak.open_wholesale(q) FROM sourcing.quotes q WHERE q.order_id IS NOT NULL;

---------------------------------------------------------------------------------------------------
-- What both kinds share.

-- The ordered lines of one seller's share, as numbers only.
CREATE FUNCTION souqak.ordered_lines(target text, store text) RETURNS TABLE (line integer, quantity integer)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN QUERY
        SELECT l.line, l.quantity FROM souqak.shopper_order_lines l
        WHERE l.order_id = target AND l.merchant_id = store
        UNION ALL
        SELECT l.position, l.quantity FROM souqak.wholesale_orders w
        JOIN sourcing.quotes q ON q.id = w.quote_id
        JOIN sourcing.lines l ON l.quote_id = q.id AND l.version = q.version
        WHERE w.order_id = target AND w.supplier_id = store;
END
$$;

-- The pieces that are in no parcel yet.
CREATE FUNCTION souqak.unpacked_lines(target text, store text) RETURNS TABLE (line integer, quantity integer)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN QUERY
        SELECT o.line, (o.quantity - coalesce(p.packed, 0))::integer FROM souqak.ordered_lines(target, store) o
        LEFT JOIN (SELECT l.line, sum(l.quantity) AS packed FROM souqak.parcels x
                   JOIN souqak.parcel_lines l ON l.parcel_id = x.id
                   WHERE x.order_id = target AND x.merchant_id = store GROUP BY l.line) p ON p.line = o.line
        WHERE o.quantity > coalesce(p.packed, 0);
END
$$;

-- The word for the screens. ready_to_ship: accepted and every piece is in a parcel that waits.
CREATE FUNCTION souqak.stage(target text, store text, status text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF status <> 'accepted' THEN
        RETURN status;
    END IF;
    RETURN CASE WHEN EXISTS (SELECT FROM souqak.unpacked_lines(target, store))
        THEN 'being_prepared' ELSE 'ready_to_ship' END;
END
$$;

CREATE FUNCTION souqak.parcels_view(target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'number', p.number, 'madeAt', souqak.order_time(p.made_at), 'shippedAt', souqak.order_time(p.shipped_at),
            'lines', (SELECT jsonb_agg(jsonb_build_object('line', l.line, 'quantity', l.quantity) ORDER BY l.line)
                      FROM souqak.parcel_lines l WHERE l.parcel_id = p.id)) ORDER BY p.made_at, p.number), '[]')
        FROM souqak.parcels p WHERE p.order_id = target AND p.merchant_id = store);
END
$$;

CREATE FUNCTION souqak.decline_reason(target text, store text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT d.reason FROM souqak.order_declines d WHERE d.order_id = target AND d.merchant_id = store);
END
$$;

-- One wholesale order, for the supplier or the vendor who asked for it. The other side by name only:
-- no e-mail and no phone. The address is the one the vendor wrote into the request.
CREATE FUNCTION souqak.wholesale_view(target text, viewer text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object(
            'id', w.order_id, 'number', '#' || upper(w.order_id), 'quoteId', q.id, 'status', w.status,
            'stage', souqak.stage(w.order_id, w.supplier_id, w.status), 'revision', w.revision::text,
            'placedAt', souqak.order_time(w.placed_at), 'expectedOn', w.expected_on,
            'receivedAt', souqak.order_time(w.received_at), 'partner', sourcing.partner_view(q, viewer),
            'deliveryAddress', asked.delivery_address, 'wantedBy', asked.wanted_by,
            'currency', v.currency, 'itemsMinor', v.subtotal_halalas, 'discountMinor', v.discount_halalas,
            'shippingMinor', v.shipping_halalas, 'totalMinor', v.total_halalas,
            'declineReason', souqak.decline_reason(w.order_id, w.supplier_id),
            'lines', (SELECT jsonb_agg(jsonb_build_object('line', l.position, 'productId', l.product_id,
                    'nameAr', l.name_ar, 'nameEn', l.name_en, 'optionId', l.option_id,
                    'optionAr', souqak.combination_label(l.option_id, 'ar'),
                    'optionEn', souqak.combination_label(l.option_id, 'en'), 'quantity', l.quantity,
                    'unitPriceMinor', l.unit_price_halalas, 'amountMinor', l.total_halalas) ORDER BY l.position)
                FROM sourcing.lines l WHERE l.quote_id = q.id AND l.version = q.version),
            'parcels', souqak.parcels_view(w.order_id, w.supplier_id))
        FROM souqak.wholesale_orders w
        JOIN sourcing.quotes q ON q.id = w.quote_id
        JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = q.version
        JOIN sourcing.versions asked ON asked.quote_id = q.id AND asked.version = 0
        WHERE w.order_id = target);
END
$$;

-- One seller's own share: the vendor's part of a shopper order, or the supplier's wholesale order.
CREATE FUNCTION souqak.seller_view(side text, target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    seen jsonb;
BEGIN
    IF side = 'supplier' THEN
        IF EXISTS (SELECT FROM souqak.wholesale_orders w WHERE w.order_id = target AND w.supplier_id = store) THEN
            RETURN souqak.wholesale_view(target, 'supplier');
        END IF;
        RETURN NULL;
    END IF;
    seen := souqak.store_order_view(target, store);
    RETURN seen || jsonb_build_object('stage', souqak.stage(target, store, seen->>'status'),
        'declineReason', souqak.decline_reason(target, store), 'parcels', souqak.parcels_view(target, store));
END
$$;

-- Makes one waiting parcel. wanted: [{line, quantity}], or NULL for every piece that has none yet.
-- False: a line that is not there, twice, or more pieces than are left. The caller holds the part.
CREATE FUNCTION souqak.make_parcel(target text, store text, parcel_number text, wanted jsonb) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    new_parcel uuid;
BEGIN
    IF wanted IS NULL THEN
        SELECT jsonb_agg(jsonb_build_object('line', u.line, 'quantity', u.quantity)) INTO wanted
        FROM souqak.unpacked_lines(target, store) u;
    END IF;
    IF jsonb_typeof(wanted) IS DISTINCT FROM 'array' OR wanted = '[]' THEN
        RETURN false;
    END IF;
    IF EXISTS (
        SELECT FROM jsonb_to_recordset(wanted) AS w(line integer, quantity integer)
        LEFT JOIN souqak.unpacked_lines(target, store) u ON u.line = w.line
        GROUP BY w.line
        HAVING count(*) > 1 OR count(u.line) = 0 OR (min(w.quantity) BETWEEN 1 AND max(u.quantity)) IS NOT TRUE
    ) THEN
        RETURN false;
    END IF;
    INSERT INTO souqak.parcels (order_id, merchant_id, number, made_by)
    VALUES (target, store, parcel_number, souqak.request_user()) RETURNING id INTO new_parcel;
    INSERT INTO souqak.parcel_lines (parcel_id, line, quantity)
    SELECT new_parcel, w.line, w.quantity FROM jsonb_to_recordset(wanted) AS w(line integer, quantity integer);
    RETURN true;
END
$$;

---------------------------------------------------------------------------------------------------
-- The seller's steps. side: vendor (parts of shopper orders) or supplier (wholesale orders).
-- act: accept, decline, pack (make a parcel that waits), ship (send the waiting parcels, or make one now
-- and send it). The part is shipped once every piece is in a parcel that left. An unpaid part does not
-- exist here. given: {reason} for decline, {lines, number} for pack and ship.
CREATE FUNCTION souqak.fulfil(side text, target text, act text, expected bigint, attempt uuid, given jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    digest text := encode(sha256(convert_to(jsonb_build_array(target, act, expected, given - 'number')::text, 'UTF8')), 'hex');
    was text;
    actual bigint;
    becomes text;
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
        INSERT INTO souqak.order_declines (order_id, merchant_id, reason, actor)
        VALUES (target, store, btrim(given->>'reason'), souqak.request_user());
        DELETE FROM souqak.parcels p WHERE p.order_id = target AND p.merchant_id = store;
        becomes := 'cancelled';
    ELSE
        IF was <> 'accepted' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        -- Ship without lines sends what waits. Only when nothing waits does it pack the rest itself.
        IF act = 'pack' OR given->'lines' IS NOT NULL OR NOT EXISTS (SELECT FROM souqak.parcels p
                WHERE p.order_id = target AND p.merchant_id = store AND p.shipped_at IS NULL) THEN
            IF NOT souqak.make_parcel(target, store, given->>'number', given->'lines') THEN
                RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('lines', 'invalid'));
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

CREATE FUNCTION souqak.read_fulfilment(side text, target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    seen jsonb;
BEGIN
    IF side NOT IN ('vendor', 'supplier') OR NOT souqak.allowed(store, side || '.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    seen := souqak.seller_view(side, target, store);
    RETURN CASE WHEN seen IS NULL THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'order', seen) END;
END
$$;

-- The supplier's list. wanted: a stage or null. search: part of the order number or of the vendor's name.
-- The counts follow the search but not the stage, so that every tab can show one.
CREATE FUNCTION souqak.list_wholesale(wanted text, search text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'supplier.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT w.order_id, w.placed_at, souqak.stage(w.order_id, w.supplier_id, w.status) AS stage
            FROM souqak.wholesale_orders w JOIN sourcing.quotes q ON q.id = w.quote_id
            WHERE w.supplier_id = store AND (search IS NULL
                OR strpos(lower(w.order_id), lower(ltrim(search, '#'))) > 0
                OR sourcing.name_matches(sourcing.partner_view(q, 'supplier'), search))
        ), chosen AS (
            SELECT * FROM found f WHERE wanted IS NULL OR f.stage = wanted
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM chosen),
            'counts', (SELECT coalesce(jsonb_object_agg(c.stage, c.n), '{}')
                       FROM (SELECT f.stage, count(*) AS n FROM found f GROUP BY f.stage) c),
            'orders', (SELECT coalesce(jsonb_agg(souqak.wholesale_view(p.order_id, 'supplier')
                    ORDER BY p.placed_at DESC, p.order_id), '[]')
                FROM (SELECT * FROM chosen ORDER BY placed_at DESC, order_id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) p))));
END
$$;

-- The vendor's side of a wholesale order: read it, and confirm that it arrived.
CREATE FUNCTION souqak.read_purchase(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.wholesale_orders w WHERE w.order_id = target AND w.vendor_id = store) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.wholesale_view(target, 'vendor'));
END
$$;

CREATE FUNCTION souqak.receive_purchase(target text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    held souqak.wholesale_orders%ROWTYPE;
BEGIN
    IF NOT souqak.allowed(store, 'vendor.order.receive') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO held FROM souqak.wholesale_orders w WHERE w.order_id = target AND w.vendor_id = store FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    -- A second click finds it done.
    IF held.status <> 'completed' THEN
        IF held.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', held.revision::text);
        END IF;
        IF held.status <> 'shipped' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        UPDATE souqak.wholesale_orders w SET status = 'completed' WHERE w.order_id = target;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.wholesale_view(target, 'vendor'));
END
$$;

---------------------------------------------------------------------------------------------------
-- The buyer. A stranger's order and one that never existed give the same answer.

CREATE FUNCTION souqak.tracking_view(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object('id', target, 'number', '#' || upper(target), 'stores', coalesce(jsonb_agg(
            jsonb_build_object('merchantId', s.merchant_id, 'nameAr', s.store_name_ar, 'nameEn', s.store_name_en,
                'status', s.status, 'revision', s.revision::text, 'expectedOn', s.expected_on,
                'receivedAt', souqak.order_time(s.received_at),
                'declineReason', souqak.decline_reason(s.order_id, s.merchant_id),
                'steps', souqak.order_steps(s.order_id, s.merchant_id),
                'parcels', souqak.parcels_view(s.order_id, s.merchant_id)) ORDER BY s.merchant_id COLLATE "C"), '[]'))
        FROM souqak.shopper_order_stores s WHERE s.order_id = target);
END
$$;

CREATE FUNCTION souqak.read_tracking(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.shopper_orders o
                   WHERE o.id = target AND o.account_id = souqak.request_user()) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.tracking_view(target));
END
$$;

-- "Order received", once. It starts the days for a return.
CREATE FUNCTION souqak.confirm_received(target text, store text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    held souqak.shopper_order_stores%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.receive') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT s.* INTO held FROM souqak.shopper_order_stores s
    JOIN souqak.shopper_orders o ON o.id = s.order_id
    WHERE s.order_id = target AND s.merchant_id = store AND o.account_id = souqak.request_user()
    FOR UPDATE OF s;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF held.status <> 'completed' THEN
        IF held.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', held.revision::text);
        END IF;
        IF held.status <> 'shipped' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        UPDATE souqak.shopper_order_stores s SET status = 'completed'
        WHERE s.order_id = target AND s.merchant_id = store;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.tracking_view(target));
END
$$;

-- For piece 16: what a cancelled share of a paid order owes the buyer. NULL: nothing to give back.
CREATE FUNCTION souqak.cancelled_amount(target text, store text) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT s.total_minor FROM souqak.shopper_order_stores s
            JOIN souqak.shopper_orders o ON o.id = s.order_id AND o.status = 'paid'
            WHERE s.order_id = target AND s.merchant_id = store AND s.status = 'cancelled');
END
$$;

---------------------------------------------------------------------------------------------------
-- Delivery price at checkout.

-- For piece 10: days until standard delivery of this store arrives, for the filter "delivery speed".
-- Express and same day are offered by every store alike, so they tell stores apart in nothing.
CREATE FUNCTION souqak.delivery_days(store text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN coalesce((SELECT s.days_to::integer FROM souqak.store_shipping s WHERE s.merchant_id = store),
        (SELECT d.days_max FROM souqak.delivery_services d WHERE d.name = 'standard'));
END
$$;

-- What the store's lines of a quote weigh. A product without a weight counts as nothing.
CREATE FUNCTION souqak.parcel_grams(lines jsonb, store text) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT coalesce(sum(d.weight_grams::bigint * (l->>'quantity')::integer), 0)
            FROM jsonb_array_elements(lines) l
            JOIN souqak.product_details d ON d.product_id = l->>'productId'
            WHERE l->>'merchantId' = store);
END
$$;

-- The price and day of one store's parcel, now that the basket is known. No row: the store does not send
-- it there, or not that weight. With zones the store's own rule decides (souqak.shipping_options): free
-- from an amount, the weight limit and carrier prices, the cheapest carrier for standard delivery.
-- Without zones only the free amount and the weight limit apply, the rest stays as before.
CREATE FUNCTION souqak.delivery_quote(store text, service text, address jsonb, subtotal bigint, grams bigint)
RETURNS TABLE (price_minor bigint, expected_on date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    base record;
    offers jsonb;
    general record;
BEGIN
    SELECT * INTO base FROM souqak.delivery_quote(store, service, address);
    IF NOT FOUND THEN RETURN; END IF;
    price_minor := base.price_minor;
    expected_on := base.expected_on;
    IF address IS NOT NULL AND EXISTS (SELECT FROM souqak.store_zones z WHERE z.merchant_id = store AND z.active) THEN
        offers := souqak.shipping_options(store, address->>'country', address->>'city', grams, subtotal);
        IF offers = '[]' THEN RETURN; END IF;
        IF service = 'standard' THEN
            SELECT min((o->>'priceMinor')::bigint) INTO price_minor FROM jsonb_array_elements(offers) o;
        END IF;
    ELSE
        SELECT s.max_grams, s.free_from_minor INTO general FROM souqak.store_shipping s WHERE s.merchant_id = store;
        IF grams > general.max_grams THEN RETURN; END IF;
        IF service = 'standard' AND subtotal >= general.free_from_minor THEN price_minor := 0; END IF;
    END IF;
    RETURN NEXT;
END
$$;

-- From the product options migration. Only the delivery price line changed.
CREATE OR REPLACE FUNCTION souqak.checkout_quote(person text, new_id text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    lines jsonb;
    for_sale boolean;
    coupon jsonb;
    stores jsonb;
    quote jsonb;
BEGIN
    SELECT jsonb_agg(jsonb_build_object(
            'line', l.line, 'merchantId', l.merchant_id, 'productId', l.product_id, 'slug', l.slug,
            'optionId', l.option_id, 'optionAr', l.label_ar, 'optionEn', l.label_en,
            'nameAr', l.name_ar, 'nameEn', l.name_en, 'quantity', l.quantity,
            'unitPriceMinor', l.price, 'originalPriceMinor', l.original,
            'amountMinor', l.price * l.quantity, 'discountMinor', 0,
            'availability', l.availability) ORDER BY l.merchant_id COLLATE "C", l.line),
        bool_and(l.availability = 'sufficient')
    INTO lines, for_sale
    FROM (
        SELECT row_number() OVER (PARTITION BY i.merchant_id ORDER BY i.slug COLLATE "C", i.option_id COLLATE "C") AS line,
            i.merchant_id, i.product_id, i.slug, i.quantity, p.name_ar, p.name_en,
            i.option_id, goods.label_ar, goods.label_en, goods.price_halalas AS price,
            greatest(goods.original_halalas, goods.price_halalas) AS original,
            -- Words only: the number in stock is the store's business.
            CASE WHEN p.id IS NULL OR goods.state IN ('gone', 'choose') THEN 'unavailable'
                 WHEN goods.available IS NULL THEN 'unknown'
                 WHEN goods.available < 1 THEN 'out-of-stock'
                 WHEN goods.available < i.quantity THEN 'insufficient'
                 ELSE 'sufficient' END AS availability
        FROM souqak.shopper_items i
        LEFT JOIN (souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id)
            ON p.id = i.product_id AND p.merchant_id = i.merchant_id AND p.slug = i.slug AND p.published
        -- The price and the number in stock of exactly what was chosen. No row for a product not on sale.
        LEFT JOIN LATERAL souqak.sale_line(p.id, i.option_id) goods ON p.id IS NOT NULL
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
    ) l;
    IF lines IS NULL THEN
        RETURN NULL;
    END IF;

    IF choice->>'coupon' IS NOT NULL THEN
        coupon := '{"outcome": "unavailable"}';
        IF for_sale AND to_regprocedure('souqak.use_coupon(text,text,jsonb)') IS NOT NULL THEN
            -- For the coupon a line is its place in this list, because it needs one number for all stores.
            coupon := souqak.use_coupon(new_id, choice->>'coupon', (
                SELECT jsonb_agg(jsonb_build_object('line', l.place::text, 'productId', l.item->>'productId',
                    'amountMinor', l.item->'amountMinor') ORDER BY l.place)
                FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(item, place)));
        END IF;
        IF coupon->>'outcome' = 'ok' THEN
            SELECT jsonb_agg(l.item || jsonb_build_object('discountMinor', coalesce(d->'discountMinor', '0'))
                ORDER BY l.place)
            INTO lines
            FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(item, place)
            LEFT JOIN jsonb_array_elements(coupon->'lines') d ON d->>'line' = l.place::text;
        END IF;
    END IF;

    -- A price or a charge that is missing makes the sum null, never zero.
    SELECT jsonb_agg(jsonb_build_object(
        'merchantId', t.merchant_id, 'nameAr', n.name_ar, 'nameEn', n.name_en,
        'couponId', c->>'id', 'couponCode', c->>'code',
        'itemsMinor', t.items, 'savingsMinor', t.savings, 'discountMinor', t.discount,
        'shippingMinor', d.price_minor, 'taxMinor', x.tax,
        'totalMinor', t.items - t.discount + d.price_minor + x.tax,
        'expectedOn', d.expected_on) ORDER BY t.merchant_id COLLATE "C")
    INTO stores
    FROM (
        SELECT l->>'merchantId' AS merchant_id,
            CASE WHEN count(*) = count(l->>'amountMinor') THEN sum((l->>'amountMinor')::bigint) END AS items,
            sum(((l->>'originalPriceMinor')::bigint - (l->>'unitPriceMinor')::bigint)
                * (l->>'quantity')::integer) AS savings,
            sum((l->>'discountMinor')::bigint) AS discount
        FROM jsonb_array_elements(lines) l GROUP BY 1
    ) t
    CROSS JOIN souqak.order_settings setting
    LEFT JOIN LATERAL souqak.delivery_quote(t.merchant_id, choice->>'delivery', choice->'shipTo',
        t.items::bigint, souqak.parcel_grams(lines, t.merchant_id)) d ON true
    CROSS JOIN LATERAL (
        SELECT round((t.items - t.discount + d.price_minor) * setting.tax_basis_points / 10000) AS tax) x
    CROSS JOIN LATERAL souqak.order_store_name(t.merchant_id) n
    LEFT JOIN jsonb_array_elements(coupon->'coupons') c ON c->>'merchantId' = t.merchant_id;

    SELECT jsonb_build_object('currency', 'SAR', 'delivery', choice->'delivery',
            'coupon', coupon - 'lines', 'stores', stores, 'lines', lines)
        || jsonb_object_agg(amount.key, amount.total)
    INTO quote
    FROM (
        SELECT a.key, CASE WHEN count(*) = count(a.value #>> '{}') THEN sum((a.value #>> '{}')::numeric) END AS total
        FROM jsonb_array_elements(stores) s, jsonb_each(s) a WHERE a.key LIKE '%Minor' GROUP BY a.key
    ) amount;
    RETURN quote || jsonb_build_object('review', CASE
        WHEN for_sale AND quote->>'totalMinor' IS NOT NULL AND coalesce(coupon->>'outcome', 'ok') = 'ok'
        THEN encode(sha256(convert_to(quote::text, 'UTF8')), 'hex') END);
END
$$;

-- From the orders migration, with the same basket given to delivery_quote.
CREATE OR REPLACE FUNCTION souqak.checkout_deliveries(quote jsonb, choice jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_agg(jsonb_build_object(
        'service', v.name, 'shippingMinor', q.price, 'expectedOn', q.expected_on,
        'daysMin', v.days_min, 'daysMax', v.days_max, 'businessDays', v.business_days,
        'orderBefore', to_char(v.order_before, 'HH24:MI')) ORDER BY v.position)
    FROM souqak.delivery_services v
    CROSS JOIN LATERAL (
        SELECT CASE WHEN count(*) = count(d.price_minor) THEN sum(d.price_minor) END AS price,
            CASE WHEN count(*) = count(d.price_minor) THEN max(d.expected_on) END AS expected_on
        FROM jsonb_array_elements(quote->'stores') s
        LEFT JOIN LATERAL souqak.delivery_quote(s->>'merchantId', v.name, choice->'shipTo',
            (s->>'itemsMinor')::bigint, souqak.parcel_grams(quote->'lines', s->>'merchantId')) d ON true
    ) q
$$;

---------------------------------------------------------------------------------------------------
-- Who may call what.

REVOKE ALL ON FUNCTION souqak.open_wholesale(sourcing.quotes), souqak.start_wholesale(), souqak.move_wholesale_stock(),
    souqak.close_wholesale(),
    souqak.ordered_lines(text,text), souqak.unpacked_lines(text,text), souqak.stage(text,text,text),
    souqak.parcels_view(text,text), souqak.decline_reason(text,text), souqak.wholesale_view(text,text),
    souqak.seller_view(text,text,text), souqak.make_parcel(text,text,text,jsonb),
    souqak.fulfil(text,text,text,bigint,uuid,jsonb), souqak.read_fulfilment(text,text),
    souqak.list_wholesale(text,text,integer,integer), souqak.read_purchase(text),
    souqak.receive_purchase(text,bigint), souqak.tracking_view(text), souqak.read_tracking(text),
    souqak.confirm_received(text,text,bigint), souqak.cancelled_amount(text,text), souqak.delivery_days(text),
    souqak.parcel_grams(jsonb,text), souqak.delivery_quote(text,text,jsonb,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.fulfil(text,text,text,bigint,uuid,jsonb), souqak.read_fulfilment(text,text),
    souqak.list_wholesale(text,text,integer,integer), souqak.read_purchase(text),
    souqak.receive_purchase(text,bigint) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.read_tracking(text), souqak.confirm_received(text,text,bigint) TO sq_shopper;

COMMIT;
