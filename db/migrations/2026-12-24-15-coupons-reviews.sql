-- Coupons and product reviews. Apply after the permissions and product management migrations,
-- under the same migration owner. The tables have no grants: only the functions here reach them.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.coupon.read', 'business'),
    ('vendor.coupon.write', 'business'),
    ('vendor.coupon.publish', 'business'),
    ('vendor.review.answer', 'business'),
    ('shopper.coupon.use', 'shopper'),
    ('shopper.review.write', 'shopper'),
    ('shopper.review.vote', 'shopper'),
    ('staff.review.hide', 'staff');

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

-- The store is the one the server named for this request. The lock gives a change and a right that is
-- withdrawn at the same moment a clear order.
CREATE FUNCTION souqak.may_act_for_store(permission text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    PERFORM FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = store AND s.active
    FOR SHARE OF m, s;
    RETURN FOUND AND souqak.allowed(store, permission);
END
$$;

-- The functions that a list calls for every row are plpgsql, which keeps its plan between calls.
CREATE FUNCTION souqak.riyadh_day(moment timestamptz) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (moment AT TIME ZONE 'Asia/Riyadh')::date;
END
$$;

CREATE FUNCTION souqak.review_time(moment timestamptz) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
END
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

-- A person may try only so many unknown codes in a while. Not decided by the owner yet.
CREATE TABLE souqak.coupon_try_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    wrong_codes integer NOT NULL DEFAULT 10 CHECK (wrong_codes BETWEEN 1 AND 1000),
    window_minutes integer NOT NULL DEFAULT 15 CHECK (window_minutes BETWEEN 1 AND 1440)
);
INSERT INTO souqak.coupon_try_settings DEFAULT VALUES;
-- Each code once for each person: a page that refreshes does not count again. A code that gave a
-- discount is remembered, so that the limit never stands between a person and an accepted code.
CREATE TABLE souqak.coupon_tries (
    person_id text NOT NULL REFERENCES souqak.identities,
    code text NOT NULL,
    accepted boolean NOT NULL,
    at timestamptz NOT NULL,
    PRIMARY KEY (person_id, code)
);
ALTER TABLE souqak.coupon_try_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.coupon_tries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.coupon_try_settings, souqak.coupon_tries
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Held until the transaction ends, so that two requests of one person count one after the other.
-- Take it before a block that is rolled back: a lock taken inside goes with it.
CREATE FUNCTION souqak.lock_coupon_tries() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('souqak.coupon_tries:' || souqak.request_user(), 0));
END
$$;

-- Milliseconds this person must wait before this code is looked up, or null: it may be now.
CREATE FUNCTION souqak.coupon_wait(typed text) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    setting souqak.coupon_try_settings%ROWTYPE;
    moment timestamptz := clock_timestamp();
    oldest timestamptz;
BEGIN
    SELECT * INTO setting FROM souqak.coupon_try_settings;
    IF EXISTS (SELECT FROM souqak.coupon_tries t WHERE t.person_id = person AND t.accepted
        AND t.code = souqak.coupon_code(typed) AND t.at > moment - interval '1 day') THEN
        RETURN NULL;
    END IF;
    -- The wrong code that has to drop out of the window before there is room for another.
    SELECT t.at INTO oldest FROM souqak.coupon_tries t
    WHERE t.person_id = person AND NOT t.accepted AND t.at > moment - make_interval(mins => setting.window_minutes)
    ORDER BY t.at DESC OFFSET setting.wrong_codes - 1 LIMIT 1;
    RETURN ceil(extract(epoch FROM oldest + make_interval(mins => setting.window_minutes) - moment) * 1000);
END
$$;

