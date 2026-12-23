-- Categories, attributes, brands, tags, and the options a product is sold in.
-- Apply after the app connection, accounts, permissions, products and files, under the same owner.
--
-- FOR OTHER PIECES. A line of a basket, order, quote or coupon names a product and, when that product
-- is sold in options, one combination of them. The column is option_id: text, no foreign key, NULL for
-- a product without options.
--   SELECT * FROM souqak.sale_line(product_id, option_id);         always exactly one row
--     state: ok | sold_out | choose (it has options and none is named) | gone
--   outcome := souqak.move_option_stock(option_id, units, step);
--     step: hold | release | sell | return      outcome: ok | short | gone
-- No app role may call these two, and they check no permission: the calling function has done that.
-- Call them from plpgsql, because some migrations run before this one. Go through the lines by
-- product id, then option id, so that two buyers cannot block each other.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.taxonomy.read', 'business'),
    ('vendor.taxonomy.write', 'business'),
    ('vendor.taxonomy.publish', 'business'),
    ('vendor.taxonomy.delete', 'business'),
    ('vendor.stock.write', 'business'),
    ('supplier.stock.write', 'business');

-- Names are compared with souqak.plain_text of the products migration.

-- ---------------------------------------------------------------- Tables

-- One table for the four kinds, because the screens give them almost the same fields.
CREATE TABLE souqak.catalog_terms (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^t-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    kind text NOT NULL CHECK (kind IN ('category', 'attribute', 'brand', 'tag')),
    -- Always a category: the one above it, or the one an attribute or a tag is listed under.
    parent_id text CHECK (parent_id <> id),
    slug text NOT NULL CHECK (length(slug) <= 80 AND slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name_ar text NOT NULL CHECK (length(name_ar) <= 200),
    name_en text NOT NULL CHECK (length(name_en) <= 200),
    plain_ar text NOT NULL GENERATED ALWAYS AS (souqak.plain_text(name_ar)) STORED CHECK (plain_ar <> ''),
    plain_en text NOT NULL GENERATED ALWAYS AS (souqak.plain_text(name_en)) STORED CHECK (plain_en <> ''),
    description_ar text NOT NULL CHECK (length(description_ar) <= 5000),
    description_en text NOT NULL CHECK (length(description_en) <= 5000),
    -- How shoppers pick it. The screens ask this for every kind except categories.
    display text CHECK (display IN ('dropdown', 'buttons', 'swatches', 'checkbox')),
    -- Products can be sold in it, such as a size. Other attributes only describe.
    for_options boolean NOT NULL,
    picture_id text,
    banner_id text,
    website text CHECK (length(website) <= 2000),
    published boolean NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (id, merchant_id),
    FOREIGN KEY (parent_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id),
    CHECK ((kind = 'category') = (display IS NULL)),
    CHECK (kind = 'attribute' OR NOT for_options),
    CHECK (kind = 'brand' OR num_nonnulls(banner_id, website) = 0),
    CHECK (kind <> 'brand' OR parent_id IS NULL)
);
-- One name once: among the categories under the same parent, or in the store for the other kinds.
CREATE UNIQUE INDEX catalog_terms_name_ar ON souqak.catalog_terms
    (merchant_id, kind, (CASE kind WHEN 'category' THEN coalesce(parent_id, '') ELSE '' END), plain_ar);
CREATE UNIQUE INDEX catalog_terms_name_en ON souqak.catalog_terms
    (merchant_id, kind, (CASE kind WHEN 'category' THEN coalesce(parent_id, '') ELSE '' END), plain_en);
CREATE UNIQUE INDEX catalog_terms_slug ON souqak.catalog_terms (merchant_id, kind, slug);
CREATE INDEX catalog_terms_by_parent ON souqak.catalog_terms (parent_id);

CREATE TABLE souqak.attribute_values (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^a-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
    attribute_id text NOT NULL,
    merchant_id text NOT NULL,
    slug text NOT NULL CHECK (length(slug) <= 80 AND slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name_ar text NOT NULL CHECK (length(name_ar) <= 200),
    name_en text NOT NULL CHECK (length(name_en) <= 200),
    plain_ar text NOT NULL GENERATED ALWAYS AS (souqak.plain_text(name_ar)) STORED CHECK (plain_ar <> ''),
    plain_en text NOT NULL GENERATED ALWAYS AS (souqak.plain_text(name_en)) STORED CHECK (plain_en <> ''),
    colour text CHECK (colour COLLATE "C" ~ '^#[0-9a-f]{6}$'),
    position integer NOT NULL CHECK (position > 0),
    UNIQUE (id, attribute_id, merchant_id),
    -- Checked at the end of a statement, so that two values can swap their names.
    UNIQUE (attribute_id, plain_ar) DEFERRABLE,
    UNIQUE (attribute_id, plain_en) DEFERRABLE,
    UNIQUE (attribute_id, slug) DEFERRABLE,
    FOREIGN KEY (attribute_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id) ON DELETE CASCADE
);

-- What this piece knows about a product. No row: nobody filled anything in, version 0.
CREATE TABLE souqak.product_details (
    product_id text PRIMARY KEY,
    merchant_id text NOT NULL,
    category_id text,
    brand_id text,
    -- For a product without options. Each combination has its own.
    sku text CHECK (length(sku) <= 64 AND souqak.plain_text(sku) <> ''),
    -- The store confirmed that there are none. False without a warning: the store said nothing.
    no_warnings boolean NOT NULL DEFAULT false,
    -- For the parcel. The screens show kilograms and centimetres.
    weight_grams integer CHECK (weight_grams BETWEEN 1 AND 1000000),
    length_mm integer CHECK (length_mm BETWEEN 1 AND 100000),
    width_mm integer CHECK (width_mm BETWEEN 1 AND 100000),
    height_mm integer CHECK (height_mm BETWEEN 1 AND 100000),
    -- Its own version, because souqak.products belongs to another piece.
    revision bigint NOT NULL CHECK (revision > 0),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE,
    FOREIGN KEY (category_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id),
    FOREIGN KEY (brand_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id)
);
CREATE INDEX product_details_by_category ON souqak.product_details (category_id);
CREATE INDEX product_details_by_brand ON souqak.product_details (brand_id);
CREATE UNIQUE INDEX product_details_sku ON souqak.product_details (merchant_id, souqak.plain_text(sku));

CREATE TABLE souqak.product_tags (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    tag_id text NOT NULL,
    PRIMARY KEY (product_id, tag_id),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id)
);
CREATE INDEX product_tags_by_tag ON souqak.product_tags (tag_id);

-- One line of the specification table: a value of an attribute, or a free name with words or yes/no.
CREATE TABLE souqak.product_specifications (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    group_ar text CHECK (length(group_ar) <= 200),
    group_en text CHECK (length(group_en) <= 200),
    attribute_id text,
    value_id text,
    label_ar text CHECK (length(label_ar) <= 200),
    label_en text CHECK (length(label_en) <= 200),
    text_ar text CHECK (length(text_ar) <= 500),
    text_en text CHECK (length(text_en) <= 500),
    yes boolean,
    PRIMARY KEY (product_id, position),
    CHECK ((group_ar IS NULL) = (group_en IS NULL)),
    CHECK (CASE WHEN attribute_id IS NULL
        THEN value_id IS NULL AND num_nonnulls(label_ar, label_en) = 2
             AND CASE WHEN yes IS NULL THEN num_nonnulls(text_ar, text_en) = 2 ELSE num_nonnulls(text_ar, text_en) = 0 END
        ELSE value_id IS NOT NULL AND num_nonnulls(label_ar, label_en, text_ar, text_en, yes) = 0 END),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE,
    FOREIGN KEY (value_id, attribute_id, merchant_id)
        REFERENCES souqak.attribute_values (id, attribute_id, merchant_id)
);
CREATE INDEX product_specifications_by_attribute ON souqak.product_specifications (attribute_id);
CREATE INDEX product_specifications_by_value ON souqak.product_specifications (value_id);

CREATE TABLE souqak.product_warnings (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    title_ar text NOT NULL CHECK (length(title_ar) <= 200),
    title_en text NOT NULL CHECK (length(title_en) <= 200),
    -- One line per paragraph, "- " starts a list item.
    text_ar text NOT NULL CHECK (length(text_ar) <= 2000),
    text_en text NOT NULL CHECK (length(text_en) <= 2000),
    PRIMARY KEY (product_id, position),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE
);

-- The attributes a product is sold in, in the order the shopper picks them.
CREATE TABLE souqak.product_options (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    attribute_id text NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 1 AND 3),
    PRIMARY KEY (product_id, attribute_id),
    UNIQUE (product_id, position),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE,
    FOREIGN KEY (attribute_id, merchant_id) REFERENCES souqak.catalog_terms (id, merchant_id)
);
CREATE INDEX product_options_by_attribute ON souqak.product_options (attribute_id);

-- One value of each option. A combination that is no longer offered is retired, so an old basket line
-- can still say what it was. It goes for good only with its values, and never while goods are held.
CREATE TABLE souqak.product_combinations (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^v-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    -- Its value ids, sorted. The same choice therefore always finds the same row again.
    value_key text NOT NULL,
    sku text CHECK (length(sku) <= 64 AND souqak.plain_text(sku) <> ''),
    price_halalas bigint NOT NULL CHECK (price_halalas BETWEEN 0 AND 9007199254740991),
    original_halalas bigint NOT NULL CHECK (original_halalas BETWEEN price_halalas AND 9007199254740991),
    currency text NOT NULL CHECK (currency = 'SAR'),
    -- One of the product's own pictures.
    picture_id text,
    on_hand bigint NOT NULL CHECK (on_hand BETWEEN 0 AND 9007199254740991),
    held bigint NOT NULL DEFAULT 0 CHECK (held BETWEEN 0 AND on_hand),
    stock_revision bigint NOT NULL DEFAULT 1 CHECK (stock_revision > 0),
    position integer NOT NULL CHECK (position > 0),
    retired_at timestamptz,
    UNIQUE (id, merchant_id),
    UNIQUE (product_id, value_key),
    FOREIGN KEY (product_id, merchant_id) REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX product_combinations_sku ON souqak.product_combinations
    (merchant_id, souqak.plain_text(sku)) WHERE retired_at IS NULL;

CREATE TABLE souqak.combination_values (
    combination_id text NOT NULL,
    merchant_id text NOT NULL,
    attribute_id text NOT NULL,
    value_id text NOT NULL,
    PRIMARY KEY (combination_id, attribute_id),
    FOREIGN KEY (combination_id, merchant_id)
        REFERENCES souqak.product_combinations (id, merchant_id) ON DELETE CASCADE,
    FOREIGN KEY (value_id, attribute_id, merchant_id)
        REFERENCES souqak.attribute_values (id, attribute_id, merchant_id)
);
CREATE INDEX combination_values_by_value ON souqak.combination_values (value_id);

-- No foreign key to the record: the history outlives it.
CREATE TABLE souqak.catalog_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    subject text NOT NULL CHECK (subject IN ('term', 'product')),
    record_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL
        CHECK (action IN ('create', 'edit', 'publish', 'unpublish', 'delete', 'options', 'details', 'stock')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL
);
CREATE INDEX catalog_history_by_record ON souqak.catalog_history (merchant_id, subject, record_id, id);

-- Not decided by Saad yet. True: each combination has its own stock number. False: all combinations of
-- a product share inventory.stock of that product.
CREATE TABLE souqak.option_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    stock_per_option boolean NOT NULL
);
INSERT INTO souqak.option_settings (stock_per_option) VALUES (true);

DO $$
DECLARE
    name text;
BEGIN
    FOREACH name IN ARRAY ARRAY['catalog_terms', 'attribute_values', 'product_details', 'product_tags',
        'product_specifications', 'product_warnings', 'product_options', 'product_combinations', 'combination_values', 'catalog_history', 'option_settings'] LOOP
        EXECUTE format('ALTER TABLE souqak.%I ENABLE ROW LEVEL SECURITY', name);
        EXECUTE format('REVOKE ALL ON souqak.%I FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper', name);
    END LOOP;
END
$$;

-- ---------------------------------------------------------------- Shared parts, for no app role

