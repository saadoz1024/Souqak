-- Investors: a store's consent, the figures an investor may see, enquiries and reports.
-- Apply after the money, reports, returns, messages, notifications and people-lists migrations, under the same owner.
--
-- Information and introductions only. No money, no advice, no promise of profit.
--
-- A figure is shown only while the store agrees to its group AND the investor's plan opens it. Both are
-- looked at again at every answer. A store that never agreed, one that withdrew and one that does not
-- exist get the same answer. Every figure is counted by the reports migration, never counted anew here.
--
-- An investor never sees a single day, nor anything of the week that is still running: a total that
-- moves with each order tells what that order was worth. There are only fixed weeks, Sunday to Saturday
-- in Riyadh, that are over, and months made of them. No free dates.
--
-- A week with fewer orders than investor_settings.least_orders is hidden, always and everywhere. Every
-- sum over several weeks adds up ONLY the weeks that are shown themselves and says how many it left out
-- ("weeksLeftOut"). So whatever is taken from whatever, nothing but shown weeks ever comes out. One
-- exception: a month without one shown week shows its whole sum when that has enough orders.
--
-- HOW ANOTHER PIECE JOINS:
--   souqak.investor_plan_opens         which groups each plan of the money migration opens. All, today.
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
    -- A week, or a product in a week, with fewer orders shows no figure and is in no sum.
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

-- For investors: of the pieces sold in the weeks that start on those days, the percent that came back.
-- NULL when nothing was sold: there is nothing to compare with.
CREATE FUNCTION souqak.investor_return_percent(store text, weeks date[])
RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT round(100.0 * sum(coalesce(b.pieces, 0)) / nullif(sum(l.quantity), 0), 1)
        FROM unnest(weeks) w(first)
        JOIN souqak.shopper_order_stores s ON s.placed_at >= souqak.riyadh_start(w.first)
            AND s.placed_at < souqak.riyadh_start(w.first + 7)
        JOIN souqak.shopper_order_lines l ON l.order_id = s.order_id AND l.merchant_id = s.merchant_id
        LEFT JOIN LATERAL (
            SELECT sum(x.good + x.damaged) AS pieces FROM souqak.returns r
            JOIN souqak.return_lines x ON x.return_id = r.id
            WHERE r.order_id = l.order_id AND r.merchant_id = l.merchant_id AND x.line = l.line
              AND r.status = 'closed') b ON true
        WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled'));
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
-- A sum that left out weeks says how many.
CREATE FUNCTION souqak.investor_measure(access jsonb, needed text[], value numeric,
    missing text DEFAULT 'no_data', left_out bigint DEFAULT 0) RETURNS jsonb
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
    RETURN jsonb_build_object('value', value)
        || CASE WHEN left_out > 0 THEN jsonb_build_object('weeksLeftOut', left_out) ELSE '{}' END;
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
-- Only products that were in at least least_orders orders.
CREATE FUNCTION souqak.best_sellers_between(store text, first_day date, last_day date,
    size integer, skipped integer, least_orders integer DEFAULT 1) RETURNS jsonb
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
        GROUP BY l.product_id HAVING count(DISTINCT s.order_id) >= least_orders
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

