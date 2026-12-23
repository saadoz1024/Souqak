-- Customers, sales figures, statistics and exports, all worked out from the order record.
-- Apply after the orders, quotes and manufacturing migrations, under the same migration owner.
--
-- Nothing here holds a figure that can be counted: every answer is read from the order record when
-- it is asked. A SALE is a part of a paid order that is not cancelled. Money that was paid back
-- belongs to the money piece and is not taken off here.
--
-- A day is a day in Riyadh. Money is whole halalas.
--
-- HOW ANOTHER PIECE JOINS:
--   souqak.returned_units(product, store, from_day, to_day)  pieces that came back, of the sales of
--       those Riyadh days. Answers 0. Piece 15 replaces the body.
--   souqak.may_order_from(account, store)  false while the store blocks this person. place_order has
--       to ask it, see handoffs/backend-reports.md.
--   souqak.units_sold(slugs)  "number sold" for everybody, for the readers of the shop.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.report.read', 'business'),
    ('vendor.customer.read', 'business'),
    ('vendor.customer.block', 'business'),
    ('vendor.customer.export', 'business'),
    ('vendor.order.export', 'business'),
    ('supplier.report.read', 'business'),
    ('supplier.order.export', 'business'),
    ('factory.report.read', 'business'),
    ('shopper.totals.read', 'shopper');

---------------------------------------------------------------------------------------------------
-- Settings. Starting values, not the owner's decisions yet.

CREATE TABLE souqak.report_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    -- A customer is active while their last order is this young.
    active_days integer NOT NULL DEFAULT 90 CHECK (active_days BETWEEN 1 AND 3650),
    export_rows integer NOT NULL DEFAULT 10000 CHECK (export_rows BETWEEN 1 AND 100000),
    -- How often one visitor's browser may be counted for one product or page in one day.
    visits_per_day integer NOT NULL DEFAULT 100000 CHECK (visits_per_day > 0)
);
INSERT INTO souqak.report_settings DEFAULT VALUES;

-- A customer of one store. The id means nothing anywhere else: two stores get two different ids
-- for the same person, and the account id never leaves the database.
CREATE TABLE souqak.store_customers (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    account_id text NOT NULL REFERENCES souqak.identities,
    id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    blocked_at timestamptz,
    block_reason text CHECK (length(block_reason) <= 500),
    revision bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (merchant_id, account_id),
    CHECK ((blocked_at IS NULL) = (block_reason IS NULL))
);

CREATE TABLE souqak.store_customer_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    customer_id uuid NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('block', 'unblock')),
    reason text,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Who took which list out, and how long it was. Never what was in it.
CREATE TABLE souqak.export_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    what text NOT NULL CHECK (what IN ('customers', 'orders', 'supplier-orders')),
    row_count integer NOT NULL CHECK (row_count >= 0),
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Openings, not people: no person, address or device is ever stored.
CREATE TABLE souqak.product_visits (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    day date NOT NULL,
    visits bigint NOT NULL CHECK (visits > 0),
    PRIMARY KEY (product_id, day)
);
CREATE INDEX product_visits_by_store ON souqak.product_visits (merchant_id, day);
CREATE TABLE souqak.store_visits (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    day date NOT NULL,
    visits bigint NOT NULL CHECK (visits > 0),
    PRIMARY KEY (merchant_id, day)
);

ALTER TABLE souqak.report_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_customer_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.export_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.product_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_visits ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions below are the only way in.
REVOKE ALL ON souqak.report_settings, souqak.store_customers, souqak.store_customer_history,
    souqak.export_log, souqak.product_visits, souqak.store_visits
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- A person becomes a customer the moment a part of theirs is paid.
CREATE FUNCTION souqak.keep_store_customer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.store_customers (merchant_id, account_id)
    SELECT NEW.merchant_id, o.account_id FROM souqak.shopper_orders o WHERE o.id = NEW.order_id
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;
CREATE TRIGGER keep_store_customer AFTER INSERT OR UPDATE OF status ON souqak.shopper_order_stores
    FOR EACH ROW WHEN (NEW.status <> 'unpaid') EXECUTE FUNCTION souqak.keep_store_customer();
