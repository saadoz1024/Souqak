-- Investors: a store's consent, the figures an investor may see, enquiries and reports.
-- Apply after the money, reports, messages, notifications and people-lists migrations, under the same owner.
--
-- Information and introductions only. No money, no advice, no promise of profit.
--
-- A figure is shown only while the store agrees to its group AND the investor's plan opens it. Both are
-- looked at again at every answer. A store that never agreed, one that withdrew and one that does not
-- exist get the same answer. Every figure is counted by the reports migration, never counted anew here.
--
-- An investor never sees a single day, nor anything of the week that is still running: a total that
-- moves with each order tells what that order was worth. Every period is made of whole Riyadh weeks, Sunday
-- to Saturday, that are over, so subtracting two periods leaves whole weeks. And every figure needs
-- investor_settings.least_orders in its period.
--
-- HOW ANOTHER PIECE JOINS:
--   souqak.investor_plan_opens         which groups each plan of the money migration opens. All, today.
--   souqak.investor_return_percent(store, first, last)  answers NULL, "not counted". Piece 15 replaces it.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.investment.read', 'business'),
    ('vendor.investment.answer', 'business'),
    ('vendor.investment.consent', 'business'),
    ('investor.store.read', 'business'),
    ('investor.compare', 'business'),
    ('investor.enquiry.write', 'business'),
    ('investor.report.export', 'business');

---------------------------------------------------------------------------------------------------
-- Settings, consent, plans.

CREATE TABLE souqak.investor_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    -- A market average needs at least this many stores. Never fewer than 3, whatever is set.
    average_stores integer NOT NULL DEFAULT 5 CHECK (average_stores BETWEEN 3 AND 1000),
    -- A period, a week, a month or a product with fewer orders shows no figure.
    least_orders integer NOT NULL DEFAULT 10 CHECK (least_orders BETWEEN 5 AND 1000)
);
INSERT INTO souqak.investor_settings DEFAULT VALUES;

-- No row, or all four false: the store has not agreed. That is the start.
CREATE TABLE souqak.investor_consent (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    sales boolean NOT NULL,
    growth boolean NOT NULL,
    orders boolean NOT NULL,
    products boolean NOT NULL,
    revision bigint NOT NULL,
    -- When the store came into the list this time. Null while it is not in it.
    agreed_at timestamptz
);
CREATE TABLE souqak.investor_consent_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    sales boolean NOT NULL,
    growth boolean NOT NULL,
    orders boolean NOT NULL,
    products boolean NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Which groups of figures a plan opens. No plan has a price yet, so the start plan opens all.
CREATE TABLE souqak.investor_plan_opens (
    plan text NOT NULL,
    figure_group text NOT NULL CHECK (figure_group IN ('sales', 'growth', 'orders', 'products')),
    PRIMARY KEY (plan, figure_group)
);
-- 'start' is an investor without a subscription. A plan added later opens nothing until it has its rows.
INSERT INTO souqak.investor_plan_opens (plan, figure_group)
    SELECT p.id, g.name
    FROM (SELECT 'start' AS id UNION ALL SELECT m.id FROM money.plans m WHERE m.store_kind = 'investor') p
    CROSS JOIN unnest(ARRAY['sales', 'growth', 'orders', 'products']) g(name);

-- The id of the one conversation between an investor and a store, made when the investor first looks.
CREATE TABLE souqak.investor_chats (
    ref uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    investor_id text NOT NULL REFERENCES souqak.stores,
    UNIQUE (investor_id, merchant_id)
);

CREATE TABLE souqak.investor_enquiries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    investor_id text NOT NULL REFERENCES souqak.stores,
    merchant_id text NOT NULL REFERENCES souqak.stores,
    created_by text NOT NULL REFERENCES souqak.identities,
    request_key uuid NOT NULL,
    interest text NOT NULL CHECK (interest IN ('partnership', 'growth', 'operating', 'other')),
    -- The investor's own words. Souqak reads no money out of them.
    amount text NOT NULL CHECK (length(amount) <= 100),
    goal text NOT NULL CHECK (length(goal) <= 300),
    message text NOT NULL CHECK (length(message) <= 2000),
    state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'read', 'answered', 'declined', 'withdrawn')),
    revision bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (investor_id, request_key)
);
CREATE INDEX investor_enquiries_of_store ON souqak.investor_enquiries (merchant_id, created_at DESC);
CREATE INDEX investor_enquiries_of_investor ON souqak.investor_enquiries (investor_id, created_at DESC);

CREATE TABLE souqak.investor_enquiry_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    enquiry_id uuid NOT NULL REFERENCES souqak.investor_enquiries,
    actor text NOT NULL,
    state text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Who took a report out, and of how many stores. Never what was in it.
CREATE TABLE souqak.investor_export_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    investor_id text NOT NULL,
    actor text NOT NULL,
    stores integer NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE souqak.investor_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_consent_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_plan_opens ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_enquiry_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.investor_export_log ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions below are the only way in.
REVOKE ALL ON souqak.investor_settings, souqak.investor_consent, souqak.investor_consent_history,
    souqak.investor_plan_opens, souqak.investor_chats, souqak.investor_enquiries,
    souqak.investor_enquiry_history, souqak.investor_export_log
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

---------------------------------------------------------------------------------------------------
-- Who may see what.