-- After a code was looked up. Only 'unknown' counts, and only 'ok' is remembered as accepted.
-- Call it outside a block that is rolled back, or nothing is counted.
CREATE FUNCTION souqak.note_coupon_try(typed text, outcome text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    wanted text := souqak.coupon_code(typed);
    moment timestamptz := clock_timestamp();
BEGIN
    -- What is not the shape of a code can never be one, so typing it tells nothing.
    IF wanted IS NULL OR outcome IS NULL OR outcome NOT IN ('ok', 'unknown') THEN
        RETURN;
    END IF;
    DELETE FROM souqak.coupon_tries t USING souqak.coupon_try_settings s
    WHERE t.person_id = person
      AND t.at <= moment - CASE WHEN t.accepted THEN interval '1 day' ELSE make_interval(mins => s.window_minutes) END;
    INSERT INTO souqak.coupon_tries AS t VALUES (person, wanted, outcome = 'ok', moment)
    ON CONFLICT (person_id, code) DO UPDATE SET accepted = true, at = EXCLUDED.at WHERE EXCLUDED.accepted;
END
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
    wait bigint;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.coupon.use') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- After too many unknown codes, the same answer for every code, whether it exists or not.
    PERFORM souqak.lock_coupon_tries();
    wait := souqak.coupon_wait(typed);
    IF wait IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'too_many', 'retryAfterMs', wait);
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
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN jsonb_build_object('name', c.name, 'code', c.code, 'kind', c.kind, 'value', c.value,
        'currency', c.currency, 'startsOn', c.starts_on, 'endsOn', c.ends_on,
        'minimumMinor', c.minimum_minor, 'useLimit', c.use_limit, 'personLimit', c.person_limit,
        'products', CASE WHEN NOT c.every_product THEN (
            SELECT coalesce(jsonb_agg(p.product_id ORDER BY p.product_id COLLATE "C"), '[]')
            FROM souqak.coupon_products p WHERE p.coupon_id = c.id) END);
END
$$;

CREATE FUNCTION souqak.coupon_view(c souqak.coupons) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    today date := souqak.riyadh_day(clock_timestamp());
    times bigint;
    total numeric;
BEGIN
    SELECT count(*), coalesce(sum(x.discount_minor), 0) INTO times, total
    FROM souqak.coupon_uses x WHERE x.coupon_id = c.id AND x.released_at IS NULL;
    RETURN souqak.coupon_fields(c) || jsonb_build_object('id', c.id, 'revision', c.revision::text,
        'used', times, 'discountedMinor', total, 'status', CASE
            WHEN c.state <> 'active' THEN c.state
            WHEN today < c.starts_on THEN 'scheduled'
            WHEN today > c.ends_on THEN 'ended'
            WHEN c.use_limit <= times THEN 'used_up'
            ELSE 'running' END);
END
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
    IF NOT souqak.may_act_for_store('vendor.coupon.write') THEN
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
    IF required IS NULL OR NOT souqak.may_act_for_store(required) THEN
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
        IF saved.state = 'active' AND NOT souqak.may_act_for_store('vendor.coupon.publish') THEN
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
            'revision', h.revision::text, 'at', souqak.review_time(h.at), 'changes', h.changes) ORDER BY h.id DESC)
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
                'afterMinor', s.before_minor - s.discount_minor, 'usedAt', souqak.review_time(s.used_at),
                'released', s.released_at IS NOT NULL) ORDER BY s.id DESC), '[]') FROM shown s)));
END
$$;

-- The person's own basket at today's selling price, all of it or only the ticked lines, chosen and priced
-- as the order does it: souqak.is_ticked and souqak.sale_line. choice is {"lines":[{slug, optionId}]},
-- or {} for everything. A line is named "slug" or "slug:option", which no slug can contain.
-- plpgsql, because the options come in a migration that runs after this one.
CREATE FUNCTION souqak.coupon_basket(choice jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('line', concat_ws(':', i.slug, i.option_id),
            'productId', i.product_id, 'amountMinor', goods.price_halalas * i.quantity)
            ORDER BY i.product_id COLLATE "C", i.option_id COLLATE "C"), '[]')
        FROM souqak.shopper_items i
        JOIN (souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id)
            ON p.id = i.product_id AND p.merchant_id = i.merchant_id AND p.slug = i.slug AND p.published
        CROSS JOIN LATERAL souqak.sale_line(p.id, i.option_id) goods
        WHERE i.account_id = souqak.request_user() AND i.quantity IS NOT NULL
          AND souqak.is_ticked(choice, i.slug, i.option_id) AND goods.state NOT IN ('gone', 'choose'));
END
$$;

