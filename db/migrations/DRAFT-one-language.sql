-- One language is enough for a name (the plan's decision 2): of a product and its description, of a category, an
-- attribute, a brand, a tag and a value. The other language stays empty. Nobody copies one into the other.
BEGIN;

-- ---------------------------------------------------------------- What the tables take

ALTER TABLE souqak.products
    DROP CONSTRAINT products_name_ar_check, DROP CONSTRAINT products_name_en_check,
    DROP CONSTRAINT products_description_ar_check, DROP CONSTRAINT products_description_en_check,
    ADD CONSTRAINT products_have_a_name CHECK (btrim(name_ar || name_en) <> ''),
    ADD CONSTRAINT products_have_a_description CHECK (btrim(description_ar || description_en) <> '');

-- A language without letters is now null here, and nulls are never equal: two brands that have only an Arabic name
-- do not count as the same English name. What is written still needs letters: a name of marks only is no name.
ALTER TABLE souqak.catalog_terms
    ALTER COLUMN plain_ar DROP NOT NULL, ALTER COLUMN plain_en DROP NOT NULL,
    ALTER COLUMN plain_ar SET EXPRESSION AS (nullif(souqak.plain_text(name_ar), '')),
    ALTER COLUMN plain_en SET EXPRESSION AS (nullif(souqak.plain_text(name_en), ''));
ALTER TABLE souqak.catalog_terms
    ADD CONSTRAINT catalog_terms_have_a_name CHECK (num_nonnulls(plain_ar, plain_en) > 0
        AND (name_ar = '' OR plain_ar IS NOT NULL) AND (name_en = '' OR plain_en IS NOT NULL));
ALTER TABLE souqak.attribute_values
    ALTER COLUMN plain_ar DROP NOT NULL, ALTER COLUMN plain_en DROP NOT NULL,
    ALTER COLUMN plain_ar SET EXPRESSION AS (nullif(souqak.plain_text(name_ar), '')),
    ALTER COLUMN plain_en SET EXPRESSION AS (nullif(souqak.plain_text(name_en), ''));
ALTER TABLE souqak.attribute_values
    ADD CONSTRAINT attribute_values_have_a_name CHECK (num_nonnulls(plain_ar, plain_en) > 0
        AND (name_ar = '' OR plain_ar IS NOT NULL) AND (name_en = '' OR plain_en IS NOT NULL));

-- ---------------------------------------------------------------- Names and addresses

-- The address of a name. One without English letters gets it from the Arabic ones: "value" for all of them would
-- put the red of one store together with the large of another, because the filters of the shop join equal addresses.
-- "XL" typed in the Arabic box is the same choice as "XL" in the English one. Only when nothing else stands there:
-- cotton 100 and wool 100, written in Arabic, are not both "100".
CREATE FUNCTION souqak.address_of(ar text, en text, otherwise text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.slug_of(CASE WHEN btrim(coalesce(en, '')) = '' AND ar COLLATE "C" ~ '^[ -~]+$' THEN ar ELSE en END,
        otherwise || '-' || left(encode(sha256(convert_to(
        souqak.plain_text(coalesce(nullif(btrim(ar), ''), en)), 'UTF8')), 'hex'), 10))
$$;
REVOKE ALL ON FUNCTION souqak.address_of(text,text,text) FROM PUBLIC;

-- The first line that repeats what an earlier line says in this field, counted from 0. Two that say nothing do not.
CREATE OR REPLACE FUNCTION souqak.repeated_line(lines jsonb, field text) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT min(n) FROM (
        SELECT n - 1 AS n, row_number() OVER (PARTITION BY souqak.plain_text(line->>field) ORDER BY n) AS time
        FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(line, n)
        WHERE souqak.plain_text(line->>field) <> '') told
    WHERE time > 1
$$;

-- "Blue, M", in the order the shopper picks. A value without a name in this language goes by its other one, because
-- half a choice is no choice. Empty when none of them has a name in this language.
CREATE OR REPLACE FUNCTION souqak.combination_label(target text, language text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN max(n.own) = '' THEN '' ELSE string_agg(coalesce(nullif(n.own, ''), n.other),
        CASE language WHEN 'ar' THEN '، ' ELSE ', ' END ORDER BY o.position, l.attribute_id) END
    FROM souqak.combination_values l
    JOIN souqak.attribute_values v ON v.id = l.value_id
    CROSS JOIN LATERAL (SELECT CASE language WHEN 'ar' THEN v.name_ar ELSE v.name_en END AS own,
        CASE language WHEN 'ar' THEN v.name_en ELSE v.name_ar END AS other) n
    JOIN souqak.product_combinations c ON c.id = l.combination_id
    LEFT JOIN souqak.product_options o ON o.product_id = c.product_id AND o.attribute_id = l.attribute_id
    WHERE l.combination_id = target
$$;

-- ---------------------------------------------------------------- Functions that asked for both

-- The rest of each stays exactly as it was reviewed. Only for this file, and gone at its end. A place never spans two
-- lines, because the line ends inside a function are those of the computer that made the database.
CREATE FUNCTION souqak.teach(target regprocedure, place text, new_text text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    before text := pg_get_functiondef(target);
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in %', target;
    END IF;
    EXECUTE replace(before, place, new_text);
END
$$;
REVOKE ALL ON FUNCTION souqak.teach(regprocedure,text,text) FROM PUBLIC;

SELECT souqak.teach('souqak.save_values(text,text,jsonb)', 'WHEN v.name_en = x->>''nameEn'' THEN',
    'WHEN souqak.address_of(v.name_ar, v.name_en, ''value'')
            = souqak.address_of(x->>''nameAr'', x->>''nameEn'', ''value'') THEN');
SELECT souqak.teach('souqak.save_values(text,text,jsonb)', 'souqak.slug_of(line->>''nameEn'', ''value'')',
    'souqak.address_of(line->>''nameAr'', line->>''nameEn'', ''value'')');
SELECT souqak.teach('souqak.change_term(text,bigint,text,jsonb)', 'ELSIF saved.name_en IS DISTINCT FROM old.name_en THEN',
    'ELSIF souqak.address_of(saved.name_ar, saved.name_en, saved.kind)
              IS DISTINCT FROM souqak.address_of(old.name_ar, old.name_en, saved.kind) THEN');
SELECT souqak.teach('souqak.change_term(text,bigint,text,jsonb)', 'souqak.slug_of(saved.name_en, saved.kind)',
    'souqak.address_of(saved.name_ar, saved.name_en, saved.kind)');

-- The one word for the brand on a product.
SELECT souqak.teach('souqak.keep_catalog_facts()', 'SELECT t.name_en FROM',
    'SELECT coalesce(nullif(t.name_en, ''''), t.name_ar) FROM');

SELECT souqak.teach('souqak.public_categories(text)', 'ORDER BY name_en, id', 'ORDER BY name_en, name_ar, id');

SELECT souqak.teach('souqak.search_catalog(jsonb)',
    'btrim(p.name_ar) <> '''' AND btrim(p.name_en) <> '''' AND btrim(p.description_ar) <> ''''',
    'btrim(p.name_ar || p.name_en) <> ''''');
SELECT souqak.teach('souqak.search_catalog(jsonb)', 'btrim(p.description_en) <> ''''',
    'btrim(p.description_ar || p.description_en) <> ''''');
-- Stores can call one value differently. An empty name never hides a written one: it sorts first.
SELECT souqak.teach('souqak.search_catalog(jsonb)',
    'min(name_ar) AS name_ar, min(name_en) AS name_en, min(value_ar) AS value_ar',
    'max(name_ar) AS name_ar, max(name_en) AS name_en, max(value_ar) AS value_ar');
SELECT souqak.teach('souqak.search_catalog(jsonb)', 'min(value_en) AS value_en', 'max(value_en) AS value_en');
SELECT souqak.teach('souqak.search_catalog(jsonb)', '''ar'', min(name_ar), ''en'', min(name_en)',
    '''ar'', max(name_ar), ''en'', max(name_en)');

-- The title of an accepted quote in the supplier's list of orders, by the rule of combination_label: a product without
-- a name in this language goes by its other one, and the title is empty when none of them has one. The table asked for
-- both, so nobody could accept a quote for such a product.
SELECT souqak.teach('sourcing.create_order(sourcing.quotes)',
    'left(string_agg(l.name_ar || coalesce('' ('' || l.label_ar || '')'', ''''), '' + '' ORDER BY l.position), 256)',
    'CASE WHEN max(l.name_ar) = '''' THEN '''' ELSE left(string_agg(coalesce(nullif(l.name_ar, ''''), l.name_en)
            || coalesce('' ('' || coalesce(nullif(l.label_ar, ''''), l.label_en) || '')'', ''''), '' + '' ORDER BY l.position), 256) END');
SELECT souqak.teach('sourcing.create_order(sourcing.quotes)',
    'left(string_agg(l.name_en || coalesce('' ('' || l.label_en || '')'', ''''), '' + '' ORDER BY l.position), 256)',
    'CASE WHEN max(l.name_en) = '''' THEN '''' ELSE left(string_agg(coalesce(nullif(l.name_en, ''''), l.name_ar)
            || coalesce('' ('' || coalesce(nullif(l.label_en, ''''), l.label_ar) || '')'', ''''), '' + '' ORDER BY l.position), 256) END');
DO $$
DECLARE
    rule name;
BEGIN
    -- PostgreSQL gave it its name. Not exactly one stops this file.
    SELECT c.conname INTO STRICT rule FROM pg_constraint c
    WHERE c.conrelid = 'dashboard.activity'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%title_ar ~ %';
    EXECUTE format('ALTER TABLE dashboard.activity DROP CONSTRAINT %I', rule);
END
$$;
-- The other words and the lengths as before. A missing title is empty, never made of spaces.
ALTER TABLE dashboard.activity ADD CONSTRAINT activity_words CHECK (
    title_ar || title_en ~ '[^[:space:]]'
    AND (title_ar = '' OR title_ar ~ '[^[:space:]]') AND (title_en = '' OR title_en ~ '[^[:space:]]')
    AND detail_ar ~ '[^[:space:]]' AND detail_en ~ '[^[:space:]]'
    AND greatest(length(title_ar), length(title_en)) <= 256
    AND greatest(length(detail_ar), length(detail_en)) <= 2000);

DROP FUNCTION souqak.teach(regprocedure, text, text);

COMMIT;