-- Writes lock the membership, so that a withdrawn permission and the write have a definite order.
-- The stock right of this kind of store: vendor.stock.write or supplier.stock.write.
CREATE FUNCTION souqak.stock_right(store_id text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT kind || '.stock.write' FROM souqak.stores WHERE id = store_id
$$;

CREATE FUNCTION souqak.may_change_options(permission text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    PERFORM 1 FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = store AND s.active
    FOR SHARE OF m, s;
    RETURN FOUND AND souqak.allowed(store, permission);
END
$$;

-- One change of a store's terms at a time, and none while a product takes them over. Taken before
-- any row, so that the two can never wait for each other.
CREATE FUNCTION souqak.lock_terms(store text, change boolean) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    key bigint := hashtextextended('souqak.catalog_terms/' || store, 0);
BEGIN
    IF change THEN
        PERFORM pg_advisory_xact_lock(key);
    ELSE
        PERFORM pg_advisory_xact_lock_shared(key);
    END IF;
END
$$;

-- Stops a change half-way: everything it wrote is undone, and the function that started it gives
-- this answer. Its handler for SQ001 does both.
CREATE FUNCTION souqak.refuse_change(answer jsonb) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'SQ001', MESSAGE = 'Change refused', DETAIL = answer::text;
END
$$;

-- Fields in lists are named as in the form that was sent: values.0.nameEn is the first line.
CREATE FUNCTION souqak.refuse_field(field text, code text) RETURNS void
LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.refuse_change(jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object(field, code)))
$$;

-- The first line that repeats what an earlier line says in this field, counted from 0.
CREATE FUNCTION souqak.repeated_line(lines jsonb, field text) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT min(n) FROM (
        SELECT n - 1 AS n, row_number() OVER (PARTITION BY souqak.plain_text(line->>field) ORDER BY n) AS time
        FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(line, n)
        WHERE line->>field IS NOT NULL) told
    WHERE time > 1
$$;

-- Letters and digits for an address. A number is added when the name is taken there.
CREATE FUNCTION souqak.slug_of(name text, otherwise text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(nullif(btrim(left(btrim(regexp_replace(souqak.plain_text(name) COLLATE "C",
        '[^a-z0-9]+', '-', 'g'), '-'), 60), '-'), ''), otherwise)
$$;

-- What differs between two views of a record. Of a list only the lines that are not in the other one.
CREATE FUNCTION souqak.view_changes(before jsonb, after jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_object_agg(key, CASE
        WHEN jsonb_typeof(o.value) = 'array' AND jsonb_typeof(n.value) = 'array' THEN jsonb_build_object(
            'from', (SELECT coalesce(jsonb_agg(x ORDER BY i), '[]') FROM jsonb_array_elements(o.value)
                     WITH ORDINALITY AS a(x, i) WHERE x NOT IN (SELECT jsonb_array_elements(n.value))),
            'to', (SELECT coalesce(jsonb_agg(x ORDER BY i), '[]') FROM jsonb_array_elements(n.value)
                   WITH ORDINALITY AS a(x, i) WHERE x NOT IN (SELECT jsonb_array_elements(o.value))))
        ELSE jsonb_build_object('from', o.value, 'to', n.value) END), '{}')
    FROM jsonb_each(before - 'revision') AS o FULL JOIN jsonb_each(after - 'revision') AS n USING (key)
    WHERE o.value IS DISTINCT FROM n.value
$$;

CREATE FUNCTION souqak.add_catalog_line(
    about text, record text, step text, version bigint, before jsonb, after jsonb
) RETURNS void
LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO souqak.catalog_history (merchant_id, subject, record_id, actor, action, revision, changes)
    VALUES (current_setting('souqak.merchant_id', true), about, record,
        coalesce(souqak.request_user(), session_user::text), step, version, souqak.view_changes(before, after))
$$;

CREATE FUNCTION souqak.catalog_lines(about text, record text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'actor', h.actor, 'action', h.action, 'revision', h.revision::text,
        'at', to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changes', h.changes) ORDER BY h.id DESC), '[]')
    FROM (SELECT * FROM souqak.catalog_history x
          WHERE x.merchant_id = current_setting('souqak.merchant_id', true)
            AND x.subject = about AND x.record_id = record
          ORDER BY x.id DESC LIMIT 100) h
$$;

-- ---------------------------------------------------------------- Terms

-- From the top category (level 1) down to this one. Nothing for a term without a category.
CREATE FUNCTION souqak.category_path(target text)
RETURNS TABLE(level integer, id text, slug text, name_ar text, name_en text, published boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH RECURSIVE up AS (
        SELECT t.id, t.parent_id, t.slug, t.name_ar, t.name_en, t.published, 1 AS steps
        FROM souqak.catalog_terms t WHERE t.id = target
        UNION ALL
        SELECT t.id, t.parent_id, t.slug, t.name_ar, t.name_en, t.published, up.steps + 1
        FROM up JOIN souqak.catalog_terms t ON t.id = up.parent_id WHERE up.steps < 10
    )
    SELECT max(up.steps) OVER () - up.steps + 1, up.id, up.slug, up.name_ar, up.name_en, up.published FROM up
$$;

-- This category (level 1) and everything below it.
CREATE FUNCTION souqak.category_branch(target text) RETURNS TABLE(level integer, id text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH RECURSIVE down AS (
        SELECT 1 AS level, target AS id
        UNION ALL
        SELECT down.level + 1, t.id FROM down
        JOIN souqak.catalog_terms t ON t.parent_id = down.id AND t.kind = 'category' WHERE down.level < 10
    )
    SELECT down.level, down.id FROM down
$$;

CREATE FUNCTION souqak.term_view(t souqak.catalog_terms) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'id', t.id, 'kind', t.kind, 'slug', t.slug,
        'status', CASE WHEN t.published THEN 'published' ELSE 'draft' END,
        'nameAr', t.name_ar, 'nameEn', t.name_en,
        'descriptionAr', t.description_ar, 'descriptionEn', t.description_en,
        'parentId', t.parent_id,
        'path', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nameAr', p.name_ar, 'nameEn', p.name_en)
                    ORDER BY p.level), '[]') FROM souqak.category_path(t.parent_id) p),
        'display', t.display, 'forOptions', t.for_options,
        'pictureId', t.picture_id, 'bannerId', t.banner_id, 'website', t.website,
        'values', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'slug', v.slug,
                    'nameAr', v.name_ar, 'nameEn', v.name_en, 'colour', v.colour) ORDER BY v.position, v.id), '[]')
                   FROM souqak.attribute_values v WHERE v.attribute_id = t.id),
        'createdAt', to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'revision', t.revision::text)
$$;

-- How many products use it, plus the terms that hang under it.
CREATE FUNCTION souqak.term_uses(target text) RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (SELECT count(*) FROM souqak.catalog_terms t WHERE t.parent_id = target) + (
        SELECT count(DISTINCT used.product_id) FROM (
            SELECT d.product_id FROM souqak.product_details d WHERE target IN (d.category_id, d.brand_id)
            UNION ALL SELECT g.product_id FROM souqak.product_tags g WHERE g.tag_id = target
            UNION ALL SELECT o.product_id FROM souqak.product_options o WHERE o.attribute_id = target
            UNION ALL SELECT f.product_id FROM souqak.product_specifications f WHERE f.attribute_id = target
        ) used)
$$;

-- Goods on hold count even when the combination was retired: somebody is paying for them.
CREATE FUNCTION souqak.value_uses(target text) RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT count(DISTINCT used.product_id) FROM (
        SELECT c.product_id FROM souqak.combination_values l
        JOIN souqak.product_combinations c ON c.id = l.combination_id
        WHERE l.value_id = target AND (c.retired_at IS NULL OR c.held > 0)
        UNION ALL SELECT f.product_id FROM souqak.product_specifications f WHERE f.value_id = target
    ) used
$$;

-- Removes values that nobody uses, and the retired combinations that only remembered them.
CREATE FUNCTION souqak.delete_values(targets text[]) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    used record;
BEGIN
    SELECT v.id, souqak.value_uses(v.id) AS uses INTO used FROM souqak.attribute_values v
    WHERE v.id = ANY(targets) AND souqak.value_uses(v.id) > 0 ORDER BY v.position, v.id LIMIT 1;
    IF FOUND THEN
        PERFORM souqak.refuse_change(jsonb_build_object('outcome', 'in_use', 'id', used.id, 'uses', used.uses));
    END IF;
    DELETE FROM souqak.product_combinations c USING souqak.combination_values l
    WHERE l.combination_id = c.id AND l.value_id = ANY(targets);
    DELETE FROM souqak.attribute_values v WHERE v.id = ANY(targets);
END
$$;

-- The complete list, in order. A line with an id keeps that value, a line without one is new.
CREATE FUNCTION souqak.save_values(attribute text, store text, lines jsonb) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wrong bigint;
    line jsonb;
    n integer;
    base text;
    free text;
    more integer;
BEGIN
    -- Without this, a call that forgets the list would delete every value.
    IF jsonb_typeof(lines) IS DISTINCT FROM 'array' THEN PERFORM souqak.refuse_field('values', 'required'); END IF;
    IF jsonb_array_length(lines) > 100 THEN PERFORM souqak.refuse_field('values', 'too_many'); END IF;
    SELECT min(i) - 1 INTO wrong FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(x, i)
    WHERE x->>'id' IS NOT NULL AND NOT EXISTS (
        SELECT FROM souqak.attribute_values v WHERE v.id = x->>'id' AND v.attribute_id = attribute);
    IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('values.%s.id', wrong), 'missing'); END IF;
    wrong := souqak.repeated_line(lines, 'id');
    IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('values.%s.id', wrong), 'taken'); END IF;
    wrong := souqak.repeated_line(lines, 'nameAr');
    IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('values.%s.nameAr', wrong), 'taken'); END IF;
    wrong := souqak.repeated_line(lines, 'nameEn');
    IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('values.%s.nameEn', wrong), 'taken'); END IF;

    PERFORM souqak.delete_values(ARRAY(
        SELECT v.id FROM souqak.attribute_values v WHERE v.attribute_id = attribute
          AND v.id NOT IN (SELECT x->>'id' FROM jsonb_array_elements(lines) x WHERE x->>'id' IS NOT NULL)));
    -- Its own id is a free address for a value whose name changed, until the loop below finds a good one.
    UPDATE souqak.attribute_values v SET name_ar = x->>'nameAr', name_en = x->>'nameEn', colour = x->>'colour',
        position = i, slug = CASE WHEN v.name_en = x->>'nameEn' THEN v.slug ELSE v.id END
    FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(x, i)
    WHERE v.id = x->>'id';

    FOR line, n IN SELECT x, i FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(x, i) ORDER BY i LOOP
        CONTINUE WHEN EXISTS (SELECT FROM souqak.attribute_values v WHERE v.id = line->>'id' AND v.slug <> v.id);
        base := souqak.slug_of(line->>'nameEn', 'value');
        free := base;
        more := 1;
        WHILE EXISTS (SELECT FROM souqak.attribute_values v WHERE v.attribute_id = attribute AND v.slug = free) LOOP
            more := more + 1;
            free := base || '-' || more;
        END LOOP;
        IF line->>'id' IS NULL THEN
            INSERT INTO souqak.attribute_values (id, attribute_id, merchant_id, slug, name_ar, name_en, colour, position)
            VALUES ('a-' || gen_random_uuid(), attribute, store, free, line->>'nameAr', line->>'nameEn', line->>'colour', n);
        ELSE
            UPDATE souqak.attribute_values v SET slug = free WHERE v.id = line->>'id';
        END IF;
    END LOOP;
END
$$;