CREATE FUNCTION souqak.check_coupon(typed text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    basket jsonb;
    ids text[];
    taken jsonb;
    answer jsonb;
    wait bigint;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.coupon.use') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_coupon_tries();
    wait := souqak.coupon_wait(typed);
    IF wait IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'too_many', 'retryAfterMs', wait);
    END IF;
    basket := souqak.coupon_basket(choice);
    ids := ARRAY(
        SELECT c.id FROM souqak.coupons c WHERE c.code = souqak.coupon_code(typed) AND c.state <> 'draft'
          AND c.merchant_id IN (SELECT p.merchant_id FROM jsonb_to_recordset(basket) AS l("productId" text)
              JOIN souqak.basket_product_identities p ON p.product_id = l."productId"));
    SELECT jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'value', c.value, 'currency', c.currency,
        'discountMinor', w.discount_minor, 'lines', w.lines) ORDER BY c.id)
    INTO taken
    FROM souqak.weigh_coupons(ids, person, basket, clock_timestamp()) w JOIN souqak.coupons c USING (id)
    WHERE w.refusal IS NULL;
    IF taken IS NULL THEN
        answer := souqak.coupon_refusal(ids, person, basket, clock_timestamp());
        -- With nothing in the basket every code is unknown, so there is nothing to guess.
        IF basket <> '[]' THEN
            PERFORM souqak.note_coupon_try(typed, answer->>'outcome');
        END IF;
        RETURN answer;
    END IF;
    PERFORM souqak.note_coupon_try(typed, 'ok');
    taken := souqak.coupon_answer(basket, taken);
    -- The names of the lines go back as the two fields they came from.
    RETURN jsonb_set(taken, '{lines}', (SELECT jsonb_agg(jsonb_build_object('slug', split_part(l->>'line', ':', 1),
        'optionId', nullif(split_part(l->>'line', ':', 2), ''), 'discountMinor', l->'discountMinor') ORDER BY n)
        FROM jsonb_array_elements(taken->'lines') WITH ORDINALITY AS a(l, n)));
END
$$;