-- The plan the investor has today, as the money migration would renew it. 'start' without one.
CREATE FUNCTION souqak.investor_plan_of(business text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    today date := souqak.riyadh_today();
BEGIN
    RETURN coalesce((SELECT CASE WHEN s.period_end <= today THEN coalesce(s.next_plan_id, s.plan_id)
                ELSE s.plan_id END
        FROM money.subscriptions s
        WHERE s.merchant_id = business AND NOT s.ended AND NOT (s.stops AND s.period_end <= today)), 'start');
END
$$;

CREATE FUNCTION souqak.investor_return_percent(store text, first_day date, last_day date) RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN NULL;
END
$$;

-- The investor business of this request, open and with this right. Or null.
CREATE FUNCTION souqak.investor_business(needed text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.report_store(needed);
BEGIN
    RETURN (SELECT s.id FROM souqak.stores s WHERE s.id = business AND s.active);
END
$$;

-- In the investors' list: an open vendor store that agreed to at least one group.
CREATE FUNCTION souqak.investor_listed(store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.stores s JOIN souqak.investor_consent c ON c.merchant_id = s.id
        WHERE s.id = store AND s.active AND s.kind = 'vendor'
          AND (c.sales OR c.growth OR c.orders OR c.products));
END
$$;

-- The watchlist of the people-lists migration asks this.
CREATE OR REPLACE FUNCTION souqak.investor_may_see(store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN souqak.investor_listed(store);
END
$$;

-- Per group: 'open', 'closed' by the store, or 'locked' by the investor's plan.
CREATE FUNCTION souqak.investor_access(store text, investor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT jsonb_object_agg(g.name, CASE
            WHEN NOT coalesce(g.agreed, false) THEN 'closed'
            WHEN EXISTS (SELECT FROM souqak.investor_plan_opens p
                WHERE p.plan = souqak.investor_plan_of(investor) AND p.figure_group = g.name) THEN 'open'
            ELSE 'locked' END)
        FROM (SELECT 1) one
        LEFT JOIN souqak.investor_consent c ON c.merchant_id = store
        CROSS JOIN LATERAL (VALUES ('sales', c.sales), ('growth', c.growth), ('orders', c.orders),
            ('products', c.products)) g(name, agreed));
END
$$;

-- One measure: {"value": n}, or {"value": null, "reason": why}. A group that is not open wins over
-- everything else, so that "no data" tells nothing about a closed store.
CREATE FUNCTION souqak.investor_measure(access jsonb, needed text[], value numeric,
    missing text DEFAULT 'no_data') RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    state text;
BEGIN
    SELECT access->>n INTO state FROM unnest(needed) n WHERE access->>n <> 'open'
    ORDER BY access->>n LIMIT 1;
    IF state IS NOT NULL THEN
        RETURN jsonb_build_object('value', NULL, 'reason', state);
    END IF;
    IF value IS NULL THEN
        RETURN jsonb_build_object('value', NULL, 'reason', missing);
    END IF;
    RETURN jsonb_build_object('value', value);
END
$$;

-- What a store is called and where it is. All of it is public already.
CREATE FUNCTION souqak.investor_card(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT jsonb_build_object('store', s.id,
            'name', coalesce(messaging.name_of(NULL, s.id), messaging.label(s.label, s.label)),
            'city', (SELECT l.city FROM souqak.store_locations l WHERE l.merchant_id = s.id AND l.published
                ORDER BY l.main DESC, l.created_at, l.id LIMIT 1),
            'categories', (SELECT coalesce(jsonb_agg(DISTINCT p.category ORDER BY p.category), '[]')
                FROM souqak.products p WHERE p.merchant_id = s.id AND p.published))
        FROM souqak.stores s WHERE s.id = store);
END
$$;

---------------------------------------------------------------------------------------------------
-- Figures. Counting is the reports migration's.

-- The ranking of the reports migration, moved out so that both a store and an investor read the same.
CREATE FUNCTION souqak.best_sellers_between(store text, first_day date, last_day date,
    size integer, skipped integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    answer jsonb;
BEGIN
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
        LIMIT size OFFSET skipped
    )
    SELECT jsonb_build_object(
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
                LIMIT 1) n))
    INTO answer;
    RETURN answer;
END
$$;

CREATE OR REPLACE FUNCTION souqak.report_best_sellers(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.report.read');
    first_day date;
    last_day date;
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.first_day, p.last_day INTO first_day, last_day
    FROM souqak.report_period(wanted - 'page' - 'size') p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'bestSellers', jsonb_build_object(
        'from', first_day, 'to', last_day, 'currency', 'SAR', 'page', page, 'size', size)
        || souqak.best_sellers_between(store, first_day, last_day, size, (page - 1) * size));
END
$$;

-- The last Saturday that is over in Riyadh.
CREATE FUNCTION souqak.investor_last_day() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT y.day - (extract(dow FROM y.day)::integer + 1) % 7 FROM (SELECT souqak.riyadh_today() - 1 AS day) y
$$;

-- The period of the reports as whole weeks that are over: 7, 30 and 90 days are the last 1, 4 and 13
-- weeks, and chosen dates grow to the weeks they lie in. NULL when none of them is over.
CREATE FUNCTION souqak.investor_period(wanted jsonb, OUT first_day date, OUT last_day date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    SELECT p.first_day, p.last_day INTO first_day, last_day FROM souqak.report_period(wanted) p;
    IF first_day IS NULL THEN
        RETURN;
    END IF;
    IF wanted ? 'days' THEN
        last_day := souqak.investor_last_day();
        first_day := last_day + 1 - 7 * CASE wanted->>'days' WHEN '7' THEN 1 WHEN '30' THEN 4 ELSE 13 END;
        RETURN;
    END IF;
    first_day := first_day - extract(dow FROM first_day)::integer;
    last_day := least(last_day + 6 - extract(dow FROM last_day)::integer, souqak.investor_last_day());
    IF first_day > last_day THEN
        first_day := NULL;
        last_day := NULL;
    END IF;
END
$$;

CREATE FUNCTION souqak.investor_least_orders() RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT s.least_orders FROM souqak.investor_settings s
$$;

-- The numbers of one store in one period, NULL when it had too few orders. NEVER answer this to anybody:
-- only the functions below, which hide what is closed.
CREATE FUNCTION souqak.investor_numbers(store text, first_day date, last_day date, customers boolean,
    OUT sales bigint, OUT orders bigint, OUT average bigint, OUT sales_percent numeric,
    OUT orders_percent numeric, OUT new_customers bigint, OUT repurchase_percent numeric,
    OUT return_percent numeric, OUT counted boolean, OUT enough boolean)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    days integer := last_day - first_day + 1;
    old_sales bigint;
    old_orders bigint;
BEGIN
    -- A store that had not opened yet has no figures, which is not the same as zero.
    counted := NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store
        AND s.opened_at >= souqak.riyadh_start(last_day + 1));
    IF NOT counted THEN
        RETURN;
    END IF;
    SELECT b.sales, b.orders INTO sales, orders FROM souqak.sales_between(store, first_day, last_day) b;
    SELECT b.sales, b.orders INTO old_sales, old_orders
    FROM souqak.sales_between(store, first_day - days, first_day - 1) b;
    -- No order and too few look the same.
    enough := orders >= souqak.investor_least_orders();
    IF NOT enough THEN
        sales := NULL;
        orders := NULL;
        RETURN;
    END IF;
    -- A percent and the figure of now give away the figure of before, so that needs enough orders too.
    IF old_orders < souqak.investor_least_orders() THEN
        old_sales := NULL;
        old_orders := NULL;
    END IF;
    average := CASE WHEN orders > 0 THEN round(sales::numeric / orders) END;
    sales_percent := souqak.change_of(sales, old_sales);
    orders_percent := souqak.change_of(orders, old_orders);
    -- Reading every customer costs much more than the rest, and a list of stores does not show them.
    IF customers THEN
    SELECT count(*) FILTER (WHERE c.orders > 0 AND c.since >= souqak.riyadh_start(first_day)
                AND c.since < souqak.riyadh_start(last_day + 1)),
        -- Of all customers until today, those with a second order.
        round(100.0 * count(*) FILTER (WHERE c.orders > 1) / nullif(count(*) FILTER (WHERE c.orders > 0), 0), 1)
    INTO new_customers, repurchase_percent
    FROM souqak.customer_rows(store) c;
    END IF;
    return_percent := souqak.investor_return_percent(store, first_day, last_day);
END
$$;

-- One store as one investor sees it in one period.
CREATE FUNCTION souqak.investor_summary(store text, investor text, first_day date, last_day date,
    customers boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    access jsonb := souqak.investor_access(store, investor);
    n record;
    missing text;
BEGIN
    SELECT * INTO n FROM souqak.investor_numbers(store, first_day, last_day, customers);
    missing := CASE WHEN NOT n.counted THEN 'no_data' WHEN NOT n.enough THEN 'too_few_orders' END;
    RETURN jsonb_build_object('access', access,
        'salesMinor', souqak.investor_measure(access, '{sales}', n.sales, missing),
        'salesGrowthPercent', souqak.investor_measure(access, '{growth}', n.sales_percent,
            coalesce(missing, 'no_period_before')),
        'orders', souqak.investor_measure(access, '{orders}', n.orders, missing),
        'ordersGrowthPercent', souqak.investor_measure(access, '{growth,orders}', n.orders_percent,
            coalesce(missing, 'no_period_before')),
        -- With the number of orders it would give away the sales, so both must be open.
        'averageOrderMinor', souqak.investor_measure(access, '{sales,orders}', n.average, missing),
        'newCustomers', souqak.investor_measure(access, '{orders}', n.new_customers, coalesce(missing, 'no_data')),
        'repurchasePercent', souqak.investor_measure(access, '{orders}', n.repurchase_percent, coalesce(missing, 'no_data')),
        'returnPercent', souqak.investor_measure(access, '{orders}', n.return_percent, coalesce(missing, 'not_counted')));
END
$$;

-- In how many orders of the period the product was.
CREATE FUNCTION souqak.investor_product_orders(store text, product text, first_day date, last_day date)
RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT count(DISTINCT s.order_id)
    FROM souqak.shopper_order_stores s JOIN souqak.shopper_order_lines l USING (order_id, merchant_id)
    WHERE s.merchant_id = store AND l.product_id = product AND s.status NOT IN ('unpaid', 'cancelled')
      AND s.placed_at >= souqak.riyadh_start(first_day) AND s.placed_at < souqak.riyadh_start(last_day + 1)
$$;

-- The weeks of the period, the last six months that are over, and the ten best products. A month is
-- the weeks that end in it: with the days of the calendar, a month less its weeks would be single days.
CREATE FUNCTION souqak.investor_details(store text, investor text, first_day date, last_day date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    access jsonb := souqak.investor_access(store, investor);
    days integer := last_day - first_day + 1;
    least_orders integer := souqak.investor_least_orders();
    opened date := (SELECT (s.opened_at AT TIME ZONE 'Asia/Riyadh')::date FROM souqak.stores s
        WHERE s.id = store);
    products jsonb := '[]';
    earlier jsonb;
BEGIN
    IF access->>'products' = 'open' THEN
        earlier := souqak.best_sellers_between(store, first_day - days, first_day - 1, 1000000, 0)->'products';
        SELECT coalesce(jsonb_agg(jsonb_build_object(
                'productId', t.item->>'productId', 'nameAr', t.item->>'nameAr', 'nameEn', t.item->>'nameEn',
                -- A picture only of what the shop shows now.
                'image', (SELECT c.image FROM souqak.public_catalog c
                    JOIN souqak.products p ON p.slug = c.slug WHERE p.id = t.item->>'productId'),
                'sold', souqak.investor_measure(access, '{products}', CASE WHEN o.enough THEN (t.item->>'sold')::numeric END,
                    'too_few_orders'),
                'totalMinor', souqak.investor_measure(access, '{products,sales}', CASE WHEN o.enough THEN (t.item->>'totalMinor')::numeric END, 'too_few_orders'),
                'salesGrowthPercent', souqak.investor_measure(access, '{products,growth}',
                    CASE WHEN o.enough AND o.enough_before THEN souqak.change_of((t.item->>'totalMinor')::bigint,
                        (SELECT (e->>'totalMinor')::bigint
                        FROM jsonb_array_elements(earlier) e WHERE e->>'productId' = t.item->>'productId')) END,
                    CASE WHEN o.enough THEN 'no_period_before' ELSE 'too_few_orders' END)) ORDER BY t.place), '[]')
        INTO products
        FROM jsonb_array_elements(souqak.best_sellers_between(store, first_day, last_day, 10, 0)->'products')
            WITH ORDINALITY t(item, place)
        CROSS JOIN LATERAL (SELECT
            souqak.investor_product_orders(store, t.item->>'productId', first_day, last_day)
                >= least_orders AS enough,
            souqak.investor_product_orders(store, t.item->>'productId', first_day - days, first_day - 1)
                >= least_orders AS enough_before) o;
    END IF;

    RETURN jsonb_build_object(
        'weeks', (WITH counted AS (
                SELECT w.first, b.sales, b.orders, b.orders < least_orders AS small,
                    -- Against the same week of the period before.
                    CASE WHEN o.orders >= least_orders THEN o.sales END AS sales_before
                FROM (SELECT first_day + 7 * x AS first FROM generate_series(0, days / 7 - 1) x) w
                CROSS JOIN LATERAL souqak.sales_between(store, w.first, w.first + 6) b
                CROSS JOIN LATERAL souqak.sales_between(store, w.first - days, w.first - days + 6) o
            ), marked AS (
                -- The total of the period less the weeks shown would give away the hidden ones when they
                -- have too few orders together. Then the smallest of the others is hidden with them.
                SELECT c.*, c.small OR (row_number() OVER (PARTITION BY c.small ORDER BY c.orders, c.first) = 1
                    AND coalesce(sum(c.orders) FILTER (WHERE c.small) OVER (), 0)
                        BETWEEN 1 AND least_orders - 1) AS hidden
                FROM counted c
            )
            SELECT jsonb_agg(jsonb_build_object('from', m.first, 'to', m.first + 6,
                'salesMinor', souqak.investor_measure(access, '{sales}', CASE WHEN NOT m.hidden THEN m.sales END, y.why),
                'orders', souqak.investor_measure(access, '{orders}', CASE WHEN NOT m.hidden THEN m.orders END, y.why),
                'salesGrowthPercent', souqak.investor_measure(access, '{growth}',
                    CASE WHEN NOT m.hidden THEN souqak.change_of(m.sales, m.sales_before) END,
                    CASE WHEN m.hidden THEN y.why ELSE 'no_period_before' END)) ORDER BY m.first)
            FROM marked m CROSS JOIN LATERAL (SELECT CASE WHEN opened > m.first + 6 THEN 'no_data'
                ELSE 'too_few_orders' END AS why) y),
        'months', (SELECT jsonb_agg(jsonb_build_object('month', to_char(m.month, 'YYYY-MM'),
                'from', m.first, 'to', m.last,
                'salesMinor', souqak.investor_measure(access, '{sales}',
                    CASE WHEN b.orders >= least_orders THEN b.sales END,
                    CASE WHEN opened > m.last THEN 'no_data' ELSE 'too_few_orders' END)) ORDER BY m.month)
            FROM (SELECT date_trunc('month', e.last::timestamp) AS month, min(e.last) - 6 AS first, max(e.last) AS last
                FROM (SELECT souqak.investor_last_day() - 7 * x AS last FROM generate_series(0, 35) x) e
                -- Over when the next Saturday lies in another month.
                WHERE date_trunc('month', e.last::timestamp)
                    < date_trunc('month', (souqak.investor_last_day() + 7)::timestamp)
                GROUP BY 1 ORDER BY 1 DESC LIMIT 6) m
            CROSS JOIN LATERAL souqak.sales_between(store, m.first, m.last) b),
        'products', CASE WHEN access->>'products' = 'open' THEN jsonb_build_object('value', products)
            ELSE jsonb_build_object('value', NULL, 'reason', access->>'products') END);
END
$$;

-- Two digits say how big. Exact averages would give away, by subtracting two of them, the figure
-- of a store that left between them.
CREATE FUNCTION souqak.investor_rounded(value numeric) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF value IS NULL OR value = 0 THEN
        RETURN value;
    END IF;
    RETURN round(value, 1 - floor(log(abs(value)))::integer);
END
$$;

-- The market: only stores that agreed to the group, and only when there are enough of them. Only for
-- the fixed periods: with free dates one could ask many averages around the same store.
CREATE FUNCTION souqak.investor_market(investor text, first_day date, last_day date, fixed boolean)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    least_stores integer := (SELECT s.average_stores FROM souqak.investor_settings s);
    summaries jsonb := '[]';
    answer jsonb;
BEGIN
    IF fixed THEN
        SELECT coalesce(jsonb_agg(souqak.investor_summary(s.id, investor, first_day, last_day)), '[]')
        INTO summaries
        FROM souqak.stores s WHERE souqak.investor_listed(s.id);
    END IF;
    SELECT jsonb_object_agg(m.name, CASE
            WHEN NOT fixed THEN jsonb_build_object('value', NULL, 'reason', 'fixed_periods_only')
            WHEN a.stores < least_stores THEN jsonb_build_object('value', NULL, 'reason', 'too_few_stores')
            ELSE jsonb_build_object('value', souqak.investor_rounded(a.mean)) END)
    INTO answer
    FROM unnest(ARRAY['salesMinor', 'salesGrowthPercent', 'orders', 'ordersGrowthPercent',
        'averageOrderMinor', 'newCustomers', 'repurchasePercent', 'returnPercent']) m(name)
    CROSS JOIN LATERAL (SELECT count(*) AS stores, avg((x #>> ARRAY[m.name, 'value'])::numeric) AS mean
        FROM jsonb_array_elements(summaries) x WHERE x #>> ARRAY[m.name, 'value'] IS NOT NULL) a;
    RETURN answer;
END
$$;

-- The comparison of two to four stores, used by the screen and by the export. A store that is not in
-- the list is only "not available", whatever the reason.
CREATE FUNCTION souqak.investor_comparison(investor text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    first_day date;
    last_day date;
    chosen text[];
BEGIN
    SELECT p.first_day, p.last_day INTO first_day, last_day FROM souqak.investor_period(wanted - 'stores') p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;
    IF jsonb_typeof(wanted->'stores') IS DISTINCT FROM 'array' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'stores', 'error', 'required');
    END IF;
    chosen := ARRAY(SELECT jsonb_array_elements_text(wanted->'stores'));
    IF cardinality(chosen) NOT BETWEEN 2 AND 4
        OR cardinality(chosen) <> (SELECT count(DISTINCT c) FROM unnest(chosen) c) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'stores', 'error', 'invalid');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'comparison', jsonb_build_object(
        'from', first_day, 'to', last_day, 'currency', 'SAR',
        'stores', (SELECT jsonb_agg(CASE WHEN souqak.investor_listed(c.id)
                THEN souqak.investor_card(c.id) || jsonb_build_object('available', true)
                    || souqak.investor_summary(c.id, investor, first_day, last_day)
                    || souqak.investor_details(c.id, investor, first_day, last_day)
                ELSE jsonb_build_object('store', c.id, 'available', false) END ORDER BY c.place)
            FROM unnest(chosen) WITH ORDINALITY c(id, place)),
        'market', souqak.investor_market(investor, first_day, last_day, wanted ? 'days')));
END
$$;

---------------------------------------------------------------------------------------------------
-- The store's side of consent.

CREATE FUNCTION souqak.consent_view(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN coalesce((SELECT jsonb_build_object('sales', c.sales, 'growth', c.growth, 'orders', c.orders,
            'products', c.products, 'revision', c.revision::text, 'agreedAt', souqak.utc_text(c.agreed_at))
        FROM souqak.investor_consent c WHERE c.merchant_id = store),
        jsonb_build_object('sales', false, 'growth', false, 'orders', false, 'products', false,
            'revision', '0', 'agreedAt', NULL));
END
$$;

CREATE FUNCTION souqak.read_investor_consent() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := coalesce(souqak.report_store('vendor.investment.read'),
        souqak.report_store('vendor.investment.consent'));
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'consent', souqak.consent_view(store));
END
$$;

-- {"sales":..,"growth":..,"orders":..,"products":..,"revision":".."}. All false withdraws.
CREATE FUNCTION souqak.set_investor_consent(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.investment.consent');
    now_row souqak.investor_consent%ROWTYPE;
    s boolean := (wanted->>'sales')::boolean;
    g boolean := (wanted->>'growth')::boolean;
    o boolean := (wanted->>'orders')::boolean;
    p boolean := (wanted->>'products')::boolean;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF num_nulls(s, g, o, p) > 0 THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'sales', 'error', 'required');
    END IF;
    -- One change at a time per store, also the first one.
    PERFORM 1 FROM souqak.stores x WHERE x.id = store FOR NO KEY UPDATE;
    SELECT * INTO now_row FROM souqak.investor_consent c WHERE c.merchant_id = store;
    IF coalesce(now_row.revision, 0)::text IS DISTINCT FROM wanted->>'revision' THEN
        -- The same choice sent twice is not a conflict.
        IF (now_row.sales, now_row.growth, now_row.orders, now_row.products) IS NOT DISTINCT FROM (s, g, o, p) THEN
            RETURN jsonb_build_object('outcome', 'ok', 'consent', souqak.consent_view(store));
        END IF;
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(now_row.revision, 0)::text);
    END IF;
    IF (s OR g OR o OR p) AND NOT EXISTS (SELECT FROM souqak.stores x WHERE x.id = store AND x.active) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    INSERT INTO souqak.investor_consent AS c
        VALUES (store, s, g, o, p, 1, CASE WHEN s OR g OR o OR p THEN clock_timestamp() END)
    ON CONFLICT (merchant_id) DO UPDATE SET sales = s, growth = g, orders = o, products = p,
        revision = c.revision + 1,
        agreed_at = CASE WHEN s OR g OR o OR p THEN coalesce(c.agreed_at, clock_timestamp()) END;
    INSERT INTO souqak.investor_consent_history (merchant_id, actor, sales, growth, orders, products)
        VALUES (store, souqak.request_user(), s, g, o, p);
    RETURN jsonb_build_object('outcome', 'ok', 'consent', souqak.consent_view(store));
END
$$;

-- For the "invest in this store" button. False for every store that is not in the list, also for none.
CREATE FUNCTION souqak.takes_investors(store text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN souqak.investor_listed(store);
END
$$;

---------------------------------------------------------------------------------------------------
-- The investor's side.

-- {"search","category","city","watched","sort": name|newest|sales|growth,"page","size"}.
-- The cards show the last four weeks. A closed figure never takes part in sorting or in a total.
CREATE FUNCTION souqak.investor_stores(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.store.read');
    last_day date := souqak.investor_last_day();
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
    ordering text := coalesce(wanted->>'sort', 'name');
    answer jsonb;
BEGIN
    IF investor IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH listed AS (
        SELECT c.merchant_id AS id, c.agreed_at, souqak.investor_card(c.merchant_id) AS card,
            EXISTS (SELECT FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
                AND h.merchant_id = investor AND h.kind = 'investment' AND h.target_id = c.merchant_id) AS watched
        FROM souqak.investor_consent c WHERE souqak.investor_listed(c.merchant_id)
    ), found AS (
        SELECT l.* FROM listed l
        WHERE (wanted->>'search' IS NULL OR strpos(messaging.plain(concat_ws(' ', l.card #>> '{name,ar}',
                l.card #>> '{name,en}')), messaging.plain(wanted->>'search')) > 0)
          AND (wanted->>'category' IS NULL OR l.card->'categories' ? (wanted->>'category'))
          AND (wanted->>'city' IS NULL OR souqak.search_text(l.card->>'city') = souqak.search_text(wanted->>'city'))
          AND (wanted->>'watched' IS NULL OR l.watched)
    ), counted AS MATERIALIZED (
        SELECT f.*, souqak.investor_summary(f.id, investor, last_day - 27, last_day, false) AS summary FROM found f
    ), ordered AS (
        SELECT c.*, row_number() OVER (ORDER BY
            CASE ordering WHEN 'sales' THEN (c.summary #>> '{salesMinor,value}')::numeric
                WHEN 'growth' THEN (c.summary #>> '{salesGrowthPercent,value}')::numeric END DESC NULLS LAST,
            CASE WHEN ordering = 'newest' THEN c.agreed_at END DESC,
            c.card #>> '{name,ar}', c.id) AS place
        FROM counted c
    )
    SELECT jsonb_build_object('outcome', 'ok', 'list', jsonb_build_object(
        'page', page, 'size', size, 'currency', 'SAR', 'total', (SELECT count(*) FROM counted),
        -- Of the stores found whose figure is open. Null when there is none.
        'totalSalesMinor', (SELECT sum((c.summary #>> '{salesMinor,value}')::bigint) FROM counted c),
        'averageGrowthPercent', (SELECT round(avg((c.summary #>> '{salesGrowthPercent,value}')::numeric), 1)
            FROM counted c),
        'categories', (SELECT coalesce(jsonb_agg(DISTINCT v.value ORDER BY v.value), '[]')
            FROM listed l CROSS JOIN LATERAL jsonb_array_elements_text(l.card->'categories') v),
        'cities', (SELECT coalesce(jsonb_agg(DISTINCT l.card->>'city' ORDER BY l.card->>'city'), '[]')
            FROM listed l WHERE l.card->>'city' IS NOT NULL),
        'stores', (SELECT coalesce(jsonb_agg(o.card || jsonb_build_object('watched', o.watched,
                'access', o.summary->'access', 'salesMinor', o.summary->'salesMinor',
                'salesGrowthPercent', o.summary->'salesGrowthPercent', 'orders', o.summary->'orders')
                ORDER BY o.place), '[]')
            FROM ordered o WHERE o.place > (page - 1) * size AND o.place <= page * size)))
    INTO answer;
    RETURN answer;
END
$$;

-- One store in one period. It also makes the id of the conversation with it, hence not STABLE.
CREATE FUNCTION souqak.investor_store(store text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.store.read');
    first_day date;
    last_day date;
    chat uuid;
BEGIN
    IF investor IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT p.first_day, p.last_day INTO first_day, last_day FROM souqak.investor_period(wanted) p;
    IF first_day IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'period', 'error', 'invalid');
    END IF;
    IF NOT souqak.investor_listed(store) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    INSERT INTO souqak.investor_chats (merchant_id, investor_id) VALUES (store, investor)
        ON CONFLICT (investor_id, merchant_id) DO NOTHING;
    SELECT c.ref INTO chat FROM souqak.investor_chats c WHERE c.investor_id = investor AND c.merchant_id = store;
    RETURN jsonb_build_object('outcome', 'ok', 'store', souqak.investor_card(store)
        || jsonb_build_object('from', first_day, 'to', last_day, 'currency', 'SAR', 'chat', chat,
            'watched', EXISTS (SELECT FROM souqak.business_hearts h WHERE h.account_id = souqak.request_user()
                AND h.merchant_id = investor AND h.kind = 'investment' AND h.target_id = store))
        || souqak.investor_summary(store, investor, first_day, last_day)
        || souqak.investor_details(store, investor, first_day, last_day));
END
$$;

CREATE FUNCTION souqak.investor_compare(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.compare');
BEGIN
    IF investor IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN souqak.investor_comparison(investor, wanted);
END
$$;

-- The comparison again, counted and checked now, with a line that it was taken out.
CREATE FUNCTION souqak.investor_export(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.report.export');
    answer jsonb;
BEGIN
    IF investor IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    answer := souqak.investor_comparison(investor, wanted);
    IF answer->>'outcome' = 'ok' THEN
        INSERT INTO souqak.investor_export_log (investor_id, actor, stores)
            VALUES (investor, souqak.request_user(), jsonb_array_length(wanted->'stores'));
    END IF;
    RETURN answer;
END
$$;

---------------------------------------------------------------------------------------------------
-- Enquiries.

-- What one side sees of an enquiry. The other side is a business by its name, never a person.
CREATE FUNCTION souqak.enquiry_view(e souqak.investor_enquiries, for_store boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    other text := CASE WHEN for_store THEN e.investor_id ELSE e.merchant_id END;
BEGIN
    RETURN jsonb_build_object('id', e.id, CASE WHEN for_store THEN 'investor' ELSE 'store' END,
            (SELECT jsonb_build_object('id', s.id,
                'name', coalesce(messaging.name_of(NULL, s.id), messaging.label(s.label, s.label)))
             FROM souqak.stores s WHERE s.id = other),
        'interest', e.interest, 'amount', e.amount, 'goal', e.goal, 'message', e.message, 'state', e.state,
        'revision', e.revision::text, 'createdAt', souqak.utc_text(e.created_at),
        'chat', (SELECT c.ref FROM souqak.investor_chats c
            WHERE c.investor_id = e.investor_id AND c.merchant_id = e.merchant_id),
        -- Who and when, of the last step. The person only for the own business.
        'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('state', h.state, 'at', souqak.utc_text(h.at),
                'actor', CASE WHEN EXISTS (SELECT FROM souqak.memberships m WHERE m.user_id = h.actor
                    AND m.merchant_id = CASE WHEN for_store THEN e.merchant_id ELSE e.investor_id END)
                    THEN h.actor END) ORDER BY h.id), '[]')
            FROM souqak.investor_enquiry_history h WHERE h.enquiry_id = e.id));
END
$$;

CREATE FUNCTION souqak.send_enquiry(store text, key uuid, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    investor text := souqak.investor_business('investor.enquiry.write');
    e souqak.investor_enquiries%ROWTYPE;
BEGIN
    IF investor IS NULL OR key IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- One at a time per investor, so that a double click writes once.
    PERFORM 1 FROM souqak.stores s WHERE s.id = investor FOR NO KEY UPDATE;
    SELECT * INTO e FROM souqak.investor_enquiries x WHERE x.investor_id = investor AND x.request_key = key;
    IF FOUND THEN
        IF (e.merchant_id, e.interest, e.amount, e.goal, e.message) IS DISTINCT FROM
            (store, wanted->>'interest', wanted->>'amount', wanted->>'goal', wanted->>'message') THEN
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
            goal, message)
        VALUES (investor, store, souqak.request_user(), key, wanted->>'interest', wanted->>'amount',
            wanted->>'goal', wanted->>'message')
        RETURNING * INTO e;
    INSERT INTO souqak.investor_enquiry_history (enquiry_id, actor, state)
        VALUES (e.id, souqak.request_user(), 'new');
    PERFORM souqak.notify('vendor.investor.enquiry', e.id::text, business => store,
        permission => 'vendor.investment.read');
    RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, false));
END
$$;

-- The list of one side. {"state","interest","page","size"}
CREATE FUNCTION souqak.list_enquiries(for_store boolean, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := CASE WHEN for_store THEN souqak.report_store('vendor.investment.read')
        ELSE souqak.investor_business('investor.enquiry.write') END;
    page integer := coalesce((wanted->>'page')::integer, 1);
    size integer := least(coalesce((wanted->>'size')::integer, 10), 50);
    answer jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT e AS row, e.state, e.interest, e.investor_id, e.created_at, e.id FROM souqak.investor_enquiries e
        WHERE CASE WHEN for_store THEN e.merchant_id ELSE e.investor_id END = business
    ), found AS (
        SELECT * FROM mine m WHERE (wanted->>'state' IS NULL OR m.state = wanted->>'state')
          AND (wanted->>'interest' IS NULL OR m.interest = wanted->>'interest')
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

-- 'open' marks a new one as read; 'decline' is the store's; 'withdraw' is the investor's.
CREATE FUNCTION souqak.step_enquiry(enquiry uuid, step text, revision text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    for_store boolean := step IN ('open', 'decline');
    business text := CASE step WHEN 'open' THEN souqak.report_store('vendor.investment.read')
        WHEN 'decline' THEN souqak.report_store('vendor.investment.answer')
        WHEN 'withdraw' THEN souqak.investor_business('investor.enquiry.write') END;
    e souqak.investor_enquiries%ROWTYPE;
    target text := CASE step WHEN 'open' THEN 'read' WHEN 'decline' THEN 'declined' ELSE 'withdrawn' END;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO e FROM souqak.investor_enquiries x WHERE x.id = enquiry
        AND CASE WHEN for_store THEN x.merchant_id ELSE x.investor_id END = business
    FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF step = 'open' AND e.state <> 'new' OR e.state = target THEN
        RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, for_store));
    END IF;
    IF step <> 'open' AND e.revision::text IS DISTINCT FROM revision THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', e.revision::text);
    END IF;
    IF e.state IN ('declined', 'withdrawn') THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', e.revision::text);
    END IF;
    UPDATE souqak.investor_enquiries x SET state = target, revision = x.revision + 1 WHERE x.id = e.id
        RETURNING * INTO e;
    INSERT INTO souqak.investor_enquiry_history (enquiry_id, actor, state)
        VALUES (e.id, souqak.request_user(), target);
    RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, for_store));
END
$$;

-- For opening a notice: may the person read this enquiry of the store now?
CREATE FUNCTION souqak.read_enquiry(enquiry text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := souqak.report_store('vendor.investment.read');
    e souqak.investor_enquiries%ROWTYPE;
BEGIN
    IF store IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO e FROM souqak.investor_enquiries x WHERE x.id::text = enquiry AND x.merchant_id = store;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'enquiry', souqak.enquiry_view(e, true));
END
$$;

-- The notice of an enquiry opens the enquiry: there is no conversation yet.
UPDATE souqak.notification_kinds SET subject = 'investment' WHERE kind = 'vendor.investor.enquiry';

---------------------------------------------------------------------------------------------------
-- Messages. ref is the `chat` id of a store or of an enquiry.
--   The investor may start while the store is in the list; the store may start after an enquiry.
--   After the consent is withdrawn both only read.

CREATE FUNCTION messaging.investment_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT NULL::text, c.investor_id, c.merchant_id,
        CASE WHEN NOT (souqak.investor_listed(c.merchant_id) AND i.active AND i.kind = 'investor') THEN 'closed'
             WHEN business = c.investor_id THEN 'open'
             WHEN EXISTS (SELECT FROM souqak.investor_enquiries e WHERE e.investor_id = c.investor_id
                 AND e.merchant_id = c.merchant_id AND e.state <> 'withdrawn') THEN 'open'
             ELSE 'reply' END,
        NULL::text, NULL::text
    FROM souqak.investor_chats c JOIN souqak.stores i ON i.id = c.investor_id
    WHERE c.ref::text = $1 AND business IN (c.investor_id, c.merchant_id)
$$;

-- A message of the store answers the open enquiries of that investor.
CREATE FUNCTION souqak.answer_enquiries() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    WITH answered AS (
        UPDATE souqak.investor_enquiries e SET state = 'answered', revision = e.revision + 1
        FROM messaging.conversations t
        WHERE t.id = NEW.conversation_id AND t.subject_kind = 'investment'
          AND e.merchant_id = t.answerer AND e.investor_id = t.asker_business AND e.state IN ('new', 'read')
        RETURNING e.id
    )
    INSERT INTO souqak.investor_enquiry_history (enquiry_id, actor, state)
        SELECT a.id, NEW.sender, 'answered' FROM answered a;
    RETURN NULL;
END
$$;
CREATE TRIGGER answer_enquiries AFTER INSERT ON messaging.messages
    FOR EACH ROW WHEN (NOT NEW.by_asker) EXECUTE FUNCTION souqak.answer_enquiries();

---------------------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION souqak.investor_plan_of(text), souqak.investor_return_percent(text, date, date),
    souqak.investor_listed(text), souqak.investor_business(text), souqak.investor_access(text, text),
    souqak.investor_measure(jsonb, text[], numeric, text), souqak.investor_card(text),
    souqak.best_sellers_between(text, date, date, integer, integer),
    souqak.investor_last_day(), souqak.investor_period(jsonb), souqak.investor_least_orders(),
    souqak.investor_product_orders(text, text, date, date),
    souqak.investor_numbers(text, date, date, boolean),
    souqak.investor_summary(text, text, date, date, boolean),
    souqak.investor_details(text, text, date, date), souqak.investor_rounded(numeric),
    souqak.investor_market(text, date, date, boolean), souqak.investor_comparison(text, jsonb),
    souqak.consent_view(text), souqak.read_investor_consent(), souqak.set_investor_consent(jsonb),
    souqak.takes_investors(text), souqak.investor_stores(jsonb), souqak.investor_store(text, jsonb),
    souqak.investor_compare(jsonb), souqak.investor_export(jsonb),
    souqak.enquiry_view(souqak.investor_enquiries, boolean), souqak.send_enquiry(text, uuid, jsonb),
    souqak.list_enquiries(boolean, jsonb), souqak.step_enquiry(uuid, text, text), souqak.read_enquiry(text),
    souqak.answer_enquiries(), messaging.investment_subject(text, text, text)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_investor_consent(), souqak.set_investor_consent(jsonb),
    souqak.investor_stores(jsonb), souqak.investor_store(text, jsonb), souqak.investor_compare(jsonb),
    souqak.investor_export(jsonb), souqak.send_enquiry(text, uuid, jsonb),
    souqak.list_enquiries(boolean, jsonb), souqak.step_enquiry(uuid, text, text), souqak.read_enquiry(text)
    TO sq_app;
GRANT EXECUTE ON FUNCTION souqak.takes_investors(text) TO sq_app;

COMMIT;