-- {"days": 7, 30 or 90}: the last 1, 4 or 13 weeks that are over. NULL for anything else.
CREATE FUNCTION souqak.investor_period(wanted jsonb, OUT first_day date, OUT last_day date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    weeks integer := CASE wanted::text WHEN '{"days": 7}' THEN 1 WHEN '{"days": 30}' THEN 4
        WHEN '{"days": 90}' THEN 13 END;
BEGIN
    IF weeks IS NOT NULL THEN
        last_day := souqak.investor_last_day();
        first_day := last_day + 1 - 7 * weeks;
    END IF;
END
$$;

CREATE FUNCTION souqak.investor_least_orders() RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT s.least_orders FROM souqak.investor_settings s
$$;

-- The weeks of a period, whole ones. NEVER answer this to anybody: it holds the hidden weeks too. The
-- functions below take only what is `shown`.
CREATE FUNCTION souqak.investor_weeks(store text, first_day date, last_day date)
RETURNS TABLE (first date, sales bigint, orders bigint, opened boolean, shown boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.first, b.sales, b.orders, o.opened, o.opened AND b.orders >= souqak.investor_least_orders()
    FROM (SELECT first_day + 7 * x AS first FROM generate_series(0, (last_day - first_day) / 7) x) w
    CROSS JOIN LATERAL souqak.sales_between(store, w.first, w.first + 6) b
    JOIN souqak.stores s ON s.id = store
    -- Before a store opened it has no figures, which is not the same as zero.
    CROSS JOIN LATERAL (SELECT s.opened_at IS NULL OR s.opened_at < souqak.riyadh_start(w.first + 7) AS opened) o
$$;

-- The numbers of one store in one period, from its shown weeks only. NEVER answer this to anybody:
-- only the functions below, which hide what is closed.
CREATE FUNCTION souqak.investor_numbers(store text, first_day date, last_day date, customers boolean,
    OUT sales bigint, OUT orders bigint, OUT average bigint, OUT sales_percent numeric,
    OUT orders_percent numeric, OUT new_customers bigint, OUT repurchase_percent numeric,
    OUT return_percent numeric, OUT left_out bigint, OUT not_compared bigint, OUT counted boolean,
    OUT enough boolean)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    days integer := last_day - first_day + 1;
    weeks date[];
BEGIN
    SELECT sum(w.sales) FILTER (WHERE w.shown), sum(w.orders) FILTER (WHERE w.shown),
        array_agg(w.first ORDER BY w.first) FILTER (WHERE w.shown),
        count(*) FILTER (WHERE w.opened AND NOT w.shown), bool_or(w.opened)
    INTO sales, orders, weeks, left_out, counted
    FROM souqak.investor_weeks(store, first_day, last_day) w;
    -- No order and too few look the same.
    enough := weeks IS NOT NULL;
    IF NOT enough THEN
        RETURN;
    END IF;
    average := round(sales::numeric / orders);
    -- Each week against the same week of the period before, where both are shown.
    SELECT souqak.change_of(sum(w.sales)::bigint, sum(o.sales)::bigint),
        souqak.change_of(sum(w.orders)::bigint, sum(o.orders)::bigint), days / 7 - count(*)
    INTO sales_percent, orders_percent, not_compared
    FROM souqak.investor_weeks(store, first_day, last_day) w
    JOIN souqak.investor_weeks(store, first_day - days, first_day - 1) o ON o.first = w.first - days
    WHERE w.shown AND o.shown;
    -- Reading every customer costs much more than the rest, and a list of stores does not show them.
    IF customers THEN
        SELECT count(*) INTO new_customers
        FROM souqak.customer_rows(store) c JOIN unnest(weeks) w(first)
            ON c.since >= souqak.riyadh_start(w.first) AND c.since < souqak.riyadh_start(w.first + 7)
        WHERE c.orders > 0;
        -- Of all customers until the end of the last shown week, those with a second order. Later
        -- weeks are hidden or still running, and must not move it.
        SELECT round(100.0 * count(*) FILTER (WHERE c.bought > 1) / nullif(count(*), 0), 1)
        INTO repurchase_percent
        FROM (SELECT count(*) AS bought
            FROM souqak.shopper_order_stores s JOIN souqak.shopper_orders o ON o.id = s.order_id
            WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled')
              AND s.placed_at < souqak.riyadh_start(weeks[cardinality(weeks)] + 7)
            GROUP BY o.account_id) c;
    END IF;
    return_percent := souqak.investor_return_percent(store, weeks);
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
        'salesMinor', souqak.investor_measure(access, '{sales}', n.sales, missing, n.left_out),
        'salesGrowthPercent', souqak.investor_measure(access, '{growth}', n.sales_percent,
            coalesce(missing, 'no_period_before'), n.not_compared),
        'orders', souqak.investor_measure(access, '{orders}', n.orders, missing, n.left_out),
        'ordersGrowthPercent', souqak.investor_measure(access, '{growth,orders}', n.orders_percent,
            coalesce(missing, 'no_period_before'), n.not_compared),
        -- With the number of orders it would give away the sales, so both must be open.
        'averageOrderMinor', souqak.investor_measure(access, '{sales,orders}', n.average, missing, n.left_out),
        'newCustomers', souqak.investor_measure(access, '{orders}', n.new_customers,
            coalesce(missing, 'no_data'), n.left_out),
        'repurchasePercent', souqak.investor_measure(access, '{orders}', n.repurchase_percent,
            coalesce(missing, 'no_data')),
        'returnPercent', souqak.investor_measure(access, '{orders}', n.return_percent,
            coalesce(missing, 'not_counted'), n.left_out));
END
$$;

-- What each product sold in each week, only where it was in enough orders of that week.
CREATE FUNCTION souqak.investor_products(store text, first_day date, last_day date)
RETURNS TABLE (product_id text, first date, name_ar text, name_en text, pieces bigint, total bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p->>'productId', w.first, p->>'nameAr', p->>'nameEn', (p->>'sold')::bigint, (p->>'totalMinor')::bigint
    FROM souqak.investor_weeks(store, first_day, last_day) w
    CROSS JOIN LATERAL jsonb_array_elements(souqak.best_sellers_between(store, w.first, w.first + 6,
        1000000, 0, souqak.investor_least_orders())->'products') p
    WHERE w.shown
$$;

-- The weeks of the period, the last six months that are over, and the ten best products. A month is
-- the weeks that end in it: with the days of the calendar, a month less its weeks would be single days.
CREATE FUNCTION souqak.investor_details(store text, investor text, first_day date, last_day date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    access jsonb := souqak.investor_access(store, investor);
    days integer := last_day - first_day + 1;
    products jsonb := '[]';
BEGIN
    IF access->>'products' = 'open' THEN
        -- A product without one week of enough orders is not named: its place alone would say something.
        SELECT coalesce(jsonb_agg(jsonb_build_object(
                'productId', t.product_id, 'nameAr', t.name_ar, 'nameEn', t.name_en,
                -- A picture only of what the shop shows now.
                'image', (SELECT c.image FROM souqak.public_catalog c
                    JOIN souqak.products p ON p.slug = c.slug WHERE p.id = t.product_id),
                'sold', souqak.investor_measure(access, '{products}', t.pieces, 'no_data', t.left_out),
                'totalMinor', souqak.investor_measure(access, '{products,sales}', t.total, 'no_data', t.left_out),
                'salesGrowthPercent', souqak.investor_measure(access, '{products,growth}',
                    souqak.change_of(t.total_compared, t.total_before), 'no_period_before', t.not_compared))
                ORDER BY t.pieces DESC, t.total DESC, t.product_id), '[]')
        INTO products
        FROM (SELECT n.product_id, sum(n.pieces) AS pieces, sum(n.total) AS total,
                (array_agg(n.name_ar ORDER BY n.first DESC))[1] AS name_ar,
                (array_agg(n.name_en ORDER BY n.first DESC))[1] AS name_en,
                (SELECT count(*) FROM souqak.investor_weeks(store, first_day, last_day) w WHERE w.opened)
                    - count(*) AS left_out,
                (sum(n.total) FILTER (WHERE o.first IS NOT NULL))::bigint AS total_compared,
                sum(o.total)::bigint AS total_before, days / 7 - count(o.first) AS not_compared
            FROM souqak.investor_products(store, first_day, last_day) n
            LEFT JOIN souqak.investor_products(store, first_day - days, first_day - 1) o
                ON o.product_id = n.product_id AND o.first = n.first - days
            GROUP BY n.product_id
            ORDER BY 2 DESC, 3 DESC, 1 LIMIT 10) t;
    END IF;

    RETURN jsonb_build_object(
        'weeks', (SELECT jsonb_agg(jsonb_build_object('from', w.first, 'to', w.first + 6,
                'salesMinor', souqak.investor_measure(access, '{sales}', CASE WHEN w.shown THEN w.sales END, y.why),
                'orders', souqak.investor_measure(access, '{orders}', CASE WHEN w.shown THEN w.orders END, y.why),
                -- Against the same week of the period before.
                'salesGrowthPercent', souqak.investor_measure(access, '{growth}',
                    CASE WHEN w.shown AND o.shown THEN souqak.change_of(w.sales, o.sales) END,
                    CASE WHEN w.shown THEN 'no_period_before' ELSE y.why END)) ORDER BY w.first)
            FROM souqak.investor_weeks(store, first_day, last_day) w
            JOIN souqak.investor_weeks(store, first_day - days, first_day - 1) o ON o.first = w.first - days
            CROSS JOIN LATERAL (SELECT CASE WHEN w.opened THEN 'too_few_orders' ELSE 'no_data' END AS why) y),
        'months', (SELECT jsonb_agg(jsonb_build_object('month', to_char(m.month, 'YYYY-MM'),
                'from', m.first, 'to', m.last,
                'salesMinor', souqak.investor_measure(access, '{sales}',
                    -- Without one shown week the whole month tells nothing about any of them.
                    CASE WHEN b.shown > 0 THEN b.sales WHEN b.orders >= souqak.investor_least_orders() THEN b.whole END,
                    CASE WHEN b.opened THEN 'too_few_orders' ELSE 'no_data' END,
                    CASE WHEN b.shown > 0 THEN b.left_out ELSE 0 END)) ORDER BY m.month)
            FROM (SELECT date_trunc('month', e.last::timestamp) AS month, min(e.last) - 6 AS first, max(e.last) AS last
                FROM (SELECT souqak.investor_last_day() - 7 * x AS last FROM generate_series(0, 35) x) e
                -- Over when the next Saturday lies in another month.
                WHERE date_trunc('month', e.last::timestamp)
                    < date_trunc('month', (souqak.investor_last_day() + 7)::timestamp)
                GROUP BY 1 ORDER BY 1 DESC LIMIT 6) m
            CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE w.shown) AS shown,
                    sum(w.sales) FILTER (WHERE w.shown) AS sales, sum(w.sales) AS whole, sum(w.orders) AS orders,
                    count(*) FILTER (WHERE w.opened AND NOT w.shown) AS left_out, bool_or(w.opened) AS opened
                FROM souqak.investor_weeks(store, m.first, m.last) w) b),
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

-- The market: only stores that agreed to the group, and only when there are enough of them.
CREATE FUNCTION souqak.investor_market(investor text, first_day date, last_day date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    least_stores integer := (SELECT s.average_stores FROM souqak.investor_settings s);
    summaries jsonb := '[]';
    answer jsonb;
BEGIN
    SELECT coalesce(jsonb_agg(souqak.investor_summary(s.id, investor, first_day, last_day)), '[]')
    INTO summaries
    FROM souqak.stores s WHERE souqak.investor_listed(s.id);
    SELECT jsonb_object_agg(m.name, CASE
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
        'market', souqak.investor_market(investor, first_day, last_day)));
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
        'weeksLeftOut', (SELECT coalesce(sum((c.summary #>> '{salesMinor,weeksLeftOut}')::bigint), 0) FROM counted c),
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
REVOKE ALL ON FUNCTION souqak.investor_plan_of(text), souqak.investor_return_percent(text, date[]),
    souqak.investor_listed(text), souqak.investor_business(text), souqak.investor_access(text, text),
    souqak.investor_measure(jsonb, text[], numeric, text, bigint), souqak.investor_card(text),
    souqak.best_sellers_between(text, date, date, integer, integer, integer),
    souqak.investor_last_day(), souqak.investor_period(jsonb), souqak.investor_least_orders(),
    souqak.investor_weeks(text, date, date), souqak.investor_products(text, date, date),
    souqak.investor_numbers(text, date, date, boolean),
    souqak.investor_summary(text, text, date, date, boolean),
    souqak.investor_details(text, text, date, date), souqak.investor_rounded(numeric),
    souqak.investor_market(text, date, date), souqak.investor_comparison(text, jsonb),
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