REVOKE ALL ON FUNCTION souqak.may_act_for_store(text), souqak.riyadh_day(timestamptz), souqak.review_time(timestamptz), souqak.coupon_code(text),
    souqak.coupon_shares(text,bigint,bigint[]), souqak.weigh_coupons(text[],text,jsonb,timestamptz),
    souqak.coupon_refusal(text[],text,jsonb,timestamptz), souqak.coupon_answer(jsonb,jsonb),
    souqak.use_coupon_at(text,text,jsonb,timestamptz), souqak.use_coupon(text,text,jsonb),
    souqak.release_coupon(text), souqak.coupon_fields(souqak.coupons), souqak.coupon_view(souqak.coupons),
    souqak.coupon_errors(text,jsonb), souqak.create_coupon(uuid,jsonb),
    souqak.change_coupon(text,bigint,text,jsonb), souqak.list_coupons(text,text,integer,integer),
    souqak.read_coupon(text), souqak.list_coupon_uses(text,text,integer,integer),
    souqak.coupon_basket(jsonb), souqak.check_coupon(text,jsonb), souqak.lock_coupon_tries(),
    souqak.coupon_wait(text), souqak.note_coupon_try(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.create_coupon(uuid,jsonb), souqak.change_coupon(text,bigint,text,jsonb),
    souqak.list_coupons(text,text,integer,integer), souqak.read_coupon(text),
    souqak.list_coupon_uses(text,text,integer,integer) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.check_coupon(text,jsonb) TO sq_shopper;

---------------------------------------------------------------------------------------------------
-- Reviews: one for each person and product, by somebody who received it.

CREATE TABLE souqak.reviews (
    id text PRIMARY KEY DEFAULT 'r-' || gen_random_uuid(),
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    person_id text NOT NULL REFERENCES souqak.identities,
    -- The purchase it rests on and what was chosen, copied from the order. No link: the orders have
    -- their own migration.
    order_id text NOT NULL,
    option_ar text,
    option_en text,
    stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
    -- As it was written, in one language. Empty when the person gave stars only.
    body text CHECK (btrim(body) <> '' AND length(body) <= 2000),
    written_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    edited_at timestamptz,
    -- The store answers once.
    answer text CHECK (btrim(answer) <> '' AND length(answer) <= 2000),
    answered_at timestamptz,
    -- Filled while Souqak's staff hide the review. Only they and the author see the reason.
    hidden_reason text CHECK (btrim(hidden_reason) <> '' AND length(hidden_reason) <= 500),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    UNIQUE (person_id, product_id),
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.basket_product_identities (product_id, merchant_id),
    CHECK ((answer IS NULL) = (answered_at IS NULL))
);
CREATE INDEX reviews_shown ON souqak.reviews (product_id, written_at DESC, id) INCLUDE (stars)
    WHERE hidden_reason IS NULL;
CREATE INDEX reviews_by_store ON souqak.reviews (merchant_id, written_at DESC, id);

CREATE TABLE souqak.review_votes (
    review_id text REFERENCES souqak.reviews,
    person_id text REFERENCES souqak.identities,
    helpful boolean NOT NULL,
    PRIMARY KEY (review_id, person_id)
);

CREATE TABLE souqak.review_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    review_id text NOT NULL REFERENCES souqak.reviews,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('write', 'edit', 'answer', 'hide', 'show')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX review_history_by_review ON souqak.review_history (review_id, id);

ALTER TABLE souqak.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.review_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.review_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.reviews, souqak.review_votes, souqak.review_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- How long an author may change a review. Not decided by the owner yet.
CREATE FUNCTION souqak.review_edit_period() RETURNS interval
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT interval '30 days'
$$;

-- The latest order in which this person received this product, or nothing. The orders have their own
-- migration, which runs after this one: plpgsql looks their tables up when this is called.
CREATE FUNCTION souqak.received_purchase(person text, product text)
RETURNS TABLE (order_id text, option_ar text, option_en text)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN QUERY SELECT l.order_id, l.option_ar, l.option_en
    FROM souqak.shopper_orders o
    JOIN souqak.shopper_order_stores s ON s.order_id = o.id
    JOIN souqak.shopper_order_lines l ON l.order_id = s.order_id AND l.merchant_id = s.merchant_id
    WHERE o.account_id = person AND l.product_id = product AND s.received_at IS NOT NULL
    ORDER BY s.received_at DESC, l.order_id, l.line LIMIT 1;
END
$$;

-- Whether this person works at the store that sells, now: as its member, or as a member of another
-- store of the same owner. Who owns a store is written in its team record. A store without that record
-- counts by its own members only. Somebody who left no longer counts.
CREATE FUNCTION souqak.own_store(person text, store text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (
        SELECT FROM souqak.memberships m
        WHERE m.user_id = person AND m.active AND (m.merchant_id = store OR EXISTS (
            SELECT FROM team_private.state here
            CROSS JOIN LATERAL jsonb_array_elements(here.payload->'members') AS owner(member)
            JOIN team_private.state there ON there.merchant_id = m.merchant_id
                AND there.payload->'members' @> jsonb_build_array(
                    jsonb_build_array(owner.member->0, '{"owner":true}'::jsonb))
            WHERE here.merchant_id = store AND owner.member->1->'owner' = 'true')));
END
$$;

-- The language of the first letter, as dir="auto" decides it in a browser.
CREATE FUNCTION souqak.text_language(words text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN CASE WHEN substring(words FROM '[A-Za-z\u00C0-\u024F\u0600-\u06FF]') ~ '[\u0600-\u06FF]' THEN 'ar'
        WHEN words IS NOT NULL THEN 'en' END;
END
$$;

-- One review as everybody may see it, with the reader's own vote. Never who wrote it.
CREATE FUNCTION souqak.review_view(r souqak.reviews, reader text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    helped bigint;
    others bigint;
    own_vote boolean;
BEGIN
    SELECT count(*) FILTER (WHERE v.helpful), count(*) FILTER (WHERE NOT v.helpful),
        bool_or(v.helpful) FILTER (WHERE v.person_id = reader)
    INTO helped, others, own_vote FROM souqak.review_votes v WHERE v.review_id = r.id;
    RETURN jsonb_build_object('id', r.id, 'stars', r.stars, 'text', r.body,
        'language', souqak.text_language(r.body), 'optionAr', r.option_ar, 'optionEn', r.option_en,
        'writtenAt', souqak.review_time(r.written_at), 'editedAt', souqak.review_time(r.edited_at),
        'answer', CASE WHEN r.answer IS NOT NULL THEN jsonb_build_object('text', r.answer,
            'language', souqak.text_language(r.answer), 'at', souqak.review_time(r.answered_at)) END,
        'helpful', helped, 'notHelpful', others, 'vote', own_vote, 'revision', r.revision::text,
        -- No public name is decided, so the screen says "Verified buyer". Nothing else about the person,
        -- not even the name of a file: only what a picture needs to be shown.
        'name', NULL, 'photos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'width', f.width,
            'height', f.height) ORDER BY f.position), '[]') FROM souqak.files f
            WHERE f.purpose = 'review-picture' AND f.parent_id = r.id AND f.scan = 'clean'));