-- The tree has no circle and at most five levels. The caller holds the lock of the store's terms.
CREATE FUNCTION souqak.check_parent(target text, target_kind text, parent text, store text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    above text[];
BEGIN
    IF parent IS NULL THEN RETURN; END IF;
    PERFORM 1 FROM souqak.catalog_terms t WHERE t.id = parent AND t.merchant_id = store AND t.kind = 'category';
    IF NOT FOUND THEN PERFORM souqak.refuse_field('parentId', 'missing'); END IF;
    IF target_kind <> 'category' THEN RETURN; END IF;
    above := ARRAY(SELECT p.id FROM souqak.category_path(parent) p);
    IF target = ANY(above) THEN PERFORM souqak.refuse_field('parentId', 'circle'); END IF;
    IF cardinality(above) + (SELECT max(b.level) FROM souqak.category_branch(target) b) > 5 THEN
        PERFORM souqak.refuse_field('parentId', 'too_deep');
    END IF;
END
$$;

-- One function for the whole life of a term. step: create, edit, publish, unpublish or delete.
-- fields is the complete form: required to create and edit, allowed to publish, so that the button
-- "Publish" also saves what is on the screen. The id is made from the key of the form, so a second
-- click finds the term that the first one made.
CREATE FUNCTION souqak.change_term(target_id text, expected bigint, step text, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    needed text;
    old souqak.catalog_terms%ROWTYPE;
    saved souqak.catalog_terms%ROWTYPE;
    before jsonb := '{}';
    after jsonb;
    base text;
    more integer := 1;
    answer text;
BEGIN
    needed := CASE step WHEN 'create' THEN 'vendor.taxonomy.write' WHEN 'edit' THEN 'vendor.taxonomy.write'
        WHEN 'publish' THEN 'vendor.taxonomy.publish' WHEN 'unpublish' THEN 'vendor.taxonomy.publish'
        WHEN 'delete' THEN 'vendor.taxonomy.delete' END;
    IF needed IS NULL OR NOT souqak.may_change_options(needed)
       OR (fields IS NOT NULL AND NOT souqak.allowed(store, 'vendor.taxonomy.write')) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_terms(store, true);

    SELECT * INTO old FROM souqak.catalog_terms t WHERE t.id = target_id FOR NO KEY UPDATE;
    IF step = 'create' THEN
        IF FOUND THEN
            after := souqak.term_view(old);
            -- An address that nobody typed was made here, so the form does not know it.
            RETURN CASE WHEN old.merchant_id = store
                    AND after @> CASE WHEN fields->>'slug' IS NULL THEN fields - 'slug' ELSE fields END
                    AND jsonb_array_length(after->'values') = coalesce(jsonb_array_length(fields->'values'), 0)
                THEN jsonb_build_object('outcome', 'ok', 'term', after)
                ELSE jsonb_build_object('outcome', 'used') END;
        END IF;
        saved.id := target_id;
        saved.merchant_id := store;
        saved.kind := fields->>'kind';
        saved.published := fields->>'status' = 'published';
        saved.revision := 1;
    ELSE
        IF NOT FOUND OR old.merchant_id <> store THEN
            RETURN jsonb_build_object('outcome', 'missing');
        ELSIF old.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', old.revision::text);
        END IF;
        saved := old;
        before := souqak.term_view(old);
        saved.published := CASE step WHEN 'publish' THEN true WHEN 'unpublish' THEN false ELSE old.published END;
    END IF;
    -- Changing what shoppers already see is publishing too.
    IF (saved.published OR old.published) AND NOT souqak.allowed(store, 'vendor.taxonomy.publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    IF step = 'delete' THEN
        IF souqak.term_uses(target_id) > 0 THEN
            RETURN jsonb_build_object('outcome', 'in_use', 'id', target_id, 'uses', souqak.term_uses(target_id));
        END IF;
        PERFORM souqak.delete_values(ARRAY(
            SELECT v.id FROM souqak.attribute_values v WHERE v.attribute_id = target_id));
        DELETE FROM souqak.catalog_terms t WHERE t.id = target_id;
        PERFORM souqak.add_catalog_line('term', target_id, step, old.revision, before, '{}');
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;

    IF fields IS NOT NULL THEN
        IF fields->>'kind' <> saved.kind THEN PERFORM souqak.refuse_field('kind', 'invalid'); END IF;
        PERFORM souqak.check_parent(target_id, saved.kind, fields->>'parentId', store);
        IF old.for_options AND NOT (fields->>'forOptions')::boolean
           AND EXISTS (SELECT FROM souqak.product_options o WHERE o.attribute_id = target_id) THEN
            PERFORM souqak.refuse_field('forOptions', 'in_use');
        END IF;
        IF fields->>'pictureId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.files f
                WHERE f.id = fields->>'pictureId' AND f.merchant_id = store AND f.media_type LIKE 'image/%') THEN
            PERFORM souqak.refuse_field('pictureId', 'missing');
        END IF;
        IF fields->>'bannerId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.files f
                WHERE f.id = fields->>'bannerId' AND f.merchant_id = store AND f.media_type LIKE 'image/%') THEN
            PERFORM souqak.refuse_field('bannerId', 'missing');
        END IF;
        saved.parent_id := fields->>'parentId';
        saved.name_ar := fields->>'nameAr';
        saved.name_en := fields->>'nameEn';
        saved.description_ar := fields->>'descriptionAr';
        saved.description_en := fields->>'descriptionEn';
        saved.display := fields->>'display';
        saved.for_options := (fields->>'forOptions')::boolean;
        saved.picture_id := fields->>'pictureId';
        saved.banner_id := fields->>'bannerId';
        saved.website := fields->>'website';
        -- An address that nobody typed follows the English name, because the filters of the shop
        -- put equal addresses of different stores together.
        IF fields->>'slug' IS NOT NULL THEN
            saved.slug := fields->>'slug';
        ELSIF saved.name_en IS DISTINCT FROM old.name_en THEN
            base := souqak.slug_of(saved.name_en, saved.kind);
            saved.slug := base;
            WHILE EXISTS (SELECT FROM souqak.catalog_terms t WHERE t.merchant_id = store
                          AND t.kind = saved.kind AND t.slug = saved.slug AND t.id <> target_id) LOOP
                more := more + 1;
                saved.slug := base || '-' || more;
            END LOOP;
        END IF;
    END IF;

    IF step = 'create' THEN
        INSERT INTO souqak.catalog_terms (id, merchant_id, kind, parent_id, slug, name_ar, name_en, description_ar,
            description_en, display, for_options, picture_id, banner_id, website, published, revision)
        VALUES (saved.id, store, saved.kind, saved.parent_id, saved.slug, saved.name_ar, saved.name_en,
            saved.description_ar, saved.description_en, saved.display, saved.for_options, saved.picture_id,
            saved.banner_id, saved.website, saved.published, 1);
    ELSE
        UPDATE souqak.catalog_terms t SET parent_id = saved.parent_id, slug = saved.slug,
            name_ar = saved.name_ar, name_en = saved.name_en,
            description_ar = saved.description_ar, description_en = saved.description_en,
            display = saved.display, for_options = saved.for_options, picture_id = saved.picture_id,
            banner_id = saved.banner_id, website = saved.website, published = saved.published
        WHERE t.id = target_id;
    END IF;
    IF saved.kind = 'attribute' AND fields IS NOT NULL THEN
        PERFORM souqak.save_values(target_id, store, fields->'values');
    END IF;

    SELECT * INTO saved FROM souqak.catalog_terms t WHERE t.id = target_id;
    after := souqak.term_view(saved);
    -- The version rises only when something changed, as it does for a product.
    IF after <> before THEN
        IF step <> 'create' THEN
            UPDATE souqak.catalog_terms t SET revision = t.revision + 1 WHERE t.id = target_id RETURNING * INTO saved;
            after := souqak.term_view(saved);
        END IF;
        PERFORM souqak.add_catalog_line('term', target_id, step, saved.revision, before, after);
        -- New words in the shop. An attribute is read even as a draft, because shoppers choose by it.
        -- The other kinds are read once published, so publishing one brings its words too.
        IF step <> 'create' AND (CASE WHEN saved.kind = 'attribute'
                THEN (before->'nameAr', before->'nameEn', before->'values')
                     IS DISTINCT FROM (after->'nameAr', after->'nameEn', after->'values')
                ELSE saved.published AND (before->'status', before->'nameAr', before->'nameEn', before->'parentId')
                     IS DISTINCT FROM (after->'status', after->'nameAr', after->'nameEn', after->'parentId') END) THEN
            PERFORM souqak.review_again(used.product_id) FROM (
                SELECT o.product_id FROM souqak.product_options o WHERE o.attribute_id = target_id
                UNION SELECT f.product_id FROM souqak.product_specifications f WHERE f.attribute_id = target_id
                UNION SELECT g.product_id FROM souqak.product_tags g WHERE g.tag_id = target_id
                UNION SELECT d.product_id FROM souqak.product_details d WHERE d.brand_id = target_id
                   OR d.category_id IN (SELECT b.id FROM souqak.category_branch(target_id) b
                                        WHERE saved.kind = 'category')) AS used;
        END IF;
        -- The trigger on products copies the top category and the brand. Writing the row starts it.
        IF saved.kind IN ('category', 'brand') AND step <> 'create' THEN
            UPDATE souqak.products p SET category = p.category
            WHERE p.merchant_id = store AND p.id IN (
                SELECT d.product_id FROM souqak.product_details d WHERE d.brand_id = target_id
                   OR d.category_id IN (SELECT b.id FROM souqak.category_branch(target_id) b));
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'term', after);
EXCEPTION
    WHEN SQLSTATE 'SQ001' THEN
        GET STACKED DIAGNOSTICS answer = PG_EXCEPTION_DETAIL;
        RETURN answer::jsonb;
    WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS answer = CONSTRAINT_NAME;
        answer := CASE answer WHEN 'catalog_terms_name_ar' THEN 'nameAr' WHEN 'catalog_terms_name_en' THEN 'nameEn'
            WHEN 'catalog_terms_slug' THEN 'slug' END;
        IF answer IS NULL THEN RAISE; END IF;
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object(answer, 'taken'));
END
$$;

