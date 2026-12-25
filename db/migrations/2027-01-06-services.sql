-- Services that a vendor can look at: marketing companies, models and influencers. Apply after the waybills, under
-- the same migration owner.
--
-- Who may enter a provider, and who checks them, is Souqak's owner's open question. Until it is answered no function
-- writes here, and the lists are empty. The server keeps the reading closed too (SOUQAK_SERVICES).
--
-- Not kept at all, because it is personal and nobody has decided who may see it: height, weight and eye colour.
-- Not kept because nobody gives it yet: a rating, and pictures.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.service.read', 'business');

-- Both languages, and nothing else.
CREATE FUNCTION souqak.both_languages(v jsonb, most integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(CASE WHEN jsonb_typeof(v) = 'object' THEN
        jsonb_typeof(v->'ar') = 'string' AND jsonb_typeof(v->'en') = 'string' AND v - 'ar' - 'en' = '{}'
        AND length(v->>'ar') <= most AND length(v->>'en') <= most
        AND v->>'ar' ~ '[^[:space:]]' AND v->>'en' ~ '[^[:space:]]' END, false)
$$;

CREATE FUNCTION souqak.both_languages_each(v jsonb, most integer) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(v) = 'array' THEN jsonb_array_length(v) <= 20
        AND NOT EXISTS (SELECT FROM jsonb_array_elements(v) AS l(one) WHERE NOT souqak.both_languages(l.one, most))
        ELSE false END
$$;

-- Only pages of the three networks, so that a card never leads anywhere else.
CREATE FUNCTION souqak.social_links(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(CASE WHEN jsonb_typeof(v) = 'object' THEN v - 'instagram' - 'tiktok' - 'youtube' = '{}'
        AND (NOT v ? 'instagram' OR v->>'instagram' ~ '^https://www\.instagram\.com/[A-Za-z0-9._]{1,30}/?$')
        AND (NOT v ? 'tiktok' OR v->>'tiktok' ~ '^https://www\.tiktok\.com/@[A-Za-z0-9._]{1,30}/?$')
        AND (NOT v ? 'youtube' OR v->>'youtube' ~ '^https://www\.youtube\.com/@[A-Za-z0-9._-]{1,30}/?$') END, false)
$$;

CREATE TABLE souqak.service_providers (
    -- The name in every address. It says nothing about the person.
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 128),
    kind text NOT NULL CHECK (kind IN ('company', 'model', 'influencer')),
    name jsonb NOT NULL CHECK (souqak.both_languages(name, 100)),
    summary jsonb NOT NULL CHECK (souqak.both_languages(summary, 200)),
    about jsonb CHECK (about IS NULL OR souqak.both_languages(about, 2000)),
    city jsonb CHECK (city IS NULL OR souqak.both_languages(city, 100)),
    tags jsonb NOT NULL DEFAULT '[]' CHECK (souqak.both_languages_each(tags, 40)),
    links jsonb NOT NULL DEFAULT '{}' CHECK (souqak.social_links(links)),
    gender text CHECK (gender IN ('male', 'female')),
    experience_years integer CHECK (experience_years BETWEEN 0 AND 80),
    languages jsonb NOT NULL DEFAULT '[]' CHECK (souqak.both_languages_each(languages, 40)),
    featured boolean NOT NULL DEFAULT false,
    -- Nobody sees a provider before this is true.
    listed boolean NOT NULL DEFAULT false
);
CREATE INDEX service_providers_listed ON souqak.service_providers (kind) WHERE listed;
ALTER TABLE souqak.service_providers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.service_providers FROM PUBLIC;

CREATE FUNCTION souqak.service_card(p souqak.service_providers) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', p.id, 'kind', p.kind, 'name', p.name, 'summary', p.summary, 'city', p.city,
        'featured', p.featured, 'links', p.links)
$$;

CREATE FUNCTION service_private.services_overview(owner_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.service.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'counts', (SELECT jsonb_object_agg(k.kind, (SELECT count(*) FROM souqak.service_providers p
                WHERE p.listed AND p.kind = k.kind))
            FROM (VALUES ('company'), ('model'), ('influencer')) AS k(kind)),
        'featured', (SELECT coalesce(jsonb_agg(souqak.service_card(f) ORDER BY lower(f.name->>'en'), f.id), '[]')
            FROM (SELECT * FROM souqak.service_providers p WHERE p.listed AND p.featured
                ORDER BY lower(p.name->>'en'), p.id LIMIT 8) f));
END
$$;

CREATE FUNCTION service_private.list_services(owner_id text, wanted text, search text, page integer, size integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows_each integer := least(greatest(size, 1), 50);
    result jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.service.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- The words on the card and the tags, in both languages.
    WITH found AS (
        SELECT p FROM souqak.service_providers p
        WHERE p.listed AND p.kind = wanted AND (search IS NULL OR EXISTS (
            SELECT FROM jsonb_path_query(jsonb_build_array(p.name, p.summary, p.city, p.tags), '$.**.ar') AS t(word)
            WHERE strpos(lower(t.word #>> '{}'), lower(search)) > 0
            UNION ALL
            SELECT FROM jsonb_path_query(jsonb_build_array(p.name, p.summary, p.city, p.tags), '$.**.en') AS t(word)
            WHERE strpos(lower(t.word #>> '{}'), lower(search)) > 0))
    ), part AS (
        SELECT f.p, row_number() OVER (ORDER BY (f.p).featured DESC, lower((f.p).name->>'en'), (f.p).id) AS place
        FROM found f ORDER BY place LIMIT rows_each OFFSET (greatest(page, 1) - 1)::bigint * rows_each
    )
    SELECT jsonb_build_object('outcome', 'ok', 'total', (SELECT count(*) FROM found), 'page', page, 'size', rows_each,
        'items', (SELECT coalesce(jsonb_agg(souqak.service_card(x.p) ORDER BY x.place), '[]') FROM part x))
    INTO result;
    RETURN result;
END
$$;

CREATE FUNCTION service_private.read_service(owner_id text, wanted text, provider_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    one souqak.service_providers%ROWTYPE;
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.service.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO one FROM souqak.service_providers p WHERE p.id = provider_id AND p.kind = wanted AND p.listed;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'provider', souqak.service_card(one) || jsonb_build_object(
        'about', one.about, 'tags', one.tags, 'gender', one.gender, 'experienceYears', one.experience_years,
        'languages', one.languages));
END
$$;

REVOKE ALL ON FUNCTION souqak.both_languages(jsonb, integer), souqak.both_languages_each(jsonb, integer),
    souqak.social_links(jsonb), souqak.service_card(souqak.service_providers), service_private.services_overview(text),
    service_private.list_services(text, text, text, integer, integer), service_private.read_service(text, text, text)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.services_overview(text),
    service_private.list_services(text, text, text, integer, integer), service_private.read_service(text, text, text)
    TO sq_app;

COMMIT;
