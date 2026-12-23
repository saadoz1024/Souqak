-- One order record for shoppers: the order, one part per store, the lines, one payment, the history.
-- Apply after the app connection, permissions and product migrations, under the same owner.
-- The payment is SIMULATED: no company is called and no card field exists.
--
-- STATES
--   souqak.shopper_orders.status        awaiting_payment, then paid, payment_failed, abandoned or expired.
--   souqak.shopper_order_stores.status  unpaid, then new, accepted, shipped, completed, or cancelled.
--   A part leaves 'unpaid' only when the order is paid. A piece that reads the parts alone
--   (shipping, returns, money, reports) therefore never counts a sale that nobody paid.
--   'completed' means received. received_at starts the reviews and the days for a return.
--
-- HOW ANOTHER PIECE JOINS, in its own later migration:
--   To move a part, UPDATE souqak.shopper_order_stores SET status = '...' for (order_id, merchant_id)
--   and the revision that was read. An impossible step is refused, the history line writes itself, and
--   a cancelled part puts its pieces back in stock. Money that goes back belongs to the money piece.
--   ship_to and bill_to are copies of the person's addresses, with 'name' for the whole name. bill_to is
--   for the invoice only. A store never gets bill_to or the phone: answer it with souqak.store_order_view.
--   To give a better answer, CREATE OR REPLACE one small function and keep its arguments:
--     souqak.delivery_quote(store, service, address)  price and day per store  (shipping)
--     souqak.order_store_name(store)                  the name of a store      (store settings)
--     souqak.order_part_may_move(was, becomes)        the steps of a part      (shipping, returns)
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.checkout.submit', 'shopper'),
    ('shopper.order.read', 'shopper'),
    ('vendor.order.read', 'business');

---------------------------------------------------------------------------------------------------
-- Settings. Starting values, not the owner's decisions yet.

CREATE TABLE souqak.order_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    hold_minutes integer NOT NULL DEFAULT 15 CHECK (hold_minutes BETWEEN 1 AND 1440),
    -- Added on top of the prices and the delivery. 1500 is 15 percent.
    tax_basis_points integer NOT NULL DEFAULT 0 CHECK (tax_basis_points BETWEEN 0 AND 10000)
);
INSERT INTO souqak.order_settings DEFAULT VALUES;

