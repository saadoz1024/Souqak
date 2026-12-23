-- The website a vendor builds: for each page one private draft, versions that never change, and the one
-- that is live. Apply after the store settings, under the same migration owner.
--
-- What it keeps of the store page (2026-12-24-22-store-settings.sql): the store's name, link, logo, cover,
-- contact, hours and policies, with their own versions, and the three rights vendor.store.read, .write and
-- .publish. What it replaces: the look parts of that page (theme, heading, sections, products, fonts, menu,
-- header) and the older editor of the pilot. Both end here, so that there is one place for the look.
--
-- The server checks the shape of a page (lib/site-check.ts). The database checks the rights, the size, the
-- version, and that every product and picture belongs to the store.
BEGIN;

-- ---------------------------------------------------------------- Tables

-- The ids that a page names, read from the page itself, so nobody has to be believed.
-- key is 'product' or 'file': lib/site-blocks.ts uses these names for nothing else.
CREATE FUNCTION appearance_private.site_ids(data jsonb, key text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(array_agg(DISTINCT v.id #>> '{}'), '{}')
    FROM jsonb_path_query(data, CASE key WHEN 'product' THEN 'strict $.**.product'::jsonpath
        WHEN 'file' THEN 'strict $.**.file'::jsonpath END) v(id)
    WHERE jsonb_typeof(v.id) = 'string'
$$;

CREATE TABLE appearance_private.site_drafts (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    page text NOT NULL CHECK (page IN ('home', 'product', 'category', 'basket')),
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 300000),
    -- The template it began with. A note only: the copy belongs to the store.
    template text,
    saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    saved_by text NOT NULL,
    PRIMARY KEY (merchant_id, page)
);

-- A version keeps the number its draft had. published: shoppers could see it. Otherwise it is a draft
-- that was kept because a template or an older version took its place.
CREATE TABLE appearance_private.site_versions (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    page text NOT NULL CHECK (page IN ('home', 'product', 'category', 'basket')),
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND octet_length(data::text) <= 300000),
    template text,
    published boolean NOT NULL,
    made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    made_by text NOT NULL,
    -- For the gate of the pictures, which is asked for each picture a shopper opens.
    files text[] GENERATED ALWAYS AS (appearance_private.site_ids(data, 'file')) STORED,
    PRIMARY KEY (merchant_id, page, revision)
);

CREATE FUNCTION appearance_private.keep_site_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT OLD.published THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'A version of a website never changes' USING ERRCODE = '23514';
END
$$;
CREATE TRIGGER keep_site_version BEFORE UPDATE OR DELETE ON appearance_private.site_versions
    FOR EACH ROW EXECUTE FUNCTION appearance_private.keep_site_version();

CREATE TABLE appearance_private.site_live (
    merchant_id text NOT NULL,
    page text NOT NULL,
    revision bigint NOT NULL,
    PRIMARY KEY (merchant_id, page),
    FOREIGN KEY (merchant_id, page, revision) REFERENCES appearance_private.site_versions
);

-- ---------------------------------------------------------------- Who may

-- The one place that says who may work on a website. Whether a store may build before Souqak approves it,
-- and what a plan allows, is not decided: either would be added here and nowhere else.
-- Changes lock the store's settings, so the steps of one store follow one after the other.
CREATE FUNCTION souqak.may_site(owner_id text, step text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN CASE step
        WHEN 'read' THEN souqak.allowed(owner_id, 'vendor.store.read')
        WHEN 'edit' THEN souqak.may_change_store(owner_id, 'vendor.store.write')
        WHEN 'publish' THEN souqak.may_change_store(owner_id, 'vendor.store.publish')
        ELSE false END;
END
$$;

-- ---------------------------------------------------------------- Draft

-- Saves the whole page as the new draft. keep: the draft that was there stays among the versions, because
-- a template or an older version takes its place. expected 0: there is no draft yet.
CREATE FUNCTION souqak.save_site_page(
    owner_id text, page_name text, expected bigint, wanted jsonb, from_template text, keep boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.site_drafts%ROWTYPE;
    refused text;
    picture text;
BEGIN
    IF NOT souqak.may_site(owner_id, 'edit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM appearance_private.site_drafts d
    WHERE d.merchant_id = owner_id AND d.page = page_name FOR UPDATE;
    -- A repeated click finds its own work already saved.
    IF saved.data = wanted AND expected IN (saved.revision, saved.revision - 1) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', saved.revision::text);
    END IF;
    IF coalesce(saved.revision, 0) <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(saved.revision, 0)::text);
    END IF;

    -- A product may still be hidden, but never belong to somebody else.
    SELECT min(n.id) INTO refused FROM unnest(appearance_private.site_ids(wanted, 'product')) n(id)
    WHERE NOT EXISTS (SELECT FROM souqak.products p WHERE p.id = n.id AND p.merchant_id = owner_id);
    IF refused IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', 'product.' || refused);
    END IF;
    -- In a block of its own: when one picture is refused, none is attached.
    BEGIN
        FOREACH picture IN ARRAY appearance_private.site_ids(wanted, 'file') LOOP
            IF NOT souqak.take_picture(owner_id, picture) THEN
                refused := 'file.' || picture;
                RAISE EXCEPTION USING ERRCODE = 'SQ001';
            END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', refused);
    END;

    IF keep AND saved.revision IS NOT NULL THEN
        INSERT INTO appearance_private.site_versions (merchant_id, page, revision, data, template, published, made_at, made_by)
        VALUES (owner_id, page_name, saved.revision, saved.data, saved.template, false, saved.saved_at, saved.saved_by)
        ON CONFLICT DO NOTHING;
        -- Choosing templates all day must not fill the database. Published versions always stay.
        DELETE FROM appearance_private.site_versions v WHERE v.merchant_id = owner_id AND v.page = page_name
            AND NOT v.published AND v.revision NOT IN (
                SELECT x.revision FROM appearance_private.site_versions x
                WHERE x.merchant_id = owner_id AND x.page = page_name AND NOT x.published
                ORDER BY x.revision DESC LIMIT 20);
    END IF;
    INSERT INTO appearance_private.site_drafts (merchant_id, page, revision, data, template, saved_by)
    VALUES (owner_id, page_name, 1, wanted, from_template, souqak.request_user())
    ON CONFLICT (merchant_id, page) DO UPDATE SET revision = saved.revision + 1, data = wanted,
        template = CASE WHEN keep THEN from_template ELSE saved.template END,
        saved_at = clock_timestamp(), saved_by = EXCLUDED.saved_by;
    -- An editor saves every few seconds, so a plain save leaves no line. The draft knows who and when.
    IF keep THEN
        PERFORM souqak.add_setting_line(owner_id, 'site', page_name,
            CASE WHEN from_template IS NULL THEN 'restore' ELSE 'template' END, expected + 1,
            jsonb_strip_nulls(jsonb_build_object('template', from_template)));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'revision', (expected + 1)::text);
END
$$;

-- ---------------------------------------------------------------- Publish

-- expected_store: the draft of the store page that the person saw. Asked only when that page goes out too.
CREATE FUNCTION souqak.publish_site_page(owner_id text, page_name text, expected bigint, expected_store bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.site_drafts%ROWTYPE;
    first_page bigint;
    refused text;
    answer jsonb;
BEGIN
    IF NOT souqak.may_site(owner_id, 'publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM appearance_private.site_drafts d
    WHERE d.merchant_id = owner_id AND d.page = page_name FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF EXISTS (SELECT FROM appearance_private.site_live l
               WHERE l.merchant_id = owner_id AND l.page = page_name AND l.revision = expected) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', expected::text);
    END IF;
    -- A picture may have been deleted since the draft was saved.
    SELECT min(n.id) INTO refused FROM unnest(appearance_private.site_ids(saved.data, 'file')) n(id)
    WHERE NOT EXISTS (SELECT FROM souqak.files f
        WHERE f.id = n.id AND f.merchant_id = owner_id AND f.purpose = 'store-picture');
    IF refused IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', 'file.' || refused);
    END IF;
    -- A website is found under the store's link and shows its name. The first time, the whole store page goes
    -- out with it: name, link, logo, cover, contact, hours and policies. So the vendor presses one button, but
    -- only for the store page they saw: a colleague may have changed it since. No number counts as not seen.
    -- Nothing is written yet when that is refused. A store page that is live already is never touched here.
    IF NOT EXISTS (SELECT FROM appearance_private.live_versions l WHERE l.merchant_id = owner_id) THEN
        SELECT d.revision INTO first_page FROM appearance_private.drafts d WHERE d.merchant_id = owner_id FOR UPDATE;
        IF first_page IS NULL THEN
            RETURN jsonb_build_object('outcome', 'incomplete', 'fields', '["profile.handle", "profile.name"]'::jsonb);
        ELSIF expected_store IS DISTINCT FROM first_page THEN
            RETURN jsonb_build_object('outcome', 'store_unseen', 'revision', first_page::text);
        END IF;
        answer := souqak.go_live(owner_id, first_page, 'publish');
        IF answer->>'outcome' <> 'ok' THEN RETURN answer; END IF;
    END IF;
    INSERT INTO appearance_private.site_versions (merchant_id, page, revision, data, template, published, made_by)
    VALUES (owner_id, page_name, saved.revision, saved.data, saved.template, true, souqak.request_user())
    ON CONFLICT DO NOTHING;
    INSERT INTO appearance_private.site_live VALUES (owner_id, page_name, saved.revision)
    ON CONFLICT (merchant_id, page) DO UPDATE SET revision = EXCLUDED.revision;
    PERFORM souqak.add_setting_line(owner_id, 'site', page_name, 'publish', saved.revision, '{}');
    RETURN jsonb_build_object('outcome', 'ok', 'revision', saved.revision::text, 'store', first_page::text);
END
$$;

-- Shows an earlier published version to shoppers again, at once. The draft stays as it is.
-- expected is the live version that the person saw.
CREATE FUNCTION souqak.show_site_version(owner_id text, page_name text, target bigint, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    live bigint;
BEGIN
    IF NOT souqak.may_site(owner_id, 'publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT l.revision INTO live FROM appearance_private.site_live l
    WHERE l.merchant_id = owner_id AND l.page = page_name;
    IF live = target THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', target::text);
    ELSIF NOT EXISTS (SELECT FROM appearance_private.site_versions v WHERE v.merchant_id = owner_id
            AND v.page = page_name AND v.revision = target AND v.published) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF live IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', live::text);
    END IF;
    UPDATE appearance_private.site_live l SET revision = target WHERE l.merchant_id = owner_id AND l.page = page_name;
    PERFORM souqak.add_setting_line(owner_id, 'site', page_name, 'show', target, '{}');
    RETURN jsonb_build_object('outcome', 'ok', 'revision', target::text);
END
$$;

-- ---------------------------------------------------------------- Read

-- The state of the named products and pictures, for the editor. What is not in the list is gone.
CREATE FUNCTION souqak.site_named(owner_id text, data jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'products', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'slug', p.slug,
                'published', p.published) ORDER BY p.id), '[]')
            FROM souqak.products p
            WHERE p.merchant_id = owner_id AND p.id = ANY (appearance_private.site_ids(data, 'product'))),
        'files', (SELECT coalesce(jsonb_agg(f.id ORDER BY f.id), '[]') FROM souqak.files f
            WHERE f.merchant_id = owner_id AND f.purpose = 'store-picture'
              AND f.id = ANY (appearance_private.site_ids(data, 'file'))))
$$;

-- store: what publishing now would send out besides the website. Null when the store page is live already.
CREATE FUNCTION souqak.read_site_page(owner_id text, page_name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.may_site(owner_id, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'revision', '0', 'data', NULL, 'template', NULL)
        || coalesce((SELECT jsonb_build_object('revision', d.revision::text, 'data', d.data, 'template', d.template,
                'savedAt', d.saved_at, 'savedBy', d.saved_by) || souqak.site_named(owner_id, d.data)
            FROM appearance_private.site_drafts d WHERE d.merchant_id = owner_id AND d.page = page_name),
            '{"savedAt": null, "savedBy": null, "products": [], "files": []}')
        || jsonb_build_object(
        'store', CASE WHEN NOT EXISTS (SELECT FROM appearance_private.live_versions l WHERE l.merchant_id = owner_id)
            THEN coalesce((SELECT jsonb_build_object('revision', d.revision::text, 'profile', d.layout->'profile')
                FROM appearance_private.drafts d WHERE d.merchant_id = owner_id), '{"revision": "0", "profile": null}') END,
        'live', (SELECT l.revision::text FROM appearance_private.site_live l
                 WHERE l.merchant_id = owner_id AND l.page = page_name),
        'versions', (SELECT coalesce(jsonb_agg(jsonb_build_object('revision', v.revision::text, 'published', v.published,
                         'template', v.template, 'at', v.made_at, 'by', v.made_by) ORDER BY v.revision DESC), '[]')
                     FROM (SELECT * FROM appearance_private.site_versions x
                           WHERE x.merchant_id = owner_id AND x.page = page_name
                           ORDER BY x.revision DESC LIMIT 70) v));
END
$$;

CREATE FUNCTION souqak.read_site_version(owner_id text, page_name text, target bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.may_site(owner_id, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN coalesce((SELECT jsonb_build_object('outcome', 'ok', 'revision', v.revision::text, 'data', v.data,
            'published', v.published, 'template', v.template) || souqak.site_named(owner_id, v.data)
        FROM appearance_private.site_versions v
        WHERE v.merchant_id = owner_id AND v.page = page_name AND v.revision = target),
        jsonb_build_object('outcome', 'missing'));
END
$$;

-- For everybody, once the server's switch for store pages is on. The link leads to the store here and
-- nowhere else, so a store's own domain would later be one more way to the same id.
-- Of the products it answers only those of this store that are published at this moment. The contact is the
-- one of the live store page, which shoppers see there too. files are the pictures of the page that still exist.
CREATE FUNCTION souqak.public_site_page(wanted text, page_name text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((
        SELECT jsonb_build_object('outcome', 'ok', 'revision', v.revision::text, 'data', v.data,
            'contact', souqak.live_page(l.merchant_id) #> '{profile,contact}',
            'files', (SELECT coalesce(jsonb_agg(f.id), '[]') FROM souqak.files f
                WHERE f.merchant_id = l.merchant_id AND f.purpose = 'store-picture' AND f.id = ANY (v.files)),
            'named', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'slug', p.slug)), '[]')
                FROM souqak.products p WHERE p.merchant_id = l.merchant_id AND p.published
                  AND p.id = ANY (appearance_private.site_ids(v.data, 'product'))),
            'newest', (SELECT coalesce(jsonb_agg(n.slug ORDER BY n.number DESC), '[]')
                FROM (SELECT p.slug, p.number FROM souqak.products p
                      WHERE p.merchant_id = l.merchant_id AND p.published
                      ORDER BY p.number DESC LIMIT 24) n))
        FROM appearance_private.site_live l
        JOIN appearance_private.site_versions v USING (merchant_id, page, revision)
        WHERE l.merchant_id = souqak.store_of_handle(wanted) AND l.page = page_name
    ), jsonb_build_object('outcome', 'missing'))
$$;

-- ---------------------------------------------------------------- Pictures

-- The gate of the purpose store-picture, as before. New: a picture is also public while a live page of the
-- website names it.
CREATE OR REPLACE FUNCTION souqak.settings_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    public_now boolean;
BEGIN
    IF step = 'read' THEN
        RETURN souqak.allowed(store_id, 'vendor.store.read');
    END IF;
    IF step = 'add' THEN
        RETURN souqak.allowed(store_id, 'vendor.store.write') OR souqak.allowed(store_id, 'vendor.locations.write');
    END IF;
    -- Public means: a file of this record is named by the live page, by a published branch or by the website.
    public_now := EXISTS (
        SELECT FROM souqak.files f
        JOIN souqak.open_shops o ON o.id = f.merchant_id
        WHERE f.merchant_id = store_id AND f.purpose = 'store-picture' AND f.parent_id = parent
          AND (f.id IN (souqak.live_page(store_id) #>> '{profile,logoFileId}',
                  souqak.live_page(store_id) #>> '{profile,coverFileId}')
              OR EXISTS (SELECT FROM souqak.store_locations l
                         WHERE l.merchant_id = store_id AND l.published AND l.picture_file_id = f.id)
              OR EXISTS (SELECT FROM appearance_private.site_live s
                         JOIN appearance_private.site_versions v USING (merchant_id, page, revision)
                         WHERE s.merchant_id = store_id AND f.id = ANY (v.files))));
    IF step = 'public' THEN
        RETURN public_now;
    END IF;
    -- What shoppers see is replaced by a new file and a publication, never changed in place.
    IF step = 'change' THEN
        RETURN NOT public_now AND (souqak.allowed(store_id, 'vendor.store.write')
            OR souqak.allowed(store_id, 'vendor.locations.write'));
    END IF;
    RETURN false;
END
$$;

-- ---------------------------------------------------------------- What this replaces

-- The store page keeps only the profile. The rest of the function stays exactly as it was reviewed, and
-- the first save of an older draft drops the parts that nobody reads any more.
DO $$
DECLARE
    before text := pg_get_functiondef('souqak.save_store_page(text,bigint,jsonb)'::regprocedure);
    after text := replace(before, 'page := coalesce(saved.layout, ''{}'') || (parts - ''profile'');',
        'page := CASE WHEN saved.layout ? ''profile'' THEN jsonb_build_object(''profile'', saved.layout->''profile'') ELSE ''{}'' END;');
BEGIN
    IF after = before THEN
        RAISE EXCEPTION 'Unexpected text in souqak.save_store_page';
    END IF;
    EXECUTE after;
END
$$;

CREATE OR REPLACE FUNCTION souqak.public_store(wanted text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := souqak.store_of_handle(wanted);
    page jsonb := souqak.live_page(owner_id);
BEGIN
    IF page IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'store', souqak.store_card(owner_id) || jsonb_build_object(
        'contact', page #> '{profile,contact}', 'hours', page #> '{profile,hours}',
        'policies', page #> '{profile,policies}',
        'categories', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.category, 'productCount', c.held)
                ORDER BY c.held DESC, c.category), '[]')
            FROM (SELECT p.category, count(*) AS held FROM souqak.products p
                  WHERE p.merchant_id = owner_id AND p.published GROUP BY p.category) c),
        'branchCount', (SELECT count(*) FROM souqak.store_locations l
            WHERE l.merchant_id = owner_id AND l.published)));
