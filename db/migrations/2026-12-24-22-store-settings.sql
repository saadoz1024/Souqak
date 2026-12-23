-- Settings of a store: its page with the link, branches, shipping, tax number, investment and the look
-- of the workspace. Apply after the permissions, product and appearance migrations, under the same
-- migration owner.
--
-- Nobody reads or writes these tables directly. Each function asks for its permission again, and it
-- answers a refusal as an outcome before it writes anything. The person is souqak.request_user().
--
-- For other pieces, callable by the migration owner's functions only:
--   souqak.begin_store_page(store, page)       the first draft of an approved application
--   souqak.store_of_handle(link)               the store behind a public link, or null
--   souqak.shipping_options(store, country, city, grams, subtotal)   prices for checkout
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.store.read', 'business'),
    ('vendor.store.write', 'business'),
    ('vendor.store.publish', 'business'),
    ('vendor.locations.write', 'business'),
    ('vendor.shipping.write', 'business'),
    ('vendor.tax.write', 'business'),
    ('vendor.investment.write', 'business'),
    ('vendor.workspace.look', 'business'),
    ('staff.content.write', 'staff');

-- ---------------------------------------------------------------- Shared parts

-- Arabic marks, letter forms, capitals and spaces make no difference: the rule of normalize() in
-- lib/catalog.ts. NFKD already takes the hamza off its letter.
CREATE FUNCTION souqak.search_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT btrim(regexp_replace(translate(regexp_replace(lower(normalize(value, NFKD)),
        '[\u0300-\u036F\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]',
        '', 'g'), 'ٱىة', 'ايه'), '\s+', ' ', 'g'))
$$;

-- The settings of one store change one after the other. So "the first address" and "the only main
-- one" stay true when two people save at the same moment.
CREATE FUNCTION souqak.may_change_store(owner_id text, permission text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.may_change_catalog(owner_id, permission) THEN RETURN false; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('souqak.store_settings:' || owner_id, 0));
    RETURN true;
END
$$;

-- Who, when, what. No foreign keys: a line outlives the row it is about.
CREATE TABLE souqak.setting_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Null for Souqak's own content.
    merchant_id text,
    subject text NOT NULL,
    subject_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX setting_history_by_subject ON souqak.setting_history (merchant_id, subject, id);

CREATE FUNCTION souqak.add_setting_line(
    owner_id text, subject text, subject_id text, action text, revision bigint, changes jsonb
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO souqak.setting_history (merchant_id, subject, subject_id, actor, action, revision, changes)
    VALUES (owner_id, subject, subject_id, coalesce(souqak.request_user(), session_user::text),
        action, revision, changes)
$$;

CREATE FUNCTION souqak.setting_lines(owner_id text, about text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', h.subject_id, 'actor', h.actor, 'action', h.action,
        'revision', h.revision::text, 'at', h.at, 'changes', h.changes) ORDER BY h.id DESC), '[]')
    FROM (SELECT * FROM souqak.setting_history x
          WHERE x.merchant_id IS NOT DISTINCT FROM owner_id AND x.subject = about
          ORDER BY x.id DESC LIMIT 100) h
$$;

-- The database alone counts versions and sets the times.
CREATE FUNCTION souqak.stamp_setting() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.revision := 1;
        NEW.created_at := clock_timestamp();
        NEW.updated_at := NEW.created_at;
    ELSE
        NEW.revision := OLD.revision + 1;
        NEW.created_at := OLD.created_at;
        NEW.updated_at := clock_timestamp();
    END IF;
    RETURN NEW;
END
$$;

-- A trigger, so that every path that changes a row leaves a line. The first argument names the
-- subject. With 'names' as the second one the line says which fields changed and keeps no value.
CREATE FUNCTION souqak.record_setting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    before jsonb := to_jsonb(OLD);
    after jsonb := to_jsonb(NEW);
    line jsonb := CASE WHEN TG_OP = 'DELETE' THEN before ELSE after END;
    diff jsonb := '{}';
BEGIN
    IF TG_OP = 'UPDATE' THEN
        SELECT coalesce(jsonb_object_agg(n.key, CASE WHEN TG_ARGV[1] = 'names' THEN 'true'
            ELSE jsonb_build_object('from', o.value, 'to', n.value) END), '{}') INTO diff
        FROM jsonb_each(after - ARRAY['revision', 'updated_at']) n JOIN jsonb_each(before) o USING (key)
        WHERE n.value IS DISTINCT FROM o.value;
    END IF;
    PERFORM souqak.add_setting_line(line->>'merchant_id', TG_ARGV[0], line->>'id',
        CASE WHEN TG_OP = 'INSERT' THEN 'create'
             WHEN TG_OP = 'DELETE' THEN 'delete'
             WHEN diff ? 'published' THEN CASE WHEN (after->>'published')::boolean THEN 'publish' ELSE 'unpublish' END
             ELSE 'edit' END,
        (line->>'revision')::bigint, diff);
    RETURN NULL;
END
$$;

-- ---------------------------------------------------------------- The store page

-- A link belongs to its store for ever, so an old link never leads to somebody else.
CREATE TABLE souqak.store_handles (
    handle text COLLATE "C" PRIMARY KEY
        CHECK (handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(handle) BETWEEN 3 AND 40),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    taken_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX store_handles_by_store ON souqak.store_handles (merchant_id);

-- Null when the store may use the link. The site's own paths are never given away, and a store
-- cannot collect links: it keeps at most five.
CREATE FUNCTION souqak.handle_refusal(owner_id text, wanted text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN wanted IS NULL THEN NULL
        WHEN wanted = ANY (ARRAY['about', 'account', 'admin', 'api', 'app', 'basket', 'brand', 'brands', 'cart',
            'catalog', 'categories', 'category', 'chat', 'checkout', 'contact', 'customer', 'dashboard', 'deals',
            'design', 'factory', 'favorites', 'help', 'home', 'investor', 'login', 'logout', 'new', 'offers',
            'orders', 'privacy', 'product', 'products', 'profile', 'register', 'returns', 'search', 'settings',
            'shop', 'sign-in', 'sign-up', 'souqak', 'staff', 'store', 'stores', 'supplier', 'support', 'terms',
            'vendor', 'wishlist', 'www']) THEN 'taken'
        WHEN h.merchant_id = owner_id THEN NULL
        WHEN h.merchant_id IS NOT NULL THEN 'taken'
        -- The id of another store, or the link another applicant waits for: approval would need it.
        WHEN wanted <> owner_id AND (EXISTS (SELECT FROM souqak.stores s WHERE s.id = wanted)
            OR EXISTS (SELECT FROM service_private.applications a
                       WHERE a.link = wanted AND a.status IN ('submitted', 'more'))) THEN 'taken'
        WHEN (SELECT count(*) FROM souqak.store_handles mine WHERE mine.merchant_id = owner_id) >= 5
            THEN 'too_many' END
    FROM (SELECT) one LEFT JOIN souqak.store_handles h ON h.handle = wanted
$$;

-- An applicant cannot ask for a link that a store has taken, or for one of the site's own paths.
ALTER FUNCTION service_private.link_used(text, text) RENAME TO link_used_without_handles;
CREATE FUNCTION service_private.link_used(wanted text, application text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT service_private.link_used_without_handles(wanted, application)
        OR souqak.handle_refusal(NULL, wanted) IS NOT NULL
$$;

-- The page lives in the draft that the look already has. Its parts: theme, heading, sections and
-- products as before, and now fonts, menu, header and profile. Two policies in two languages need room.
ALTER TABLE appearance_private.drafts
    DROP CONSTRAINT drafts_layout_check,
    ADD CONSTRAINT drafts_layout_check
        CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 131072);
ALTER TABLE appearance_private.reviewed_drafts
    DROP CONSTRAINT reviewed_drafts_layout_check,
    ADD CONSTRAINT reviewed_drafts_layout_check
        CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 131072);
ALTER TABLE appearance_private.published_versions
    DROP CONSTRAINT published_versions_layout_check,
    ADD CONSTRAINT published_versions_layout_check
        CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 131072),
    ADD COLUMN published_at timestamptz,
    ADD COLUMN published_by text;
-- As defaults set afterwards, so older versions do not pretend to know who and when.
ALTER TABLE appearance_private.published_versions
    ALTER COLUMN published_at SET DEFAULT clock_timestamp(),
    ALTER COLUMN published_by SET DEFAULT souqak.request_user();