END
$$;

CREATE FUNCTION souqak.own_review(r souqak.reviews) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN souqak.review_view(r, r.person_id) || jsonb_build_object('hiddenReason', r.hidden_reason,
        'files', souqak.files_of(NULL, 'review-picture', r.id), 'editableUntil', souqak.review_time(r.written_at + souqak.review_edit_period()));
END
$$;

-- For everybody. The average and the counts are those of the whole product, whatever is filtered.
-- They count every rating. The list holds the ones with text.
CREATE FUNCTION souqak.list_reviews(product_slug text, wanted integer, sort text, page integer, size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    product text := (SELECT c.product_id FROM souqak.shopper_catalog c WHERE c.slug = product_slug);
    mine souqak.reviews%ROWTYPE;
BEGIN
    IF product IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    SELECT * INTO mine FROM souqak.reviews r WHERE r.person_id = person AND r.product_id = product;
    RETURN (
        WITH found AS (
            SELECT r, row_number() OVER (ORDER BY CASE sort
                WHEN 'highest' THEN -r.stars
                WHEN 'lowest' THEN r.stars
                WHEN 'helpful' THEN -(SELECT count(*) FROM souqak.review_votes v
                    WHERE v.review_id = r.id AND v.helpful) END, r.written_at DESC, r.id) AS place
            FROM souqak.reviews r
            WHERE r.product_id = product AND r.hidden_reason IS NULL AND r.body IS NOT NULL
              AND (wanted IS NULL OR r.stars = wanted)
        ), shown AS (
            SELECT * FROM found f ORDER BY f.place LIMIT size OFFSET (page - 1)::bigint * size
        )
        SELECT jsonb_build_object('outcome', 'ok',
            'average', round(avg(r.stars), 1), 'ratings', count(*), 'reviews', count(r.body),
            'stars', jsonb_build_object('1', count(*) FILTER (WHERE r.stars = 1),
                '2', count(*) FILTER (WHERE r.stars = 2), '3', count(*) FILTER (WHERE r.stars = 3),
                '4', count(*) FILTER (WHERE r.stars = 4), '5', count(*) FILTER (WHERE r.stars = 5)),
            'page', page, 'size', size, 'total', (SELECT count(*) FROM found),
            'list', (SELECT coalesce(jsonb_agg(souqak.review_view(s.r, person) ORDER BY s.place), '[]') FROM shown s),
            'mine', CASE WHEN person IS NOT NULL THEN jsonb_build_object(
                'review', CASE WHEN mine.id IS NOT NULL THEN souqak.own_review(mine) END,
                'mayWrite', mine.id IS NULL
                    AND NOT souqak.own_store(person,
                        (SELECT c.merchant_id FROM souqak.shopper_catalog c WHERE c.product_id = product LIMIT 1))
                    AND EXISTS (SELECT FROM souqak.received_purchase(person, product))) END)
        FROM souqak.reviews r WHERE r.product_id = product AND r.hidden_reason IS NULL);
END
$$;

-- photos are the person's own uploaded drafts. Later changes of them go through the file routes.
CREATE FUNCTION souqak.write_review(product_slug text, given_stars integer, words text, photos text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    product record;
    bought record;
    saved souqak.reviews%ROWTYPE;
    refusal text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.review.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT c.product_id, c.merchant_id INTO product FROM souqak.shopper_catalog c WHERE c.slug = product_slug;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF souqak.own_store(person, product.merchant_id) THEN
        RETURN jsonb_build_object('outcome', 'own');
    END IF;
    SELECT * INTO bought FROM souqak.received_purchase(person, product.product_id);
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'not_received');
    END IF;
    BEGIN
        INSERT INTO souqak.reviews (product_id, merchant_id, person_id, order_id, option_ar, option_en, stars, body)
        VALUES (product.product_id, product.merchant_id, person,
            bought.order_id, bought.option_ar, bought.option_en, given_stars, words)
        ON CONFLICT (person_id, product_id) DO NOTHING RETURNING * INTO saved;
        IF FOUND THEN
            refusal := souqak.attach_files(NULL, 'review-picture', saved.id, photos);
            IF refusal IS NOT NULL THEN
                RAISE EXCEPTION USING ERRCODE = 'SQ019';
            END IF;
            INSERT INTO souqak.review_history (review_id, actor, action, revision)
            VALUES (saved.id, person, 'write', saved.revision);
            PERFORM souqak.notify('vendor.review.new', saved.id, business => saved.merchant_id,
                permission => 'vendor.review.answer');
        ELSE
            -- A double click gets the review it made. Anything else is an edit, and that needs the version.
            SELECT * INTO saved FROM souqak.reviews r
            WHERE r.person_id = person AND r.product_id = product.product_id;
            IF (saved.stars, saved.body) IS DISTINCT FROM (given_stars, words) THEN
                RETURN jsonb_build_object('outcome', 'exists');
            END IF;
        END IF;
    EXCEPTION WHEN SQLSTATE 'SQ019' THEN
        -- Leaving this block has taken the review back.
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', jsonb_build_object('photos',
            CASE refusal WHEN 'missing' THEN 'unknown' ELSE 'invalid' END));
    END;
    RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.own_review(saved));