END
$$;

-- The older editor of the pilot was never connected to an account. Its tables stay until the pilot goes.
REVOKE ALL ON FUNCTION appearance_private.access_draft(text,text,text,bigint,jsonb),
    appearance_private.publish_draft(text,text,text,bigint) FROM sq_member;

-- ---------------------------------------------------------------- Who may call what

ALTER TABLE appearance_private.site_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.site_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.site_live ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON appearance_private.site_drafts, appearance_private.site_versions, appearance_private.site_live
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
REVOKE ALL ON FUNCTION appearance_private.site_ids(jsonb,text), appearance_private.keep_site_version(),
    souqak.may_site(text,text), souqak.save_site_page(text,text,bigint,jsonb,text,boolean),
    souqak.publish_site_page(text,text,bigint,bigint), souqak.show_site_version(text,text,bigint,bigint),
    souqak.site_named(text,jsonb), souqak.read_site_page(text,text), souqak.read_site_version(text,text,bigint),
    souqak.public_site_page(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.save_site_page(text,text,bigint,jsonb,text,boolean),
    souqak.publish_site_page(text,text,bigint,bigint), souqak.show_site_version(text,text,bigint,bigint),
    souqak.read_site_page(text,text), souqak.read_site_version(text,text,bigint),
    souqak.public_site_page(text,text) TO sq_app;

COMMIT;