CREATE FUNCTION souqak.read_term(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    saved souqak.catalog_terms%ROWTYPE;
    lines jsonb;
BEGIN
    IF NOT souqak.allowed(store, 'vendor.taxonomy.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    lines := souqak.catalog_lines('term', target_id);
    SELECT * INTO saved FROM souqak.catalog_terms t WHERE t.id = target_id AND t.merchant_id = store;
    IF FOUND THEN
        RETURN jsonb_build_object('outcome', 'ok', 'term', souqak.term_view(saved),
            'uses', souqak.term_uses(target_id), 'history', lines);
    ELSIF lines = '[]' THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    -- A deleted term keeps its history.
    RETURN jsonb_build_object('outcome', 'ok', 'term', NULL, 'uses', 0, 'history', lines);
END
$$;

-- Newest first. The server has checked the shape of the filters.
CREATE FUNCTION souqak.list_terms(filters jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    words text := souqak.plain_text(coalesce(filters->>'q', ''));
    size integer := least((filters->>'size')::integer, 200);
    found_ids text[];
BEGIN
    IF NOT souqak.allowed(store, 'vendor.taxonomy.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    found_ids := ARRAY(SELECT t.id FROM souqak.catalog_terms t
        WHERE t.merchant_id = store AND t.kind = filters->>'kind'
          AND (words = '' OR position(words IN t.plain_ar) > 0 OR position(words IN t.plain_en) > 0
               OR position(words IN t.slug) > 0)
          AND (filters->>'status' IS NULL OR t.published = (filters->>'status' = 'published'))
          AND (filters->>'forOptions' IS NULL OR t.for_options = (filters->>'forOptions')::boolean)
          AND (filters->>'parentId' IS NULL OR t.parent_id = filters->>'parentId')
          AND (filters->>'from' IS NULL OR t.created_at >= (filters->>'from')::timestamptz)
          AND (filters->>'until' IS NULL OR t.created_at < (filters->>'until')::timestamptz)
        ORDER BY t.created_at DESC, t.id);
    RETURN jsonb_build_object('outcome', 'ok', 'total', cardinality(found_ids), 'items', (
        SELECT coalesce(jsonb_agg(souqak.term_view(t) ORDER BY i), '[]')
        FROM unnest(found_ids[((filters->>'page')::integer - 1) * size + 1 : (filters->>'page')::integer * size])
            WITH ORDINALITY AS page(id, i)
        JOIN souqak.catalog_terms t ON t.id = page.id));
END
$$;

-- ---------------------------------------------------------------- Options, combinations, stock

CREATE FUNCTION souqak.has_options(target text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.product_combinations c WHERE c.product_id = target AND c.retired_at IS NULL)
$$;

-- "Blue, M", in the order the shopper picks.
CREATE FUNCTION souqak.combination_label(target text, language text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT string_agg(CASE language WHEN 'ar' THEN v.name_ar ELSE v.name_en END,
        CASE language WHEN 'ar' THEN '، ' ELSE ', ' END ORDER BY o.position, l.attribute_id)
    FROM souqak.combination_values l
    JOIN souqak.attribute_values v ON v.id = l.value_id
    JOIN souqak.product_combinations c ON c.id = l.combination_id
    LEFT JOIN souqak.product_options o ON o.product_id = c.product_id AND o.attribute_id = l.attribute_id
    WHERE l.combination_id = target
$$;

-- A product or combination without a stock number cannot be sold, as in reserve_basket_stock.
CREATE FUNCTION souqak.sale_line(product_id text, option_id text)
RETURNS TABLE(state text, merchant_id text, slug text, price_halalas bigint, original_halalas bigint, currency text,
    sku text, picture_id text, label_ar text, label_en text, available bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
            WHEN p.published IS NOT TRUE OR s.id IS NULL THEN 'gone'
            WHEN $2 IS NULL AND souqak.has_options(p.id) THEN 'choose'
            WHEN $2 IS NOT NULL AND (c.id IS NULL OR c.retired_at IS NOT NULL) THEN 'gone'
            WHEN coalesce(stock.free, 0) < 1 THEN 'sold_out'
            ELSE 'ok' END,
        p.merchant_id, p.slug, coalesce(c.price_halalas, p.price_halalas), coalesce(c.original_halalas, p.original_halalas),
        p.currency, CASE WHEN c.id IS NULL THEN d.sku ELSE c.sku END, c.picture_id,
        souqak.combination_label(c.id, 'ar'), souqak.combination_label(c.id, 'en'), stock.free
    FROM (VALUES (1)) AS always
    LEFT JOIN souqak.products p ON p.id = $1
    LEFT JOIN souqak.open_shops s ON s.id = p.merchant_id
    LEFT JOIN souqak.product_details d ON d.product_id = p.id
    LEFT JOIN souqak.product_combinations c ON c.id = $2 AND c.product_id = p.id
    LEFT JOIN LATERAL (
        SELECT CASE WHEN c.id IS NOT NULL AND (SELECT o.stock_per_option FROM souqak.option_settings o)
            THEN c.on_hand - c.held
            ELSE (SELECT st.on_hand - st.held FROM inventory.stock st
                  WHERE st.product_id = p.id AND st.merchant_id = p.merchant_id) END AS free
    ) stock ON true
$$;

-- hold: put goods aside for an order. release: the order did not happen. sell: held goods leave.
-- return: goods come back. The last three also work for a retired combination.
CREATE FUNCTION souqak.move_option_stock(option_id text, units integer, step text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    goods souqak.product_combinations%ROWTYPE;
    leaves bigint;
    holds bigint;
BEGIN
    IF (units > 0 AND step IN ('hold', 'release', 'sell', 'return')) IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid stock movement' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO goods FROM souqak.product_combinations c WHERE c.id = option_id FOR UPDATE;
    IF NOT FOUND OR (step = 'hold' AND goods.retired_at IS NOT NULL) THEN RETURN 'gone'; END IF;
    leaves := CASE step WHEN 'sell' THEN units WHEN 'return' THEN -units ELSE 0 END;
    holds := CASE step WHEN 'hold' THEN units WHEN 'return' THEN 0 ELSE -units END;

    IF (SELECT o.stock_per_option FROM souqak.option_settings o) THEN
        IF step = 'hold' AND goods.on_hand - goods.held < units THEN RETURN 'short'; END IF;
        -- Releasing more than is held breaks a check of the table: the caller has counted wrong.
        UPDATE souqak.product_combinations c SET on_hand = c.on_hand - leaves, held = c.held + holds,
            stock_revision = c.stock_revision + 1 WHERE c.id = goods.id;
    ELSE
        -- hold_count stays as it is: it counts only the holds of release_basket_stock.
        UPDATE inventory.stock st SET on_hand = st.on_hand - leaves, held = st.held + holds, revision = st.revision + 1
        WHERE st.product_id = goods.product_id AND st.merchant_id = goods.merchant_id
          AND (step <> 'hold' OR st.on_hand - st.held >= units);
        IF NOT FOUND THEN RETURN CASE step WHEN 'hold' THEN 'short' ELSE 'gone' END; END IF;
    END IF;
    RETURN 'ok';
END
$$;

-- A hold on the product alone would sell goods that no combination counts.
CREATE FUNCTION souqak.require_option_on_hold() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    -- The orders migration adds the column. Read this way, the table works with and without it.
    IF to_jsonb(NEW)->>'option_id' IS NULL AND souqak.has_options(NEW.product_id) THEN
        RAISE EXCEPTION 'This product is sold in options: name one' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER require_option_on_hold BEFORE INSERT ON inventory.basket_stock_holds
    FOR EACH ROW EXECUTE FUNCTION souqak.require_option_on_hold();

-- Goods held in one place cannot be released in the other.
CREATE FUNCTION souqak.keep_stock_setting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.stock_per_option <> OLD.stock_per_option AND (
        EXISTS (SELECT FROM souqak.product_combinations c WHERE c.held > 0)
        OR EXISTS (SELECT FROM inventory.basket_stock_holds h
                   WHERE NOT h.released AND to_jsonb(h)->>'option_id' IS NOT NULL)) THEN
        RAISE EXCEPTION 'Goods are on hold. Change this when no order is open' USING ERRCODE = '55006';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_stock_setting BEFORE UPDATE ON souqak.option_settings
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_stock_setting();

-- Today's shop pages read one price, one category and one brand from the product itself. They get the
-- lowest price of its combinations, the top category and the brand's English name. A term that is not
-- published stays hidden. The name sorts before maintain_product_revision, which counts the change.
CREATE FUNCTION souqak.keep_catalog_facts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    detail souqak.product_details%ROWTYPE;
    cheapest souqak.product_combinations%ROWTYPE;
BEGIN
    SELECT * INTO detail FROM souqak.product_details d WHERE d.product_id = NEW.id;
    -- A product that never had one of these keeps the text it has.
    IF detail.category_id IS NOT NULL THEN
        NEW.category := coalesce((SELECT p.slug FROM souqak.category_path(detail.category_id) p
            WHERE p.level = 1 AND p.published), 'uncategorized');
    END IF;
    IF detail.brand_id IS NOT NULL THEN
        NEW.brand := coalesce((SELECT t.name_en FROM souqak.catalog_terms t
            WHERE t.id = detail.brand_id AND t.published), 'unbranded');
    END IF;
    SELECT * INTO cheapest FROM souqak.product_combinations c
    WHERE c.product_id = NEW.id AND c.retired_at IS NULL
    ORDER BY c.price_halalas, c.original_halalas DESC, c.position LIMIT 1;
    IF FOUND THEN
        NEW.price_halalas := cheapest.price_halalas;
        NEW.original_halalas := cheapest.original_halalas;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_catalog_facts BEFORE UPDATE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_catalog_facts();

CREATE FUNCTION souqak.specification_lines(target text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('groupAr', f.group_ar, 'groupEn', f.group_en,
        'attributeId', f.attribute_id, 'valueId', f.value_id,
        'labelAr', coalesce(t.name_ar, f.label_ar), 'labelEn', coalesce(t.name_en, f.label_en),
        'textAr', coalesce(v.name_ar, f.text_ar), 'textEn', coalesce(v.name_en, f.text_en),
        'yes', f.yes) ORDER BY f.position), '[]')
    FROM souqak.product_specifications f
    LEFT JOIN souqak.catalog_terms t ON t.id = f.attribute_id
    LEFT JOIN souqak.attribute_values v ON v.id = f.value_id
    WHERE f.product_id = target
$$;

-- Null: the store said nothing. An empty list: it confirmed that there are none. Never read
-- missing data as "safe".
CREATE FUNCTION souqak.warning_lines(target text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN EXISTS (SELECT FROM souqak.product_warnings w WHERE w.product_id = target)
        THEN (SELECT jsonb_agg(jsonb_build_object('titleAr', w.title_ar, 'titleEn', w.title_en,
                'textAr', w.text_ar, 'textEn', w.text_en) ORDER BY w.position)
              FROM souqak.product_warnings w WHERE w.product_id = target)
        WHEN (SELECT d.no_warnings FROM souqak.product_details d WHERE d.product_id = target) THEN '[]'::jsonb
        END
$$;

-- What the store itself sees. Shoppers never get the numbers in stock.
CREATE FUNCTION souqak.product_options_view(target text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'productId', target,
        'stockPerOption', (SELECT s.stock_per_option FROM souqak.option_settings s),
        'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'slug', t.slug,
                'nameAr', t.name_ar, 'nameEn', t.name_en, 'display', t.display) ORDER BY o.position), '[]')
            FROM souqak.product_options o JOIN souqak.catalog_terms t ON t.id = o.attribute_id
            WHERE o.product_id = target),
        'combinations', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id,
                'valueIds', (SELECT jsonb_agg(l.value_id ORDER BY o.position) FROM souqak.combination_values l
                    JOIN souqak.product_options o ON o.product_id = target AND o.attribute_id = l.attribute_id
                    WHERE l.combination_id = c.id),
                'labelAr', souqak.combination_label(c.id, 'ar'), 'labelEn', souqak.combination_label(c.id, 'en'),
                'sku', c.sku, 'priceMinor', c.price_halalas, 'originalPriceMinor', c.original_halalas,
                'currency', c.currency, 'pictureId', c.picture_id,
                'onHand', c.on_hand, 'held', c.held, 'stockRevision', c.stock_revision::text) ORDER BY c.position), '[]')
            FROM souqak.product_combinations c WHERE c.product_id = target AND c.retired_at IS NULL),
        'categoryId', d.category_id, 'brandId', d.brand_id, 'sku', d.sku,
        'tagIds', (SELECT coalesce(jsonb_agg(g.tag_id ORDER BY g.tag_id COLLATE "C"), '[]')
            FROM souqak.product_tags g WHERE g.product_id = target),
        'weightGrams', d.weight_grams, 'lengthMm', d.length_mm, 'widthMm', d.width_mm, 'heightMm', d.height_mm,
        'specifications', souqak.specification_lines(target),
        'warnings', souqak.warning_lines(target),
        'revision', coalesce(d.revision, 0)::text)
    FROM (VALUES (1)) AS always LEFT JOIN souqak.product_details d ON d.product_id = target
$$;