END
$$;

CREATE FUNCTION souqak.edit_review(target_id text, expected bigint, given_stars integer, words text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    before souqak.reviews%ROWTYPE;
    saved souqak.reviews%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.review.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO before FROM souqak.reviews r WHERE r.id = target_id AND r.person_id = person FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF souqak.own_store(person, before.merchant_id) THEN
        RETURN jsonb_build_object('outcome', 'own');
    ELSIF before.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', before.revision::text);
    ELSIF before.hidden_reason IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'hidden');
    ELSIF clock_timestamp() >= before.written_at + souqak.review_edit_period() THEN
        RETURN jsonb_build_object('outcome', 'closed');
    ELSIF (before.stars, before.body) IS NOT DISTINCT FROM (given_stars, words) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.own_review(before));
    END IF;
    UPDATE souqak.reviews r SET stars = given_stars, body = words, edited_at = clock_timestamp(),
        revision = r.revision + 1
    WHERE r.id = target_id RETURNING * INTO saved;
    INSERT INTO souqak.review_history (review_id, actor, action, revision, changes)
    SELECT target_id, person, 'edit', saved.revision,
        jsonb_object_agg(c.field, jsonb_build_object('from', c.was, 'to', c.becomes))
    FROM (VALUES ('stars', to_jsonb(before.stars), to_jsonb(saved.stars)),
                 ('text', to_jsonb(before.body), to_jsonb(saved.body))) AS c(field, was, becomes)
    WHERE c.was IS DISTINCT FROM c.becomes;
    RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.own_review(saved));
END
$$;

-- One choice for each person, which can change. Null takes it back.
CREATE FUNCTION souqak.vote_on_review(target_id text, choice boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    target souqak.reviews%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.review.vote') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO target FROM souqak.reviews r WHERE r.id = target_id AND r.hidden_reason IS NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF target.person_id = person OR souqak.own_store(person, target.merchant_id) THEN
        RETURN jsonb_build_object('outcome', 'own');
    ELSIF choice IS NULL THEN
        DELETE FROM souqak.review_votes v WHERE v.review_id = target_id AND v.person_id = person;
    ELSE
        INSERT INTO souqak.review_votes (review_id, person_id, helpful) VALUES (target_id, person, choice)
        ON CONFLICT (review_id, person_id) DO UPDATE SET helpful = EXCLUDED.helpful;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.review_view(target, person));
END
$$;

CREATE FUNCTION souqak.answer_review(target_id text, expected bigint, words text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.reviews%ROWTYPE;
BEGIN
    IF NOT souqak.may_act_for_store('vendor.review.answer') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.reviews r WHERE r.id = target_id
      AND r.merchant_id = current_setting('souqak.merchant_id', true) AND r.hidden_reason IS NULL FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF saved.answer = words THEN
        -- A double click.
        RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.review_view(saved, NULL));
    ELSIF saved.answer IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'answered');
    ELSIF saved.revision IS DISTINCT FROM expected THEN
        -- The author changed the text that this is an answer to.
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    UPDATE souqak.reviews r SET answer = words, answered_at = clock_timestamp(), revision = r.revision + 1
    WHERE r.id = target_id RETURNING * INTO saved;
    INSERT INTO souqak.review_history (review_id, actor, action, revision, changes)
    VALUES (target_id, souqak.request_user(), 'answer', saved.revision, jsonb_build_object('answer', words));
    PERFORM souqak.notify('shop.review.answered', saved.id, person => saved.person_id);
    RETURN jsonb_build_object('outcome', 'ok', 'review', souqak.review_view(saved, NULL));