CREATE TABLE souqak.delivery_services (
    name text PRIMARY KEY CHECK (name COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    position integer NOT NULL UNIQUE,
    price_minor bigint NOT NULL CHECK (price_minor BETWEEN 0 AND 9007199254740991),
    days_min integer NOT NULL CHECK (days_min >= 0),
    days_max integer NOT NULL CHECK (days_max BETWEEN days_min AND 60),
    -- Sunday to Thursday.
    business_days boolean NOT NULL DEFAULT false,
    -- Riyadh time. Null: at any hour.
    order_before time
);
INSERT INTO souqak.delivery_services VALUES
    ('standard', 1, 0, 5, 7, true, NULL),
    ('express', 2, 599, 1, 3, false, NULL),
    ('same-day', 3, 1299, 0, 0, false, '12:00');

---------------------------------------------------------------------------------------------------
-- The record. Money is whole halalas.

CREATE TABLE souqak.shopper_orders (
    -- The order number. The screens show it in upper case.
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^ord-[0-9]{6}-[0-9a-hjkmnp-tv-z]{8}$'),
    account_id text NOT NULL REFERENCES souqak.identities,
    -- Chosen by the page for one attempt, so that a double click makes one order.
    request_key uuid NOT NULL,
    -- The same key with other content is refused.
    request_digest text NOT NULL,
    basket_revision bigint NOT NULL,
    status text NOT NULL DEFAULT 'awaiting_payment'
        CHECK (status IN ('awaiting_payment', 'paid', 'payment_failed', 'abandoned', 'expired')),
    held_until timestamptz NOT NULL,
    delivery text NOT NULL REFERENCES souqak.delivery_services,
    -- No link: the copy below is what counts, whatever happens to the address book later.
    address_id uuid,
    ship_to jsonb NOT NULL CHECK (jsonb_typeof(ship_to) = 'object'),
    bill_to jsonb NOT NULL CHECK (jsonb_typeof(bill_to) = 'object'),
    coupon_code text,
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    items_minor bigint NOT NULL CHECK (items_minor >= 0),
    savings_minor bigint NOT NULL CHECK (savings_minor >= 0),
    discount_minor bigint NOT NULL CHECK (discount_minor BETWEEN 0 AND items_minor),
    shipping_minor bigint NOT NULL CHECK (shipping_minor >= 0),
    tax_minor bigint NOT NULL CHECK (tax_minor >= 0),
    total_minor bigint NOT NULL CHECK (total_minor BETWEEN 0 AND 9007199254740991),
    placed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    paid_at timestamptz,
    revision bigint NOT NULL DEFAULT 1,
    UNIQUE (account_id, request_key),
    CHECK (total_minor = items_minor - discount_minor + shipping_minor + tax_minor),
    CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
-- One unpaid order for each person, so a shopper cannot hold the same shelf twice.
CREATE UNIQUE INDEX shopper_orders_one_unpaid ON souqak.shopper_orders (account_id)
    WHERE status = 'awaiting_payment';
CREATE INDEX shopper_orders_overdue ON souqak.shopper_orders (held_until)
    WHERE status = 'awaiting_payment';
CREATE INDEX shopper_orders_by_person ON souqak.shopper_orders (account_id, placed_at DESC, id);

CREATE TABLE souqak.shopper_order_stores (
    order_id text REFERENCES souqak.shopper_orders,
    merchant_id text REFERENCES souqak.basket_merchant_identities,
    store_name_ar text NOT NULL,
    store_name_en text NOT NULL,
    status text NOT NULL DEFAULT 'unpaid'
        CHECK (status IN ('unpaid', 'new', 'accepted', 'shipped', 'completed', 'cancelled')),
    coupon_id text,
    coupon_code text,
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    items_minor bigint NOT NULL CHECK (items_minor >= 0),
    savings_minor bigint NOT NULL CHECK (savings_minor >= 0),
    discount_minor bigint NOT NULL CHECK (discount_minor BETWEEN 0 AND items_minor),
    shipping_minor bigint NOT NULL CHECK (shipping_minor >= 0),
    tax_minor bigint NOT NULL CHECK (tax_minor >= 0),
    total_minor bigint NOT NULL CHECK (total_minor BETWEEN 0 AND 9007199254740991),
    expected_on date NOT NULL,
    received_at timestamptz,
    -- The moment of the order, repeated here so that a store's list needs no other table to sort.
    placed_at timestamptz NOT NULL,
    revision bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (order_id, merchant_id),
    CHECK (total_minor = items_minor - discount_minor + shipping_minor + tax_minor),
    CHECK ((status = 'completed') = (received_at IS NOT NULL))
);
CREATE INDEX shopper_order_stores_by_store
    ON souqak.shopper_order_stores (merchant_id, placed_at DESC, order_id);

CREATE TABLE souqak.shopper_order_lines (
    order_id text,
    merchant_id text,
    -- From 1 inside each store. One numbering for the whole order would show a store that it has company.
    line integer CHECK (line > 0),
    product_id text NOT NULL,
    -- As they were on the day of the order.
    slug text NOT NULL,
    name_ar text NOT NULL,
    name_en text NOT NULL,
    -- Size or colour. Empty until products have options.
    option_id text,
    option_ar text,
    option_en text,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
    original_price_minor bigint NOT NULL CHECK (original_price_minor >= unit_price_minor),
    -- For the whole line, not for one piece.
    discount_minor bigint NOT NULL CHECK (discount_minor BETWEEN 0 AND unit_price_minor * quantity),
    -- The hold in inventory.basket_stock_holds.
    hold_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    PRIMARY KEY (order_id, merchant_id, line),
    FOREIGN KEY (order_id, merchant_id) REFERENCES souqak.shopper_order_stores,
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.basket_product_identities (product_id, merchant_id)
);
CREATE INDEX shopper_order_lines_by_product ON souqak.shopper_order_lines (product_id);

CREATE TABLE souqak.shopper_order_payments (
    order_id text PRIMARY KEY REFERENCES souqak.shopper_orders,
    provider text NOT NULL DEFAULT 'simulated' CHECK (provider = 'simulated'),
    method text NOT NULL CHECK (method IN ('card', 'apple_pay', 'google_pay', 'paypal')),
    amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    status text NOT NULL DEFAULT 'processing'
        CHECK (status IN ('processing', 'succeeded', 'failed', 'abandoned', 'expired')),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    CHECK ((status = 'processing') = (ended_at IS NULL))
);

-- SIMULATED: a payment that succeeded after its order was over. It is no sale and takes no stock: the
-- pieces may be promised to others. The money has to go back, and staff see that it does.
CREATE TABLE souqak.late_payments (
    -- An order is paid once, so the same news twice is one line.
    order_id text PRIMARY KEY REFERENCES souqak.shopper_orders,
    -- How the order had ended.
    order_status text NOT NULL CHECK (order_status IN ('payment_failed', 'abandoned', 'expired')),
    method text NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
    currency text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    state text NOT NULL DEFAULT 'to_return' CHECK (state IN ('to_return', 'returned')),
    returned_by text,
    returned_at timestamptz,
    revision bigint NOT NULL DEFAULT 1,
    CHECK ((state = 'returned') = (returned_by IS NOT NULL AND returned_at IS NOT NULL))
);

CREATE TABLE souqak.shopper_order_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id text NOT NULL REFERENCES souqak.shopper_orders,
    -- Null: about the whole order, which no store may see.
    merchant_id text,
    -- 'system' when the time ran out: nobody did that.
    actor text NOT NULL,
    -- 'placed', or the new status.
    action text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (order_id, merchant_id) REFERENCES souqak.shopper_order_stores
);
CREATE INDEX shopper_order_history_by_order ON souqak.shopper_order_history (order_id, id);

ALTER TABLE souqak.order_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.delivery_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_order_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_order_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.late_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.shopper_order_history ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions below are the only way in.
REVOKE ALL ON souqak.order_settings, souqak.delivery_services, souqak.shopper_orders,
    souqak.shopper_order_stores, souqak.shopper_order_lines, souqak.shopper_order_payments,
    souqak.late_payments,
    souqak.shopper_order_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

---------------------------------------------------------------------------------------------------
-- The steps of an order and of its parts.

CREATE FUNCTION souqak.order_part_may_move(was text, becomes text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE was
        WHEN 'unpaid' THEN becomes = 'new'
        WHEN 'new' THEN becomes IN ('accepted', 'cancelled')
        WHEN 'accepted' THEN becomes IN ('shipped', 'cancelled')
        WHEN 'shipped' THEN becomes = 'completed'
        ELSE false END
$$;

CREATE FUNCTION souqak.guard_order() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> OLD.status AND OLD.status <> 'awaiting_payment' THEN
        RAISE EXCEPTION 'Order % already ended as %', OLD.id, OLD.status USING ERRCODE = '23514';
    END IF;
    NEW.revision := OLD.revision + 1;
    RETURN NEW;
END
$$;
CREATE TRIGGER guard_order BEFORE UPDATE ON souqak.shopper_orders
    FOR EACH ROW EXECUTE FUNCTION souqak.guard_order();

CREATE FUNCTION souqak.guard_order_part() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status <> OLD.status THEN
        IF NOT souqak.order_part_may_move(OLD.status, NEW.status) THEN
            RAISE EXCEPTION 'An order part cannot go from % to %', OLD.status, NEW.status
                USING ERRCODE = '23514';
        END IF;
        IF NEW.status = 'completed' THEN
            NEW.received_at := coalesce(NEW.received_at, clock_timestamp());
        END IF;
    END IF;
    NEW.revision := OLD.revision + 1;
    RETURN NEW;
END
$$;
CREATE TRIGGER guard_order_part BEFORE UPDATE ON souqak.shopper_order_stores
    FOR EACH ROW EXECUTE FUNCTION souqak.guard_order_part();

-- A trigger, so that every piece that moves an order leaves a line.
CREATE FUNCTION souqak.record_order_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    changed jsonb := to_jsonb(NEW);
BEGIN
    INSERT INTO souqak.shopper_order_history (order_id, merchant_id, actor, action)
    VALUES (coalesce(changed->>'order_id', changed->>'id'), changed->>'merchant_id',
        CASE WHEN NEW.status = 'expired' THEN 'system'
             ELSE coalesce(souqak.request_user(), session_user::text) END,
        CASE WHEN TG_OP = 'INSERT' THEN 'placed' ELSE NEW.status END);
    RETURN NULL;
END
$$;
CREATE TRIGGER record_order_placed AFTER INSERT ON souqak.shopper_orders
    FOR EACH ROW EXECUTE FUNCTION souqak.record_order_history();
CREATE TRIGGER record_order_step AFTER UPDATE ON souqak.shopper_orders
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.record_order_history();
CREATE TRIGGER record_order_step AFTER UPDATE ON souqak.shopper_order_stores
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.record_order_history();

-- A paid part that is cancelled has not left the store yet, so its pieces go back on the shelf. Whoever
-- cancels, the store or the shopper, changes the status and nothing else.
CREATE FUNCTION souqak.restock_cancelled_part() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    FOR item IN
        SELECT * FROM souqak.shopper_order_lines l
        WHERE l.order_id = NEW.order_id AND l.merchant_id = NEW.merchant_id ORDER BY l.product_id
    LOOP
        UPDATE inventory.stock st SET on_hand = st.on_hand + item.quantity, revision = st.revision + 1
        WHERE st.product_id = item.product_id AND st.merchant_id = item.merchant_id;
    END LOOP;
    RETURN NULL;
END
$$;
CREATE TRIGGER restock_cancelled_part AFTER UPDATE ON souqak.shopper_order_stores
    FOR EACH ROW WHEN (NEW.status = 'cancelled' AND OLD.status <> 'cancelled')
    EXECUTE FUNCTION souqak.restock_cancelled_part();

---------------------------------------------------------------------------------------------------
-- Stock. The two public functions keep their gate, their answers and their grants. Their bodies move
-- unchanged into two inner functions, so that an order holds and releases stock with the same code.
-- Nobody can call the inner ones directly: whoever calls them has already checked the person.

CREATE FUNCTION inventory.hold_stock(
    account text, merchant text, product text, listing text, expected bigint, units integer, attempt uuid
)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actual bigint;
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF attempt IS NULL OR (expected >= 0 AND units BETWEEN 1 AND 99) IS NOT TRUE
       OR (product COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE
       OR (listing COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE THEN
        RETURN 'invalid';
    END IF;

    -- Basket writes take this row first. Serialize new requests per account
    -- and compare the winning persisted revision after taking the lock.
    SELECT b.revision INTO actual FROM souqak.shopper_baskets b
    WHERE b.account_id = account FOR NO KEY UPDATE;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt FOR SHARE;
    IF FOUND THEN
        IF (prior.merchant_id, prior.product_id, prior.slug, prior.basket_revision, prior.quantity)
           IS DISTINCT FROM (merchant, product, listing, expected, units) THEN
            RETURN 'conflict';
        END IF;
        RETURN CASE WHEN prior.released THEN 'released' ELSE 'reserved' END;
    END IF;

    IF actual IS DISTINCT FROM expected THEN
        RETURN 'stale';
    END IF;
    -- Checkout takes the same basket lock before accepting the order. Check
    -- after replay and revision validation so existing outcomes stay stable.
    IF EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.account_id = account AND o.merchant_id = merchant AND o.basket_revision = expected
    ) THEN
        RETURN 'conflict';
    END IF;

    PERFORM 1 FROM souqak.shopper_items i
    WHERE i.account_id = account AND i.slug = listing AND i.product_id = product
      AND i.merchant_id = merchant AND i.quantity = units FOR SHARE;
    IF NOT FOUND THEN
        RETURN 'stale';
    END IF;

    PERFORM 1 FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
    WHERE p.id = product AND p.merchant_id = merchant AND p.slug = listing
      AND p.published FOR SHARE OF p, s;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;

    IF EXISTS (
        SELECT FROM inventory.basket_stock_holds h
        WHERE h.account_id = account AND NOT h.released AND (h.slug = listing OR h.product_id = product)
    ) THEN
        RETURN 'conflict';
    END IF;

    -- Spend one revision now and keep another for this hold's release.
    UPDATE inventory.stock st
    SET held = st.held + units, hold_count = st.hold_count + 1, revision = st.revision + 1
    WHERE st.product_id = product AND st.merchant_id = merchant AND st.on_hand - st.held >= units
      AND 9223372036854775807 - st.revision - st.hold_count >= 2;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;

    INSERT INTO inventory.basket_stock_holds
        (account_id, request_key, product_id, merchant_id, slug, basket_revision, quantity)
    VALUES (account, attempt, product, merchant, listing, expected, units);
    RETURN 'reserved';
END
$$;

CREATE FUNCTION inventory.release_stock(account text, merchant text, attempt uuid)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF attempt IS NULL THEN
        RETURN 'invalid';
    END IF;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;
    IF prior.released THEN
        RETURN 'released';
    END IF;

    -- A hard-deleted product can have no stock row. Keep the retired hold,
    -- and never restore its count to a listing that inherited the slug.
    UPDATE inventory.stock st
    SET held = st.held - prior.quantity, hold_count = st.hold_count - 1, revision = st.revision + 1
    WHERE st.product_id = prior.product_id AND st.merchant_id = prior.merchant_id;
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt;
    RETURN 'released';
END
$$;

-- The held pieces are sold: they leave the shelf and the hold ends. Raises when there is no open
-- hold, because then the pieces may already belong to somebody else.
CREATE FUNCTION inventory.spend_stock(account text, merchant text, attempt uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    sold inventory.basket_stock_holds%ROWTYPE;
BEGIN
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant AND NOT h.released
    RETURNING * INTO sold;
    IF FOUND THEN
        UPDATE inventory.stock st
        SET on_hand = st.on_hand - sold.quantity, held = st.held - sold.quantity,
            hold_count = st.hold_count - 1, revision = st.revision + 1
        WHERE st.product_id = sold.product_id AND st.merchant_id = sold.merchant_id;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The held stock is gone';
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION souqak.reserve_basket_stock(
    account text, merchant text, product text, listing text, expected bigint, units integer, attempt uuid
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT inventory.lock_basket_stock_permission(account, merchant, 'shopper.stock.reserve') THEN
        RETURN 'denied';
    END IF;
    RETURN inventory.hold_stock(account, merchant, product, listing, expected, units, attempt);
END
$$;

CREATE OR REPLACE FUNCTION souqak.release_basket_stock(account text, merchant text, attempt uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT inventory.lock_basket_stock_permission(account, merchant, 'shopper.stock.release') THEN
        RETURN 'denied';
    END IF;
    RETURN inventory.release_stock(account, merchant, attempt);
END
$$;

-- True once somebody ordered the product. Nothing else stops its deletion, and that is enough: the lines
-- are written before the stock is held, in the same transaction. An attempt that ended unpaid does not
-- count, or one abandoned order would keep a draft for ever. Its line survives the product.
CREATE OR REPLACE FUNCTION souqak.product_is_ordered(product_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.shopper_order_lines l JOIN souqak.shopper_orders o ON o.id = l.order_id
                   WHERE l.product_id = $1 AND o.status IN ('awaiting_payment', 'paid'))
        OR EXISTS (SELECT FROM inventory.checkout_orders o
                   WHERE o.lines @> jsonb_build_array(jsonb_build_object('productId', $1)));
END
$$;

---------------------------------------------------------------------------------------------------
-- The answers that other pieces will improve. See the top of this file.

-- Copies of the chosen addresses out of the person's own address book, or why there are none: missing or
-- stale, with the field. Without a billing address the bill goes where the parcel goes. The address book
-- comes in a later migration, so its function is only looked up when this one runs.
CREATE FUNCTION souqak.order_addresses(choice jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    ship jsonb := choice->'address';
    bill jsonb := coalesce(choice->'billing', choice->'address');
    copies jsonb;
BEGIN
    copies := souqak.copy_delivery('shipping', (ship->>'id')::uuid, (ship->>'revision')::bigint,
        (bill->>'id')::uuid, (bill->>'revision')::bigint);
    IF copies->>'outcome' <> 'ok' THEN
        RETURN copies;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'shipTo', copies->'address' || jsonb_build_object('name',
            (copies->'address'->>'firstName') || ' ' || (copies->'address'->>'lastName')),
        'billTo', copies->'billing' || jsonb_build_object('name',
            (copies->'billing'->>'firstName') || ' ' || (copies->'billing'->>'lastName')));
END
$$;

-- No row: this store does not deliver this way now, and nothing can be bought with it.
CREATE FUNCTION souqak.delivery_quote(store text, service text, address jsonb)
RETURNS TABLE (price_minor bigint, expected_on date)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT d.price_minor, CASE WHEN d.business_days THEN (
            SELECT day::date FROM generate_series(1, d.days_max * 2 + 7) AS n,
                LATERAL (SELECT here.today + n AS day) AS later
            WHERE extract(isodow FROM day) NOT IN (5, 6)
            ORDER BY n OFFSET d.days_max - 1 LIMIT 1)
        ELSE here.today + d.days_max END
    FROM souqak.delivery_services d,
        (SELECT (now() AT TIME ZONE 'Asia/Riyadh')::date AS today,
                (now() AT TIME ZONE 'Asia/Riyadh')::time AS hour) AS here
    WHERE d.name = service AND (d.order_before IS NULL OR here.hour < d.order_before)
$$;

-- Whether a store takes orders from this person. The reports migration answers it from the store's own list.
CREATE FUNCTION souqak.may_order_from(account text, store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN true;
END
$$;

---------------------------------------------------------------------------------------------------
-- What the person sees. The lists call these for every row, so they are plpgsql: PostgreSQL plans an
-- SQL function again on every call.

CREATE FUNCTION souqak.order_time(moment timestamptz) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
END
$$;

-- One word for the whole order: the part that is furthest behind. An order whose time ran out reads
-- as expired even before the clean-up reached it.
CREATE FUNCTION souqak.order_status(o souqak.shopper_orders) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT CASE
            WHEN o.status = 'awaiting_payment' AND o.held_until <= now() THEN 'expired'
            WHEN o.status <> 'paid' THEN o.status
            ELSE coalesce((
                SELECT s.status FROM souqak.shopper_order_stores s
                WHERE s.order_id = o.id AND s.status <> 'cancelled'
                ORDER BY array_position(ARRAY['new', 'accepted', 'shipped', 'completed'], s.status) LIMIT 1),
                'cancelled') END);
END
$$;

CREATE FUNCTION souqak.order_steps(target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('status', h.action, 'at', souqak.order_time(h.at)) ORDER BY h.id), '[]')
        FROM souqak.shopper_order_history h WHERE h.order_id = target AND h.merchant_id = store);
END
$$;

CREATE FUNCTION souqak.order_lines_view(target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_agg(jsonb_build_object(
            'line', l.line, 'productId', l.product_id, 'slug', l.slug,
            'nameAr', l.name_ar, 'nameEn', l.name_en,
            'optionId', l.option_id, 'optionAr', l.option_ar, 'optionEn', l.option_en,
            'quantity', l.quantity, 'unitPriceMinor', l.unit_price_minor,
            'originalPriceMinor', l.original_price_minor,
            'amountMinor', l.unit_price_minor * l.quantity, 'discountMinor', l.discount_minor) ORDER BY l.line)
        FROM souqak.shopper_order_lines l WHERE l.order_id = target AND l.merchant_id = store);
END
$$;

-- The whole order, for the person who placed it. Never for a store.
CREATE FUNCTION souqak.order_view(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object(
            'id', o.id, 'number', '#' || upper(o.id), 'status', souqak.order_status(o),
            'placedAt', souqak.order_time(o.placed_at), 'paidAt', souqak.order_time(o.paid_at),
            'heldUntil', souqak.order_time(o.held_until), 'revision', o.revision::text,
            'delivery', o.delivery, 'shipTo', o.ship_to, 'billTo', o.bill_to, 'couponCode', o.coupon_code,
            'payment', jsonb_build_object('provider', p.provider, 'method', p.method, 'status', p.status),
            'currency', o.currency, 'itemsMinor', o.items_minor, 'savingsMinor', o.savings_minor,
            'discountMinor', o.discount_minor, 'shippingMinor', o.shipping_minor,
            'taxMinor', o.tax_minor, 'totalMinor', o.total_minor,
            'stores', (
                SELECT jsonb_agg(jsonb_build_object(
                    'merchantId', s.merchant_id, 'nameAr', s.store_name_ar, 'nameEn', s.store_name_en,
                    'status', s.status, 'expectedOn', s.expected_on,
                    'receivedAt', souqak.order_time(s.received_at), 'revision', s.revision::text,
                    'itemsMinor', s.items_minor, 'savingsMinor', s.savings_minor,
                    'discountMinor', s.discount_minor, 'shippingMinor', s.shipping_minor,
                    'taxMinor', s.tax_minor, 'totalMinor', s.total_minor,
                    'steps', souqak.order_steps(s.order_id, s.merchant_id),
                    'lines', souqak.order_lines_view(s.order_id, s.merchant_id)) ORDER BY s.merchant_id COLLATE "C")
                FROM souqak.shopper_order_stores s WHERE s.order_id = o.id))
        FROM souqak.shopper_orders o JOIN souqak.shopper_order_payments p ON p.order_id = o.id
        WHERE o.id = target);
END
$$;

-- One store's own part, for its members. It says nothing about another store, about the total of the
-- whole order or about the account. An unpaid part does not exist for the store.
-- 23 December 2026, a safe default until the owner decides: no phone, email or picture of the customer.
-- Every answer to a store is made here, so this is the one place to change it.
CREATE FUNCTION souqak.store_order_view(target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object(
            'id', o.id, 'number', '#' || upper(o.id), 'status', s.status,
            'placedAt', souqak.order_time(s.placed_at), 'expectedOn', s.expected_on,
            'receivedAt', souqak.order_time(s.received_at), 'revision', s.revision::text,
            'delivery', o.delivery, 'shipTo', o.ship_to - 'phone', 'couponCode', s.coupon_code,
            'paymentMethod', p.method, 'currency', s.currency, 'itemsMinor', s.items_minor,
            'savingsMinor', s.savings_minor, 'discountMinor', s.discount_minor,
            'shippingMinor', s.shipping_minor, 'taxMinor', s.tax_minor, 'totalMinor', s.total_minor,
            'steps', souqak.order_steps(s.order_id, s.merchant_id),
            'lines', souqak.order_lines_view(s.order_id, s.merchant_id))
        FROM souqak.shopper_order_stores s
        JOIN souqak.shopper_orders o ON o.id = s.order_id
        JOIN souqak.shopper_order_payments p ON p.order_id = s.order_id
        WHERE s.order_id = target AND s.merchant_id = store AND s.status <> 'unpaid');
END
$$;

---------------------------------------------------------------------------------------------------
-- What an order would cost now. The page shows it, and place_order works it out again under locks:
-- 'review' is a fingerprint of everything in it, so an order is saved only when the person saw
-- exactly these lines, prices and charges. It is null while something is missing or not for sale.
--
-- The caller puts the copied address into choice as 'shipTo'. Before one is chosen it is absent.
-- A coupon is really used here, for the order named new_id. The caller undoes that when no order
-- follows, so the discount on the page and the discount in the order come from the same code.
CREATE FUNCTION souqak.checkout_quote(person text, new_id text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    picked text[] := CASE WHEN jsonb_typeof(choice->'slugs') = 'array'
        THEN ARRAY(SELECT jsonb_array_elements_text(choice->'slugs')) END;
    lines jsonb;
    for_sale boolean;
    coupon jsonb;
    stores jsonb;
    quote jsonb;
BEGIN
    SELECT jsonb_agg(jsonb_build_object(
            'line', l.line, 'merchantId', l.merchant_id, 'productId', l.product_id, 'slug', l.slug,
            'nameAr', l.name_ar, 'nameEn', l.name_en, 'quantity', l.quantity,
            'unitPriceMinor', l.price, 'originalPriceMinor', l.original,
            'amountMinor', l.price * l.quantity, 'discountMinor', 0,
            'availability', l.availability) ORDER BY l.merchant_id COLLATE "C", l.line),
        bool_and(l.availability = 'sufficient')
    INTO lines, for_sale
    FROM (
        SELECT row_number() OVER (PARTITION BY i.merchant_id ORDER BY i.slug COLLATE "C") AS line,
            i.merchant_id, i.product_id, i.slug, i.quantity, p.name_ar, p.name_en,
            p.price_halalas AS price, greatest(p.original_halalas, p.price_halalas) AS original,
            -- Words only: the number in stock is the store's business.
            CASE WHEN p.id IS NULL THEN 'unavailable'
                 WHEN st.on_hand IS NULL THEN 'unknown'
                 WHEN st.on_hand - st.held = 0 THEN 'out-of-stock'
                 WHEN st.on_hand - st.held < i.quantity THEN 'insufficient'
                 ELSE 'sufficient' END AS availability
        FROM souqak.shopper_items i
        LEFT JOIN (souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id)
            ON p.id = i.product_id AND p.merchant_id = i.merchant_id AND p.slug = i.slug AND p.published
        LEFT JOIN inventory.stock st ON st.product_id = p.id AND st.merchant_id = p.merchant_id
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND (picked IS NULL OR i.slug = ANY(picked))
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
    LEFT JOIN LATERAL souqak.delivery_quote(t.merchant_id, choice->>'delivery', choice->'shipTo') d ON true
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

-- Every way to deliver these stores' parcels, with the price for all of them together. Not part of
-- the fingerprint: the same-day service ending at noon must not disturb an order sent another way.
CREATE FUNCTION souqak.checkout_deliveries(quote jsonb, choice jsonb) RETURNS jsonb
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
        LEFT JOIN LATERAL souqak.delivery_quote(s->>'merchantId', v.name, choice->'shipTo') d ON true
    ) q
$$;

---------------------------------------------------------------------------------------------------
-- Ending an unpaid order, in the same transaction as the reason. The caller has locked the order.
-- Stock rows are always taken in product order, so two buyers can never wait for each other.
CREATE FUNCTION souqak.finish_order(target text, result text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    ended souqak.shopper_orders%ROWTYPE;
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    UPDATE souqak.shopper_orders o
    SET status = result, paid_at = CASE WHEN result = 'paid' THEN clock_timestamp() END
    WHERE o.id = target RETURNING * INTO ended;
    UPDATE souqak.shopper_order_payments p
    SET status = CASE result WHEN 'paid' THEN 'succeeded' WHEN 'payment_failed' THEN 'failed' ELSE result END,
        ended_at = clock_timestamp()
    WHERE p.order_id = target;

    FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = target ORDER BY l.product_id LOOP
        IF result = 'paid' THEN
            PERFORM inventory.spend_stock(ended.account_id, item.merchant_id, item.hold_key);
        ELSIF inventory.release_stock(ended.account_id, item.merchant_id, item.hold_key) <> 'released' THEN
            RAISE EXCEPTION 'The held stock is gone';
        END IF;
    END LOOP;

    IF result <> 'paid' THEN
        IF ended.coupon_code IS NOT NULL THEN
            PERFORM souqak.release_coupon(target);
        END IF;
        RETURN;
    END IF;

    UPDATE souqak.shopper_order_stores s SET status = 'new' WHERE s.order_id = target;
    -- Only what was bought leaves the basket. Things added meanwhile and saved things stay.
    DELETE FROM souqak.shopper_items i USING souqak.shopper_order_lines l
    WHERE l.order_id = target AND i.account_id = ended.account_id AND i.slug = l.slug
      AND i.product_id = l.product_id AND i.quantity <= l.quantity AND NOT i.saved;
    UPDATE souqak.shopper_items i SET quantity = CASE WHEN i.quantity > l.quantity THEN i.quantity - l.quantity END
    FROM souqak.shopper_order_lines l
    WHERE l.order_id = target AND i.account_id = ended.account_id AND i.slug = l.slug
      AND i.product_id = l.product_id AND i.quantity IS NOT NULL;
    UPDATE souqak.shopper_baskets b SET revision = b.revision + 1 WHERE b.account_id = ended.account_id;
END
$$;

-- Ends orders whose time ran out and gives their stock back. It asks for no person: only the clock
-- decides, so anybody may trigger it. The server does so before each checkout, and a timer may.
CREATE FUNCTION souqak.expire_unpaid_orders(batch integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    overdue text[];
    target text;
BEGIN
    -- An order that somebody is paying at this moment is skipped, not waited for.
    SELECT coalesce(array_agg(late.id), '{}') INTO overdue FROM (
        SELECT o.id FROM souqak.shopper_orders o
        WHERE o.status = 'awaiting_payment' AND o.held_until <= now()
        ORDER BY o.held_until LIMIT least(greatest(batch, 0), 100) FOR UPDATE SKIP LOCKED) late;
    -- All stock rows first, in product order, because the orders themselves come in time order.
    PERFORM 1 FROM inventory.stock st
    WHERE st.product_id IN (SELECT l.product_id FROM souqak.shopper_order_lines l WHERE l.order_id = ANY(overdue))
    ORDER BY st.product_id FOR NO KEY UPDATE;
    FOREACH target IN ARRAY overdue LOOP
        PERFORM souqak.finish_order(target, 'expired');
    END LOOP;
    RETURN cardinality(overdue);
END
$$;

---------------------------------------------------------------------------------------------------
-- Checkout.

-- choice: slugs (absent: everything in the basket), delivery, coupon, address and billing (both {id, revision}
-- from the address book), method. Here an address may still be missing.
-- Changes nothing. The order number in it belongs to nobody.
CREATE FUNCTION souqak.review_checkout(choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    unpaid text;
    addresses jsonb;
    quote jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT o.id INTO unpaid FROM souqak.shopper_orders o
    WHERE o.account_id = person AND o.status = 'awaiting_payment' AND o.held_until > now();
    IF FOUND THEN
        RETURN jsonb_build_object('outcome', 'open', 'order', souqak.order_view(unpaid));
    END IF;
    IF choice->'address' IS NOT NULL THEN
        addresses := souqak.order_addresses(choice);
        IF addresses->>'outcome' <> 'ok' THEN
            RETURN addresses;
        END IF;
    END IF;
    choice := choice || jsonb_build_object('shipTo', addresses->'shipTo');
    PERFORM souqak.lock_coupon_tries();
    BEGIN
        quote := souqak.checkout_quote(person, 'ord-review', choice);
        -- Variables survive this, rows do not: the coupon is not used up by looking.
        RAISE EXCEPTION 'Only a review' USING ERRCODE = 'SQ001';
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        NULL;
    END;
    PERFORM souqak.note_coupon_try(choice->>'coupon', quote->'coupon'->>'outcome');
    IF quote IS NULL THEN
        RETURN jsonb_build_object('outcome', 'empty');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'review', quote || jsonb_build_object('deliveries', souqak.checkout_deliveries(quote, choice)));
END
$$;

-- attempt: the page's key for this order. seen: the fingerprint of the review the person confirmed.
CREATE FUNCTION souqak.place_order(attempt uuid, seen text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    digest text := encode(sha256(convert_to(jsonb_build_array(seen, choice)::text, 'UTF8')), 'hex');
    picked text[] := CASE WHEN jsonb_typeof(choice->'slugs') = 'array'
        THEN ARRAY(SELECT jsonb_array_elements_text(choice->'slugs')) END;
    addresses jsonb;
    basket bigint;
    prior souqak.shopper_orders%ROWTYPE;
    new_id text;
    quote jsonb;
    answer jsonb;
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF attempt IS NULL OR seen IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;

    -- Basket changes, orders and payments of one person all take this row first.
    SELECT b.revision INTO basket FROM souqak.shopper_baskets b
    WHERE b.account_id = person FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'empty');
    END IF;

    SELECT * INTO prior FROM souqak.shopper_orders o
    WHERE o.account_id = person AND o.request_key = attempt;
    IF FOUND THEN
        IF prior.request_digest <> digest THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(prior.id));
    END IF;

    SELECT * INTO prior FROM souqak.shopper_orders o
    WHERE o.account_id = person AND o.status = 'awaiting_payment' FOR UPDATE;
    IF FOUND AND prior.held_until > clock_timestamp() THEN
        RETURN jsonb_build_object('outcome', 'open', 'order', souqak.order_view(prior.id));
    END IF;

    -- Only now: a repeated request finds its order even after the address was changed or deleted.
    addresses := souqak.order_addresses(choice);
    IF addresses->>'outcome' <> 'ok' THEN
        RETURN addresses;
    END IF;
    choice := choice || jsonb_build_object('shipTo', addresses->'shipTo');

    -- From here on nobody can change a price, hide a product or take a piece. Products come before
    -- stock, as in the stock functions, and both in product order.
    PERFORM 1 FROM souqak.shopper_items i
    JOIN souqak.products p ON p.id = i.product_id JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE i.account_id = person AND i.quantity IS NOT NULL AND (picked IS NULL OR i.slug = ANY(picked))
    ORDER BY p.id FOR SHARE OF p, s;
    PERFORM 1 FROM inventory.stock st
    WHERE st.product_id IN (
        SELECT i.product_id FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND (picked IS NULL OR i.slug = ANY(picked))
        UNION SELECT l.product_id FROM souqak.shopper_order_lines l WHERE l.order_id = prior.id)
    ORDER BY st.product_id FOR NO KEY UPDATE;
    IF prior.id IS NOT NULL THEN
        PERFORM souqak.finish_order(prior.id, 'expired');
    END IF;

    LOOP
        new_id := souqak.new_order_id();
        EXIT WHEN NOT EXISTS (SELECT FROM souqak.shopper_orders o WHERE o.id = new_id);
    END LOOP;

    -- Everything in this block is saved together or not at all.
    BEGIN
        quote := souqak.checkout_quote(person, new_id, choice);
        IF quote IS NULL THEN
            RETURN jsonb_build_object('outcome', 'empty');
        END IF;
        IF (quote->>'review' = seen) IS NOT TRUE THEN
            answer := jsonb_build_object('outcome', 'changed',
                'review', quote || jsonb_build_object('deliveries', souqak.checkout_deliveries(quote, choice)));
            RAISE EXCEPTION 'Not what the person saw' USING ERRCODE = 'SQ001';
        END IF;
        IF EXISTS (SELECT FROM jsonb_array_elements(quote->'stores') s
                   WHERE NOT souqak.may_order_from(person, s->>'merchantId')) THEN
            answer := jsonb_build_object('outcome', 'cannot_order');
            RAISE EXCEPTION 'A store does not take orders from this person' USING ERRCODE = 'SQ001';
        END IF;

        INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
            held_until, delivery, address_id, ship_to, bill_to, coupon_code, items_minor, savings_minor,
            discount_minor, shipping_minor, tax_minor, total_minor)
        SELECT new_id, person, attempt, digest, basket,
            clock_timestamp() + make_interval(mins => setting.hold_minutes), q.delivery,
            (choice->'address'->>'id')::uuid, addresses->'shipTo', addresses->'billTo', quote->'coupon'->'coupons'->0->>'code', q."itemsMinor",
            q."savingsMinor", q."discountMinor", q."shippingMinor", q."taxMinor", q."totalMinor"
        FROM souqak.order_settings setting, jsonb_to_record(quote) AS q(delivery text, "itemsMinor" bigint,
            "savingsMinor" bigint, "discountMinor" bigint, "shippingMinor" bigint, "taxMinor" bigint,
            "totalMinor" bigint);

        INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en,
            coupon_id, coupon_code, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor,
            total_minor, expected_on, placed_at)
        SELECT new_id, s."merchantId", s."nameAr", s."nameEn", s."couponId", s."couponCode", s."itemsMinor",
            s."savingsMinor", s."discountMinor", s."shippingMinor", s."taxMinor", s."totalMinor",
            s."expectedOn", o.placed_at
        FROM souqak.shopper_orders o, jsonb_to_recordset(quote->'stores') AS s("merchantId" text,
            "nameAr" text, "nameEn" text, "couponId" text, "couponCode" text, "itemsMinor" bigint,
            "savingsMinor" bigint, "discountMinor" bigint, "shippingMinor" bigint, "taxMinor" bigint,
            "totalMinor" bigint, "expectedOn" date)
        WHERE o.id = new_id;

        INSERT INTO souqak.shopper_order_lines (order_id, line, merchant_id, product_id, slug, name_ar,
            name_en, quantity, unit_price_minor, original_price_minor, discount_minor)
        SELECT new_id, l.line, l."merchantId", l."productId", l.slug, l."nameAr", l."nameEn", l.quantity,
            l."unitPriceMinor", l."originalPriceMinor", l."discountMinor"
        FROM jsonb_to_recordset(quote->'lines') AS l(line integer, "merchantId" text, "productId" text,
            slug text, "nameAr" text, "nameEn" text, quantity integer, "unitPriceMinor" bigint,
            "originalPriceMinor" bigint, "discountMinor" bigint);

        INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor)
        VALUES (new_id, choice->>'method', (quote->>'totalMinor')::bigint);

        FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = new_id ORDER BY l.product_id LOOP
            IF inventory.hold_stock(person, item.merchant_id, item.product_id, item.slug, basket,
                item.quantity, item.hold_key) <> 'reserved' THEN
                -- The rows are locked and were checked, so only a hold of the older checkout is left.
                answer := jsonb_build_object('outcome', 'unavailable');
                RAISE EXCEPTION 'Stock cannot be held' USING ERRCODE = 'SQ001';
            END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN answer;
    END;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(new_id));
END
$$;

-- SIMULATED: the person says how the payment ended. A real payment company would say it to the
-- server, through a function that no shopper can call.
CREATE FUNCTION souqak.settle_simulated_payment(target text, result text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    wanted text := CASE result WHEN 'succeeded' THEN 'paid' WHEN 'failed' THEN 'payment_failed'
        WHEN 'abandoned' THEN 'abandoned' END;
    paying souqak.shopper_orders%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR NO KEY UPDATE;
    SELECT * INTO paying FROM souqak.shopper_orders o
    WHERE o.id = target AND o.account_id = person FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF paying.status = 'awaiting_payment' THEN
        -- After the time ran out the pieces may be promised to others, so a late yes is no sale.
        paying.status := CASE WHEN paying.held_until > clock_timestamp() THEN wanted ELSE 'expired' END;
        PERFORM souqak.finish_order(target, paying.status);
    END IF;
    IF wanted = 'paid' AND paying.status <> 'paid' THEN
        INSERT INTO souqak.late_payments (order_id, order_status, method, amount_minor, currency)
        SELECT p.order_id, paying.status, p.method, p.amount_minor, p.currency
        FROM souqak.shopper_order_payments p WHERE p.order_id = target
        ON CONFLICT (order_id) DO NOTHING;
    END IF;
    -- The same answer twice is the same answer. Another one later meets what really happened.
    RETURN jsonb_build_object('outcome', CASE WHEN paying.status = wanted THEN 'ok' ELSE 'conflict' END,
        'order', souqak.order_view(target));
END
$$;

---------------------------------------------------------------------------------------------------
-- Reading. A stranger's order and one that never existed give the same answer.

CREATE FUNCTION souqak.read_order(target text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.shopper_allowed('shopper.order.read') THEN coalesce((
            SELECT jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(o.id))
            FROM souqak.shopper_orders o WHERE o.id = target AND o.account_id = souqak.request_user()),
            '{"outcome": "missing"}')
        ELSE '{"outcome": "denied"}' END
$$;

-- What became of one attempt, when its answer was lost.
CREATE FUNCTION souqak.read_attempt(attempt uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.shopper_allowed('shopper.order.read') THEN coalesce((
            SELECT jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(o.id))
            FROM souqak.shopper_orders o WHERE o.request_key = attempt AND o.account_id = souqak.request_user()),
            '{"outcome": "missing"}')
        ELSE '{"outcome": "denied"}' END
$$;

-- wanted: a status, or null for all. Attempts that ended unpaid are not in the list. They open by
-- their number, for the result page.
CREATE FUNCTION souqak.list_orders(wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH own AS (
            SELECT o.id, o.placed_at, souqak.order_status(o) AS status FROM souqak.shopper_orders o
            WHERE o.account_id = souqak.request_user() AND o.status IN ('awaiting_payment', 'paid')
        ), found AS (
            SELECT * FROM own WHERE own.status <> 'expired' AND (wanted IS NULL OR own.status = wanted)
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM found),
            'orders', (
                SELECT coalesce(jsonb_agg(souqak.order_view(f.id) ORDER BY f.placed_at DESC, f.id), '[]')
                FROM (SELECT * FROM found ORDER BY placed_at DESC, id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) f))));
END
$$;

CREATE FUNCTION souqak.read_store_order(target text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.allowed(current_setting('souqak.merchant_id', true), 'vendor.order.read')
        THEN coalesce((
            SELECT jsonb_build_object('outcome', 'ok', 'order', seen.part)
            FROM (SELECT souqak.store_order_view(target, current_setting('souqak.merchant_id', true)) AS part) seen
            WHERE seen.part IS NOT NULL),
            '{"outcome": "missing"}')
        ELSE '{"outcome": "denied"}' END
$$;

CREATE FUNCTION souqak.list_store_orders(wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
        'page', page, 'size', size,
        'total', (SELECT count(*) FROM souqak.shopper_order_stores s
                  WHERE s.merchant_id = store AND s.status <> 'unpaid' AND (wanted IS NULL OR s.status = wanted)),
        'orders', (
            SELECT coalesce(jsonb_agg(souqak.store_order_view(f.order_id, store) ORDER BY f.placed_at DESC, f.order_id), '[]')
            FROM (SELECT s.order_id, s.placed_at FROM souqak.shopper_order_stores s
                  WHERE s.merchant_id = store AND s.status <> 'unpaid' AND (wanted IS NULL OR s.status = wanted)
                  ORDER BY s.placed_at DESC, s.order_id
                  LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) f)));
END
$$;

---------------------------------------------------------------------------------------------------
-- The day in Riyadh and eight characters from 32: digits, and letters without i, l, o and u.
CREATE FUNCTION souqak.new_order_id() RETURNS text
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT 'ord-' || to_char(now() AT TIME ZONE 'Asia/Riyadh', 'YYMMDD') || '-' || string_agg(
        substr('0123456789abcdefghjkmnpqrstvwxyz', (get_byte(random.bytes, n) & 31) + 1, 1), '')
    FROM (SELECT uuid_send(gen_random_uuid()) AS bytes) AS random, generate_series(8, 15) AS n
$$;

REVOKE ALL ON FUNCTION souqak.order_part_may_move(text,text), souqak.guard_order(), souqak.guard_order_part(),
    souqak.record_order_history(), souqak.restock_cancelled_part(), inventory.hold_stock(text,text,text,text,bigint,integer,uuid),
    inventory.release_stock(text,text,uuid), inventory.spend_stock(text,text,uuid),
    souqak.product_is_ordered(text), souqak.order_addresses(jsonb), souqak.delivery_quote(text,text,jsonb),
    souqak.order_time(timestamptz), souqak.order_status(souqak.shopper_orders),
    souqak.order_steps(text,text), souqak.order_lines_view(text,text), souqak.order_view(text),
    souqak.store_order_view(text,text), souqak.checkout_quote(text,text,jsonb),
    souqak.checkout_deliveries(jsonb,jsonb), souqak.finish_order(text,text), souqak.new_order_id(),
    souqak.expire_unpaid_orders(integer), souqak.review_checkout(jsonb), souqak.place_order(uuid,text,jsonb),
    souqak.settle_simulated_payment(text,text), souqak.read_order(text), souqak.read_attempt(uuid),
    souqak.list_orders(text,integer,integer), souqak.read_store_order(text),
    souqak.list_store_orders(text,integer,integer), souqak.may_order_from(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.expire_unpaid_orders(integer), souqak.review_checkout(jsonb),
    souqak.place_order(uuid,text,jsonb), souqak.settle_simulated_payment(text,text), souqak.read_order(text),
    souqak.read_attempt(uuid), souqak.list_orders(text,integer,integer) TO sq_app;
GRANT EXECUTE ON FUNCTION souqak.read_store_order(text), souqak.list_store_orders(text,integer,integer) TO sq_app;

COMMIT;