-- The words and pictures of that view, which Souqak approves. Numbers are not among them: price,
-- stock, SKU, weight and size.
CREATE FUNCTION souqak.shopper_part(view jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_set(view - ARRAY['revision', 'stockPerOption', 'sku', 'weightGrams', 'lengthMm', 'widthMm', 'heightMm'],
        '{combinations}', (
        SELECT coalesce(jsonb_agg(x - ARRAY['onHand', 'held', 'stockRevision', 'priceMinor', 'originalPriceMinor', 'sku']
            ORDER BY i), '[]')
        FROM jsonb_array_elements(view->'combinations') WITH ORDINALITY AS given(x, i)))
$$;

-- The common start of a change to a product: who, which, still the same version. Null: go on.
CREATE FUNCTION souqak.open_product_details(target text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    product souqak.products%ROWTYPE;
    actual bigint;
BEGIN
    IF NOT souqak.may_change_products(store, 'write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_terms(store, false);
    SELECT * INTO product FROM souqak.products p WHERE p.id = target AND p.merchant_id = store FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'missing'); END IF;
    IF product.archived_at IS NOT NULL THEN RETURN jsonb_build_object('outcome', 'archived'); END IF;
    -- Changing what shoppers already see is publishing too.
    IF (product.published OR product.waiting) AND NOT souqak.catalog_allowed(store, 'publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT d.revision INTO actual FROM souqak.product_details d WHERE d.product_id = target;
    actual := coalesce(actual, 0);
    IF actual IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', actual::text);
    END IF;
    RETURN NULL;
END
$$;

-- The common end: one version further, a history line, and the product's own price follows.
CREATE FUNCTION souqak.close_product_details(target text, step text, before jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    after jsonb := souqak.product_options_view(target);
    version bigint;
BEGIN
    IF after - 'revision' <> before - 'revision' THEN
        version := (before->>'revision')::bigint + 1;
        INSERT INTO souqak.product_details (product_id, merchant_id, revision)
        VALUES (target, current_setting('souqak.merchant_id', true), version)
        ON CONFLICT (product_id) DO UPDATE SET revision = EXCLUDED.revision;
        UPDATE souqak.products p SET category = p.category WHERE p.id = target;
        after := souqak.product_options_view(target);
        PERFORM souqak.add_catalog_line('product', target, step, version, before, after);
        IF souqak.shopper_part(before) <> souqak.shopper_part(after) THEN
            PERFORM souqak.review_again(target);
        END IF;
    ELSE
        -- A save that changed nothing leaves no row behind.
        IF before->>'revision' = '0' THEN
            DELETE FROM souqak.product_details d WHERE d.product_id = target;
        END IF;
        after := before;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', after);
END
$$;

-- Sets the counted number of one combination. seen is the stock version the person was looking at.
CREATE FUNCTION souqak.count_option_stock(target text, counted bigint, seen bigint, field text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    goods souqak.product_combinations%ROWTYPE;
BEGIN
    IF NOT (SELECT o.stock_per_option FROM souqak.option_settings o) THEN
        PERFORM souqak.refuse_field(field, 'not_supported');
    END IF;
    SELECT * INTO goods FROM souqak.product_combinations c WHERE c.id = target FOR UPDATE;
    -- A sale in between has changed the number that the person corrected.
    IF goods.stock_revision IS DISTINCT FROM seen THEN
        PERFORM souqak.refuse_change(jsonb_build_object('outcome', 'stock_changed',
            'errors', jsonb_build_object(field, 'changed')));
    ELSIF counted < goods.held THEN
        PERFORM souqak.refuse_field(field, 'below_held');
    END IF;
    UPDATE souqak.product_combinations c SET on_hand = counted, stock_revision = c.stock_revision + 1
    WHERE c.id = target AND c.on_hand <> counted;
END
$$;

-- The complete list of options and combinations, in order. Both empty: a product without options.
-- valueIds follow the order of options. The same values always find the same combination again.
-- onHand is sent only when the person changed it, for an existing one with its stockRevision.
CREATE FUNCTION souqak.save_product_options(target_id text, expected bigint, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    chosen text[];
    lines jsonb := fields->'combinations';
    before jsonb;
    refusal jsonb;
    wrong bigint;
    line jsonb;
    n integer;
    picked text[];
    key text;
    goods souqak.product_combinations%ROWTYPE;
    kept text[] := '{}';
    is_new boolean;
    answer text;
BEGIN
    refusal := souqak.open_product_details(target_id, expected);
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    -- Without this, a call that forgets a list would retire every combination.
    IF jsonb_typeof(fields->'options') IS DISTINCT FROM 'array' THEN PERFORM souqak.refuse_field('options', 'required'); END IF;
    IF jsonb_typeof(lines) IS DISTINCT FROM 'array' THEN PERFORM souqak.refuse_field('combinations', 'required'); END IF;
    chosen := ARRAY(SELECT jsonb_array_elements_text(fields->'options'));
    IF EXISTS (SELECT FROM jsonb_array_elements(lines) x WHERE x->>'onHand' IS NOT NULL)
       AND NOT souqak.allowed(store, souqak.stock_right(store)) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The order in which buyers take them too.
    PERFORM 1 FROM souqak.product_combinations c WHERE c.product_id = target_id ORDER BY c.id COLLATE "C" FOR UPDATE;
    before := souqak.product_options_view(target_id);

    IF cardinality(chosen) > 3 THEN PERFORM souqak.refuse_field('options', 'too_many'); END IF;
    IF jsonb_array_length(lines) > 100 THEN PERFORM souqak.refuse_field('combinations', 'too_many'); END IF;
    IF cardinality(chosen) = 0 AND lines <> '[]' THEN PERFORM souqak.refuse_field('options', 'required'); END IF;
    IF cardinality(chosen) > 0 AND lines = '[]' THEN PERFORM souqak.refuse_field('combinations', 'required'); END IF;
    SELECT min(i) - 1 INTO wrong FROM unnest(chosen) WITH ORDINALITY AS given(id, i)
    WHERE array_position(chosen, given.id) < i OR NOT EXISTS (SELECT FROM souqak.catalog_terms t
        WHERE t.id = given.id AND t.merchant_id = store AND t.kind = 'attribute' AND t.for_options);
    IF wrong IS NOT NULL THEN
        PERFORM souqak.refuse_field(format('options.%s', wrong),
            CASE WHEN array_position(chosen, chosen[wrong + 1]) <= wrong THEN 'taken' ELSE 'missing' END);
    END IF;
    wrong := souqak.repeated_line(lines, 'sku');
    IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('combinations.%s.sku', wrong), 'taken'); END IF;

    DELETE FROM souqak.product_options o WHERE o.product_id = target_id;
    INSERT INTO souqak.product_options (product_id, merchant_id, attribute_id, position)
    SELECT target_id, store, given.id, given.i FROM unnest(chosen) WITH ORDINALITY AS given(id, i);
    -- A SKU is unique in the store. Cleared first, so that two combinations can swap theirs.
    UPDATE souqak.product_combinations c SET sku = NULL WHERE c.product_id = target_id AND c.sku IS NOT NULL;

    FOR line, n IN SELECT x, i - 1 FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(x, i) ORDER BY i LOOP
        picked := ARRAY(SELECT jsonb_array_elements_text(line->'valueIds'));
        IF cardinality(picked) <> cardinality(chosen) OR EXISTS (
            SELECT FROM unnest(chosen, picked) AS pair(attribute, value) WHERE NOT EXISTS (
                SELECT FROM souqak.attribute_values v WHERE v.id = pair.value AND v.attribute_id = pair.attribute)) THEN
            PERFORM souqak.refuse_field(format('combinations.%s.valueIds', n), 'missing');
        END IF;
        IF line->>'pictureId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.files f
                WHERE f.id = line->>'pictureId' AND f.purpose = 'product-picture'
                  AND f.parent_id = target_id AND f.merchant_id = store) THEN
            PERFORM souqak.refuse_field(format('combinations.%s.pictureId', n), 'missing');
        END IF;
        IF EXISTS (SELECT FROM souqak.product_details d WHERE d.merchant_id = store AND d.product_id <> target_id
                   AND souqak.plain_text(d.sku) = souqak.plain_text(line->>'sku')) THEN
            PERFORM souqak.refuse_field(format('combinations.%s.sku', n), 'taken');
        END IF;
        key := array_to_string(ARRAY(SELECT v FROM unnest(picked) v ORDER BY v COLLATE "C"), '/');
        SELECT * INTO goods FROM souqak.product_combinations c WHERE c.product_id = target_id AND c.value_key = key;
        IF goods.id = ANY(kept) THEN
            PERFORM souqak.refuse_field(format('combinations.%s.valueIds', n), 'taken');
        END IF;
        is_new := goods.id IS NULL;
        IF is_new THEN goods.id := 'v-' || gen_random_uuid(); END IF;
        kept := kept || goods.id;

        INSERT INTO souqak.product_combinations AS c (id, product_id, merchant_id, value_key, sku, price_halalas,
            original_halalas, currency, picture_id, on_hand, position)
        VALUES (goods.id, target_id, store, key, line->>'sku', (line->>'priceMinor')::bigint,
            (line->>'originalPriceMinor')::bigint, 'SAR', line->>'pictureId', 0, n + 1)
        -- A combination that comes back starts empty, apart from goods that are still held.
        ON CONFLICT (id) DO UPDATE SET sku = EXCLUDED.sku, price_halalas = EXCLUDED.price_halalas,
            original_halalas = EXCLUDED.original_halalas, picture_id = EXCLUDED.picture_id,
            position = EXCLUDED.position, retired_at = NULL,
            on_hand = CASE WHEN c.retired_at IS NULL THEN c.on_hand ELSE c.held END,
            stock_revision = c.stock_revision + CASE WHEN c.retired_at IS NULL THEN 0 ELSE 1 END;
        IF is_new THEN
            INSERT INTO souqak.combination_values (combination_id, merchant_id, attribute_id, value_id)
            SELECT goods.id, store, pair.attribute, pair.value FROM unnest(chosen, picked) AS pair(attribute, value);
        END IF;
        IF line->>'onHand' IS NOT NULL THEN
            -- Nobody can have seen the version of a combination that was not offered.
            PERFORM souqak.count_option_stock(goods.id, (line->>'onHand')::bigint,
                CASE WHEN is_new THEN 1 WHEN goods.retired_at IS NOT NULL THEN goods.stock_revision + 1
                     ELSE (line->>'stockRevision')::bigint END, format('combinations.%s.onHand', n));
        END IF;
    END LOOP;
    UPDATE souqak.product_combinations c SET retired_at = clock_timestamp()
    WHERE c.product_id = target_id AND c.retired_at IS NULL AND c.id <> ALL(kept);
    RETURN souqak.close_product_details(target_id, 'options', before);
EXCEPTION
    WHEN SQLSTATE 'SQ001' THEN
        GET STACKED DIAGNOSTICS answer = PG_EXCEPTION_DETAIL;
        RETURN answer::jsonb;
    WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS answer = CONSTRAINT_NAME;
        IF answer <> 'product_combinations_sku' THEN RAISE; END IF;
        RETURN jsonb_build_object('outcome', 'invalid', 'errors',
            jsonb_build_object(format('combinations.%s.sku', n), 'taken'));
END
$$;

-- Category, brand, tags, SKU, weight, size, specifications and warnings. Only the fields that are
-- sent change. A list is always complete.
CREATE FUNCTION souqak.save_product_details(target_id text, expected bigint, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    before jsonb;
    refusal jsonb;
    old souqak.product_details%ROWTYPE;
    wrong bigint;
    answer text;
BEGIN
    refusal := souqak.open_product_details(target_id, expected);
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    before := souqak.product_options_view(target_id);
    INSERT INTO souqak.product_details (product_id, merchant_id, revision)
    VALUES (target_id, store, 1) ON CONFLICT (product_id) DO NOTHING;
    SELECT * INTO old FROM souqak.product_details d WHERE d.product_id = target_id;

    IF fields->>'categoryId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.catalog_terms t
            WHERE t.id = fields->>'categoryId' AND t.merchant_id = store AND t.kind = 'category') THEN
        PERFORM souqak.refuse_field('categoryId', 'missing');
    END IF;
    IF fields->>'brandId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.catalog_terms t
            WHERE t.id = fields->>'brandId' AND t.merchant_id = store AND t.kind = 'brand') THEN
        PERFORM souqak.refuse_field('brandId', 'missing');
    END IF;
    IF fields->>'sku' IS NOT NULL AND EXISTS (SELECT FROM souqak.product_combinations c
            WHERE c.merchant_id = store AND c.product_id <> target_id AND c.retired_at IS NULL
              AND souqak.plain_text(c.sku) = souqak.plain_text(fields->>'sku')) THEN
        PERFORM souqak.refuse_field('sku', 'taken');
    END IF;
    UPDATE souqak.product_details d SET
        category_id = CASE WHEN fields ? 'categoryId' THEN fields->>'categoryId' ELSE d.category_id END,
        brand_id = CASE WHEN fields ? 'brandId' THEN fields->>'brandId' ELSE d.brand_id END,
        sku = CASE WHEN fields ? 'sku' THEN fields->>'sku' ELSE d.sku END,
        weight_grams = CASE WHEN fields ? 'weightGrams' THEN (fields->>'weightGrams')::integer ELSE d.weight_grams END,
        length_mm = CASE WHEN fields ? 'lengthMm' THEN (fields->>'lengthMm')::integer ELSE d.length_mm END,
        width_mm = CASE WHEN fields ? 'widthMm' THEN (fields->>'widthMm')::integer ELSE d.width_mm END,
        height_mm = CASE WHEN fields ? 'heightMm' THEN (fields->>'heightMm')::integer ELSE d.height_mm END,
        no_warnings = CASE WHEN fields ? 'warnings' THEN coalesce(fields->'warnings' = '[]', false) ELSE d.no_warnings END
    WHERE d.product_id = target_id;
    -- The trigger on products copies a category and a brand. Without one, the text is taken back here.
    UPDATE souqak.products p SET
        category = CASE WHEN fields ? 'categoryId' AND fields->>'categoryId' IS NULL AND old.category_id IS NOT NULL
            THEN 'uncategorized' ELSE p.category END,
        brand = CASE WHEN fields ? 'brandId' AND fields->>'brandId' IS NULL AND old.brand_id IS NOT NULL
            THEN 'unbranded' ELSE p.brand END
    WHERE p.id = target_id;

    IF fields ? 'tagIds' THEN
        SELECT min(i) - 1 INTO wrong FROM jsonb_array_elements_text(fields->'tagIds') WITH ORDINALITY AS given(id, i)
        WHERE NOT EXISTS (SELECT FROM souqak.catalog_terms t
            WHERE t.id = given.id AND t.merchant_id = store AND t.kind = 'tag');
        IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('tagIds.%s', wrong), 'missing'); END IF;
        DELETE FROM souqak.product_tags g WHERE g.product_id = target_id;
        INSERT INTO souqak.product_tags (product_id, merchant_id, tag_id)
        SELECT DISTINCT target_id, store, given.id FROM jsonb_array_elements_text(fields->'tagIds') AS given(id);
    END IF;

    IF fields ? 'specifications' THEN
        SELECT min(i) - 1 INTO wrong FROM jsonb_array_elements(fields->'specifications') WITH ORDINALITY AS given(x, i)
        WHERE x->>'attributeId' IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.attribute_values v
            WHERE v.id = x->>'valueId' AND v.attribute_id = x->>'attributeId' AND v.merchant_id = store);
        IF wrong IS NOT NULL THEN PERFORM souqak.refuse_field(format('specifications.%s.valueId', wrong), 'missing'); END IF;
        DELETE FROM souqak.product_specifications f WHERE f.product_id = target_id;
        INSERT INTO souqak.product_specifications (product_id, merchant_id, position, group_ar, group_en,
            attribute_id, value_id, label_ar, label_en, text_ar, text_en, yes)
        SELECT target_id, store, i, x->>'groupAr', x->>'groupEn', x->>'attributeId', x->>'valueId',
            x->>'labelAr', x->>'labelEn', x->>'textAr', x->>'textEn', (x->>'yes')::boolean
        FROM jsonb_array_elements(fields->'specifications') WITH ORDINALITY AS given(x, i);
    END IF;

    IF fields ? 'warnings' THEN
        DELETE FROM souqak.product_warnings w WHERE w.product_id = target_id;
        INSERT INTO souqak.product_warnings (product_id, merchant_id, position, title_ar, title_en, text_ar, text_en)
        SELECT target_id, store, i, x->>'titleAr', x->>'titleEn', x->>'textAr', x->>'textEn'
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(fields->'warnings') = 'array' THEN fields->'warnings'
            ELSE '[]' END) WITH ORDINALITY AS given(x, i);
    END IF;
    RETURN souqak.close_product_details(target_id, 'details', before);
