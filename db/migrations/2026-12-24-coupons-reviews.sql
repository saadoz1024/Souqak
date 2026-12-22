-- Coupons and product reviews. Apply after the permissions and product management migrations,
-- under the same migration owner. The tables have no grants: only the functions here reach them.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.coupon.read', 'business'),
    ('vendor.coupon.write', 'business'),
    ('vendor.coupon.publish', 'business'),
    ('shopper.coupon.use', 'shopper');

CREATE TABLE souqak.coupons (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 100),
    -- As souqak.coupon_code() writes it.
    code text NOT NULL CHECK (code COLLATE "C" ~ '^[A-Z0-9$_-]{3,30}$'),
    kind text NOT NULL CHECK (kind IN ('percent', 'amount')),
    -- A whole percent, or minor units that count once for the whole order.
    value bigint NOT NULL,
    currency text NOT NULL CHECK (currency = 'SAR'),
    -- An empty limit means no limit.
    minimum_minor bigint CHECK (minimum_minor BETWEEN 1 AND 9007199254740991),
    use_limit integer CHECK (use_limit > 0),
    person_limit integer CHECK (person_limit > 0),
    every_product boolean NOT NULL,
    -- Days in Riyadh, both included.
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'active', 'stopped')),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (value BETWEEN 1 AND CASE kind WHEN 'percent' THEN 100 ELSE 9007199254740991 END),
    CHECK (starts_on <= ends_on),
    UNIQUE (merchant_id, code),
    UNIQUE (id, merchant_id)
);

-- Only for a coupon that is not for every product. Both keys carry the store, so a coupon can
-- never name another store's product. The identity stays when a draft product is deleted.
CREATE TABLE souqak.coupon_products (
    coupon_id text NOT NULL,
    merchant_id text NOT NULL,
    product_id text NOT NULL,
    PRIMARY KEY (coupon_id, product_id),
    FOREIGN KEY (coupon_id, merchant_id) REFERENCES souqak.coupons (id, merchant_id),
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.basket_product_identities (product_id, merchant_id)
);

-- What an order took. The values are copies, so a later edit of the coupon changes no order.
CREATE TABLE souqak.coupon_uses (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- No link yet: the orders have their own migration.
    order_id text NOT NULL CHECK (order_id <> ''),
    coupon_id text NOT NULL,
    merchant_id text NOT NULL,
    person_id text NOT NULL REFERENCES souqak.identities,
    code text NOT NULL,
    kind text NOT NULL,
    value bigint NOT NULL,
    currency text NOT NULL,
    -- This store's lines in the order, before the coupon.
    before_minor bigint NOT NULL,
    discount_minor bigint NOT NULL CHECK (discount_minor BETWEEN 1 AND before_minor),
    -- {"<line>": <discount in minor units>}, only the lines that lose something.
    lines jsonb NOT NULL,
    used_at timestamptz NOT NULL,
    released_at timestamptz,
    FOREIGN KEY (coupon_id, merchant_id) REFERENCES souqak.coupons (id, merchant_id)
);
-- An order holds a coupon once. A released row stays as a record and counts nowhere.
CREATE UNIQUE INDEX coupon_uses_once ON souqak.coupon_uses (order_id, coupon_id) WHERE released_at IS NULL;
CREATE INDEX coupon_uses_counted ON souqak.coupon_uses (coupon_id, person_id) WHERE released_at IS NULL;
CREATE INDEX coupon_uses_by_store ON souqak.coupon_uses (merchant_id, id);

-- Who changed what, in the names of the API. The first line of a coupon holds all its fields.
CREATE TABLE souqak.coupon_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    coupon_id text NOT NULL REFERENCES souqak.coupons,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'start', 'stop')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX coupon_history_by_coupon ON souqak.coupon_history (coupon_id, id);

ALTER TABLE souqak.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.coupon_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.coupon_uses ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.coupon_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.coupons, souqak.coupon_products, souqak.coupon_uses, souqak.coupon_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

