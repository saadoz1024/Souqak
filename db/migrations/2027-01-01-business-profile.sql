-- The public profile of a supplier or a factory, written by its owner. Apply after the opening of a store, under
-- the same migration owner.
--
-- Souqak's approval makes a private draft. Nobody else can find the business before the owner has filled in what is
-- required and agreed to be listed. The rule of 2026-12-13-directory-reconsent.sql stays: the owner agrees to one
-- exact version, and every later change hides the profile until the owner agrees again.
--
--   directory.drafts    what the owner writes, may be incomplete, read by nobody else
--   directory.profiles  what others see: only a complete version that the owner agreed to
--
-- `active` in directory.profiles is Souqak's: false stops the profile, whatever the owner does.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('supplier.profile.read', 'business'), ('supplier.profile.write', 'business'), ('supplier.profile.list', 'business'),
    ('factory.profile.read', 'business'), ('factory.profile.write', 'business'), ('factory.profile.list', 'business'),
    ('vendor.supplier.read', 'business'), ('supplier.factory.read', 'business');

-- Nobody rates suppliers yet, and a number that nobody gave may not be shown. So the rating may be null.
DO $$
DECLARE
    before text := pg_get_functiondef('directory.project(text,jsonb)'::regprocedure);
    place text := 'IF (jsonb_typeof(p->''rating'') = ''number''';
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in directory.project';
    END IF;
    EXECUTE replace(before, place, 'IF (p->''rating'' = ''null'' OR jsonb_typeof(p->''rating'') = ''number''');
END
$$;