INSERT INTO souqak.store_customers (merchant_id, account_id)
    SELECT DISTINCT s.merchant_id, o.account_id FROM souqak.shopper_order_stores s
    JOIN souqak.shopper_orders o ON o.id = s.order_id WHERE s.status <> 'unpaid'
    ON CONFLICT DO NOTHING;

---------------------------------------------------------------------------------------------------
-- Small helpers. Only the functions below call them.

CREATE FUNCTION souqak.returned_units(product text, store text, from_day date, to_day date)
RETURNS integer
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN 0;
END
$$;

CREATE FUNCTION souqak.may_order_from(account text, store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN NOT EXISTS (SELECT FROM souqak.store_customers c
        WHERE c.merchant_id = store AND c.account_id = account AND c.blocked_at IS NOT NULL);
END
$$;

-- The store this request acts for, when the person holds this right there and the store is of the
-- kind the right is for. A closed store may still read its own past.
CREATE FUNCTION souqak.report_store(needed text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF souqak.allowed(store, needed) AND EXISTS (SELECT FROM souqak.stores s
        WHERE s.id = store AND s.kind = split_part(needed, '.', 1)) THEN
        RETURN store;
    END IF;
    RETURN NULL;
END
$$;

CREATE FUNCTION souqak.riyadh_today() RETURNS date
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (statement_timestamp() AT TIME ZONE 'Asia/Riyadh')::date;
END
$$;

-- The first moment of a day in Riyadh.
CREATE FUNCTION souqak.riyadh_start(day date) RETURNS timestamptz
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN day::timestamp AT TIME ZONE 'Asia/Riyadh';
END
$$;

-- {"days": 7|30|90} or {"from": "2026-12-01", "to": "2026-12-31"}. NULL when it is neither.
CREATE FUNCTION souqak.report_period(wanted jsonb, OUT first_day date, OUT last_day date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF wanted->>'days' IN ('7', '30', '90') AND NOT wanted ? 'from' AND NOT wanted ? 'to' THEN
        last_day := souqak.riyadh_today();
        first_day := last_day - (wanted->>'days')::integer + 1;
    ELSIF NOT wanted ? 'days' AND wanted->>'from' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          AND wanted->>'to' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        first_day := (wanted->>'from')::date;
        last_day := (wanted->>'to')::date;
        IF first_day > last_day OR last_day > souqak.riyadh_today() OR last_day - first_day > 365 THEN
            first_day := NULL;
            last_day := NULL;
        END IF;
    END IF;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
    first_day := NULL;
    last_day := NULL;
END
$$;

CREATE FUNCTION souqak.change_of(now_value bigint, before_value bigint) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    -- Without a period before there is nothing to compare with: null, never 0 or 100.
    SELECT CASE WHEN before_value > 0
        THEN round((now_value - before_value) * 100.0 / before_value, 1) END
$$;

---------------------------------------------------------------------------------------------------
-- 1. Figures of a store.

CREATE FUNCTION souqak.sales_between(store text, first_day date, last_day date,
    OUT sales bigint, OUT orders bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(sum(s.total_minor), 0)::bigint, count(*)
    FROM souqak.shopper_order_stores s
    WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled')
      AND s.placed_at >= souqak.riyadh_start(first_day)
      AND s.placed_at < souqak.riyadh_start(last_day + 1)
$$;

CREATE FUNCTION souqak.report_store_figures(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.report.read');
    first_day date;
    last_day date;
    days integer;
    now_sales bigint;
    now_orders bigint;
    old_sales bigint;
    old_orders bigint;
    now_average bigint;
    old_average bigint;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.first_day, p.last_day INTO first_day, last_day FROM souqak.report_period(wanted) p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;
    days := last_day - first_day + 1;
    SELECT b.sales, b.orders INTO now_sales, now_orders
    FROM souqak.sales_between(store, first_day, last_day) b;
    SELECT b.sales, b.orders INTO old_sales, old_orders
    FROM souqak.sales_between(store, first_day - days, first_day - 1) b;
    now_average := CASE WHEN now_orders > 0 THEN round(now_sales::numeric / now_orders) END;
    old_average := CASE WHEN old_orders > 0 THEN round(old_sales::numeric / old_orders) END;

    RETURN jsonb_build_object('outcome', 'ok', 'figures', jsonb_build_object(
        'from', first_day, 'to', last_day, 'currency', 'SAR',
        'sales', jsonb_build_object('minor', now_sales, 'previousMinor', old_sales,
            'changePercent', souqak.change_of(now_sales, old_sales)),
        'orders', jsonb_build_object('count', now_orders, 'previousCount', old_orders,
            'changePercent', souqak.change_of(now_orders, old_orders)),
        'averageOrder', jsonb_build_object('minor', now_average, 'previousMinor', old_average,
            'changePercent', souqak.change_of(now_average, old_average)),
        'ordersToday', (SELECT b.orders FROM souqak.sales_between(store,
            souqak.riyadh_today(), souqak.riyadh_today()) b),
        'days', (SELECT jsonb_agg(jsonb_build_object('day', d.day,
                    'salesMinor', coalesce(sold.sales, 0), 'orders', coalesce(sold.orders, 0)) ORDER BY d.day)
            FROM (SELECT first_day + n AS day FROM generate_series(0, days - 1) n) d
            LEFT JOIN (SELECT (s.placed_at AT TIME ZONE 'Asia/Riyadh')::date AS day,
                    sum(s.total_minor) AS sales, count(*) AS orders
                FROM souqak.shopper_order_stores s
                WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled')
                  AND s.placed_at >= souqak.riyadh_start(first_day)
                  AND s.placed_at < souqak.riyadh_start(last_day + 1)
                GROUP BY 1) sold USING (day)),
        -- Of the orders of this period, cancelled ones included.
        'states', (SELECT jsonb_object_agg(k.status, coalesce(c.n, 0))
            FROM unnest(ARRAY['new', 'accepted', 'shipped', 'completed', 'cancelled']) k(status)
            LEFT JOIN (SELECT s.status, count(*) AS n FROM souqak.shopper_order_stores s
                WHERE s.merchant_id = store AND s.status <> 'unpaid'
                  AND s.placed_at >= souqak.riyadh_start(first_day)
                  AND s.placed_at < souqak.riyadh_start(last_day + 1)
                GROUP BY s.status) c USING (status)),
        -- Of all time, for the tabs of the order list.
        'allStates', (SELECT jsonb_object_agg(k.status, coalesce(c.n, 0))
            FROM unnest(ARRAY['new', 'accepted', 'shipped', 'completed', 'cancelled']) k(status)
            LEFT JOIN (SELECT s.status, count(*) AS n FROM souqak.shopper_order_stores s
                WHERE s.merchant_id = store AND s.status <> 'unpaid' GROUP BY s.status) c USING (status)),
        -- Openings of the store page, not people.
        'storeVisits', (SELECT coalesce(sum(v.visits), 0) FROM souqak.store_visits v
            WHERE v.merchant_id = store AND v.day BETWEEN first_day AND last_day)));
END
$$;

---------------------------------------------------------------------------------------------------
-- 2. Best sellers, ranked by the pieces sold.

CREATE FUNCTION souqak.report_best_sellers(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.report.read');
    first_day date;
    last_day date;
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
    answer jsonb;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.first_day, p.last_day INTO first_day, last_day
    FROM souqak.report_period(wanted - 'page' - 'size') p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;

    WITH sold AS (
        SELECT l.product_id, sum(l.quantity)::bigint AS pieces,
            sum(l.unit_price_minor * l.quantity - l.discount_minor)::bigint AS total,
            max(s.placed_at) AS latest
        FROM souqak.shopper_order_stores s
        JOIN souqak.shopper_order_lines l USING (order_id, merchant_id)
        WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled')
          AND s.placed_at >= souqak.riyadh_start(first_day)
          AND s.placed_at < souqak.riyadh_start(last_day + 1)
        GROUP BY l.product_id
    ), kept AS MATERIALIZED (
        SELECT c.product_id, c.total, c.latest,
            greatest(c.pieces - souqak.returned_units(c.product_id, store, first_day, last_day), 0) AS pieces
        FROM sold c
    ), shown AS (
        SELECT k.* FROM kept k WHERE k.pieces > 0
        ORDER BY k.pieces DESC, k.total DESC, k.product_id
        LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'bestSellers', jsonb_build_object(
        'from', first_day, 'to', last_day, 'currency', 'SAR', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM kept k WHERE k.pieces > 0),
        'products', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'productId', t.product_id, 'nameAr', coalesce(p.name_ar, n.name_ar),
                'nameEn', coalesce(p.name_en, n.name_en), 'sold', t.pieces, 'totalMinor', t.total)
                ORDER BY t.pieces DESC, t.total DESC, t.product_id), '[]')
            FROM shown t
            LEFT JOIN souqak.products p ON p.id = t.product_id AND p.merchant_id = store
            -- The name on the latest line, for a product that is gone.
            CROSS JOIN LATERAL (SELECT l.name_ar, l.name_en FROM souqak.shopper_order_lines l
                JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
                WHERE l.product_id = t.product_id AND s.placed_at = t.latest AND s.merchant_id = store
                LIMIT 1) n)))
    INTO answer;
    RETURN answer;
END
$$;

-- One product: sizes and colours, and the same for the usual periods.
CREATE FUNCTION souqak.report_product(product text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.report.read');
    first_day date;
    last_day date;
    names record;
    sums record;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.first_day, p.last_day INTO first_day, last_day FROM souqak.report_period(wanted) p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;
    -- A product of another store is missing, also when it was never sold.
    SELECT coalesce(p.name_ar, l.name_ar) AS name_ar, coalesce(p.name_en, l.name_en) AS name_en
    INTO names
    FROM (SELECT) one
    LEFT JOIN souqak.products p ON p.id = product AND p.merchant_id = store
    LEFT JOIN LATERAL (SELECT x.name_ar, x.name_en FROM souqak.shopper_order_lines x
        JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
        WHERE x.product_id = product AND x.merchant_id = store AND s.status <> 'unpaid'
        ORDER BY s.placed_at DESC LIMIT 1) l ON true
    WHERE p.id IS NOT NULL OR l.name_ar IS NOT NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;

    SELECT coalesce(sum(l.quantity), 0)::bigint AS pieces,
        coalesce(sum(l.unit_price_minor * l.quantity - l.discount_minor), 0)::bigint AS total,
        count(DISTINCT s.order_id) AS orders INTO sums
    FROM souqak.shopper_order_lines l
    JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
    WHERE l.product_id = product AND s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled')
      AND s.placed_at >= souqak.riyadh_start(first_day) AND s.placed_at < souqak.riyadh_start(last_day + 1);

    RETURN jsonb_build_object('outcome', 'ok', 'product', jsonb_build_object(
        'productId', product, 'nameAr', names.name_ar, 'nameEn', names.name_en,
        'from', first_day, 'to', last_day, 'currency', 'SAR', 'orders', sums.orders,
        'sold', greatest(sums.pieces - souqak.returned_units(product, store, first_day, last_day), 0),
        'totalMinor', sums.total,
        'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('optionId', o.option_id,
                    'optionAr', o.option_ar, 'optionEn', o.option_en, 'sold', o.pieces, 'totalMinor', o.total)
                    ORDER BY o.pieces DESC, o.option_en), '[]')
            FROM (SELECT l.option_id, max(l.option_ar) AS option_ar, max(l.option_en) AS option_en,
                    sum(l.quantity) AS pieces, sum(l.unit_price_minor * l.quantity - l.discount_minor) AS total
                FROM souqak.shopper_order_lines l
                JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
                WHERE l.product_id = product AND s.merchant_id = store
                  AND s.status NOT IN ('unpaid', 'cancelled')
                  AND s.placed_at >= souqak.riyadh_start(first_day)
                  AND s.placed_at < souqak.riyadh_start(last_day + 1)
                  AND l.option_id IS NOT NULL
                GROUP BY l.option_id) o),
        'periods', (SELECT jsonb_object_agg(d.days::text, jsonb_build_object('orders', c.orders, 'sold', c.pieces,
                    'totalMinor', c.total))
            FROM unnest(ARRAY[7, 30, 90]) d(days)
            CROSS JOIN LATERAL (SELECT count(DISTINCT s.order_id) AS orders,
                    coalesce(sum(l.quantity), 0) AS pieces,
                    coalesce(sum(l.unit_price_minor * l.quantity - l.discount_minor), 0) AS total
                FROM souqak.shopper_order_lines l
                JOIN souqak.shopper_order_stores s USING (order_id, merchant_id)
                WHERE l.product_id = product AND s.merchant_id = store
                  AND s.status NOT IN ('unpaid', 'cancelled')
                  AND s.placed_at >= souqak.riyadh_start(souqak.riyadh_today() - d.days + 1)) c),
        -- Openings of the product page, not people.
        'visits', (SELECT coalesce(sum(v.visits), 0) FROM souqak.product_visits v
            WHERE v.product_id = product AND v.merchant_id = store AND v.day BETWEEN first_day AND last_day)));