EXCEPTION
    WHEN SQLSTATE 'SQ001' THEN
        GET STACKED DIAGNOSTICS answer = PG_EXCEPTION_DETAIL;
        RETURN answer::jsonb;
    WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS answer = CONSTRAINT_NAME;
        IF answer <> 'product_details_sku' THEN RAISE; END IF;
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('sku', 'taken'));
END
$$;

-- Only the stock, for a person who counts goods and changes nothing else. It is not publishing.
CREATE FUNCTION souqak.set_option_stock(target_id text, lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    product souqak.products%ROWTYPE;
    before jsonb;
    after jsonb;
    line jsonb;
    n integer;
    answer text;
BEGIN
    IF NOT souqak.may_change_options(souqak.stock_right(current_setting('souqak.merchant_id', true))) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO product FROM souqak.products p WHERE p.id = target_id AND p.merchant_id = store FOR SHARE;
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'missing'); END IF;
    IF product.archived_at IS NOT NULL THEN RETURN jsonb_build_object('outcome', 'archived'); END IF;
    PERFORM 1 FROM souqak.product_combinations c WHERE c.product_id = target_id ORDER BY c.id COLLATE "C" FOR UPDATE;
    before := souqak.product_options_view(target_id);
    FOR line, n IN SELECT x, i - 1 FROM jsonb_array_elements(lines) WITH ORDINALITY AS given(x, i) ORDER BY i LOOP
        IF NOT EXISTS (SELECT FROM souqak.product_combinations c
                       WHERE c.id = line->>'id' AND c.product_id = target_id AND c.retired_at IS NULL) THEN
            PERFORM souqak.refuse_field(format('stock.%s.id', n), 'missing');
        END IF;
        PERFORM souqak.count_option_stock(line->>'id', (line->>'onHand')::bigint, (line->>'stockRevision')::bigint,
            format('stock.%s.onHand', n));
    END LOOP;
    after := souqak.product_options_view(target_id);
    IF after <> before THEN
        PERFORM souqak.add_catalog_line('product', target_id, 'stock', (after->>'revision')::bigint, before, after);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', after);
EXCEPTION WHEN SQLSTATE 'SQ001' THEN
    GET STACKED DIAGNOSTICS answer = PG_EXCEPTION_DETAIL;
    RETURN answer::jsonb;
END
$$;

CREATE FUNCTION souqak.read_product_options(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.catalog_allowed(store, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM 1 FROM souqak.products p WHERE p.id = target_id AND p.merchant_id = store;
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'missing'); END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_options_view(target_id),
        'history', souqak.catalog_lines('product', target_id));
END
$$;

-- The number in stock that the vendor's product list shows. With a number per size or colour it is
-- the sum of the combinations on offer. No line: never entered.
CREATE OR REPLACE VIEW souqak.product_stock AS
    SELECT s.product_id, s.on_hand FROM inventory.stock s
    WHERE NOT (SELECT o.stock_per_option FROM souqak.option_settings o)
       OR NOT EXISTS (SELECT FROM souqak.product_combinations c
                      WHERE c.product_id = s.product_id AND c.retired_at IS NULL)
    UNION ALL
    SELECT c.product_id, sum(c.on_hand)::bigint FROM souqak.product_combinations c
    WHERE c.retired_at IS NULL AND (SELECT o.stock_per_option FROM souqak.option_settings o)
    GROUP BY c.product_id;

-- ---------------------------------------------------------------- What guests and shoppers read

-- One published product of a store that sells to the public: its choices and what describes it.
-- "soldOut" is yes or no, never a number. Null: there is no such product.
CREATE FUNCTION souqak.public_product(product_slug text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    product souqak.products%ROWTYPE;
    detail souqak.product_details%ROWTYPE;
BEGIN
    SELECT p.* INTO product FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
    WHERE p.slug = product_slug AND p.published;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO detail FROM souqak.product_details d WHERE d.product_id = product.id;
    RETURN jsonb_build_object(
        'slug', product.slug,
        'soldOut', NOT EXISTS (SELECT FROM souqak.product_combinations c WHERE c.product_id = product.id
                AND c.retired_at IS NULL AND (SELECT l.state FROM souqak.sale_line(product.id, c.id) l) = 'ok')
            AND (souqak.has_options(product.id)
                 OR (SELECT l.state FROM souqak.sale_line(product.id, NULL) l) <> 'ok'),
        'options', (SELECT coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'nameAr', t.name_ar,
                'nameEn', t.name_en, 'display', t.display,
                'values', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'slug', v.slug,
                        'nameAr', v.name_ar, 'nameEn', v.name_en, 'colour', v.colour) ORDER BY v.position, v.id), '[]')
                    FROM souqak.attribute_values v WHERE v.attribute_id = t.id AND EXISTS (
                        SELECT FROM souqak.combination_values l
                        JOIN souqak.product_combinations c ON c.id = l.combination_id
                        WHERE l.value_id = v.id AND c.product_id = product.id AND c.retired_at IS NULL))
                ) ORDER BY o.position), '[]')
            FROM souqak.product_options o JOIN souqak.catalog_terms t ON t.id = o.attribute_id
            WHERE o.product_id = product.id),
        'combinations', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id,
                'valueIds', (SELECT jsonb_agg(l.value_id ORDER BY o.position) FROM souqak.combination_values l
                    JOIN souqak.product_options o ON o.product_id = product.id AND o.attribute_id = l.attribute_id
                    WHERE l.combination_id = c.id),
                'priceMinor', c.price_halalas, 'originalPriceMinor', c.original_halalas, 'currency', c.currency,
                'sku', c.sku, 'pictureId', c.picture_id,
                'soldOut', (SELECT l.state FROM souqak.sale_line(product.id, c.id) l) <> 'ok') ORDER BY c.position), '[]')
            FROM souqak.product_combinations c WHERE c.product_id = product.id AND c.retired_at IS NULL),
        'sku', detail.sku,
        'categories', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug,
                'nameAr', c.name_ar, 'nameEn', c.name_en) ORDER BY c.level), '[]')
            FROM souqak.category_path(detail.category_id) c WHERE c.published),
        'brand', (SELECT jsonb_build_object('slug', t.slug, 'nameAr', t.name_ar, 'nameEn', t.name_en)
            FROM souqak.catalog_terms t WHERE t.id = detail.brand_id AND t.published),
        'tags', (SELECT coalesce(jsonb_agg(jsonb_build_object('slug', t.slug, 'nameAr', t.name_ar,
                'nameEn', t.name_en) ORDER BY t.slug), '[]')
            FROM souqak.product_tags g JOIN souqak.catalog_terms t ON t.id = g.tag_id
            WHERE g.product_id = product.id AND t.published),
        'specifications', souqak.specification_lines(product.id),
        'warnings', souqak.warning_lines(product.id));
END
$$;

-- What the filters of the search page count: for each published product what it can be found by.
-- Only published attributes. "choices" is one entry per combination on offer, or one for a product
-- without options, each with the attribute:value pairs that it has.
CREATE FUNCTION souqak.public_filter_facts() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'attributes', (SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('slug', t.slug,
                'valueSlug', v.slug, 'nameAr', t.name_ar, 'nameEn', t.name_en,
                'valueAr', v.name_ar, 'valueEn', v.name_en, 'colour', v.colour, 'position', v.position)), '[]')
            FROM souqak.catalog_terms t JOIN souqak.attribute_values v ON v.attribute_id = t.id
            JOIN souqak.open_shops s ON s.id = t.merchant_id
            WHERE t.published AND t.kind = 'attribute'),
        -- In one pass, because sale_line for each combination takes seconds in a large shop. The rule for
        -- "soldOut" is the same: no free piece, or no stock number.
        'products', (
            WITH shown AS (
                SELECT p.id, p.slug, st.on_hand - st.held AS free
                FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
                LEFT JOIN inventory.stock st ON st.product_id = p.id AND st.merchant_id = p.merchant_id
                WHERE p.published
            ), choice AS (
                SELECT w.id AS product_id, c.id, coalesce(CASE WHEN o.stock_per_option THEN c.on_hand - c.held
                    ELSE w.free END, 0) < 1 AS sold
                FROM shown w JOIN souqak.product_combinations c ON c.product_id = w.id AND c.retired_at IS NULL
                CROSS JOIN souqak.option_settings o
                UNION ALL
                SELECT w.id, '', coalesce(w.free, 0) < 1 FROM shown w WHERE NOT EXISTS (
                    SELECT FROM souqak.product_combinations c WHERE c.product_id = w.id AND c.retired_at IS NULL)
            ), had AS (
                SELECT c.product_id, c.id, l.value_id
                FROM choice c JOIN souqak.combination_values l ON l.combination_id = c.id
                UNION
                SELECT c.product_id, c.id, f.value_id
                FROM choice c JOIN souqak.product_specifications f ON f.product_id = c.product_id
                WHERE f.value_id IS NOT NULL
            ), paired AS (
                SELECT h.product_id, h.id, jsonb_agg(t.slug || ':' || v.slug) AS pairs
                FROM had h JOIN souqak.attribute_values v ON v.id = h.value_id
                JOIN souqak.catalog_terms t ON t.id = v.attribute_id AND t.published
                GROUP BY h.product_id, h.id
            ), listed AS (
                SELECT c.product_id, jsonb_agg(jsonb_build_object('soldOut', c.sold,
                    'pairs', coalesce(g.pairs, '[]'))) AS choices
                FROM choice c LEFT JOIN paired g ON g.product_id = c.product_id AND g.id = c.id
                GROUP BY c.product_id
            )
            SELECT coalesce(jsonb_agg(jsonb_build_object('slug', w.slug, 'choices', l.choices) ORDER BY w.slug), '[]')
            FROM shown w JOIN listed l ON l.product_id = w.id))
$$;

-- The published categories of one store. One under a hidden category is hidden too.
CREATE FUNCTION souqak.public_categories(store_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH RECURSIVE shown AS (
        SELECT t.* FROM souqak.catalog_terms t JOIN souqak.open_shops s ON s.id = t.merchant_id
        WHERE t.merchant_id = store_id AND t.kind = 'category' AND t.parent_id IS NULL AND t.published
        UNION ALL
        SELECT t.* FROM shown JOIN souqak.catalog_terms t ON t.parent_id = shown.id
        WHERE t.kind = 'category' AND t.published
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'parentId', parent_id, 'slug', slug,
        'nameAr', name_ar, 'nameEn', name_en, 'descriptionAr', description_ar, 'descriptionEn', description_en)
        ORDER BY name_en, id), '[]')
    FROM shown
$$;

-- ---------------------------------------------------------------- Who may call what

-- ---------------------------------------------------------------- The public search page (W031)