END
$$;

-- With a reason the review is hidden, without one it is shown again.
CREATE FUNCTION souqak.hide_review(target_id text, expected bigint, reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.reviews%ROWTYPE;
BEGIN
    -- The lock gives this and a withdrawal of the right a clear order.
    PERFORM FROM souqak.staff s WHERE s.user_id = souqak.request_user() FOR SHARE;
    IF NOT souqak.staff_allowed('staff.review.hide') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.reviews r WHERE r.id = target_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF saved.hidden_reason IS DISTINCT FROM reason THEN
        IF saved.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;
        UPDATE souqak.reviews r SET hidden_reason = reason, revision = r.revision + 1
        WHERE r.id = target_id RETURNING * INTO saved;
        INSERT INTO souqak.review_history (review_id, actor, action, revision, changes)
        VALUES (target_id, souqak.request_user(), CASE WHEN reason IS NULL THEN 'show' ELSE 'hide' END,
            saved.revision, jsonb_strip_nulls(jsonb_build_object('reason', reason)));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'review',
        souqak.review_view(saved, NULL) || jsonb_build_object('hiddenReason', saved.hidden_reason));
END
$$;

-- Newest first: for a store its own without the hidden ones, for the staff (no store) all of them.
CREATE FUNCTION souqak.review_page(store text, state text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        WITH found AS (
            SELECT r, row_number() OVER (ORDER BY r.written_at DESC, r.id) AS place FROM souqak.reviews r
            WHERE (store IS NULL OR (r.merchant_id = store AND r.hidden_reason IS NULL)) AND CASE state
                WHEN 'waiting' THEN r.answer IS NULL AND r.body IS NOT NULL
                WHEN 'answered' THEN r.answer IS NOT NULL
                WHEN 'hidden' THEN r.hidden_reason IS NOT NULL
                ELSE true END
        ), shown AS (
            SELECT * FROM found f ORDER BY f.place LIMIT size OFFSET (page - 1)::bigint * size
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
            'total', (SELECT count(*) FROM found),
            'reviews', coalesce(jsonb_agg(souqak.review_view(s.r, NULL) || jsonb_build_object(
                'product', jsonb_build_object('slug', p.slug, 'nameAr', p.name_ar, 'nameEn', p.name_en),
                'hiddenReason', (s.r).hidden_reason) ORDER BY s.place), '[]'))
        FROM shown s JOIN souqak.products p ON p.id = (s.r).product_id);
END
$$;