END
$$;

---------------------------------------------------------------------------------------------------
-- 5. The customers of a store, from its own orders only. The name and the city are those of the
-- newest order, as the order already shows them to the store. No phone, email or picture.

CREATE FUNCTION souqak.customer_rows(store text) RETURNS TABLE (
    customer_id uuid, name text, city text, since timestamptz, last_order timestamptz,
    orders bigint, spent bigint, state text, blocked boolean, revision bigint)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    fresh timestamptz := souqak.riyadh_start(souqak.riyadh_today()
        - (SELECT r.active_days FROM souqak.report_settings r));
BEGIN
    RETURN QUERY
    SELECT c.id, h.name, h.city, h.since, h.last_order, h.orders, h.spent,
        CASE WHEN h.last_order >= fresh THEN 'active' ELSE 'inactive' END, c.blocked_at IS NOT NULL,
        c.revision
    FROM (
        SELECT o.account_id,
            (array_agg(o.ship_to->>'name' ORDER BY s.placed_at DESC, s.order_id))[1] AS name,
            (array_agg(o.ship_to->>'city' ORDER BY s.placed_at DESC, s.order_id))[1] AS city,
            -- Cancelled orders do not count, unless the person has no other.
            coalesce(min(s.placed_at) FILTER (WHERE s.status <> 'cancelled'), min(s.placed_at)) AS since,
            coalesce(max(s.placed_at) FILTER (WHERE s.status <> 'cancelled'), max(s.placed_at)) AS last_order,
            count(*) FILTER (WHERE s.status <> 'cancelled') AS orders,
            coalesce(sum(s.total_minor) FILTER (WHERE s.status <> 'cancelled'), 0)::bigint AS spent
        FROM souqak.shopper_order_stores s
        JOIN souqak.shopper_orders o ON o.id = s.order_id
        WHERE s.merchant_id = store AND s.status <> 'unpaid'
        GROUP BY o.account_id) h
    JOIN souqak.store_customers c ON c.merchant_id = store AND c.account_id = h.account_id
    -- Somebody whose every order was cancelled is no customer, unless the store blocked them.
    WHERE h.orders > 0 OR c.blocked_at IS NOT NULL;