-- The one version that shoppers see, with the link it is found under.
CREATE TABLE appearance_private.live_versions (
    merchant_id text PRIMARY KEY,
    revision bigint NOT NULL,
    handle text COLLATE "C" NOT NULL UNIQUE REFERENCES souqak.store_handles,
    FOREIGN KEY (merchant_id, revision) REFERENCES appearance_private.published_versions
);

-- The older editor knows four parts and replaced the whole document. It now changes and reads its own
-- four and leaves the others alone. The rest of the function stays exactly as it was reviewed.
CREATE FUNCTION appearance_private.older_parts(layout jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_object_agg(p.key, p.value) FROM jsonb_each(layout) p
    WHERE p.key IN ('theme', 'heading', 'sections', 'products')
$$;
DO $$
DECLARE
    before text := pg_get_functiondef('appearance_private.access_draft(text,text,text,bigint,jsonb)'::regprocedure);
    merged text := replace(before, 'layout = requested_layout', 'layout = d.layout || requested_layout');
    after text := replace(merged, '::text, saved.layout;', '::text, appearance_private.older_parts(saved.layout);');
BEGIN
    IF merged = before OR after = merged THEN
        RAISE EXCEPTION 'Unexpected text in appearance_private.access_draft';
    END IF;
    EXECUTE after;
END
$$;

-- Which parts changed, not their text.
CREATE FUNCTION souqak.record_page() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    before jsonb := CASE WHEN TG_OP = 'UPDATE' THEN OLD.layout ELSE '{}' END;
    parts jsonb;
BEGIN
    SELECT coalesce(jsonb_agg(c.part ORDER BY c.part), '[]') INTO parts FROM (
        SELECT k AS part FROM jsonb_object_keys((before || NEW.layout) - 'profile') k
        WHERE before->k IS DISTINCT FROM NEW.layout->k
        UNION ALL
        SELECT 'profile.' || k FROM jsonb_object_keys(
            coalesce(before->'profile', '{}') || coalesce(NEW.layout->'profile', '{}')) k
        WHERE before->'profile'->k IS DISTINCT FROM NEW.layout->'profile'->k
    ) c;
    PERFORM souqak.add_setting_line(NEW.merchant_id, 'page', NEW.merchant_id, 'edit', NEW.revision,
        jsonb_build_object('parts', parts));
    RETURN NULL;
END
$$;
CREATE TRIGGER record_page AFTER INSERT OR UPDATE ON appearance_private.drafts
    FOR EACH ROW EXECUTE FUNCTION souqak.record_page();

-- ---------------------------------------------------------------- Pictures
-- Piece 7 keeps the files. The record of a store picture is 'logo' or 'cover' when an approved
-- application handed it over, and the file's own id when the store added it later, so a new picture
-- in the draft never changes the one that shoppers see.

-- The gate of the purpose store-picture. Null or unknown answers no.
CREATE FUNCTION souqak.settings_files(store_id text, parent text, step text) RETURNS boolean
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
    -- Public means: a file of this record is named by the live page or by a published branch.
    public_now := EXISTS (
        SELECT FROM souqak.files f
        JOIN souqak.open_shops o ON o.id = f.merchant_id
        WHERE f.merchant_id = store_id AND f.purpose = 'store-picture' AND f.parent_id = parent
          AND (f.id IN (souqak.live_page(store_id) #>> '{profile,logoFileId}',
                  souqak.live_page(store_id) #>> '{profile,coverFileId}')
              OR EXISTS (SELECT FROM souqak.store_locations l
                         WHERE l.merchant_id = store_id AND l.published AND l.picture_file_id = f.id)));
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

-- True when the file is this store's picture afterwards: it already was, or it was this person's
-- draft and is attached now. The caller has checked the permission and holds the store's lock.
CREATE FUNCTION souqak.take_picture(owner_id text, file_id text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM souqak.files f WHERE f.id = file_id AND f.merchant_id = owner_id
               AND f.purpose = 'store-picture' AND f.parent_id IS NOT NULL) THEN
        RETURN true;
    END IF;
    RETURN souqak.attach_files(owner_id, 'store-picture', file_id, ARRAY[file_id]) IS NULL;
END
$$;

UPDATE souqak.file_purposes SET gate = 'souqak.settings_files', read_permissions = '{vendor.store.read}',
    write_permissions = '{vendor.store.write,vendor.locations.write}' WHERE name = 'store-picture';

-- Saves the parts it is given and leaves the others. The profile is saved field by field.
CREATE FUNCTION souqak.save_store_page(owner_id text, expected bigint, parts jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.drafts%ROWTYPE;
    page jsonb;
    refusal text;
    picture text;
BEGIN
    IF NOT souqak.may_change_store(owner_id, 'vendor.store.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM appearance_private.drafts d WHERE d.merchant_id = owner_id FOR UPDATE;
    page := coalesce(saved.layout, '{}') || (parts - 'profile');
    IF parts ? 'profile' THEN
        page := page || jsonb_build_object('profile', coalesce(page->'profile', '{}') || (parts->'profile'));
    END IF;
    -- A repeated click finds its own work already saved.
    IF saved.layout = page AND expected IN (saved.revision, saved.revision - 1) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', saved.revision::text, 'page', saved.layout);
    END IF;
    IF coalesce(saved.revision, 0) <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(saved.revision, 0)::text);
    END IF;
    refusal := souqak.handle_refusal(owner_id, parts #>> '{profile,handle}');
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    -- In a block of its own: when the second picture is refused, the first is not attached either.
    BEGIN
        FOREACH picture IN ARRAY ARRAY['logoFileId', 'coverFileId'] LOOP
            IF parts #>> ARRAY['profile', picture] IS NOT NULL
                AND NOT souqak.take_picture(owner_id, parts #>> ARRAY['profile', picture]) THEN
                refusal := 'profile.' || picture;
                RAISE EXCEPTION USING ERRCODE = 'SQ001';
            END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', refusal);
    END;
    INSERT INTO appearance_private.drafts AS d (merchant_id, revision, layout) VALUES (owner_id, 1, page)
    ON CONFLICT (merchant_id) DO UPDATE SET revision = d.revision + 1, layout = page WHERE d.revision = expected
    RETURNING d.* INTO saved;
    -- The older editor does not take the store's lock and may have made the first draft just now.
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'stale');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'revision', saved.revision::text, 'page', saved.layout);
END
$$;

-- Makes a published version the live one. The caller holds the store's lock and has the right.
CREATE FUNCTION souqak.go_live(owner_id text, target bigint, action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    page jsonb;
    wanted text;
    refusal text;
BEGIN
    SELECT v.layout, v.layout #>> '{profile,handle}' INTO page, wanted
    FROM appearance_private.published_versions v WHERE v.merchant_id = owner_id AND v.revision = target;
    IF action = 'publish' AND NOT FOUND THEN
        SELECT d.layout, d.layout #>> '{profile,handle}' INTO page, wanted
        FROM appearance_private.drafts d WHERE d.merchant_id = owner_id AND d.revision = target;
    END IF;
    IF page IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF wanted IS NULL OR btrim(concat(page #>> '{profile,name,ar}', page #>> '{profile,name,en}')) = '' THEN
        RETURN jsonb_build_object('outcome', 'incomplete', 'fields', to_jsonb(array_remove(ARRAY[
            CASE WHEN wanted IS NULL THEN 'profile.handle' END,
            CASE WHEN btrim(concat(page #>> '{profile,name,ar}', page #>> '{profile,name,en}')) = ''
                THEN 'profile.name' END], NULL)));
    END IF;
    refusal := souqak.handle_refusal(owner_id, wanted);
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;

    INSERT INTO souqak.store_handles (handle, merchant_id) VALUES (wanted, owner_id) ON CONFLICT DO NOTHING;
    -- Another store may have taken the link while this one waited. Nothing else is written yet.
    IF NOT EXISTS (SELECT FROM souqak.store_handles h WHERE h.handle = wanted AND h.merchant_id = owner_id) THEN
        RETURN jsonb_build_object('outcome', 'taken');
    END IF;
    INSERT INTO appearance_private.published_versions (merchant_id, revision, layout)
    VALUES (owner_id, target, page) ON CONFLICT DO NOTHING;
    INSERT INTO appearance_private.live_versions (merchant_id, revision, handle) VALUES (owner_id, target, wanted)
    ON CONFLICT (merchant_id) DO UPDATE SET revision = EXCLUDED.revision, handle = EXCLUDED.handle;
    PERFORM souqak.add_setting_line(owner_id, 'page', owner_id, action, target, '{}');
    RETURN jsonb_build_object('outcome', 'ok', 'revision', target::text);
END
$$;

CREATE FUNCTION souqak.publish_store_page(owner_id text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    drafted bigint;
BEGIN
    IF NOT souqak.may_change_store(owner_id, 'vendor.store.publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The older editor does not take the store's lock, so the draft gets its own.
    SELECT d.revision INTO drafted FROM appearance_private.drafts d WHERE d.merchant_id = owner_id FOR UPDATE;
    IF drafted IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', CASE WHEN drafted IS NULL THEN 'missing' ELSE 'stale' END,
            'revision', drafted::text);
    END IF;
    IF EXISTS (SELECT FROM appearance_private.live_versions l
               WHERE l.merchant_id = owner_id AND l.revision = expected) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', expected::text);
    END IF;
    RETURN souqak.go_live(owner_id, expected, 'publish');
END
$$;

-- Shows an earlier version again. The draft stays as it is. expected is the live version the person saw.
CREATE FUNCTION souqak.restore_store_page(owner_id text, target bigint, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    live bigint;
BEGIN
    IF NOT souqak.may_change_store(owner_id, 'vendor.store.publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT l.revision INTO live FROM appearance_private.live_versions l WHERE l.merchant_id = owner_id;
    IF live IS NOT DISTINCT FROM target THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', target::text);
    ELSIF live IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', live::text);
    END IF;
    RETURN souqak.go_live(owner_id, target, 'restore');
END
$$;

CREATE FUNCTION souqak.read_store_page(owner_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.store.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'revision', coalesce((SELECT d.revision FROM appearance_private.drafts d WHERE d.merchant_id = owner_id), 0)::text,
        'page', (SELECT d.layout FROM appearance_private.drafts d WHERE d.merchant_id = owner_id),
        'live', (SELECT jsonb_build_object('revision', v.revision::text, 'page', v.layout)
                 FROM appearance_private.live_versions l
                 JOIN appearance_private.published_versions v USING (merchant_id, revision)
                 WHERE l.merchant_id = owner_id),
        'versions', (SELECT coalesce(jsonb_agg(jsonb_build_object('revision', v.revision::text,
                         'at', v.published_at, 'by', v.published_by) ORDER BY v.revision DESC), '[]')
                     FROM (SELECT * FROM appearance_private.published_versions x WHERE x.merchant_id = owner_id
                           ORDER BY x.revision DESC LIMIT 50) v),
        'history', souqak.setting_lines(owner_id, 'page'));
END
$$;

-- For the approval of an application, in the same transaction that makes the store. Reserves the link
-- and writes the first draft. Null when done, otherwise 'taken' and nothing is written.
CREATE FUNCTION souqak.begin_store_page(owner_id text, page jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted text := page #>> '{profile,handle}';
    refusal text := souqak.handle_refusal(owner_id, wanted);
BEGIN
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    INSERT INTO souqak.store_handles (handle, merchant_id) VALUES (wanted, owner_id) ON CONFLICT DO NOTHING;
    IF NOT EXISTS (SELECT FROM souqak.store_handles h WHERE h.handle = wanted AND h.merchant_id = owner_id) THEN
        RETURN 'taken';
    END IF;
    INSERT INTO appearance_private.drafts (merchant_id, revision, layout) VALUES (owner_id, 1, page);
    RETURN NULL;
END
$$;

-- ---------------------------------------------------------------- Branches, shipping, tax, investment

CREATE TABLE souqak.store_locations (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    -- Changed by their own steps, never by the form.
    published boolean NOT NULL DEFAULT false,
    main boolean NOT NULL DEFAULT false,
    dispatch boolean NOT NULL DEFAULT false,
    name_ar text NOT NULL DEFAULT '' CHECK (length(name_ar) <= 120),
    name_en text NOT NULL DEFAULT '' CHECK (length(name_en) <= 120),
    country text NOT NULL CHECK (country COLLATE "C" ~ '^[A-Z]{2}$'),
    city text NOT NULL CHECK (btrim(city) <> '' AND length(city) <= 100),
    address text NOT NULL CHECK (btrim(address) <> '' AND length(address) <= 500),
    postal_code text CHECK (length(postal_code) <= 20),
    building_type text CHECK (building_type IN ('house', 'apartment', 'office')),
    building_number text CHECK (length(building_number) <= 40),
    phone text CHECK (phone COLLATE "C" ~ '^\+[1-9][0-9]{6,14}$'),
    picture_file_id text CHECK (picture_file_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(picture_file_id) <= 80),
    latitude numeric(8,6) CHECK (latitude BETWEEN -90 AND 90),
    longitude numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
    -- Per weekday a list of from and to, in Asia/Riyadh.
    hours jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(hours) = 'object' AND octet_length(hours::text) <= 2048),
    CHECK (btrim(name_ar || name_en) <> ''),
    CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX store_locations_by_store ON souqak.store_locations (merchant_id);
CREATE UNIQUE INDEX store_locations_one_main ON souqak.store_locations (merchant_id) WHERE main;
CREATE UNIQUE INDEX store_locations_one_dispatch ON souqak.store_locations (merchant_id) WHERE dispatch;

-- One row per store: its id is the store.
CREATE TABLE souqak.store_shipping (
    id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES souqak.stores CHECK (merchant_id = id),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    -- Null: never free. Null weight: no limit.
    free_from_minor bigint CHECK (free_from_minor BETWEEN 0 AND 9007199254740991),
    max_grams integer CHECK (max_grams BETWEEN 1 AND 10000000),
    days_from smallint CHECK (days_from BETWEEN 0 AND 90),
    days_to smallint CHECK (days_to BETWEEN days_from AND 90),
    confirm_first boolean NOT NULL DEFAULT false,
    notify_customer boolean NOT NULL DEFAULT true,
    CHECK ((days_from IS NULL) = (days_to IS NULL))
);

CREATE TABLE souqak.store_zones (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    country text NOT NULL CHECK (country COLLATE "C" ~ '^[A-Z]{2}$'),
    -- Null: the rest of the country.
    city text CHECK (btrim(city) <> '' AND length(city) <= 100),
    price_minor bigint NOT NULL CHECK (price_minor BETWEEN 0 AND 9007199254740991),
    active boolean NOT NULL DEFAULT true
);
-- Two prices for one place would let chance decide.
CREATE UNIQUE INDEX store_zones_one_per_place
    ON souqak.store_zones (merchant_id, country, souqak.search_text(coalesce(city, '')));

CREATE TABLE souqak.store_carriers (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    company text NOT NULL CHECK (company IN ('smsa', 'dhl', 'aramex', 'saudi-post', 'custom')),
    name_ar text NOT NULL DEFAULT '' CHECK (length(name_ar) <= 120),
    name_en text NOT NULL DEFAULT '' CHECK (length(name_en) <= 120),
    active boolean NOT NULL DEFAULT false,
    tracking boolean NOT NULL DEFAULT false,
    automatic_cost boolean NOT NULL DEFAULT false,
    barcode boolean NOT NULL DEFAULT false,
    account_number text CHECK (btrim(account_number) <> '' AND length(account_number) <= 60),
    account_name text CHECK (length(account_name) <= 120),
    phone text CHECK (phone COLLATE "C" ~ '^\+[1-9][0-9]{6,14}$'),
    email text CHECK (length(email) <= 254),
    pricing text NOT NULL DEFAULT 'zone' CHECK (pricing IN ('flat', 'zone', 'free-from')),
    flat_minor bigint CHECK (flat_minor BETWEEN 0 AND 9007199254740991),
    free_from_minor bigint CHECK (free_from_minor BETWEEN 0 AND 9007199254740991),
    chosen_by text NOT NULL DEFAULT 'customer' CHECK (chosen_by IN ('customer', 'merchant')),
    notes text CHECK (length(notes) <= 1000),
    -- Written by the connection test only. A new account number makes the old test worthless.
    tested_account text,
    tested_at timestamptz,
    test_passed boolean,
    ready boolean GENERATED ALWAYS AS (
        company = 'custom' OR coalesce(test_passed AND tested_account = account_number, false)) STORED,
    CHECK (btrim(name_ar || name_en) <> ''),
    CHECK (pricing <> 'flat' OR flat_minor IS NOT NULL),
    CHECK (pricing <> 'free-from' OR free_from_minor IS NOT NULL)
);
CREATE INDEX store_carriers_by_store ON souqak.store_carriers (merchant_id);
CREATE UNIQUE INDEX store_carriers_one_per_company ON souqak.store_carriers (merchant_id, company)
    WHERE company <> 'custom';

CREATE TABLE souqak.store_tax (
    id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES souqak.stores CHECK (merchant_id = id),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    tax_number text CHECK (tax_number COLLATE "C" ~ '^3[0-9]{13}3$')
);

-- Information and introductions only. No money moves.
CREATE TABLE souqak.store_investment (
    id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES souqak.stores CHECK (merchant_id = id),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    share_percent smallint NOT NULL CHECK (share_percent BETWEEN 1 AND 49),
    goal text NOT NULL CHECK (btrim(goal) <> '' AND length(goal) <= 500),
    target_minor bigint CHECK (target_minor BETWEEN 1 AND 9007199254740991),
    takes_offers boolean NOT NULL DEFAULT false
);

-- How one person likes to see the workspace of one store. No version: nobody else edits it.
CREATE TABLE souqak.workspace_looks (
    user_id text NOT NULL REFERENCES souqak.identities,
    merchant_id text NOT NULL REFERENCES souqak.stores,
    colour text NOT NULL CHECK (colour COLLATE "C" ~ '^#[0-9a-f]{6}$'),
    font text NOT NULL CHECK (font IN ('alexandria', 'readex-pro', 'inter', 'inter-tight')),
    size text NOT NULL CHECK (size IN ('small', 'medium', 'large')),
    PRIMARY KEY (user_id, merchant_id)
);

DO $$
DECLARE
    rule text[];
BEGIN
    FOREACH rule SLICE 1 IN ARRAY ARRAY[
        ['store_locations', 'location', 'values'], ['store_shipping', 'shipping', 'values'],
        ['store_zones', 'zone', 'values'], ['store_carriers', 'carrier', 'values'],
        ['store_tax', 'tax', 'names'], ['store_investment', 'investment', 'names']
    ] LOOP
        EXECUTE format('CREATE TRIGGER stamp_setting BEFORE INSERT OR UPDATE ON souqak.%I
            FOR EACH ROW EXECUTE FUNCTION souqak.stamp_setting()', rule[1]);
        EXECUTE format('CREATE TRIGGER record_setting AFTER INSERT OR UPDATE OR DELETE ON souqak.%I
            FOR EACH ROW EXECUTE FUNCTION souqak.record_setting(%L, %L)', rule[1], rule[2], rule[3]);
    END LOOP;
END
$$;

-- One line per kind of setting: its table, the permission that changes it, the one that reads it, and
-- the columns its form fills. Every other column changes only through its own step.
CREATE FUNCTION souqak.setting_rule(kind text, OUT tab text, OUT writes text, OUT reads text, OUT fields text[])
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.tab, r.writes, r.reads, r.fields FROM (VALUES
        ('location', 'store_locations', 'vendor.locations.write', 'vendor.store.read',
            ARRAY['name_ar', 'name_en', 'country', 'city', 'address', 'postal_code', 'building_type',
                'building_number', 'phone', 'picture_file_id', 'latitude', 'longitude', 'hours']),
        ('shipping', 'store_shipping', 'vendor.shipping.write', 'vendor.store.read',
            ARRAY['free_from_minor', 'max_grams', 'days_from', 'days_to', 'confirm_first', 'notify_customer']),
        ('zone', 'store_zones', 'vendor.shipping.write', 'vendor.store.read',
            ARRAY['country', 'city', 'price_minor', 'active']),
        ('carrier', 'store_carriers', 'vendor.shipping.write', 'vendor.store.read',
            ARRAY['company', 'name_ar', 'name_en', 'active', 'tracking', 'automatic_cost', 'barcode',
                'account_number', 'account_name', 'phone', 'email', 'pricing', 'flat_minor',
                'free_from_minor', 'chosen_by', 'notes']),
        ('tax', 'store_tax', 'vendor.tax.write', 'vendor.tax.write', ARRAY['tax_number']),
        ('investment', 'store_investment', 'vendor.investment.write', 'vendor.investment.write',
            ARRAY['share_percent', 'goal', 'target_minor', 'takes_offers']),
        ('content', 'content_items', 'staff.content.write', 'staff.content.write',
            ARRAY['slot', 'position', 'eyebrow_ar', 'eyebrow_en', 'title_ar', 'title_en', 'text_ar', 'text_en',
                'button_ar', 'button_en', 'picture_file_id', 'target_kind', 'target_id', 'products', 'starts_at',
                'ends_at', 'contact']),
        ('topic', 'help_topics', 'staff.content.write', 'staff.content.write',
            ARRAY['position', 'icon', 'title_ar', 'title_en', 'text_ar', 'text_en']),
        ('article', 'help_articles', 'staff.content.write', 'staff.content.write',
            ARRAY['topic_id', 'position', 'title_ar', 'title_en', 'body_ar', 'body_en'])
    ) AS r(kind, tab, writes, reads, fields) WHERE r.kind = setting_rule.kind
$$;

-- Saves one row. expected 0 makes a new one. The caller has checked the permission and holds the lock.
CREATE FUNCTION souqak.write_setting(
    kind text, owner_id text, target_id text, expected bigint, given jsonb, first jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule record;
    saved jsonb;
    wanted jsonb;
    columns text;
BEGIN
    SELECT * INTO rule FROM souqak.setting_rule(kind);
    IF EXISTS (SELECT FROM jsonb_object_keys(given) k WHERE k <> ALL (rule.fields)) THEN
        RAISE EXCEPTION 'Unknown field for %', kind USING ERRCODE = '22023';
    END IF;
    EXECUTE format('SELECT to_jsonb(t) FROM souqak.%I t WHERE t.id = $1 FOR UPDATE', rule.tab)
        INTO saved USING target_id;
    -- An id of another store looks like one that does not exist.
    IF (saved IS NULL AND expected > 0)
        OR (saved IS NOT NULL AND saved->>'merchant_id' IS DISTINCT FROM owner_id) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;

    IF saved IS NOT NULL THEN
        -- Through the row type, so that a number or a time compares as such.
        EXECUTE format('SELECT to_jsonb(jsonb_populate_record(NULL::souqak.%I, $1))', rule.tab)
            INTO wanted USING saved || given;
        IF wanted = saved AND expected IN ((saved->>'revision')::bigint, (saved->>'revision')::bigint - 1) THEN
            RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
        ELSIF (saved->>'revision')::bigint <> expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved->>'revision');
        END IF;
        SELECT string_agg(quote_ident(k), ', ') INTO columns FROM jsonb_object_keys(given) k;
        EXECUTE format('UPDATE souqak.%1$I AS t SET (%2$s) = (SELECT %2$s
            FROM jsonb_populate_record(NULL::souqak.%1$I, $1)) WHERE t.id = $2 RETURNING to_jsonb(t)',
            rule.tab, columns) INTO saved USING given, target_id;
    ELSE
        given := given || first || jsonb_build_object('id', target_id)
            || CASE WHEN owner_id IS NULL THEN '{}' ELSE jsonb_build_object('merchant_id', owner_id) END;
        SELECT string_agg(quote_ident(k), ', ') INTO columns FROM jsonb_object_keys(given) k;
        EXECUTE format('INSERT INTO souqak.%1$I AS t (%2$s) SELECT %2$s
            FROM jsonb_populate_record(NULL::souqak.%1$I, $1) RETURNING to_jsonb(t)',
            rule.tab, columns) INTO saved USING given;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('outcome', 'duplicate');
END
$$;

CREATE FUNCTION souqak.save_setting(owner_id text, kind text, target_id text, expected bigint, given jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    permission text := (souqak.setting_rule(kind)).writes;
    first jsonb := '{}';
    result jsonb;
BEGIN
    IF permission IS NULL OR NOT souqak.may_change_store(owner_id, permission) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF kind = 'location' THEN
        -- Changing what shoppers already see is publishing too.
        IF EXISTS (SELECT FROM souqak.store_locations l
                   WHERE l.id = target_id AND l.merchant_id = owner_id AND l.published)
            AND NOT souqak.allowed(owner_id, 'vendor.store.publish') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        -- The first address is the main one, and orders leave from there.
        SELECT jsonb_build_object('main', NOT coalesce(bool_or(l.main), false),
            'dispatch', NOT coalesce(bool_or(l.dispatch), false)) INTO first
        FROM souqak.store_locations l WHERE l.merchant_id = owner_id;
    END IF;
    -- The row and its picture are saved together or not at all.
    BEGIN
        result := souqak.write_setting(kind, owner_id, target_id, expected, given, first);
        IF result->>'outcome' = 'ok' AND kind = 'location' AND given->>'picture_file_id' IS NOT NULL
            AND NOT souqak.take_picture(owner_id, given->>'picture_file_id') THEN
            RAISE EXCEPTION USING ERRCODE = 'SQ001';
        END IF;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN '{"outcome":"wrong","field":"pictureFileId"}';
    END;
    RETURN result;
END
$$;

-- Everything that is a button and not a form: publish, unpublish, main, dispatch and delete.
CREATE FUNCTION souqak.step_setting(owner_id text, kind text, target_id text, expected bigint, step text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule record;
    saved jsonb;
BEGIN
    SELECT * INTO rule FROM souqak.setting_rule(kind);
    IF (kind IN ('location', 'zone', 'carrier') AND step = 'delete'
        OR kind = 'location' AND step IN ('publish', 'unpublish', 'main', 'dispatch')) IS NOT TRUE
        OR NOT souqak.may_change_store(owner_id, CASE WHEN step IN ('publish', 'unpublish')
            THEN 'vendor.store.publish' ELSE rule.writes END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    EXECUTE format('SELECT to_jsonb(t) FROM souqak.%I t WHERE t.id = $1 AND t.merchant_id = $2 FOR UPDATE', rule.tab)
        INTO saved USING target_id, owner_id;
    IF saved IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    -- A repeated click finds its wish fulfilled.
    IF (CASE step WHEN 'publish' THEN saved->'published' WHEN 'unpublish' THEN to_jsonb(NOT (saved->>'published')::boolean)
        WHEN 'delete' THEN 'false' ELSE saved->step END)::boolean THEN
        RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
    END IF;
    IF (saved->>'revision')::bigint <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved->>'revision');
    END IF;

    IF step = 'delete' THEN
        IF (saved->>'published')::boolean THEN
            RETURN jsonb_build_object('outcome', 'published');
        ELSIF kind = 'location' AND ((saved->>'main')::boolean OR (saved->>'dispatch')::boolean)
            AND EXISTS (SELECT FROM souqak.store_locations l WHERE l.merchant_id = owner_id AND l.id <> target_id) THEN
            -- Another one takes the role first.
            RETURN jsonb_build_object('outcome', 'in_use');
        END IF;
        EXECUTE format('DELETE FROM souqak.%I t WHERE t.id = $1', rule.tab) USING target_id;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    UPDATE souqak.store_locations l SET main = false WHERE step = 'main' AND l.merchant_id = owner_id AND l.main;
    UPDATE souqak.store_locations l SET dispatch = false
    WHERE step = 'dispatch' AND l.merchant_id = owner_id AND l.dispatch;
    UPDATE souqak.store_locations l SET main = l.main OR step = 'main', dispatch = l.dispatch OR step = 'dispatch',
        published = CASE step WHEN 'publish' THEN true WHEN 'unpublish' THEN false ELSE l.published END
    WHERE l.id = target_id RETURNING to_jsonb(l) INTO saved;
    RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
END
$$;

CREATE FUNCTION souqak.read_settings(owner_id text, kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule record;
    lines jsonb;
BEGIN
    SELECT * INTO rule FROM souqak.setting_rule(kind);
    IF rule.reads IS NULL OR NOT souqak.allowed(owner_id, rule.reads) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at, t.id), ''[]'')
        FROM souqak.%I t WHERE t.merchant_id = $1', rule.tab) INTO lines USING owner_id;
    RETURN jsonb_build_object('outcome', 'ok', 'rows', lines, 'history', souqak.setting_lines(owner_id, kind));
END
$$;

-- What the connection test of a carrier found. The account is the one that was tested, so a number that
-- changed in the meantime does not become ready.
CREATE FUNCTION souqak.record_carrier_test(
    owner_id text, target_id text, expected bigint, account text, passed boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.store_carriers%ROWTYPE;
BEGIN
    IF NOT souqak.may_change_store(owner_id, 'vendor.shipping.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.store_carriers c
    WHERE c.id = target_id AND c.merchant_id = owner_id AND c.company <> 'custom' FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF saved.revision <> expected OR saved.account_number IS DISTINCT FROM account THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    UPDATE souqak.store_carriers c
    SET tested_account = account, tested_at = clock_timestamp(), test_passed = passed
    WHERE c.id = target_id RETURNING * INTO saved;
    RETURN jsonb_build_object('outcome', 'ok', 'row', to_jsonb(saved));
END
$$;

-- Null reads. The person comes from the request, so nobody can change somebody else's look.
CREATE FUNCTION souqak.workspace_look(owner_id text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.workspace.look') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF wanted IS NOT NULL THEN
        INSERT INTO souqak.workspace_looks (user_id, merchant_id, colour, font, size)
        VALUES (person, owner_id, wanted->>'colour', wanted->>'font', wanted->>'size')
        ON CONFLICT (user_id, merchant_id)
        DO UPDATE SET colour = EXCLUDED.colour, font = EXCLUDED.font, size = EXCLUDED.size;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'look', (
        SELECT jsonb_build_object('colour', w.colour, 'font', w.font, 'size', w.size)
        FROM souqak.workspace_looks w WHERE w.user_id = person AND w.merchant_id = owner_id));
END
$$;

-- ---------------------------------------------------------------- What everybody may see

CREATE FUNCTION souqak.store_of_handle(wanted text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT h.merchant_id FROM souqak.store_handles h
    JOIN appearance_private.live_versions l USING (merchant_id)
    JOIN souqak.open_shops o ON o.id = h.merchant_id
    WHERE h.handle = wanted
$$;

-- The live page of a store that sells to the public, or nothing. Every public answer starts here.
CREATE FUNCTION souqak.live_page(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT v.layout FROM appearance_private.live_versions l
    JOIN appearance_private.published_versions v USING (merchant_id, revision)
    JOIN souqak.open_shops o ON o.id = l.merchant_id
    WHERE l.merchant_id = owner_id
$$;

-- Named field by field, so that a new private part of the page never slips out. The average of the
-- rating is null while nobody has rated.
CREATE FUNCTION souqak.store_card(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('handle', p.profile->'handle', 'name', p.profile->'name',
        'description', p.profile->'description', 'logoFileId', p.profile->'logoFileId',
        'coverFileId', p.profile->'coverFileId', 'rating', souqak.store_rating(owner_id),
        'productCount', (SELECT count(*) FROM souqak.products x WHERE x.merchant_id = owner_id AND x.published),
        'takesOffers', EXISTS (SELECT FROM souqak.store_investment i WHERE i.merchant_id = owner_id AND i.takes_offers))
    FROM (SELECT souqak.live_page(owner_id)->'profile' AS profile) p WHERE p.profile IS NOT NULL
$$;

CREATE FUNCTION souqak.public_stores(after text, size integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH found AS (
        SELECT l.handle, l.merchant_id, row_number() OVER (ORDER BY l.handle) AS place
        FROM appearance_private.live_versions l JOIN souqak.open_shops o ON o.id = l.merchant_id
        WHERE l.handle > coalesce(after, '')
        ORDER BY l.handle LIMIT size + 1
    )
    SELECT jsonb_build_object('outcome', 'ok',
        'stores', coalesce(jsonb_agg(souqak.store_card(f.merchant_id) ORDER BY f.place)
            FILTER (WHERE f.place <= size), '[]'),
        'next', CASE WHEN count(*) > size THEN max(f.handle) FILTER (WHERE f.place = size) END)
    FROM found f
$$;

CREATE FUNCTION souqak.public_store(wanted text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := souqak.store_of_handle(wanted);
    page jsonb := souqak.live_page(owner_id);
BEGIN
    IF page IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'store', souqak.store_card(owner_id) || jsonb_build_object(
        'theme', page->'theme', 'heading', page->'heading', 'sections', page->'sections',
        'fonts', page->'fonts', 'header', page->'header',
        'contact', page #> '{profile,contact}', 'hours', page #> '{profile,hours}',
        'policies', page #> '{profile,policies}',
        -- Chosen products and menu entries that lead nowhere today are left out.
        'products', (SELECT coalesce(jsonb_agg(p.slug ORDER BY c.place), '[]')
            FROM jsonb_array_elements_text(coalesce(page->'products', '[]')) WITH ORDINALITY c(slug, place)
            JOIN souqak.products p ON p.slug = c.slug AND p.merchant_id = owner_id AND p.published),
        'menu', (SELECT coalesce(jsonb_agg(m.entry ORDER BY m.place), '[]')
            FROM jsonb_array_elements(coalesce(page->'menu', '[]')) WITH ORDINALITY m(entry, place)
            WHERE CASE m.entry #>> '{to,kind}'
                WHEN 'product' THEN EXISTS (SELECT FROM souqak.products p WHERE p.slug = m.entry #>> '{to,id}'
                    AND p.merchant_id = owner_id AND p.published)
                WHEN 'category' THEN EXISTS (SELECT FROM souqak.products p WHERE p.category = m.entry #>> '{to,id}'
                    AND p.merchant_id = owner_id AND p.published)
                WHEN 'branches' THEN EXISTS (SELECT FROM souqak.store_locations l
                    WHERE l.merchant_id = owner_id AND l.published)
                -- An empty policy is stored as a JSON null, which is not an SQL NULL.
                WHEN 'policy' THEN jsonb_typeof(page #> ARRAY['profile', 'policies', m.entry #>> '{to,id}']) = 'object'
                ELSE true END),
        'categories', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.category, 'productCount', c.held)
                ORDER BY c.held DESC, c.category), '[]')
            FROM (SELECT p.category, count(*) AS held FROM souqak.products p
                  WHERE p.merchant_id = owner_id AND p.published GROUP BY p.category) c),
        'branchCount', (SELECT count(*) FROM souqak.store_locations l
            WHERE l.merchant_id = owner_id AND l.published)));
END
$$;

CREATE FUNCTION souqak.public_branches(wanted text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((
        SELECT jsonb_build_object('outcome', 'ok', 'branches', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id,
                'name', jsonb_build_object('ar', l.name_ar, 'en', l.name_en),
                'country', l.country, 'city', l.city, 'address', l.address, 'postalCode', l.postal_code,
                'buildingType', l.building_type, 'buildingNumber', l.building_number, 'phone', l.phone,
                'pictureFileId', l.picture_file_id, 'latitude', l.latitude, 'longitude', l.longitude,
                'hours', l.hours) ORDER BY l.main DESC, l.created_at, l.id), '[]')
            FROM souqak.store_locations l WHERE l.merchant_id = o.id AND l.published))
        FROM (SELECT souqak.store_of_handle(wanted) AS id) o WHERE o.id IS NOT NULL
    ), jsonb_build_object('outcome', 'missing'))
$$;

-- A product is new for some days after its first publication. The history remembers that moment, so
-- hiding and showing a product does not make it new again.
CREATE FUNCTION souqak.public_arrivals(wanted text, in_category text, days integer, size integer, skipped integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH fresh AS (
        SELECT p.slug, min(h.at) AS since
        FROM souqak.products p
        JOIN souqak.product_history h ON h.product_id = p.id AND h.merchant_id = p.merchant_id AND h.action = 'publish'
        WHERE p.merchant_id = souqak.store_of_handle(wanted) AND p.published
          AND (in_category IS NULL OR p.category = in_category)
        GROUP BY p.slug
        HAVING min(h.at) > clock_timestamp() - make_interval(days => days)
    )
    SELECT CASE WHEN souqak.store_of_handle(wanted) IS NULL THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'total', (SELECT count(*) FROM fresh),
            'products', (SELECT coalesce(jsonb_agg(jsonb_build_object('slug', f.slug, 'since', f.since)
                    ORDER BY f.since DESC, f.slug), '[]')
                FROM (SELECT * FROM fresh ORDER BY since DESC, slug LIMIT size OFFSET skipped) f)) END
$$;

-- ---------------------------------------------------------------- Prices for checkout

-- The ways to send this basket and their prices in halalas. An empty list means the store does not send
-- there, or not that weight. A place without a zone is never free.
CREATE FUNCTION souqak.shipping_options(
    owner_id text, to_country text, to_city text, grams bigint, subtotal bigint
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH zone AS (
        SELECT z.price_minor FROM souqak.store_zones z
        WHERE z.merchant_id = owner_id AND z.active AND z.country = to_country
          AND (z.city IS NULL OR souqak.search_text(z.city) = souqak.search_text(to_city))
        ORDER BY z.city NULLS LAST LIMIT 1
    ), general AS (
        SELECT s.* FROM (SELECT) one LEFT JOIN souqak.store_shipping s ON s.merchant_id = owner_id
    ), carriers AS (
        SELECT c.* FROM souqak.store_carriers c
        WHERE c.merchant_id = owner_id AND c.active AND c.ready AND c.chosen_by = 'customer'
        UNION ALL
        -- Nothing to choose: the store decides who brings it.
        SELECT nobody.* FROM (SELECT) one LEFT JOIN souqak.store_carriers nobody ON false
        WHERE NOT EXISTS (SELECT FROM souqak.store_carriers c
            WHERE c.merchant_id = owner_id AND c.active AND c.ready AND c.chosen_by = 'customer')
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('carrierId', c.id,
        'name', CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('ar', c.name_ar, 'en', c.name_en) END,
        'priceMinor', CASE
            WHEN subtotal >= g.free_from_minor OR (c.pricing = 'free-from' AND subtotal >= c.free_from_minor) THEN 0
            WHEN c.pricing = 'flat' THEN c.flat_minor
            ELSE zone.price_minor END,
        'currency', 'SAR', 'daysFrom', g.days_from, 'daysTo', g.days_to)
        ORDER BY c.created_at, c.id), '[]')
    FROM zone CROSS JOIN general g CROSS JOIN carriers c
    WHERE g.max_grams IS NULL OR grams <= g.max_grams
$$;

-- ---------------------------------------------------------------- Souqak's own content: home page and help

-- Both languages, always. An item reaches visitors only while it is published and inside its time.
CREATE TABLE souqak.content_items (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    published boolean NOT NULL DEFAULT false,
    slot text NOT NULL CHECK (slot IN ('hero', 'categories', 'pictures', 'stores', 'today', 'feature', 'tiles',
        'month', 'exclusive', 'more', 'help-email', 'help-phone')),
    position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 1000),
    eyebrow_ar text NOT NULL DEFAULT '' CHECK (length(eyebrow_ar) <= 80),
    eyebrow_en text NOT NULL DEFAULT '' CHECK (length(eyebrow_en) <= 80),
    title_ar text NOT NULL CHECK (btrim(title_ar) <> '' AND length(title_ar) <= 120),
    title_en text NOT NULL CHECK (btrim(title_en) <> '' AND length(title_en) <= 120),
    text_ar text NOT NULL DEFAULT '' CHECK (length(text_ar) <= 500),
    text_en text NOT NULL DEFAULT '' CHECK (length(text_en) <= 500),
    button_ar text NOT NULL DEFAULT '' CHECK (length(button_ar) <= 40),
    button_en text NOT NULL DEFAULT '' CHECK (length(button_en) <= 40),
    picture_file_id text CHECK (picture_file_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(picture_file_id) <= 80),
    -- A kind and an id, never a free address.
    target_kind text CHECK (target_kind IN ('category', 'product', 'store')),
    target_id text CHECK (length(target_id) <= 80),
    products jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(products) = 'array' AND octet_length(products::text) <= 2500),
    starts_at timestamptz,
    ends_at timestamptz CHECK (ends_at > starts_at),
    -- The address or number of a help line.
    contact text CHECK (length(contact) <= 254),
    CHECK ((target_kind IS NULL) = (target_id IS NULL))
);

CREATE TABLE souqak.help_topics (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    published boolean NOT NULL DEFAULT false,
    position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 1000),
    icon text NOT NULL CHECK (icon COLLATE "C" ~ '^[a-z]+(-[a-z]+)*$' AND length(icon) <= 40),
    title_ar text NOT NULL CHECK (btrim(title_ar) <> '' AND length(title_ar) <= 120),
    title_en text NOT NULL CHECK (btrim(title_en) <> '' AND length(title_en) <= 120),
    text_ar text NOT NULL DEFAULT '' CHECK (length(text_ar) <= 500),
    text_en text NOT NULL DEFAULT '' CHECK (length(text_en) <= 500)
);

CREATE TABLE souqak.help_articles (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    published boolean NOT NULL DEFAULT false,
    topic_id text NOT NULL REFERENCES souqak.help_topics,
    position smallint NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 1000),
    title_ar text NOT NULL CHECK (btrim(title_ar) <> '' AND length(title_ar) <= 160),
    title_en text NOT NULL CHECK (btrim(title_en) <> '' AND length(title_en) <= 160),
    body_ar text NOT NULL CHECK (btrim(body_ar) <> '' AND length(body_ar) <= 8000),
    body_en text NOT NULL CHECK (btrim(body_en) <> '' AND length(body_en) <= 8000)
);

DO $$
DECLARE
    rule text[];
BEGIN
    FOREACH rule SLICE 1 IN ARRAY ARRAY[['content_items', 'content'], ['help_topics', 'topic'], ['help_articles', 'article']] LOOP
        EXECUTE format('CREATE TRIGGER stamp_setting BEFORE INSERT OR UPDATE ON souqak.%I
            FOR EACH ROW EXECUTE FUNCTION souqak.stamp_setting()', rule[1]);
        EXECUTE format('CREATE TRIGGER record_setting AFTER INSERT OR UPDATE OR DELETE ON souqak.%I
            FOR EACH ROW EXECUTE FUNCTION souqak.record_setting(%L, ''values'')', rule[1], rule[2]);
    END LOOP;
END
$$;

-- The gate of the purpose content-picture. The record is the file's own id, as for store pictures.
CREATE FUNCTION souqak.content_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    public_now boolean;
BEGIN
    IF step IN ('read', 'add') THEN
        RETURN souqak.staff_allowed('staff.content.write');
    END IF;
    public_now := EXISTS (SELECT FROM souqak.content_items i WHERE i.picture_file_id = parent AND i.published
        AND (i.starts_at IS NULL OR i.starts_at <= now()) AND (i.ends_at IS NULL OR i.ends_at > now()));
    IF step = 'public' THEN
        RETURN public_now;
    END IF;
    RETURN step = 'change' AND NOT public_now AND souqak.staff_allowed('staff.content.write');
END
$$;

INSERT INTO souqak.file_purposes (name, owner_kind, media_types, max_bytes, max_files, gate, public)
VALUES ('content-picture', 'person', '{image/jpeg,image/png,image/gif}', 3250585, 1, 'souqak.content_files', true);

CREATE FUNCTION souqak.read_content(kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rows jsonb;
BEGIN
    IF kind NOT IN ('content', 'topic', 'article') OR NOT souqak.staff_allowed('staff.content.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.position, t.id), ''[]'') FROM souqak.%I t',
        (souqak.setting_rule(kind)).tab) INTO rows;
    RETURN jsonb_build_object('outcome', 'ok', 'rows', rows, 'history', souqak.setting_lines(NULL, kind));
END
$$;

CREATE FUNCTION souqak.save_content(kind text, target_id text, expected bigint, given jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    result jsonb;
    picture text := given->>'picture_file_id';
BEGIN
    IF kind NOT IN ('content', 'topic', 'article') OR NOT souqak.staff_allowed('staff.content.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('souqak.content', 0));
    -- The row and its picture are saved together or not at all.
    BEGIN
        result := souqak.write_setting(kind, NULL, target_id, expected, given, '{}');
        IF result->>'outcome' = 'ok' AND picture IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.files f
                WHERE f.id = picture AND f.purpose = 'content-picture' AND f.parent_id IS NOT NULL)
            AND souqak.attach_files(NULL, 'content-picture', picture, ARRAY[picture]) IS NOT NULL THEN
            RAISE EXCEPTION USING ERRCODE = 'SQ001';
        END IF;
    EXCEPTION
        WHEN SQLSTATE 'SQ001' THEN RETURN '{"outcome":"wrong","field":"pictureFileId"}';
        WHEN foreign_key_violation THEN RETURN '{"outcome":"wrong","field":"topicId"}';
    END;
    RETURN result;
END
$$;

CREATE FUNCTION souqak.step_content(kind text, target_id text, expected bigint, step text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    tab text := (souqak.setting_rule(kind)).tab;
    saved jsonb;
BEGIN
    IF (kind IN ('content', 'topic', 'article') AND step IN ('publish', 'unpublish', 'delete')) IS NOT TRUE
        OR NOT souqak.staff_allowed('staff.content.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('souqak.content', 0));
    EXECUTE format('SELECT to_jsonb(t) FROM souqak.%I t WHERE t.id = $1 FOR UPDATE', tab) INTO saved USING target_id;
    IF saved IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF step <> 'delete' AND (saved->>'published')::boolean = (step = 'publish') THEN
        RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
    END IF;
    IF (saved->>'revision')::bigint <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved->>'revision');
    END IF;
    IF step = 'delete' THEN
        IF (saved->>'published')::boolean THEN
            RETURN jsonb_build_object('outcome', 'published');
        END IF;
        BEGIN
            EXECUTE format('DELETE FROM souqak.%I t WHERE t.id = $1', tab) USING target_id;
        EXCEPTION WHEN foreign_key_violation THEN
            RETURN jsonb_build_object('outcome', 'in_use');
        END;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    EXECUTE format('UPDATE souqak.%I t SET published = $1 WHERE t.id = $2 RETURNING to_jsonb(t)', tab)
        INTO saved USING step = 'publish', target_id;
    RETURN jsonb_build_object('outcome', 'ok', 'row', saved);
END
$$;

-- What visitors see. An item that leads nowhere today, or whose products are all gone, is left out.
CREATE FUNCTION souqak.public_home() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH shown AS (
        SELECT i.*, (SELECT coalesce(jsonb_agg(c.slug ORDER BY c.place), '[]')
                FROM jsonb_array_elements_text(i.products) WITH ORDINALITY c(slug, place)
                JOIN souqak.products p ON p.slug = c.slug AND p.published
                JOIN souqak.open_shops o ON o.id = p.merchant_id) AS live_products
        FROM souqak.content_items i
        WHERE i.published AND i.slot NOT LIKE 'help-%'
          AND (i.starts_at IS NULL OR i.starts_at <= now()) AND (i.ends_at IS NULL OR i.ends_at > now())
          AND CASE i.target_kind
              WHEN 'store' THEN souqak.store_of_handle(i.target_id) IS NOT NULL
              WHEN 'product' THEN EXISTS (SELECT FROM souqak.products p JOIN souqak.open_shops o ON o.id = p.merchant_id
                  WHERE p.slug = i.target_id AND p.published)
              WHEN 'category' THEN EXISTS (SELECT FROM souqak.products p JOIN souqak.open_shops o ON o.id = p.merchant_id
                  WHERE p.category = i.target_id AND p.published)
              ELSE true END
    )
    SELECT jsonb_build_object('outcome', 'ok', 'items', coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'slot', s.slot,
            'eyebrow', jsonb_build_object('ar', s.eyebrow_ar, 'en', s.eyebrow_en),
            'title', jsonb_build_object('ar', s.title_ar, 'en', s.title_en),
            'text', jsonb_build_object('ar', s.text_ar, 'en', s.text_en),
            'button', jsonb_build_object('ar', s.button_ar, 'en', s.button_en),
            'pictureFileId', s.picture_file_id,
            'target', CASE WHEN s.target_kind IS NOT NULL
                THEN jsonb_build_object('kind', s.target_kind, 'id', s.target_id) END,
            'products', s.live_products, 'endsAt', s.ends_at,
            'store', CASE WHEN s.target_kind = 'store'
                THEN souqak.store_card(souqak.store_of_handle(s.target_id)) END)
        ORDER BY s.slot, s.position, s.id), '[]'))
    FROM shown s
    WHERE jsonb_array_length(s.products) = 0 OR jsonb_array_length(s.live_products) > 0
$$;

-- The help page: its topics, and how to reach Souqak.
CREATE FUNCTION souqak.public_help() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok',
        'topics', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'icon', t.icon,
                'title', jsonb_build_object('ar', t.title_ar, 'en', t.title_en),
                'text', jsonb_build_object('ar', t.text_ar, 'en', t.text_en)) ORDER BY t.position, t.id), '[]')
            FROM souqak.help_topics t WHERE t.published),
        'contacts', (SELECT coalesce(jsonb_agg(jsonb_build_object('slot', i.slot, 'contact', i.contact,
                'title', jsonb_build_object('ar', i.title_ar, 'en', i.title_en),
                'hours', jsonb_build_object('ar', i.text_ar, 'en', i.text_en)) ORDER BY i.slot, i.position, i.id), '[]')
            FROM souqak.content_items i WHERE i.published AND i.slot LIKE 'help-%' AND i.contact IS NOT NULL
              AND (i.starts_at IS NULL OR i.starts_at <= now()) AND (i.ends_at IS NULL OR i.ends_at > now())))
$$;

-- The articles of one topic, or those that hold the words searched for. Both ways show only what is
-- published in a published topic.
CREATE FUNCTION souqak.public_articles(in_topic text, words text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH found AS (
        SELECT a.* FROM souqak.help_articles a
        JOIN souqak.help_topics t ON t.id = a.topic_id AND t.published
        WHERE a.published AND (in_topic IS NULL OR a.topic_id = in_topic)
          AND (words IS NULL OR (souqak.search_text(words) <> '' AND strpos(souqak.search_text(
              concat_ws(' ', a.title_ar, a.title_en, a.body_ar, a.body_en)), souqak.search_text(words)) > 0))
        ORDER BY a.position, a.id LIMIT 50
    )
    SELECT CASE WHEN in_topic IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.help_topics t
            WHERE t.id = in_topic AND t.published)
        THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'articles', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'id', f.id, 'topicId', f.topic_id,
            'title', jsonb_build_object('ar', f.title_ar, 'en', f.title_en),
            'body', jsonb_build_object('ar', f.body_ar, 'en', f.body_en)) ORDER BY f.position, f.id) FROM found f), '[]'))
        END
$$;

-- ---------------------------------------------------------------- Orders (piece 5)

-- The name of the published page. A store without one keeps the label on its products.
CREATE OR REPLACE FUNCTION souqak.order_store_name(store text) RETURNS TABLE (name_ar text, name_en text)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    named jsonb := souqak.live_page(store) #> '{profile,name}';
    label text;
BEGIN
    IF coalesce(named->>'ar', '') <> '' OR coalesce(named->>'en', '') <> '' THEN
        RETURN QUERY SELECT coalesce(nullif(named->>'ar', ''), named->>'en'),
            coalesce(nullif(named->>'en', ''), named->>'ar');
        RETURN;
    END IF;
    label := coalesce((SELECT s.label FROM souqak.stores s WHERE s.id = store),
        (SELECT p.store_label FROM souqak.products p
        WHERE p.merchant_id = store AND p.published ORDER BY p.id LIMIT 1), store);
    RETURN QUERY SELECT label, label;
END
$$;

-- A store that entered zones delivers only there, and the zone sets the price of standard delivery.
-- The days of the store replace the standard ones. A store without zones stays as piece 5 has it.
-- Free delivery from an amount and the weight limit need the basket, which is not passed here.
ALTER FUNCTION souqak.delivery_quote(text, text, jsonb) RENAME TO delivery_quote_without_settings;

CREATE FUNCTION souqak.delivery_quote(store text, service text, address jsonb)
RETURNS TABLE (price_minor bigint, expected_on date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    base record;
    zone_price bigint;
    days smallint;
BEGIN
    SELECT * INTO base FROM souqak.delivery_quote_without_settings(store, service, address);
    IF NOT FOUND THEN RETURN; END IF;
    price_minor := base.price_minor;
    expected_on := base.expected_on;
    IF EXISTS (SELECT FROM souqak.store_zones z WHERE z.merchant_id = store AND z.active) AND address IS NOT NULL THEN
        SELECT z.price_minor INTO zone_price FROM souqak.store_zones z
        WHERE z.merchant_id = store AND z.active AND z.country = address->>'country'
          AND (z.city IS NULL OR souqak.search_text(z.city) = souqak.search_text(address->>'city'))
        ORDER BY z.city NULLS LAST LIMIT 1;
        IF NOT FOUND THEN RETURN; END IF;
        IF service = 'standard' THEN price_minor := zone_price; END IF;
    END IF;
    IF service = 'standard' THEN
        SELECT s.days_to INTO days FROM souqak.store_shipping s WHERE s.merchant_id = store;
        IF days IS NOT NULL THEN expected_on := (now() AT TIME ZONE 'Asia/Riyadh')::date + days::integer; END IF;
    END IF;
    RETURN NEXT;
END
$$;

-- ---------------------------------------------------------------- Who may call what

ALTER TABLE souqak.setting_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_handles ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_shipping ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_carriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_tax ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.store_investment ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.workspace_looks ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.content_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.help_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.help_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.live_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.setting_history, souqak.store_handles, souqak.store_locations, souqak.store_shipping,
    souqak.store_zones, souqak.store_carriers, souqak.store_tax, souqak.store_investment,
    souqak.workspace_looks, appearance_private.live_versions, souqak.content_items, souqak.help_topics,
    souqak.help_articles
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
-- tests/store-settings.mjs fails when a function here is left open to PUBLIC.
REVOKE ALL ON FUNCTION souqak.search_text(text), souqak.may_change_store(text,text),
    souqak.add_setting_line(text,text,text,text,bigint,jsonb), souqak.setting_lines(text,text),
    souqak.stamp_setting(), souqak.record_setting(), souqak.record_page(), souqak.handle_refusal(text,text),
    service_private.link_used(text,text), appearance_private.older_parts(jsonb), souqak.save_store_page(text,bigint,jsonb),
    souqak.go_live(text,bigint,text), souqak.publish_store_page(text,bigint),
    souqak.restore_store_page(text,bigint,bigint), souqak.read_store_page(text),
    souqak.begin_store_page(text,jsonb), souqak.setting_rule(text),
    souqak.write_setting(text,text,text,bigint,jsonb,jsonb), souqak.save_setting(text,text,text,bigint,jsonb),
    souqak.step_setting(text,text,text,bigint,text), souqak.read_settings(text,text),
    souqak.record_carrier_test(text,text,bigint,text,boolean), souqak.workspace_look(text,jsonb),
    souqak.store_of_handle(text), souqak.live_page(text), souqak.store_card(text),
    souqak.public_stores(text,integer), souqak.public_store(text), souqak.public_branches(text),
    souqak.public_arrivals(text,text,integer,integer,integer),
    souqak.shipping_options(text,text,text,bigint,bigint), souqak.settings_files(text,text,text),
    souqak.take_picture(text,text), souqak.delivery_quote(text,text,jsonb), souqak.content_files(text,text,text),
    souqak.read_content(text), souqak.save_content(text,text,bigint,jsonb),
    souqak.step_content(text,text,bigint,text), souqak.public_home(), souqak.public_help(),
    souqak.public_articles(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_content(text), souqak.save_content(text,text,bigint,jsonb),
    souqak.step_content(text,text,bigint,text) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.public_home(), souqak.public_help(), souqak.public_articles(text,text)
    TO sq_guest, sq_member;

GRANT EXECUTE ON FUNCTION souqak.read_store_page(text), souqak.save_store_page(text,bigint,jsonb),
    souqak.publish_store_page(text,bigint), souqak.restore_store_page(text,bigint,bigint),
    souqak.read_settings(text,text), souqak.save_setting(text,text,text,bigint,jsonb),
    souqak.step_setting(text,text,text,bigint,text), souqak.record_carrier_test(text,text,bigint,text,boolean),
    souqak.workspace_look(text,jsonb) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.public_stores(text,integer), souqak.public_store(text),
    souqak.public_branches(text), souqak.public_arrivals(text,text,integer,integer,integer) TO sq_guest, sq_member;

COMMIT;