CREATE FUNCTION souqak.riyadh_day(moment timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (moment AT TIME ZONE 'Asia/Riyadh')::date
$$;

CREATE FUNCTION souqak.utc_text(moment timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- One spelling for a code, whoever types it: Arabic digits, wide letters, small letters, and the
-- invisible direction marks that come along when a code is copied from a chat. Null: not a code.
CREATE FUNCTION souqak.coupon_code(typed text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT c.code FROM (SELECT upper(translate(
        btrim(regexp_replace(normalize(typed, NFKC),
            '[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'), E' \t\r\n'),
        '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') COLLATE "C") AS code) c
    WHERE c.code ~ '^[A-Z0-9$_-]{3,30}$'
$$;

-- The whole discount comes first, to the nearest halala, a half up for the shopper. An amount
-- never passes the lines it is for. Then every line gets its part, cut down to whole halalas, and
-- the halalas left over go one by one to the largest cut-off parts, the earlier line first. So
-- the lines always add up to the discount and none goes below zero.
-- A discount times an amount can pass bigint, so this is numeric, which is exact.
CREATE FUNCTION souqak.coupon_shares(coupon_kind text, coupon_value bigint, amounts bigint[]) RETURNS bigint[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH line AS (
        SELECT a.n, a.amount::numeric AS amount FROM unnest(amounts) WITH ORDINALITY AS a(amount, n)
    ), whole AS (
        SELECT sum(l.amount) AS total, CASE coupon_kind
            WHEN 'percent' THEN div(sum(l.amount) * coupon_value + 50, 100)
            ELSE least(sum(l.amount), coupon_value) END AS discount
        FROM line l
    ), cut AS (
        SELECT l.n, w.discount, div(w.discount * l.amount, w.total) AS share,
            mod(w.discount * l.amount, w.total) AS rest
        FROM line l CROSS JOIN whole w WHERE w.total > 0
    ), dealt AS (
        SELECT c.n, c.share + CASE
            WHEN row_number() OVER (ORDER BY c.rest DESC, c.n) <= c.discount - sum(c.share) OVER ()
            THEN 1 ELSE 0 END AS share
        FROM cut c
    )
    SELECT array_agg(coalesce(d.share, 0)::bigint ORDER BY l.n) FROM line l LEFT JOIN dealt d USING (n)
$$;

-- What each of these coupons gives for the basket at this moment, or the reason why not.
-- The basket is [{"line","productId","amountMinor"}], and amountMinor is price times quantity.
-- It only reads. To save the result, lock the coupons first and call this in a LATER statement:
-- only that one sees the uses that the lock waited for.
CREATE FUNCTION souqak.weigh_coupons(ids text[], person text, basket jsonb, moment timestamptz)
RETURNS TABLE (id text, refusal text, before_minor bigint, discount_minor bigint, lines jsonb)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH line AS (
        SELECT l.*, p.merchant_id
        FROM ROWS FROM (jsonb_to_recordset(basket) AS (line text, "productId" text, "amountMinor" bigint))
            WITH ORDINALITY AS l(line, product_id, amount, n)
        JOIN souqak.basket_product_identities p USING (product_id)
    ), offer AS (
        SELECT c.id, sum(l.amount)::bigint AS before_minor, array_agg(l.line ORDER BY l.n) AS names,
            -- A line that the coupon is not for counts as zero, so it gets nothing.
            souqak.coupon_shares(c.kind, c.value, array_agg(CASE WHEN c.every_product OR EXISTS (
                SELECT FROM souqak.coupon_products x WHERE x.coupon_id = c.id AND x.product_id = l.product_id
            ) THEN l.amount ELSE 0 END ORDER BY l.n)) AS shares
        FROM souqak.coupons c JOIN line l USING (merchant_id)
        WHERE c.id = ANY (ids)
        GROUP BY c.id
    )
    SELECT c.id, CASE
            WHEN c.state = 'stopped' THEN 'stopped'
            WHEN d.today < c.starts_on THEN 'not_started'
            WHEN d.today > c.ends_on THEN 'ended'
            WHEN c.use_limit <= u.everyone THEN 'used_up'
            WHEN c.person_limit <= u.own THEN 'used_by_you'
            WHEN s.discount = 0 THEN 'not_applicable'
            WHEN o.before_minor < c.minimum_minor THEN 'below_minimum'
        END, o.before_minor, s.discount, s.lines
    FROM offer o
    JOIN souqak.coupons c USING (id)
    CROSS JOIN (SELECT souqak.riyadh_day(moment) AS today) d
    CROSS JOIN LATERAL (
        SELECT count(*) AS everyone, count(*) FILTER (WHERE x.person_id = person) AS own
        FROM souqak.coupon_uses x WHERE x.coupon_id = c.id AND x.released_at IS NULL) u
    CROSS JOIN LATERAL (
        SELECT sum(x.share)::bigint AS discount,
            coalesce(jsonb_object_agg(x.line, x.share) FILTER (WHERE x.share > 0), '{}') AS lines
        FROM unnest(o.names, o.shares) AS x(line, share)) s
$$;

-- Several stores may use the same code. When none of their coupons applies, the shopper hears the
-- reason that is closest to working.
CREATE FUNCTION souqak.coupon_refusal(ids text[], person text, basket jsonb, moment timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((
        SELECT jsonb_build_object('outcome', w.refusal) || CASE w.refusal
            WHEN 'below_minimum' THEN jsonb_build_object(
                'minimumMinor', c.minimum_minor, 'basketMinor', w.before_minor)
            ELSE '{}' END
        FROM souqak.weigh_coupons(ids, person, basket, moment) w JOIN souqak.coupons c USING (id)
        ORDER BY array_position(ARRAY['below_minimum', 'not_applicable', 'not_started',
            'used_by_you', 'used_up', 'ended', 'stopped'], w.refusal), c.id
        LIMIT 1), jsonb_build_object('outcome', 'unknown'))
$$;

-- One entry for every line of the basket, in its order, with 0 for a line that loses nothing.
CREATE FUNCTION souqak.coupon_answer(basket jsonb, taken jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok',
        'discountMinor', (SELECT sum((c->>'discountMinor')::bigint) FROM jsonb_array_elements(taken) c),
        'currency', taken->0->>'currency',
        'lines', (
            SELECT jsonb_agg(jsonb_build_object('line', l.line, 'discountMinor', coalesce((
                SELECT sum((c->'lines'->>l.line)::bigint) FROM jsonb_array_elements(taken) c), 0)) ORDER BY l.n)
            FROM ROWS FROM (jsonb_to_recordset(basket) AS (line text)) WITH ORDINALITY AS l(line, n)),
        'coupons', (SELECT jsonb_agg(c - 'lines' - 'currency') FROM jsonb_array_elements(taken) c))
$$;

-- Counts the code for one new order, with the moment as a parameter so that a test can stand at midnight.
CREATE FUNCTION souqak.use_coupon_at(new_order text, typed text, basket jsonb, moment timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    wanted text := souqak.coupon_code(typed);
    valid boolean;
    ids text[];
    taken jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.coupon.use') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Every line has its own name and a known product, and the sum stays exact in JavaScript.
    SELECT count(*) = jsonb_array_length(basket) AND count(DISTINCT l.line) = count(*)
        AND bool_and(coalesce(l."amountMinor" >= 0, false)) AND sum(l."amountMinor") <= 9007199254740991
    INTO valid
    FROM jsonb_to_recordset(basket) AS l(line text, "productId" text, "amountMinor" bigint)
    JOIN souqak.basket_product_identities p ON p.product_id = l."productId";
    IF valid IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;

    -- Two orders after the last use: the second one waits here, and the statements below then see
    -- what the first one saved. Always in the same order, so two orders never wait for each other.
    ids := ARRAY(
        SELECT c.id FROM souqak.coupons c
        WHERE c.code = wanted AND c.state <> 'draft' AND c.merchant_id IN (
            SELECT p.merchant_id FROM jsonb_to_recordset(basket) AS l("productId" text)
            JOIN souqak.basket_product_identities p ON p.product_id = l."productId")
        ORDER BY c.id FOR NO KEY UPDATE OF c);

    -- An order has one code and one person. The same order again gets its first answer.
    IF EXISTS (
        SELECT FROM souqak.coupon_uses u WHERE u.order_id = new_order AND u.released_at IS NULL
          AND (u.code, u.person_id) IS DISTINCT FROM (wanted, person)
    ) THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    IF NOT EXISTS (
        SELECT FROM souqak.coupon_uses u WHERE u.order_id = new_order AND u.released_at IS NULL
    ) THEN
        INSERT INTO souqak.coupon_uses (order_id, coupon_id, merchant_id, person_id,
            code, kind, value, currency, before_minor, discount_minor, lines, used_at)
        SELECT new_order, c.id, c.merchant_id, person,
            c.code, c.kind, c.value, c.currency, w.before_minor, w.discount_minor, w.lines, moment
        FROM souqak.weigh_coupons(ids, person, basket, moment) w JOIN souqak.coupons c USING (id)
        WHERE w.refusal IS NULL;
        IF NOT FOUND THEN
            RETURN souqak.coupon_refusal(ids, person, basket, moment);
        END IF;
    END IF;
    SELECT jsonb_agg(jsonb_build_object('id', u.coupon_id, 'merchantId', u.merchant_id, 'code', u.code,
        'kind', u.kind, 'value', u.value, 'currency', u.currency,
        'discountMinor', u.discount_minor, 'lines', u.lines) ORDER BY u.coupon_id)
    INTO taken
    FROM souqak.coupon_uses u WHERE u.order_id = new_order AND u.released_at IS NULL;
    RETURN souqak.coupon_answer(basket, taken);
END
$$;

-- For the function that creates an order, inside its transaction. The app login cannot call it.
-- lines holds every line of the order, of all stores: [{"line":"1","productId":"p-..","amountMinor":2100}].
-- Any outcome but ok has saved nothing.
CREATE FUNCTION souqak.use_coupon(order_id text, code text, lines jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.use_coupon_at(order_id, code, lines, clock_timestamp())
$$;

-- For the same piece, where it gives the stock back. It asks for no person, because a job that
-- ends an unpaid order has none. Safe to repeat. The same order may then use a code again.
CREATE FUNCTION souqak.release_coupon(order_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE souqak.coupon_uses u SET released_at = clock_timestamp()
    WHERE u.order_id = release_coupon.order_id AND u.released_at IS NULL
$$;

-- What the store can edit.
CREATE FUNCTION souqak.coupon_fields(c souqak.coupons) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('name', c.name, 'code', c.code, 'kind', c.kind, 'value', c.value,
        'currency', c.currency, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
        'minimumMinor', c.minimum_minor, 'useLimit', c.use_limit, 'personLimit', c.person_limit,
        'products', CASE WHEN NOT c.every_product THEN (
            SELECT coalesce(jsonb_agg(p.product_id ORDER BY p.product_id COLLATE "C"), '[]')
            FROM souqak.coupon_products p WHERE p.coupon_id = c.id) END)
$$;

CREATE FUNCTION souqak.coupon_view(c souqak.coupons) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.coupon_fields(c) || jsonb_build_object('id', c.id, 'revision', c.revision::text,
        'used', u.times, 'discountedMinor', u.total, 'status', CASE
            WHEN c.state <> 'active' THEN c.state
            WHEN d.today < c.starts_on THEN 'scheduled'
            WHEN d.today > c.ends_on THEN 'ended'
            WHEN c.use_limit <= u.times THEN 'used_up'
            ELSE 'running' END)
    FROM (SELECT souqak.riyadh_day(clock_timestamp()) AS today) d
    CROSS JOIN (
        SELECT count(*) AS times, coalesce(sum(x.discount_minor), 0) AS total
        FROM souqak.coupon_uses x WHERE x.coupon_id = c.id AND x.released_at IS NULL) u
$$;

-- The two fields that only the database can judge. Null when both are fine.
CREATE FUNCTION souqak.coupon_errors(store text, given jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'invalid', 'fields', f.wrong) FROM (
        SELECT jsonb_strip_nulls(jsonb_build_object(
            'code', CASE WHEN given->>'code' IS NULL THEN 'invalid' END,
            'products', CASE WHEN EXISTS (
                SELECT FROM jsonb_array_elements_text(given->'products') AS x(id)
                WHERE NOT EXISTS (SELECT FROM souqak.basket_product_identities p
                    WHERE p.product_id = x.id AND p.merchant_id = store)) THEN 'unknown' END)) AS wrong) f
    WHERE f.wrong <> '{}'
$$;

-- The key comes from the form, once. A double click waits for the first request and finds its coupon.
CREATE FUNCTION souqak.create_coupon(request_key uuid, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    new_id text := 'c-' || request_key;
    given jsonb := fields || jsonb_build_object('code', souqak.coupon_code(fields->>'code'));
    wrong jsonb;
    saved souqak.coupons%ROWTYPE;
BEGIN
    IF NOT souqak.may_change_catalog(store, 'vendor.coupon.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    wrong := souqak.coupon_errors(store, given);
    IF wrong IS NOT NULL THEN
        RETURN wrong;
    END IF;

    INSERT INTO souqak.coupons (id, merchant_id, name, code, kind, value, currency,
        minimum_minor, use_limit, person_limit, every_product, starts_on, ends_on)
    VALUES (new_id, store, given->>'name', given->>'code', given->>'kind', (given->>'value')::bigint,
        given->>'currency', (given->>'minimumMinor')::bigint, (given->>'useLimit')::integer,
        (given->>'personLimit')::integer, NOT given ? 'products',
        (given->>'startsOn')::date, (given->>'endsOn')::date)
    ON CONFLICT DO NOTHING RETURNING * INTO saved;
    IF NOT FOUND THEN
        SELECT c.* INTO saved FROM souqak.coupons c
        JOIN souqak.coupon_history h ON h.coupon_id = c.id AND h.action = 'create'
        WHERE c.id = new_id AND c.merchant_id = store AND h.changes = given;
        IF FOUND THEN
            RETURN jsonb_build_object('outcome', 'ok', 'coupon', souqak.coupon_view(saved));
        ELSIF EXISTS (SELECT FROM souqak.coupons c WHERE c.id = new_id) THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN '{"outcome":"invalid","fields":{"code":"taken"}}';
    END IF;
    INSERT INTO souqak.coupon_products (coupon_id, merchant_id, product_id)
    SELECT DISTINCT new_id, store, x FROM jsonb_array_elements_text(given->'products') x;
    INSERT INTO souqak.coupon_history (coupon_id, actor, action, revision, changes)
    VALUES (new_id, souqak.request_user(), 'create', saved.revision, given);
    RETURN jsonb_build_object('outcome', 'ok', 'coupon', souqak.coupon_view(saved));
END
$$;

CREATE FUNCTION souqak.change_coupon(target_id text, expected bigint, step text, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    given jsonb := fields || jsonb_build_object('code', souqak.coupon_code(fields->>'code'));
    required text := CASE step
        WHEN 'edit' THEN 'vendor.coupon.write'
        WHEN 'start' THEN 'vendor.coupon.publish'
        WHEN 'stop' THEN 'vendor.coupon.publish' END;
    saved souqak.coupons%ROWTYPE;
    before jsonb;
    changed jsonb := '{}';
    wrong jsonb;
BEGIN
    IF required IS NULL OR NOT souqak.may_change_catalog(store, required) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The row lock makes a second editor wait, then see the new version. It also waits for an
    -- order that is counting a use right now.
    SELECT * INTO saved FROM souqak.coupons c
    WHERE c.id = target_id AND c.merchant_id = store FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;

    IF step = 'start' THEN
        IF saved.state = 'active' THEN
            RETURN jsonb_build_object('outcome', 'active');
        ELSIF saved.ends_on < souqak.riyadh_day(clock_timestamp()) THEN
            RETURN jsonb_build_object('outcome', 'ended');
        END IF;
        UPDATE souqak.coupons c SET state = 'active', revision = c.revision + 1
        WHERE c.id = target_id RETURNING * INTO saved;
    ELSIF step = 'stop' THEN
        IF saved.state <> 'active' THEN
            RETURN jsonb_build_object('outcome', 'inactive');
        END IF;
        UPDATE souqak.coupons c SET state = 'stopped', revision = c.revision + 1
        WHERE c.id = target_id RETURNING * INTO saved;
    ELSE
        -- Changing what shoppers can use now is publishing too.
        IF saved.state = 'active' AND NOT souqak.may_change_catalog(store, 'vendor.coupon.publish') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        wrong := souqak.coupon_errors(store, given);
        IF wrong IS NOT NULL THEN
            RETURN wrong;
        END IF;
        before := souqak.coupon_fields(saved);
        IF jsonb_strip_nulls(before) = given THEN
            RETURN jsonb_build_object('outcome', 'ok', 'coupon', souqak.coupon_view(saved));
        END IF;
        BEGIN
            DELETE FROM souqak.coupon_products p WHERE p.coupon_id = target_id;
            INSERT INTO souqak.coupon_products (coupon_id, merchant_id, product_id)
            SELECT DISTINCT target_id, store, x FROM jsonb_array_elements_text(given->'products') x;
            UPDATE souqak.coupons c SET name = given->>'name', code = given->>'code', kind = given->>'kind',
                value = (given->>'value')::bigint, currency = given->>'currency',
                minimum_minor = (given->>'minimumMinor')::bigint, use_limit = (given->>'useLimit')::integer,
                person_limit = (given->>'personLimit')::integer, every_product = NOT given ? 'products',
                starts_on = (given->>'startsOn')::date, ends_on = (given->>'endsOn')::date,
                revision = c.revision + 1
            WHERE c.id = target_id RETURNING * INTO saved;
        EXCEPTION WHEN unique_violation THEN
            -- Leaving this block has put the products back.
            RETURN '{"outcome":"invalid","fields":{"code":"taken"}}';
        END;
        SELECT jsonb_object_agg(n.key, jsonb_build_object('from', before->n.key, 'to', n.value)) INTO changed
        FROM jsonb_each(souqak.coupon_fields(saved)) n WHERE n.value IS DISTINCT FROM before->n.key;
    END IF;
    INSERT INTO souqak.coupon_history (coupon_id, actor, action, revision, changes)
    VALUES (target_id, souqak.request_user(), step, saved.revision, changed);
    RETURN jsonb_build_object('outcome', 'ok', 'coupon', souqak.coupon_view(saved));
END
$$;

CREATE FUNCTION souqak.list_coupons(search text, wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.coupon.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS (
            SELECT c.id, c.created_at, v.view
            FROM souqak.coupons c CROSS JOIN LATERAL (SELECT souqak.coupon_view(c) AS view) v
            WHERE c.merchant_id = store AND (wanted IS NULL OR v.view->>'status' = wanted)
              AND (search IS NULL OR strpos(lower(c.name), lower(search)) > 0 OR strpos(c.code, upper(search)) > 0)
        ), shown AS (
            SELECT * FROM found f ORDER BY f.created_at DESC, f.id LIMIT size OFFSET (page - 1)::bigint * size
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
            'total', (SELECT count(*) FROM found),
            'coupons', (SELECT coalesce(jsonb_agg(s.view ORDER BY s.created_at DESC, s.id), '[]') FROM shown s)));
END
$$;

CREATE FUNCTION souqak.read_coupon(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    saved souqak.coupons%ROWTYPE;
BEGIN
    IF NOT souqak.allowed(store, 'vendor.coupon.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.coupons c WHERE c.id = target_id AND c.merchant_id = store;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'coupon', souqak.coupon_view(saved), 'history', (
        SELECT jsonb_agg(jsonb_build_object('actor', h.actor, 'action', h.action,
            'revision', h.revision::text, 'at', souqak.utc_text(h.at), 'changes', h.changes) ORDER BY h.id DESC)
        FROM (SELECT * FROM souqak.coupon_history x WHERE x.coupon_id = target_id
              ORDER BY x.id DESC LIMIT 100) h));
END
$$;

-- The orders of this store that took a coupon. The customer's name and the state of the order
-- belong to the orders. Null as the target: every coupon of the store.
CREATE FUNCTION souqak.list_coupon_uses(target_id text, search text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.coupon.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS (
            SELECT * FROM souqak.coupon_uses u
            WHERE u.merchant_id = store AND (target_id IS NULL OR u.coupon_id = target_id)
              AND (search IS NULL OR strpos(lower(u.order_id), lower(search)) > 0 OR strpos(u.code, upper(search)) > 0)
        ), shown AS (
            SELECT * FROM found f ORDER BY f.id DESC LIMIT size OFFSET (page - 1)::bigint * size
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
            'total', (SELECT count(*) FROM found),
            'uses', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'orderId', s.order_id, 'couponId', s.coupon_id, 'code', s.code, 'kind', s.kind, 'value', s.value,
                'currency', s.currency, 'beforeMinor', s.before_minor, 'discountMinor', s.discount_minor,
                'afterMinor', s.before_minor - s.discount_minor, 'usedAt', souqak.utc_text(s.used_at),
                'released', s.released_at IS NOT NULL) ORDER BY s.id DESC), '[]') FROM shown s)));
END
$$;

-- The person's own basket at today's selling price, all of it or only the ticked slugs. This is the
-- one place that knows a price for the check. When an option gets its own price, change it here.
CREATE FUNCTION souqak.coupon_basket(picked text[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('line', i.slug, 'productId', i.product_id,
        'amountMinor', c.price_halalas * i.quantity) ORDER BY i.product_id COLLATE "C"), '[]')
    FROM souqak.shopper_items i
    JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    WHERE i.account_id = souqak.request_user() AND i.quantity IS NOT NULL
      AND (picked IS NULL OR i.slug = ANY (picked))
$$;

CREATE FUNCTION souqak.check_coupon(typed text, picked text[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    basket jsonb := souqak.coupon_basket(picked);
    ids text[] := ARRAY(
        SELECT c.id FROM souqak.coupons c WHERE c.code = souqak.coupon_code(typed) AND c.state <> 'draft'
          AND c.merchant_id IN (SELECT p.merchant_id FROM jsonb_to_recordset(basket) AS l("productId" text)
              JOIN souqak.basket_product_identities p ON p.product_id = l."productId"));
    taken jsonb;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.coupon.use') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'value', c.value, 'currency', c.currency,
        'discountMinor', w.discount_minor, 'lines', w.lines) ORDER BY c.id)
    INTO taken
    FROM souqak.weigh_coupons(ids, person, basket, clock_timestamp()) w JOIN souqak.coupons c USING (id)
    WHERE w.refusal IS NULL;
    IF taken IS NULL THEN
        RETURN souqak.coupon_refusal(ids, person, basket, clock_timestamp());
    END IF;
    RETURN souqak.coupon_answer(basket, taken);
END
$$;

REVOKE ALL ON FUNCTION souqak.riyadh_day(timestamptz), souqak.utc_text(timestamptz), souqak.coupon_code(text),
    souqak.coupon_shares(text,bigint,bigint[]), souqak.weigh_coupons(text[],text,jsonb,timestamptz),
    souqak.coupon_refusal(text[],text,jsonb,timestamptz), souqak.coupon_answer(jsonb,jsonb),
    souqak.use_coupon_at(text,text,jsonb,timestamptz), souqak.use_coupon(text,text,jsonb),
    souqak.release_coupon(text), souqak.coupon_fields(souqak.coupons), souqak.coupon_view(souqak.coupons),
    souqak.coupon_errors(text,jsonb), souqak.create_coupon(uuid,jsonb),
    souqak.change_coupon(text,bigint,text,jsonb), souqak.list_coupons(text,text,integer,integer),
    souqak.read_coupon(text), souqak.list_coupon_uses(text,text,integer,integer),
    souqak.coupon_basket(text[]), souqak.check_coupon(text,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.create_coupon(uuid,jsonb), souqak.change_coupon(text,bigint,text,jsonb),
    souqak.list_coupons(text,text,integer,integer), souqak.read_coupon(text),
    souqak.list_coupon_uses(text,text,integer,integer) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.check_coupon(text,text[]) TO sq_shopper;

COMMIT;