-- One page of the public search and the number behind every choice, from one moment. The answer has
-- the shape of searchResults in the app. Each filter's numbers follow all the other filters, not its own.
-- The server has already read the address: wanted = {q, category, store, brands[], stars[], rating,
-- discount, min, max, sort, page, specs[[attribute, value]], never}.
CREATE FUNCTION souqak.search_catalog(wanted jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH asked AS MATERIALIZED (
        SELECT
            ARRAY(SELECT w FROM unnest(string_to_array(souqak.plain_text(wanted->>'q'), ' ')) w WHERE w <> '') AS words,
            wanted->>'category' AS category, wanted->>'store' AS store,
            ARRAY(SELECT jsonb_array_elements_text(wanted->'brands')) AS brands,
            ARRAY(SELECT jsonb_array_elements_text(wanted->'stars')::integer) AS stars,
            coalesce((wanted->>'rating')::numeric, 0) AS rating,
            coalesce(wanted->>'discount', '') AS discount,
            (wanted->>'min')::bigint AS low, (wanted->>'max')::bigint AS high,
            coalesce(wanted->>'sort', '') AS sort, coalesce((wanted->>'page')::bigint, 1) AS page,
            coalesce((wanted->>'never')::boolean, false) AS never
    ), picked AS MATERIALIZED (
        SELECT DISTINCT x->>0 AS attribute, x->>1 AS value FROM jsonb_array_elements(wanted->'specs') x
    ), listed AS MATERIALIZED (
        SELECT p.id, p.merchant_id, p.slug, p.name_ar, p.name_en, p.description_ar, p.description_en, p.category,
            p.brand, p.price_halalas AS price, p.original_halalas AS original, p.rating, p.store_label
        FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
        WHERE p.published AND btrim(p.name_ar) <> '' AND btrim(p.name_en) <> '' AND btrim(p.description_ar) <> ''
            AND btrim(p.description_en) <> '' AND btrim(p.brand) <> '' AND btrim(p.store_label) <> ''
    ), found AS MATERIALIZED (
        -- The words, the category and the store: what no filter's numbers leave out.
        SELECT l.* FROM listed l CROSS JOIN asked a
        WHERE (a.category IS NULL OR l.category = a.category) AND (a.store IS NULL OR l.store_label = a.store)
            AND CASE WHEN cardinality(a.words) = 0 THEN true ELSE (
                SELECT bool_and(strpos(t.plain, w) > 0)
                FROM (SELECT souqak.plain_text(concat_ws(' ', l.name_ar, l.name_en, l.description_ar,
                        l.description_en, l.brand)) AS plain OFFSET 0) t, unnest(a.words) w) END
    ), choice AS MATERIALIZED (
        -- What can be bought: each combination on offer, or the product itself.
        SELECT c.product_id, c.id FROM listed l JOIN souqak.product_combinations c
            ON c.product_id = l.id AND c.retired_at IS NULL
        UNION ALL
        SELECT l.id, '' FROM listed l WHERE NOT EXISTS (
            SELECT FROM souqak.product_combinations c WHERE c.product_id = l.id AND c.retired_at IS NULL)
    ), had AS MATERIALIZED (
        -- The published attribute values of each choice: its own, and those of the specifications.
        SELECT DISTINCT h.product_id, h.id, t.slug AS attribute, v.slug AS value, t.name_ar, t.name_en,
            v.name_ar AS value_ar, v.name_en AS value_en, v.position
        FROM (
            SELECT c.product_id, c.id, l.value_id FROM choice c
            JOIN souqak.combination_values l ON l.combination_id = c.id
            UNION ALL
            SELECT c.product_id, c.id, f.value_id FROM choice c
            JOIN souqak.product_specifications f ON f.product_id = c.product_id WHERE f.value_id IS NOT NULL
        ) h
        JOIN souqak.attribute_values v ON v.id = h.value_id
        JOIN souqak.catalog_terms t ON t.id = v.attribute_id AND t.published AND t.kind = 'attribute'
    ), met AS MATERIALIZED (
        -- For each choice the chosen attributes it has one of the chosen values of.
        SELECT c.product_id, c.id, array_agg(DISTINCT h.attribute) FILTER (WHERE p.value IS NOT NULL) AS attributes
        FROM choice c
        LEFT JOIN had h ON h.product_id = c.product_id AND h.id = c.id
        LEFT JOIN picked p ON p.attribute = h.attribute AND p.value = h.value
        WHERE EXISTS (SELECT FROM picked)
        GROUP BY c.product_id, c.id
    ), spec_ok AS MATERIALIZED (
        SELECT DISTINCT m.product_id FROM met m
        WHERE coalesce(cardinality(m.attributes), 0) = (SELECT count(DISTINCT attribute) FROM picked)
    ), mark AS MATERIALIZED (
        SELECT f.*, floor(f.rating)::integer AS star,
            (a.low IS NULL OR f.price >= a.low) AND (a.high IS NULL OR f.price <= a.high) AS in_price,
            cardinality(a.brands) = 0 OR f.brand = ANY(a.brands) AS in_brand,
            cardinality(a.stars) = 0 OR floor(f.rating)::integer = ANY(a.stars) AS in_stars,
            CASE WHEN a.discount = '' THEN true
                 WHEN f.original <= f.price THEN false
                 WHEN a.discount = 'any' THEN true
                 ELSE (f.original - f.price)::numeric * 100 <= f.original::numeric * a.discount::integer END AS in_discount,
            NOT EXISTS (SELECT FROM picked) OR f.id IN (SELECT product_id FROM spec_ok) AS in_specs,
            NOT a.never AND f.rating >= a.rating AS possible
        FROM found f CROSS JOIN asked a
    ), hit AS MATERIALIZED (
        SELECT * FROM mark WHERE possible AND in_price AND in_brand AND in_stars AND in_discount AND in_specs
    ), shape AS MATERIALIZED (
        SELECT count(*) AS total, greatest(1, (count(*) + 17) / 18) AS pages FROM hit
    ), shown AS (
        SELECT h.* , row_number() OVER (ORDER BY CASE WHEN a.sort = 'price-asc' THEN h.price END,
                CASE WHEN a.sort = 'price-desc' THEN h.price END DESC,
                CASE WHEN a.sort = 'rating' THEN h.rating END DESC, h.slug COLLATE "C") AS place
        FROM hit h CROSS JOIN asked a
        ORDER BY place
        LIMIT 18 OFFSET (SELECT (least(a.page, s.pages) - 1) * 18 FROM asked a, shape s)
    ), priced AS MATERIALIZED (
        SELECT price FROM mark WHERE possible AND in_brand AND in_stars AND in_discount AND in_specs
    ), scale AS (
        -- Twelve steps in whole halalas, as priceDistribution in the app draws them.
        SELECT min(price) AS low, max(price) AS high, (max(price) - min(price) + 12) / 12 AS width FROM priced
    ), step AS (
        SELECT s.low + i * s.width AS start, count(p.price) AS number
        FROM scale s CROSS JOIN generate_series(0, 11) i
        LEFT JOIN priced p ON (p.price - s.low) / s.width = i
        WHERE s.low + i * s.width <= s.high
        GROUP BY 1
    ), brand_count AS (
        SELECT n.brand AS name, count(m.id) AS number
        FROM (SELECT DISTINCT brand FROM mark WHERE possible AND in_price AND in_stars AND in_discount AND in_specs
              UNION SELECT DISTINCT l.brand FROM listed l, asked a WHERE l.brand = ANY(a.brands)) n
        LEFT JOIN mark m ON m.brand = n.brand AND m.possible AND m.in_price AND m.in_stars AND m.in_discount AND m.in_specs
        GROUP BY n.brand
    ), spec_count AS (
        -- A value counts the products that have a choice with it which also meets every other chosen attribute.
        SELECT h.attribute, h.value, count(DISTINCT f.id) AS number
        FROM mark f JOIN had h ON h.product_id = f.id
        LEFT JOIN met m ON m.product_id = h.product_id AND m.id = h.id
        WHERE f.possible AND f.in_price AND f.in_brand AND f.in_stars AND f.in_discount
            AND NOT EXISTS (SELECT FROM picked p WHERE p.attribute <> h.attribute
                AND NOT coalesce(p.attribute = ANY(m.attributes), false))
        GROUP BY h.attribute, h.value
    ), spec_value AS (
        SELECT n.attribute, n.value, n.name_ar, n.name_en, n.value_ar, n.value_en, n.position,
            coalesce(c.number, 0) AS number
        FROM (SELECT attribute, value, min(name_ar) AS name_ar, min(name_en) AS name_en, min(value_ar) AS value_ar,
                min(value_en) AS value_en, min(position) AS position FROM had GROUP BY attribute, value) n
        LEFT JOIN spec_count c USING (attribute, value)
        WHERE c.number > 0 OR (n.attribute, n.value) IN (SELECT attribute, value FROM picked)
    )
    SELECT jsonb_build_object(
        'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('slug', s.slug,
                'name', jsonb_build_object('ar', s.name_ar, 'en', s.name_en),
                'description', jsonb_build_object('ar', s.description_ar, 'en', s.description_en),
                'category', s.category, 'brand', s.brand, 'priceHalalas', s.price, 'originalHalalas', s.original,
                'image', '/design/' || s.slug || '.webp', 'rating', s.rating, 'store', s.store_label)
                ORDER BY s.place), '[]') FROM shown s),
        'total', (SELECT total FROM shape), 'pages', (SELECT pages FROM shape),
        'page', (SELECT least(a.page, s.pages) FROM asked a, shape s),
        'nothing', NOT EXISTS (SELECT FROM found),
        'priceSteps', (SELECT coalesce(jsonb_agg(jsonb_build_object('from', start, 'count', number) ORDER BY start), '[]')
            FROM step),
        'priceCounts', (SELECT jsonb_build_array(count(*) FILTER (WHERE price <= 49999),
            count(*) FILTER (WHERE price BETWEEN 50000 AND 250000), count(*) FILTER (WHERE price >= 250001)) FROM priced),
        'brands', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'count', number)), '[]') FROM brand_count),
        'stars', (SELECT jsonb_agg(jsonb_build_object('level', level, 'count', (SELECT count(*) FROM mark m
                WHERE m.possible AND m.in_price AND m.in_brand AND m.in_discount AND m.in_specs AND m.star = level))
                ORDER BY level DESC) FROM generate_series(1, 5) level),
        'discounts', (SELECT jsonb_agg(jsonb_build_object('limit', most::text, 'count', (SELECT count(*) FROM mark m
                WHERE m.possible AND m.in_price AND m.in_brand AND m.in_stars AND m.in_specs AND m.original > m.price
                    AND (m.original - m.price)::numeric * 100 <= m.original::numeric * most)) ORDER BY most)
            FROM unnest(ARRAY[15, 25, 50, 65, 75]) most),
        'specs', (SELECT coalesce(jsonb_agg(g.one ORDER BY g.attribute), '[]') FROM (
            SELECT attribute, jsonb_build_object('attribute', attribute, 'ar', min(name_ar), 'en', min(name_en),
                'values', jsonb_agg(jsonb_build_object('value', value, 'ar', value_ar, 'en', value_en, 'count', number)
                    ORDER BY position, value)) AS one
            FROM spec_value GROUP BY attribute) g),
        'categories', (SELECT coalesce(jsonb_agg(DISTINCT category), '[]') FROM listed))
$$;

DO $$
DECLARE
    made regprocedure;
BEGIN
    -- tests/product-options.mjs fails when a function of this file is missing here.
    FOR made IN
        SELECT p.oid::regprocedure FROM pg_catalog.pg_proc p
        WHERE p.pronamespace = 'souqak'::regnamespace AND p.proname = ANY(ARRAY[
            'stock_right', 'may_change_options', 'lock_terms', 'refuse_change', 'refuse_field', 'repeated_line',
            'slug_of', 'view_changes', 'add_catalog_line', 'catalog_lines', 'category_path', 'category_branch',
            'term_view', 'term_uses', 'value_uses', 'delete_values', 'save_values', 'check_parent', 'change_term',
            'read_term', 'list_terms', 'has_options', 'combination_label', 'sale_line', 'move_option_stock',
            'require_option_on_hold', 'keep_stock_setting', 'keep_catalog_facts', 'product_options_view',
            'open_product_details', 'shopper_part', 'close_product_details', 'count_option_stock', 'specification_lines', 'warning_lines',
            'save_product_details', 'search_catalog', 'public_product', 'public_filter_facts', 'public_categories', 'save_product_options',
            'set_option_stock', 'read_product_options'])
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', made);
    END LOOP;
END
$$;
GRANT EXECUTE ON FUNCTION souqak.change_term(text,bigint,text,jsonb), souqak.read_term(text), souqak.list_terms(jsonb),
    souqak.save_product_options(text,bigint,jsonb), souqak.set_option_stock(text,jsonb),
    souqak.read_product_options(text), souqak.save_product_details(text,bigint,jsonb) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.search_catalog(jsonb), souqak.public_product(text), souqak.public_filter_facts(),
    souqak.public_categories(text) TO sq_guest, sq_shopper;

---------------------------------------------------------------------------------------------------
-- The basket, the holds and the order name the combination. The functions replaced below are the ones
-- of the orders and people-lists migrations with option_id added: compare them when those change.

-- One line for each combination. NULL is one value here, so a product without options has one line.
ALTER TABLE souqak.shopper_items ADD COLUMN option_id text,
    DROP CONSTRAINT shopper_items_pkey,
    ADD CONSTRAINT shopper_items_line UNIQUE NULLS NOT DISTINCT (account_id, slug, option_id);

ALTER TABLE inventory.basket_stock_holds ADD COLUMN option_id text;
DROP INDEX inventory.basket_stock_held_product, inventory.basket_stock_held_slug;
CREATE UNIQUE INDEX basket_stock_held_product ON inventory.basket_stock_holds (account_id, product_id, option_id)
    NULLS NOT DISTINCT WHERE NOT released;
CREATE UNIQUE INDEX basket_stock_held_slug ON inventory.basket_stock_holds (account_id, slug, option_id)
    NULLS NOT DISTINCT WHERE NOT released;