END
$$;

CREATE FUNCTION souqak.customer_matches(name text, city text, state text, blocked boolean, wanted jsonb)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (wanted->>'search' IS NULL OR strpos(lower(name), lower(wanted->>'search')) > 0)
       AND (wanted->>'city' IS NULL OR city = wanted->>'city')
       AND (wanted->>'state' IS NULL
            OR CASE WHEN wanted->>'state' = 'blocked' THEN blocked ELSE state = wanted->>'state' END);
END
$$;

CREATE FUNCTION souqak.report_customers(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.customer.read');
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
    month_start timestamptz := souqak.riyadh_start(date_trunc('month', souqak.riyadh_today())::date);
    answer jsonb;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH all_rows AS MATERIALIZED (SELECT * FROM souqak.customer_rows(store)),
    found AS (
        SELECT * FROM all_rows r WHERE souqak.customer_matches(r.name, r.city, r.state, r.blocked, wanted)
    ), shown AS (
        SELECT * FROM found f ORDER BY f.last_order DESC, f.customer_id LIMIT size OFFSET (page - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok', 'customers', jsonb_build_object(
        'page', page, 'size', size, 'currency', 'SAR', 'total', (SELECT count(*) FROM found),
        -- The tabs: with the search and the city, whatever the tab.
        'counts', (SELECT jsonb_build_object(
                'all', count(*), 'active', count(*) FILTER (WHERE r.state = 'active'),
                'inactive', count(*) FILTER (WHERE r.state = 'inactive'),
                'blocked', count(*) FILTER (WHERE r.blocked))
            FROM all_rows r
            WHERE souqak.customer_matches(r.name, r.city, r.state, r.blocked, wanted - 'state')),
        -- The four figures of the page, of the whole store.
        'figures', (SELECT jsonb_build_object(
                'all', count(*), 'active', count(*) FILTER (WHERE r.state = 'active'),
                'newThisMonth', count(*) FILTER (WHERE r.since >= month_start),
                'ordersPerCustomer', round(avg(r.orders), 2))
            FROM all_rows r),
        'cities', (SELECT coalesce(jsonb_agg(DISTINCT r.city ORDER BY r.city)
                FILTER (WHERE r.city IS NOT NULL), '[]') FROM all_rows r),
        'items', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', s.customer_id, 'name', s.name, 'city', s.city, 'since', souqak.order_time(s.since),
                    'lastOrderAt', souqak.order_time(s.last_order), 'orders', s.orders,
                    'spentMinor', s.spent, 'state', s.state, 'blocked', s.blocked)
                    ORDER BY s.last_order DESC, s.customer_id), '[]')
            FROM shown s)))
    INTO answer;
    RETURN answer;