CREATE FUNCTION souqak.list_store_reviews(state text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.review.answer') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN souqak.review_page(store, state, page, size);
END
$$;

CREATE FUNCTION souqak.list_all_reviews(state text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.review.hide') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN souqak.review_page(NULL, state, page, size);
END
$$;

CREATE FUNCTION souqak.read_review(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.reviews%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.review.hide') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.reviews r WHERE r.id = target_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'review', souqak.review_view(saved, NULL) || jsonb_build_object('hiddenReason', saved.hidden_reason),
        'history', (SELECT jsonb_agg(jsonb_build_object('actor', h.actor, 'action', h.action,
            'revision', h.revision::text, 'at', souqak.review_time(h.at), 'changes', h.changes) ORDER BY h.id DESC)
            FROM souqak.review_history h WHERE h.review_id = target_id));
END
$$;

-- Whether the one who asks may open this review: its author always, and while it is shown a member who
-- may answer it. The notices ask this before they lead anybody there.
CREATE FUNCTION souqak.may_open_review(target_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.reviews r WHERE r.id = target_id
        AND (r.person_id = souqak.request_user()
             OR (r.hidden_reason IS NULL AND r.merchant_id = current_setting('souqak.merchant_id', true)
                 AND souqak.allowed(r.merchant_id, 'vendor.review.answer'))));
END
$$;

-- For the store pages: the exact average and counts over every product of a store. The average is null
-- while nobody has rated. Call it from a SECURITY DEFINER function; no role of the app may.
CREATE FUNCTION souqak.store_rating(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT jsonb_build_object('average', round(avg(r.stars), 1), 'ratings', count(*),
            'reviews', count(r.body), 'stars', jsonb_build_object('1', count(*) FILTER (WHERE r.stars = 1),
                '2', count(*) FILTER (WHERE r.stars = 2), '3', count(*) FILTER (WHERE r.stars = 3),
                '4', count(*) FILTER (WHERE r.stars = 4), '5', count(*) FILTER (WHERE r.stars = 5)))
        FROM souqak.reviews r WHERE r.merchant_id = store AND r.hidden_reason IS NULL);
END
$$;

-- Buyer photos (piece 7). They belong to the person, and everybody sees them while the review is shown.
CREATE FUNCTION souqak.review_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.reviews%ROWTYPE;
BEGIN
    IF store_id IS NOT NULL THEN
        RETURN false;
    ELSIF step IN ('public', 'read') THEN
        IF EXISTS (SELECT FROM souqak.reviews r JOIN souqak.products p ON p.id = r.product_id
            JOIN souqak.open_shops s ON s.id = p.merchant_id
            WHERE r.id = parent AND r.hidden_reason IS NULL AND p.published) THEN
            RETURN true;
        END IF;
        RETURN step = 'read' AND (souqak.staff_allowed('staff.review.hide') OR EXISTS (
            SELECT FROM souqak.reviews r WHERE r.id = parent AND r.person_id = souqak.request_user()));
    ELSIF step NOT IN ('add', 'change') OR NOT souqak.shopper_allowed('shopper.review.write') THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN step = 'add';
    END IF;
    -- As long as the author may still change the words.
    SELECT * INTO saved FROM souqak.reviews r
    WHERE r.id = parent AND r.person_id = souqak.request_user() FOR SHARE;
    RETURN FOUND AND saved.hidden_reason IS NULL
        AND NOT souqak.own_store(saved.person_id, saved.merchant_id)
        AND clock_timestamp() < saved.written_at + souqak.review_edit_period();
END
$$;

INSERT INTO souqak.file_purposes (name, owner_kind, media_types, max_bytes, max_files, max_owner_bytes,
    read_permissions, write_permissions, gate, public)
VALUES ('review-picture', 'person', '{image/jpeg,image/png,image/gif}', 10485760, 5, 524288000,
    '{shopper.review.write}', '{shopper.review.write}', 'souqak.review_files', true);

-- The product cards show the average of the reviews. A product without one keeps the rating it has.
-- Only this column is rewritten, so that what another migration changes in the view stays.
DO $$
DECLARE
    before text := pg_get_viewdef('souqak.public_catalog'::regclass);
BEGIN
    IF array_length(string_to_array(before, 'p.rating'), 1) IS DISTINCT FROM 2 THEN
        RAISE EXCEPTION 'Unexpected rating in souqak.public_catalog';
    END IF;
    EXECUTE 'CREATE OR REPLACE VIEW souqak.public_catalog WITH (security_barrier = true) AS '
        || replace(before, 'p.rating', 'coalesce((SELECT round(avg(r.stars), 1) FROM souqak.reviews r '
        || 'WHERE r.product_id = p.id AND r.hidden_reason IS NULL), p.rating) AS rating');
END
$$;

REVOKE ALL ON FUNCTION souqak.review_edit_period(), souqak.received_purchase(text,text), souqak.text_language(text),
    souqak.own_store(text,text), souqak.review_view(souqak.reviews,text), souqak.own_review(souqak.reviews),
    souqak.list_reviews(text,integer,text,integer,integer), souqak.write_review(text,integer,text,text[]),
    souqak.edit_review(text,bigint,integer,text), souqak.vote_on_review(text,boolean),
    souqak.answer_review(text,bigint,text), souqak.hide_review(text,bigint,text),
    souqak.review_page(text,text,integer,integer), souqak.list_store_reviews(text,integer,integer),
    souqak.list_all_reviews(text,integer,integer), souqak.read_review(text),
    souqak.may_open_review(text), souqak.store_rating(text), souqak.review_files(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.list_reviews(text,integer,text,integer,integer) TO sq_guest;
GRANT EXECUTE ON FUNCTION souqak.write_review(text,integer,text,text[]), souqak.edit_review(text,bigint,integer,text),
    souqak.vote_on_review(text,boolean), souqak.may_open_review(text) TO sq_shopper;
GRANT EXECUTE ON FUNCTION souqak.answer_review(text,bigint,text), souqak.list_store_reviews(text,integer,integer),
    souqak.hide_review(text,bigint,text), souqak.list_all_reviews(text,integer,integer),
    souqak.read_review(text) TO sq_member;

COMMIT;