-- A quantity is taken only of something that can be named: a live combination of this product, or the
-- product itself when it has no options. Lines that were there before stay and can always be removed.
CREATE FUNCTION souqak.require_option_in_basket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.quantity IS NULL OR (TG_OP = 'UPDATE' AND NEW.quantity IS NOT DISTINCT FROM OLD.quantity) THEN
        RETURN NEW;
    END IF;
    IF NEW.option_id IS NULL AND souqak.has_options(NEW.product_id) THEN
        RAISE EXCEPTION 'This product is sold in options: name one' USING ERRCODE = 'SQ010';
    END IF;
    IF NEW.option_id IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.product_combinations c
        WHERE c.id = NEW.option_id AND c.product_id = NEW.product_id AND c.retired_at IS NULL) THEN
        RAISE EXCEPTION 'This option is not on sale' USING ERRCODE = 'SQ011';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER require_option_in_basket BEFORE INSERT OR UPDATE ON souqak.shopper_items
    FOR EACH ROW EXECUTE FUNCTION souqak.require_option_in_basket();

-- The signed-in shopper's lines that name a combination, with its own price and words. availability is
-- NULL for a line without a quantity. The prices are NULL when the combination is no longer on sale.
CREATE FUNCTION souqak.shopper_basket_option_lines()
RETURNS TABLE(slug text, option_id text, availability text, price_halalas bigint, original_halalas bigint,
    label_ar text, label_en text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, i.option_id,
        CASE WHEN i.quantity IS NULL THEN NULL
             WHEN goods.state = 'gone' THEN 'unavailable'
             WHEN goods.available IS NULL THEN 'unknown'
             WHEN goods.available < 1 THEN 'out-of-stock'
             WHEN goods.available < i.quantity THEN 'insufficient'
             ELSE 'sufficient' END,
        CASE WHEN goods.state <> 'gone' THEN goods.price_halalas END,
        CASE WHEN goods.state <> 'gone' THEN greatest(goods.original_halalas, goods.price_halalas) END,
        goods.label_ar, goods.label_en
    FROM souqak.shopper_items i
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    CROSS JOIN LATERAL souqak.sale_line(i.product_id, i.option_id) goods
    WHERE i.account_id = souqak.shopper_id() AND i.option_id IS NOT NULL
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

-- Lines with an option are answered by shopper_basket_option_lines.
CREATE OR REPLACE FUNCTION souqak.shopper_basket_availability()
RETURNS TABLE(slug text, availability text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, CASE
        WHEN st.on_hand IS NULL THEN 'unknown'
        WHEN st.on_hand - st.held = 0 THEN 'out-of-stock'
        WHEN st.on_hand - st.held < i.quantity THEN 'insufficient'
        ELSE 'sufficient'
    END
    FROM souqak.shopper_items i
    JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    LEFT JOIN inventory.stock st USING (product_id, merchant_id)
    WHERE i.account_id = souqak.shopper_id() AND i.quantity IS NOT NULL AND i.option_id IS NULL
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

-- The older gate calls this without the last argument: it holds the product itself.
DROP FUNCTION inventory.hold_stock(text,text,text,text,bigint,integer,uuid);
CREATE FUNCTION inventory.hold_stock(
    account text, merchant text, product text, listing text, expected bigint, units integer, attempt uuid, choice text DEFAULT NULL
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
        IF (prior.merchant_id, prior.product_id, prior.slug, prior.basket_revision, prior.quantity,
            prior.option_id)
           IS DISTINCT FROM (merchant, product, listing, expected, units, choice) THEN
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
      AND i.merchant_id = merchant AND i.quantity = units AND i.option_id IS NOT DISTINCT FROM choice FOR SHARE;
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
          AND h.option_id IS NOT DISTINCT FROM choice
    ) THEN
        RETURN 'conflict';
    END IF;

    IF choice IS NULL THEN
        -- Spend one revision now and keep another for this hold's release.
        UPDATE inventory.stock st
        SET held = st.held + units, hold_count = st.hold_count + 1, revision = st.revision + 1
        WHERE st.product_id = product AND st.merchant_id = merchant AND st.on_hand - st.held >= units
          AND 9223372036854775807 - st.revision - st.hold_count >= 2;
        IF NOT FOUND THEN
            RETURN 'unavailable';
        END IF;
    ELSIF (SELECT l.state FROM souqak.sale_line(product, choice) l) <> 'ok'
        OR souqak.move_option_stock(choice, units, 'hold') <> 'ok' THEN
        RETURN 'unavailable';
    END IF;

    INSERT INTO inventory.basket_stock_holds
        (account_id, request_key, product_id, merchant_id, slug, basket_revision, quantity, option_id)
    VALUES (account, attempt, product, merchant, listing, expected, units, choice);
    RETURN 'reserved';
END
$$;

CREATE OR REPLACE FUNCTION inventory.release_stock(account text, merchant text, attempt uuid)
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
    IF prior.option_id IS NOT NULL THEN
        -- 'gone': the product was deleted, and its combinations with it.
        PERFORM souqak.move_option_stock(prior.option_id, prior.quantity, 'release');
    ELSE
        UPDATE inventory.stock st
        SET held = st.held - prior.quantity, hold_count = st.hold_count - 1, revision = st.revision + 1
        WHERE st.product_id = prior.product_id AND st.merchant_id = prior.merchant_id;
    END IF;
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt;
    RETURN 'released';
END
$$;

CREATE OR REPLACE FUNCTION inventory.spend_stock(account text, merchant text, attempt uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    sold inventory.basket_stock_holds%ROWTYPE;
BEGIN
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant AND NOT h.released
    RETURNING * INTO sold;
    IF FOUND AND sold.option_id IS NOT NULL THEN
        IF souqak.move_option_stock(sold.option_id, sold.quantity, 'sell') <> 'ok' THEN
            RAISE EXCEPTION 'The held stock is gone';
        END IF;
        RETURN;
    END IF;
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

CREATE OR REPLACE FUNCTION souqak.restock_cancelled_part() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    FOR item IN
        SELECT * FROM souqak.shopper_order_lines l
        WHERE l.order_id = NEW.order_id AND l.merchant_id = NEW.merchant_id ORDER BY l.product_id, l.option_id
    LOOP
        IF item.option_id IS NOT NULL THEN
            -- A combination that was deleted since has no count to return to.
            PERFORM souqak.move_option_stock(item.option_id, item.quantity, 'return');
        ELSE
            UPDATE inventory.stock st SET on_hand = st.on_hand + item.quantity, revision = st.revision + 1
            WHERE st.product_id = item.product_id AND st.merchant_id = item.merchant_id;
        END IF;
    END LOOP;
    RETURN NULL;
END
$$;

-- choice->'lines' names the ticked lines as {slug, optionId}, with optionId null for a product without
-- options. Left out: the whole basket. A product is never enough to choose one of its options.
CREATE FUNCTION souqak.is_ticked(choice jsonb, slug text, option_id text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN choice->'lines' IS NULL
        OR choice->'lines' @> jsonb_build_array(jsonb_build_object('slug', slug, 'optionId', option_id));
END
$$;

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

CREATE OR REPLACE FUNCTION souqak.finish_order(target text, result text) RETURNS void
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

    FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = target ORDER BY l.product_id, l.option_id LOOP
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
      AND i.option_id IS NOT DISTINCT FROM l.option_id
      AND i.product_id = l.product_id AND i.quantity <= l.quantity AND NOT i.saved;
    UPDATE souqak.shopper_items i SET quantity = CASE WHEN i.quantity > l.quantity THEN i.quantity - l.quantity END
    FROM souqak.shopper_order_lines l
    WHERE l.order_id = target AND i.account_id = ended.account_id AND i.slug = l.slug
      AND i.option_id IS NOT DISTINCT FROM l.option_id
      AND i.product_id = l.product_id AND i.quantity IS NOT NULL;
    UPDATE souqak.shopper_baskets b SET revision = b.revision + 1 WHERE b.account_id = ended.account_id;
END
$$;

CREATE OR REPLACE FUNCTION souqak.expire_unpaid_orders(batch integer) RETURNS integer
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
    PERFORM 1 FROM souqak.product_combinations c
    WHERE c.id IN (SELECT l.option_id FROM souqak.shopper_order_lines l WHERE l.order_id = ANY(overdue))
    ORDER BY c.product_id, c.id FOR NO KEY UPDATE;
    FOREACH target IN ARRAY overdue LOOP
        PERFORM souqak.finish_order(target, 'expired');
    END LOOP;
    RETURN cardinality(overdue);
END
$$;

CREATE OR REPLACE FUNCTION souqak.place_order(attempt uuid, seen text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    digest text := encode(sha256(convert_to(jsonb_build_array(seen, choice)::text, 'UTF8')), 'hex');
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
    WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
    ORDER BY p.id FOR SHARE OF p, s;
    PERFORM 1 FROM inventory.stock st
    WHERE st.product_id IN (
        SELECT i.product_id FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
        UNION SELECT l.product_id FROM souqak.shopper_order_lines l WHERE l.order_id = prior.id)
    ORDER BY st.product_id FOR NO KEY UPDATE;
    PERFORM 1 FROM souqak.product_combinations c
    WHERE c.id IN (
        SELECT i.option_id FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
        UNION SELECT l.option_id FROM souqak.shopper_order_lines l WHERE l.order_id = prior.id)
    ORDER BY c.product_id, c.id FOR NO KEY UPDATE;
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
            name_en, quantity, unit_price_minor, original_price_minor, discount_minor, option_id, option_ar, option_en)
        SELECT new_id, l.line, l."merchantId", l."productId", l.slug, l."nameAr", l."nameEn", l.quantity,
            l."unitPriceMinor", l."originalPriceMinor", l."discountMinor", l."optionId", l."optionAr", l."optionEn"
        FROM jsonb_to_recordset(quote->'lines') AS l(line integer, "merchantId" text, "productId" text,
            slug text, "nameAr" text, "nameEn" text, quantity integer, "unitPriceMinor" bigint,
            "originalPriceMinor" bigint, "discountMinor" bigint, "optionId" text, "optionAr" text, "optionEn" text);

        INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor)
        VALUES (new_id, choice->>'method', (quote->>'totalMinor')::bigint);

        FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = new_id ORDER BY l.product_id, l.option_id LOOP
            IF inventory.hold_stock(person, item.merchant_id, item.product_id, item.slug, basket,
                item.quantity, item.hold_key, item.option_id) <> 'reserved' THEN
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

CREATE OR REPLACE FUNCTION souqak.set_saved(listing text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    found_product record;
    target text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.saved.own') OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The basket writes the same rows, and waits for the same lock.
    INSERT INTO souqak.shopper_baskets (account_id) VALUES (person) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR UPDATE;

    SELECT c.product_id, c.merchant_id, c.legacy_selection INTO found_product
    FROM souqak.shopper_catalog c WHERE c.slug = listing;
    IF wanted THEN
        IF found_product.product_id IS NULL THEN
            RETURN jsonb_build_object('outcome', 'missing', 'field', 'slug');
        END IF;
        target := found_product.product_id;
    ELSE
        -- Also a product that is no longer on sale can be removed.
        target := coalesce((SELECT i.product_id FROM souqak.shopper_items i
            WHERE i.account_id = person AND i.slug = listing LIMIT 1), found_product.product_id);
        DELETE FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.product_id = target AND i.quantity IS NULL;
        UPDATE souqak.shopper_items i SET saved = false
        WHERE i.account_id = person AND i.product_id = target AND i.saved;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;

    -- By product, so that a changed address of the listing cannot save it twice.
    IF EXISTS (SELECT FROM souqak.shopper_items i
               WHERE i.account_id = person AND i.product_id = target AND i.saved) THEN
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF (SELECT count(*) FROM souqak.shopper_items i WHERE i.account_id = person AND i.saved) >= 500 THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    UPDATE souqak.shopper_items i SET saved = true
    WHERE i.account_id = person AND i.slug = (SELECT o.slug FROM souqak.shopper_items o
        WHERE o.account_id = person AND o.product_id = target ORDER BY o.slug = listing DESC, o.slug LIMIT 1)
      -- One row carries the mark: the one without an option when there is one.
      AND i.option_id IS NOT DISTINCT FROM (SELECT o.option_id FROM souqak.shopper_items o
          WHERE o.account_id = person AND o.product_id = target AND o.slug = i.slug
          ORDER BY o.option_id NULLS FIRST LIMIT 1);
    IF NOT FOUND THEN
        INSERT INTO souqak.shopper_items
            (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
        VALUES (person, listing, NULL, true, target, found_product.merchant_id, found_product.legacy_selection)
        ON CONFLICT (account_id, slug, option_id) DO NOTHING;
        -- The basket still holds another product under this address.
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'used');
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

REVOKE ALL ON FUNCTION souqak.is_ticked(jsonb,text,text), souqak.require_option_in_basket(), souqak.shopper_basket_option_lines(),
    inventory.hold_stock(text,text,text,text,bigint,integer,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_basket_option_lines() TO sq_shopper;

COMMIT;