END
$$;

-- One customer, with their orders in THIS store.
CREATE FUNCTION souqak.customer_view(store text, customer uuid, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text;
    reason text;
    row record;
BEGIN
    SELECT c.account_id, c.block_reason INTO person, reason
    FROM souqak.store_customers c WHERE c.merchant_id = store AND c.id = customer;
    IF person IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT * INTO row FROM souqak.customer_rows(store) r WHERE r.customer_id = customer;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'id', customer, 'name', row.name, 'city', row.city, 'since', souqak.order_time(row.since),
        'lastOrderAt', souqak.order_time(row.last_order), 'orders', row.orders, 'spentMinor', row.spent,
        'currency', 'SAR', 'state', row.state, 'blocked', row.blocked, 'blockReason', reason,
        'revision', row.revision::text,
        -- Never sent, so the page can say so instead of showing an empty field.
        'phone', 'hidden', 'email', 'hidden', 'picture', 'hidden',
        'orderTotal', (SELECT count(*) FROM souqak.shopper_order_stores s
            JOIN souqak.shopper_orders o ON o.id = s.order_id
            WHERE s.merchant_id = store AND o.account_id = person AND s.status <> 'unpaid'),
        'page', page, 'size', size,
        'orderList', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', f.order_id, 'number', '#' || upper(f.order_id), 'status', f.status,
                    'placedAt', souqak.order_time(f.placed_at), 'totalMinor', f.total_minor)
                    ORDER BY f.placed_at DESC, f.order_id), '[]')
            FROM (SELECT s.order_id, s.status, s.placed_at, s.total_minor
                FROM souqak.shopper_order_stores s
                JOIN souqak.shopper_orders o ON o.id = s.order_id
                WHERE s.merchant_id = store AND o.account_id = person AND s.status <> 'unpaid'
                ORDER BY s.placed_at DESC, s.order_id LIMIT size OFFSET (page - 1) * size) f));