-- Both languages are there as texts. In a draft one of them may still be empty.
CREATE FUNCTION directory.draft_label(v jsonb, full_only boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(CASE WHEN jsonb_typeof(v) = 'object' THEN
        jsonb_typeof(v->'ar') = 'string' AND jsonb_typeof(v->'en') = 'string' AND v - 'ar' - 'en' = '{}'
        AND length(v->>'ar') <= 100 AND length(v->>'en') <= 100
        AND (NOT full_only OR (v->>'ar' ~ '[^[:space:]]' AND v->>'en' ~ '[^[:space:]]')) END, false)
$$;

CREATE FUNCTION directory.draft_labels(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(v) = 'array' THEN jsonb_array_length(v) <= 20
        AND NOT EXISTS (SELECT FROM jsonb_array_elements(v) AS l(one) WHERE NOT directory.draft_label(l.one, true))
        ELSE false END
$$;

CREATE FUNCTION directory.draft_number(v jsonb, least_one numeric, most numeric) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(v) = 'number'
        THEN v::numeric BETWEEN least_one AND most AND trunc(v::numeric) = v::numeric ELSE false END
$$;

-- Every field that is there has the right form, and no other field is there.
CREATE FUNCTION directory.draft_ok(kind text, f jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(f) = 'object' THEN
        (NOT f ? 'name' OR directory.draft_label(f->'name', false))
        AND (NOT f ? 'city' OR directory.draft_label(f->'city', false))
        AND (NOT f ? 'products' OR directory.draft_labels(f->'products'))
        AND CASE kind
            WHEN 'supplier' THEN f - ARRAY['name', 'city', 'products', 'category', 'minimumHalalas'] = '{}'
                AND (NOT f ? 'category' OR directory.draft_label(f->'category', false))
                AND (NOT f ? 'minimumHalalas' OR directory.draft_number(f->'minimumHalalas', 0, 100000000000))
            WHEN 'factory' THEN f - ARRAY['name', 'city', 'products', 'capabilities', 'leadDays', 'minimumUnits'] = '{}'
                AND (NOT f ? 'capabilities' OR directory.draft_labels(f->'capabilities'))
                AND (NOT f ? 'leadDays' OR directory.draft_number(f->'leadDays', 1, 365))
                AND (NOT f ? 'minimumUnits' OR directory.draft_number(f->'minimumUnits', 1, 10000000))
            ELSE false END
        ELSE false END
$$;

CREATE TABLE directory.drafts (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    kind text NOT NULL CHECK (kind IN ('supplier', 'factory')),
    -- The name of the profile in every address. It never says which store it is, and never changes.
    public_id text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
    fields jsonb NOT NULL DEFAULT '{}',
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    CHECK (directory.draft_ok(kind, fields))
);
ALTER TABLE directory.drafts ENABLE ROW LEVEL SECURITY;

-- The application asks for the name in one language, so its letters say which one.
CREATE FUNCTION directory.first_fields(label text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN btrim(coalesce(label, '')) = '' OR length(label) > 100 THEN '{}'::jsonb
        WHEN label ~ '[\u0600-\u06FF]' THEN jsonb_build_object('name', jsonb_build_object('ar', label, 'en', ''))
        ELSE jsonb_build_object('name', jsonb_build_object('ar', '', 'en', label)) END
$$;

-- Souqak's approval makes the store, and with it the draft.
CREATE FUNCTION directory.begin_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO directory.drafts (merchant_id, kind, fields)
    VALUES (NEW.id, NEW.kind, directory.first_fields(NEW.label));
    RETURN NULL;
END
$$;
CREATE TRIGGER begin_draft AFTER INSERT ON souqak.stores
    FOR EACH ROW WHEN (NEW.kind IN ('supplier', 'factory')) EXECUTE FUNCTION directory.begin_draft();

-- Businesses from before this file. A profile that the database owner entered goes on under its own id, but nobody
-- sees it until the owner of the business has agreed to it. An old yes was not theirs.
UPDATE directory.profiles SET listed = false WHERE listed;
INSERT INTO directory.drafts (merchant_id, kind, public_id, fields)
SELECT s.id, s.kind, coalesce(p.item->>'id', gen_random_uuid()::text),
    CASE WHEN directory.draft_ok(s.kind, p.item - 'id' - 'rating') THEN p.item - 'id' - 'rating'
        ELSE directory.first_fields(s.label) END
FROM souqak.stores s LEFT JOIN directory.profiles p ON p.merchant_id = s.id AND p.kind = s.kind
WHERE s.kind IN ('supplier', 'factory');

-- What the profile still needs before it can be listed, in the order a page shows it.
CREATE FUNCTION directory.draft_missing(d directory.drafts) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(c.field ORDER BY c.position) FILTER (WHERE NOT c.done), '[]')
    FROM (VALUES
        (1, 'both', 'name', directory.draft_label(d.fields->'name', true)),
        (2, 'both', 'city', directory.draft_label(d.fields->'city', true)),
        (3, 'supplier', 'category', directory.draft_label(d.fields->'category', true)),
        (4, 'supplier', 'minimumHalalas', d.fields ? 'minimumHalalas'),
        (5, 'factory', 'capabilities', coalesce(jsonb_array_length(d.fields->'capabilities'), 0) > 0),
        (6, 'factory', 'leadDays', d.fields ? 'leadDays'),
        (7, 'factory', 'minimumUnits', d.fields ? 'minimumUnits')
    ) AS c(position, side, field, done) WHERE c.side IN ('both', d.kind)
$$;

CREATE FUNCTION directory.draft_view(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('kind', d.kind, 'publicId', coalesce(p.item->>'id', d.public_id), 'fields', d.fields,
        'revision', d.revision::text, 'missing', directory.draft_missing(d),
        'listed', coalesce(p.listed AND p.active AND s.active, false), 'stopped', NOT coalesce(p.active, true))
    FROM directory.drafts d JOIN souqak.stores s ON s.id = d.merchant_id
    LEFT JOIN directory.profiles p ON p.merchant_id = d.merchant_id AND p.kind = d.kind
    WHERE d.merchant_id = owner_id
$$;

-- The right carries the kind of the business, so a supplier's right opens nothing at a factory.
CREATE FUNCTION directory.draft_right(owner_id text, step text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((SELECT d.kind FROM directory.drafts d WHERE d.merchant_id = owner_id), 'none') || '.profile.' || step
$$;

CREATE FUNCTION service_private.read_business_profile(owner_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, directory.draft_right(owner_id, 'read')) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'profile', directory.draft_view(owner_id));
END
$$;

-- Changes the fields that are given. Null takes one out. A real change hides the profile until the owner agrees again.
CREATE FUNCTION service_private.save_business_profile(owner_id text, expected bigint, given jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved directory.drafts%ROWTYPE;
    wanted jsonb;
BEGIN
    IF NOT souqak.may_change_store(owner_id, directory.draft_right(owner_id, 'write')) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM directory.drafts d WHERE d.merchant_id = owner_id FOR UPDATE;
    wanted := jsonb_strip_nulls(saved.fields || given);
    -- A second click finds its own fields and changes nothing.
    IF wanted <> saved.fields THEN
        IF saved.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;
        UPDATE directory.drafts d SET fields = wanted, revision = d.revision + 1 WHERE d.merchant_id = owner_id;
        UPDATE directory.profiles p SET listed = false
        WHERE p.merchant_id = owner_id AND p.kind = saved.kind AND p.listed;
        PERFORM souqak.add_setting_line(owner_id, 'profile', owner_id, 'save', saved.revision + 1,
            jsonb_build_object('fields', (SELECT jsonb_agg(k ORDER BY k) FROM jsonb_object_keys(given) AS k),
                'hidden', FOUND));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'profile', directory.draft_view(owner_id));
END
$$;

-- "list" is the owner's yes to exactly the version they saw. "unlist" takes it back at once, whatever changed since.
CREATE FUNCTION service_private.list_business_profile(owner_id text, wanted boolean, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved directory.drafts%ROWTYPE;
    shown directory.profiles%ROWTYPE;
    content jsonb;
BEGIN
    IF wanted IS NULL OR NOT souqak.may_change_store(owner_id, directory.draft_right(owner_id, 'list')) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM directory.drafts d WHERE d.merchant_id = owner_id FOR UPDATE;
    SELECT * INTO shown FROM directory.profiles p WHERE p.merchant_id = owner_id AND p.kind = saved.kind FOR UPDATE;
    IF NOT wanted THEN
        IF shown.listed THEN
            UPDATE directory.profiles p SET listed = false WHERE p.merchant_id = owner_id AND p.kind = saved.kind;
            PERFORM souqak.add_setting_line(owner_id, 'profile', owner_id, 'unlist', saved.revision, '{}');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'profile', directory.draft_view(owner_id));
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF NOT coalesce(shown.active, true) THEN
        RETURN '{"outcome":"closed"}';
    END IF;
    IF directory.draft_missing(saved) <> '[]' THEN
        RETURN jsonb_build_object('outcome', 'not_ready', 'missing', directory.draft_missing(saved));
    END IF;
    content := jsonb_build_object('products', '[]'::jsonb) || saved.fields
        || jsonb_build_object('id', coalesce(shown.item->>'id', saved.public_id));
    -- An old rating never goes on: the owner did not see it, and nobody gave it.
    IF saved.kind = 'supplier' THEN
        content := content || '{"rating":null}';
    END IF;
    IF NOT coalesce(shown.listed AND shown.profile = content, false) THEN
        INSERT INTO directory.profiles AS p (merchant_id, kind, profile, active) VALUES (owner_id, saved.kind, content, true)
        ON CONFLICT (merchant_id, kind) DO UPDATE SET profile = excluded.profile;
        -- The draft is locked, so the version that the trigger just made is the one the owner saw.
        UPDATE directory.profiles p SET listed = true, approved_revision = p.revision
        WHERE p.merchant_id = owner_id AND p.kind = saved.kind;
        PERFORM souqak.add_setting_line(owner_id, 'profile', owner_id, 'list', saved.revision, '{}');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'profile', directory.draft_view(owner_id));
END
$$;

-- What a vendor sees of suppliers, and a supplier of factories: only the listed profiles, never the store's id.
CREATE FUNCTION directory.partner_right(wanted text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE wanted WHEN 'supplier' THEN 'vendor.supplier.read' WHEN 'factory' THEN 'supplier.factory.read' ELSE 'none' END
$$;

CREATE VIEW directory.listed_profiles AS
    SELECT p.kind, p.item FROM directory.profiles p JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE p.active AND p.listed AND s.active;

CREATE FUNCTION service_private.list_partners(owner_id text, wanted text, search text, page integer, size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
    result jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, directory.partner_right(wanted)) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- The words that people see: names, city, category, products and abilities. Never the field names.
    WITH found AS (
        SELECT p.item FROM directory.listed_profiles p
        WHERE p.kind = wanted AND (search IS NULL OR EXISTS (
            SELECT FROM jsonb_path_query(p.item, '$.**.ar') AS t(word) WHERE strpos(lower(t.word #>> '{}'), lower(search)) > 0
            UNION ALL
            SELECT FROM jsonb_path_query(p.item, '$.**.en') AS t(word) WHERE strpos(lower(t.word #>> '{}'), lower(search)) > 0))
    ), part AS (
        SELECT f.item FROM found f ORDER BY lower(f.item->'name'->>'en'), f.item->>'id'
        LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each
    )
    SELECT jsonb_build_object('outcome', 'ok', 'total', (SELECT count(*) FROM found), 'page', page, 'size', rows_each,
        'items', (SELECT coalesce(jsonb_agg(p.item ORDER BY lower(p.item->'name'->>'en'), p.item->>'id'), '[]') FROM part p))
    INTO result;
    RETURN result;
END
$$;

CREATE FUNCTION service_private.read_partner(owner_id text, wanted text, public_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    found_item jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, directory.partner_right(wanted)) THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT p.item INTO found_item FROM directory.listed_profiles p WHERE p.kind = wanted AND p.item->>'id' = public_id;
    RETURN CASE WHEN found_item IS NULL THEN '{"outcome":"missing"}'::jsonb
        ELSE jsonb_build_object('outcome', 'ok', 'item', found_item) END;
END
$$;

REVOKE ALL ON directory.drafts, directory.listed_profiles FROM PUBLIC;
REVOKE ALL ON FUNCTION directory.draft_label(jsonb, boolean), directory.draft_labels(jsonb),
    directory.draft_number(jsonb, numeric, numeric), directory.draft_ok(text, jsonb), directory.first_fields(text),
    directory.begin_draft(), directory.draft_missing(directory.drafts), directory.draft_view(text),
    directory.draft_right(text, text), directory.partner_right(text), service_private.read_business_profile(text),
    service_private.save_business_profile(text, bigint, jsonb), service_private.list_business_profile(text, boolean, bigint),
    service_private.list_partners(text, text, text, integer, integer), service_private.read_partner(text, text, text)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.read_business_profile(text),
    service_private.save_business_profile(text, bigint, jsonb), service_private.list_business_profile(text, boolean, bigint),
    service_private.list_partners(text, text, text, integer, integer), service_private.read_partner(text, text, text) TO sq_app;

COMMIT;