END
$$;

CREATE FUNCTION souqak.report_customer(customer uuid, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.customer.read');
    seen jsonb;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    seen := souqak.customer_view(store, customer, greatest(page, 1), least(greatest(size, 1), 50));
    IF seen IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'customer', seen);
END
$$;

---------------------------------------------------------------------------------------------------
-- 6. Block and unblock. A blocked person cannot place a new order here; the orders that exist go on.

CREATE FUNCTION souqak.set_customer_block(customer uuid, blocked boolean, reason text, expected bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.customer.block');
    found_row souqak.store_customers%ROWTYPE;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF blocked AND (reason IS NULL OR btrim(reason) = '' OR length(reason) > 500) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'reason', 'error', 'required');
    END IF;
    SELECT * INTO found_row FROM souqak.store_customers c
    WHERE c.merchant_id = store AND c.id = customer FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    -- The same click again finds what it wanted and changes nothing.
    IF NOT (blocked = (found_row.blocked_at IS NOT NULL)
            AND (NOT blocked OR found_row.block_reason = btrim(reason))) THEN
        IF found_row.revision <> expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', found_row.revision::text);
        END IF;
        UPDATE souqak.store_customers c SET
            blocked_at = CASE WHEN blocked THEN clock_timestamp() END,
            block_reason = CASE WHEN blocked THEN btrim(reason) END,
            revision = c.revision + 1
        WHERE c.merchant_id = store AND c.id = customer;
        INSERT INTO souqak.store_customer_history (merchant_id, customer_id, actor, action, reason)
        VALUES (store, customer, souqak.request_user(), CASE WHEN blocked THEN 'block' ELSE 'unblock' END,
            CASE WHEN blocked THEN btrim(reason) END);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'customer', jsonb_build_object('id', customer,
        'blocked', blocked, 'revision', (SELECT c.revision::text FROM souqak.store_customers c
            WHERE c.merchant_id = store AND c.id = customer)));
END
$$;

REVOKE ALL ON FUNCTION souqak.keep_store_customer(), souqak.returned_units(text,text,date,date),
    souqak.may_order_from(text,text), souqak.report_store(text), souqak.riyadh_today(),
    souqak.riyadh_start(date), souqak.report_period(jsonb), souqak.change_of(bigint,bigint),
    souqak.sales_between(text,date,date), souqak.customer_rows(text),
    souqak.customer_matches(text,text,text,boolean,jsonb), souqak.customer_view(text,uuid,integer,integer),
    souqak.report_store_figures(jsonb), souqak.report_best_sellers(jsonb), souqak.report_product(text,jsonb),
    souqak.report_customers(jsonb), souqak.report_customer(uuid,integer,integer),
    souqak.set_customer_block(uuid,boolean,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.report_store_figures(jsonb), souqak.report_best_sellers(jsonb),
    souqak.report_product(text,jsonb), souqak.report_customers(jsonb),
    souqak.report_customer(uuid,integer,integer), souqak.set_customer_block(uuid,boolean,text,bigint)
    TO sq_member;

COMMIT;
