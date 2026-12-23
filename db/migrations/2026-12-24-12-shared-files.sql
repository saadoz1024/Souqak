-- Files: pictures, documents and attachments, of stores and of people without a store.
-- Apply after the app connection, accounts, permissions and products, under the same owner.
--
-- The content is kept outside the database, in the storage behind lib/server/file-store.ts.
-- A row in souqak.files exists only when its whole content is stored. Content that belongs to
-- no file (an upload under way, a replaced or deleted file) has a line in
-- souqak.file_leftovers, so nothing in the storage is ever forgotten.
--
-- A file belongs to one store or to one person, as its purpose says. Every function below takes
-- the store first: null for a personal purpose, because the person is always
-- souqak.request_user(). A file starts as a draft that only its uploader can see, or directly
-- at a record.
--
-- Every content waits for the virus scan. Until it is clean, those who may read the file see its
-- name, size and scan state ('waiting' or 'refused'), and nobody gets the content, not even the
-- uploader. A waiting file can be attached, a refused one cannot. Only the scanner gives results,
-- with a login of its own that no person's request ever uses:
--   CREATE ROLE sq_scanner NOLOGIN;  -- never a member of sq_app, nor sq_app of it
--   GRANT USAGE ON SCHEMA souqak TO sq_scanner;
--   GRANT EXECUTE ON FUNCTION souqak.next_file_scans(integer), souqak.set_scan_result(uuid,text)
--     TO sq_scanner;
-- The role comes with the scanner, which nobody has chosen yet. Until then only the owner of this
-- schema can call the two functions.
--
-- HOW ANOTHER PIECE JOINS, in its own later migration:
-- 1. One function says who may do what with the files of its record:
--      CREATE FUNCTION souqak.<piece>_files(store_id text, parent text, step text) RETURNS boolean
--    It alone decides. parent is the ID of the record: look it up, and answer false when it does
--    not belong to store_id. store_id is null for a personal purpose. The person is
--    souqak.request_user(), the active business current_setting('souqak.merchant_id', true).
--      'read'    may this person see the files of the record?
--      'add'     may they add one? With parent null: may they prepare a draft for store_id at all?
--      'change'  may they replace, reorder or delete? False once the record has been sent.
--      'public'  asked only when the purpose is public, and for guests too: may everyone see the
--                record now?
--    Answer false for any other step.
--    For 'add' and 'change' read the record FOR SHARE (so the function is VOLATILE), but never for
--    'read' and 'public'. Every function that sends or deletes the record locks its row FOR UPDATE
--    before it touches the files. Otherwise a file could still change after the record was sent.
--    When a change of the files also writes to the record, use FOR NO KEY UPDATE instead of FOR SHARE.
-- 2. UPDATE souqak.file_purposes SET gate = 'souqak.<piece>_files',
--      read_permissions = '{...}', write_permissions = '{...}' WHERE name = '<purpose>';
--    The server checks the same names. A new kind of upload box is one INSERT into that table.
-- 3. In the function that saves the record, in the same transaction:
--      refusal := souqak.attach_files(store_id, '<purpose>', record_id, file_ids);
--    Null: done. Otherwise nothing moved: 'missing', 'refused', 'too_many' or 'full'. Do not save
--    the record.
--    souqak.files_of(...) lists them, souqak.delete_files_of(...) removes them with the record,
--    souqak.hand_over_files(...) gives a person's files to their new store.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('business.document.read', 'business'), ('business.document.write', 'business'),
    ('supplier.attachment.read', 'business'), ('supplier.attachment.write', 'business'),
    -- For a personal purpose whose piece has no name of its own.
    ('shopper.file.own', 'shopper');

-- One line per kind of upload box. The limits are the ones written on the screens.
CREATE TABLE souqak.file_purposes (
    name text PRIMARY KEY CHECK (name COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    -- Who owns its files: a store, or the person who uploads them.
    owner_kind text NOT NULL CHECK (owner_kind IN ('store', 'person')),
    media_types text[] NOT NULL CHECK (cardinality(media_types) > 0
        AND media_types <@ ARRAY['image/jpeg','image/png','image/gif','application/pdf']),
    max_bytes integer NOT NULL CHECK (max_bytes BETWEEN 1 AND 33554432),
    -- For all files of one record together. Null means no limit.
    max_files integer CHECK (max_files > 0),
    max_total_bytes bigint CHECK (max_total_bytes > 0),
    -- For everything one owner keeps for this purpose, drafts included, so that nobody fills the
    -- storage. Null means no limit.
    max_owner_bytes bigint CHECK (max_owner_bytes > 0),
    -- Smallest width and height of a picture, in pixels.
    min_side integer CHECK (min_side > 0),
    -- Any one of these names is enough. Without a gate they decide alone: a store's names must be
    -- held in the owning store, its files are drafts or at the one record 'documents', and a
    -- personal purpose has drafts only.
    read_permissions text[] NOT NULL DEFAULT '{}',
    write_permissions text[] NOT NULL DEFAULT '{}',
    gate text CHECK (gate COLLATE "C" ~ '^[a-z_]+\.[a-z0-9_]+$'),
    -- The gate is then also asked the step 'public': may everyone see it now?
    public boolean NOT NULL DEFAULT false,
    UNIQUE (name, owner_kind)
);

CREATE FUNCTION souqak.check_file_purpose() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT unnest(NEW.read_permissions || NEW.write_permissions) EXCEPT SELECT name FROM souqak.permissions
    ) OR (NEW.gate IS NOT NULL AND to_regprocedure(NEW.gate || '(text,text,text)') IS NULL) THEN
        RAISE EXCEPTION 'Unknown permission or gate for %', NEW.name USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.check_file_purpose() FROM PUBLIC;
CREATE TRIGGER check_file_purpose BEFORE INSERT OR UPDATE ON souqak.file_purposes
    FOR EACH ROW EXECUTE FUNCTION souqak.check_file_purpose();

CREATE TABLE souqak.files (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^f-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
    -- The one owner: a store or a person.
    merchant_id text REFERENCES souqak.stores,
    person_id text REFERENCES souqak.identities,
    owner_kind text NOT NULL GENERATED ALWAYS AS (CASE WHEN person_id IS NULL THEN 'store' ELSE 'person' END) STORED,
    purpose text NOT NULL,
    -- The product, application, request or message. Null: a draft only its uploader can see.
    parent_id text CHECK (length(parent_id) <= 128 AND parent_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    position integer CHECK (position > 0),
    name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 260),
    media_type text NOT NULL,
    bytes integer NOT NULL CHECK (bytes > 0),
    width integer CHECK (width > 0),
    height integer CHECK (height > 0),
    sha256 text NOT NULL CHECK (sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
    -- Never leaves the server. One key is one content: a replacement brings a new key.
    storage_key uuid NOT NULL UNIQUE,
    scan text NOT NULL DEFAULT 'waiting' CHECK (scan IN ('waiting', 'clean', 'refused')),
    -- When the scanner may ask for it again, in case an answer never came.
    scan_due timestamptz NOT NULL DEFAULT clock_timestamp(),
    revision bigint NOT NULL DEFAULT 1,
    uploaded_by text NOT NULL,
    uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Chosen by the browser for one upload, so that a double click saves one file.
    upload_key uuid NOT NULL,
    -- The draft whose content it took over last, so that a double click replaces it once.
    from_draft text,
    UNIQUE (uploaded_by, upload_key),
    CHECK (num_nonnulls(merchant_id, person_id) = 1),
    CHECK ((parent_id IS NULL) = (position IS NULL)),
    -- A person's file never has a store's purpose, nor the other way round.
    FOREIGN KEY (purpose, owner_kind) REFERENCES souqak.file_purposes (name, owner_kind)
);
CREATE INDEX files_by_record ON souqak.files (purpose, parent_id, position);
CREATE INDEX files_by_person ON souqak.files (person_id, purpose) WHERE person_id IS NOT NULL;
CREATE INDEX file_drafts_by_age ON souqak.files (uploaded_at) WHERE parent_id IS NULL;
CREATE INDEX files_to_scan ON souqak.files (scan_due) WHERE scan = 'waiting';

-- Everything in the storage that is not the content of a file.
CREATE TABLE souqak.file_leftovers (
    storage_key uuid PRIMARY KEY,
    -- True while the upload may still finish. False: only waits to be deleted from the storage.
    uploading boolean NOT NULL,
    due timestamptz NOT NULL,
    -- Of an upload: who sends it, and how much. Null for the content of a former file.
    person_id text,
    bytes bigint
);
CREATE INDEX file_leftovers_by_due ON souqak.file_leftovers (due);
CREATE INDEX file_uploads_by_person ON souqak.file_leftovers (person_id) WHERE uploading;

-- No foreign key to files: the history outlives a deleted file.
CREATE TABLE souqak.file_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    file_id text NOT NULL,
    merchant_id text,
    person_id text,
    purpose text NOT NULL,
    parent_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('add', 'replace', 'move', 'delete', 'hand_over', 'scan')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL,
    CHECK (num_nonnulls(merchant_id, person_id) = 1)
);
CREATE INDEX file_history_by_record ON souqak.file_history (purpose, parent_id, id);

ALTER TABLE souqak.file_purposes ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.file_leftovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.file_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.file_purposes, souqak.files, souqak.file_leftovers, souqak.file_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- ---------------------------------------------------------------- Who may

-- Pictures of a product: hidden with a draft, public with a published product of a store that sells
-- to the public. A supplier's products are for traders, so guests and shoppers never see theirs.
CREATE FUNCTION souqak.product_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    product souqak.products%ROWTYPE;
BEGIN
    IF step = 'public' THEN
        RETURN EXISTS (SELECT FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
            WHERE p.id = parent AND p.merchant_id = store_id AND p.published);
    ELSIF step = 'read' THEN
        RETURN souqak.catalog_allowed(store_id, 'read');
    ELSIF NOT souqak.catalog_allowed(store_id, 'write')
        -- As for the products themselves: a closed store changes nothing.
        OR NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store_id AND s.active) THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN true;
    END IF;
    -- The lock keeps the product from being published or archived in the middle. pictures_changed()
    -- may write to it afterwards: with FOR SHARE two uploads at once would wait for each other.
    SELECT * INTO product FROM souqak.products p
    WHERE p.id = parent AND p.merchant_id = store_id FOR NO KEY UPDATE;
    -- Changing what shoppers already see, or what waits for Souqak's approval, is publishing too.
    RETURN FOUND AND product.archived_at IS NULL
        AND (NOT (product.published OR product.waiting) OR souqak.catalog_allowed(store_id, 'publish'));
END
$$;

-- After any change of the pictures of a record. While Souqak approves products, a published one waits
-- again, and one that waits already gets a new revision: a decision about the old pictures is stale.
CREATE FUNCTION souqak.pictures_changed(purpose_name text, parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF purpose_name = 'product-picture' AND NOT souqak.review_again(parent) THEN
        UPDATE souqak.products p SET sent_at = clock_timestamp() WHERE p.id = parent AND p.waiting;
    END IF;
END
$$;

-- An active member of this store who acts for it now.
CREATE FUNCTION souqak.acts_for(store_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.memberships m WHERE m.user_id = souqak.request_user() AND m.active
        AND m.merchant_id = store_id AND m.merchant_id = current_setting('souqak.merchant_id', true));
END
$$;

CREATE FUNCTION souqak.file_allowed(store_id text, purpose_name text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    answer boolean;
BEGIN
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    IF NOT FOUND OR (rule.owner_kind = 'store') <> (store_id IS NOT NULL) THEN
        RETURN false;
    ELSIF step = 'public' THEN
        IF NOT rule.public OR rule.gate IS NULL THEN RETURN false; END IF;
    ELSIF souqak.request_user() IS NULL THEN
        RETURN false;
    ELSIF parent IS NULL AND store_id IS NOT NULL AND NOT souqak.acts_for(store_id) THEN
        -- No record says whose draft it is, so no gate can open one in the name of another store.
        RETURN false;
    END IF;
    IF rule.gate IS NOT NULL THEN
        -- Only a migration can write this name.
        EXECUTE format('SELECT %s($1,$2,$3)', rule.gate) INTO answer USING store_id, parent, step;
        RETURN coalesce(answer, false);
    ELSIF rule.owner_kind = 'person' THEN
        -- Nobody can say yet whose record the parent is.
        RETURN parent IS NULL AND EXISTS (
            SELECT FROM unnest(rule.write_permissions) AS n WHERE souqak.shopper_allowed(n));
    ELSIF parent <> 'documents' THEN
        -- Nobody can say which records exist. Invented ones would each get the limits of a record anew.
        RETURN false;
    END IF;
    RETURN EXISTS (
        SELECT FROM unnest(CASE step WHEN 'read' THEN rule.read_permissions ELSE rule.write_permissions END) AS n
        WHERE souqak.allowed(store_id, n));
END
$$;

-- A draft belongs to its uploader alone, for as long as they could still make one.
CREATE FUNCTION souqak.file_allowed(f souqak.files, step text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN f.parent_id IS NOT NULL THEN souqak.file_allowed(f.merchant_id, f.purpose, f.parent_id, step)
        ELSE step <> 'public' AND f.uploaded_by = souqak.request_user()
            AND souqak.file_allowed(f.merchant_id, f.purpose, NULL, 'add') END
$$;

-- ---------------------------------------------------------------- Shared parts

-- The files of one record.
CREATE FUNCTION souqak.files_at(store_id text, purpose_name text, parent text) RETURNS SETOF souqak.files
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT f.* FROM souqak.files f WHERE f.merchant_id IS NOT DISTINCT FROM store_id
        AND f.purpose = purpose_name AND f.parent_id = parent
$$;

CREATE FUNCTION souqak.file_view(f souqak.files) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', f.id, 'purpose', f.purpose, 'parentId', f.parent_id,
        'name', f.name, 'mediaType', f.media_type, 'bytes', f.bytes, 'width', f.width, 'height', f.height,
        'scan', f.scan, 'uploadedAt', to_char(f.uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'revision', f.revision::text)
$$;

CREATE FUNCTION souqak.file_limits(purpose_name text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('ownerKind', p.owner_kind, 'mediaTypes', p.media_types, 'maxBytes', p.max_bytes,
        'maxFiles', p.max_files, 'maxTotalBytes', p.max_total_bytes, 'maxOwnerBytes', p.max_owner_bytes,
        'minSide', p.min_side, 'readPermissions', p.read_permissions, 'writePermissions', p.write_permissions)
    FROM souqak.file_purposes p WHERE p.name = purpose_name
$$;

CREATE FUNCTION souqak.add_file_line(f souqak.files, step text, details jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO souqak.file_history (file_id, merchant_id, person_id, purpose, parent_id, actor, action, revision, changes)
    VALUES (f.id, f.merchant_id, f.person_id, f.purpose, f.parent_id,
        coalesce(souqak.request_user(), session_user::text), step, f.revision, details)
$$;

-- Every change takes its locks in this order: membership and store, the parent record, the person,
-- the files of the store or of the record, the rows. The first lock gives a withdrawn permission or
-- a closed store and the change a definite order.
CREATE FUNCTION souqak.lock_membership() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = current_setting('souqak.merchant_id', true)
    FOR SHARE OF m, s;
END
$$;

-- One change at a time, so that two uploads cannot pass a limit together.
CREATE FUNCTION souqak.lock_files(store_id text, purpose_name text, parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('/', 'souqak.files', 'person', souqak.request_user()), 0));
    IF store_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('/', 'souqak.files', 'store', store_id), 0));
    ELSIF parent IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('/', 'souqak.files', 'record', purpose_name, parent), 0));
    END IF;
END
$$;

-- Does the content fit the upload box? Null means yes.
CREATE FUNCTION souqak.file_misfit(rule souqak.file_purposes, media_type text, bytes bigint, width integer, height integer)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN bytes > rule.max_bytes THEN 'too_large'
        WHEN media_type <> ALL(rule.media_types) THEN 'wrong_type'
        WHEN rule.min_side IS NOT NULL AND (width IS NULL OR height IS NULL OR least(width, height) < rule.min_side)
            THEN 'too_small' END
$$;

-- Is there room for more files? Null means yes. growth is what the owner would keep in addition.
CREATE FUNCTION souqak.files_refusal(
    store_id text, purpose_name text, parent text, more integer, size bigint, growth bigint
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    held integer;
    total bigint;
BEGIN
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    IF growth > 0 AND rule.max_owner_bytes IS NOT NULL THEN
        SELECT coalesce(sum(f.bytes), 0) INTO total FROM souqak.files f WHERE f.purpose = purpose_name
            AND CASE WHEN store_id IS NULL THEN f.person_id = souqak.request_user() ELSE f.merchant_id = store_id END;
        IF total + growth > rule.max_owner_bytes THEN RETURN 'full'; END IF;
    END IF;
    IF parent IS NULL THEN
        -- Drafts expire. This only stops one person from filling the storage with them.
        SELECT count(*), coalesce(sum(f.bytes), 0) INTO held, total FROM souqak.files f
        WHERE f.uploaded_by = souqak.request_user() AND f.parent_id IS NULL;
        RETURN CASE WHEN held + more > 50 OR total + size > 524288000 THEN 'too_many' END;
    END IF;
    SELECT count(*), coalesce(sum(f.bytes), 0) INTO held, total FROM souqak.files_at(store_id, purpose_name, parent) f;
    RETURN CASE WHEN held + more > rule.max_files THEN 'too_many'
                WHEN total + size > rule.max_total_bytes THEN 'full' END;
END
$$;

-- ---------------------------------------------------------------- For the other pieces
-- No permission is checked in these four. The function that calls them has done it.

-- Moves the person's own drafts to a record, in the order given, after the files it already has.
-- Null: done. 'missing', 'refused' by the virus scan, 'too_many' or 'full': none of them moved.
CREATE FUNCTION souqak.attach_files(store_id text, purpose_name text, parent text, ids text[]) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.files%ROWTYPE;
    found_files integer;
    size bigint;
    infected boolean;
    refusal text;
    last_position integer;
BEGIN
    IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN NULL; END IF;
    IF parent IS NULL THEN RETURN 'missing'; END IF;
    PERFORM souqak.lock_files(store_id, purpose_name, parent);
    SELECT count(*), sum(d.bytes), bool_or(d.scan = 'refused') INTO found_files, size, infected FROM (
        SELECT f.bytes, f.scan FROM souqak.files f
        WHERE f.id = ANY(ids) AND f.parent_id IS NULL AND f.uploaded_by = souqak.request_user()
          AND f.merchant_id IS NOT DISTINCT FROM store_id AND f.purpose = purpose_name
        ORDER BY f.id FOR UPDATE) d;
    -- An ID that is given twice is refused here too.
    refusal := CASE WHEN found_files <> cardinality(ids) THEN 'missing' WHEN infected THEN 'refused'
        ELSE souqak.files_refusal(store_id, purpose_name, parent, found_files, size, 0) END;
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    SELECT coalesce(max(f.position), 0) INTO last_position FROM souqak.files_at(store_id, purpose_name, parent) f;
    -- The new revision tells every other tab that the draft became part of a record.
    FOR saved IN
        UPDATE souqak.files f SET parent_id = parent, position = last_position + array_position(ids, f.id),
            revision = f.revision + 1
        WHERE f.id = ANY(ids) RETURNING f.*
    LOOP
        PERFORM souqak.add_file_line(saved, 'add', jsonb_build_object('name', saved.name, 'bytes', saved.bytes));
    END LOOP;
    RETURN NULL;
END
$$;

CREATE FUNCTION souqak.files_of(store_id text, purpose_name text, parent text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(souqak.file_view(f) ORDER BY f.position, f.id), '[]')
    FROM souqak.files_at(store_id, purpose_name, parent) f
$$;

-- For a record that is deleted. The next cleaning removes the content.
CREATE FUNCTION souqak.delete_files_of(store_id text, purpose_name text, parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    gone souqak.files%ROWTYPE;
BEGIN
    PERFORM souqak.lock_files(store_id, purpose_name, parent);
    FOR gone IN
        DELETE FROM souqak.files f
        WHERE f.id IN (SELECT x.id FROM souqak.files_at(store_id, purpose_name, parent) x) RETURNING f.*
    LOOP
        INSERT INTO souqak.file_leftovers VALUES (gone.storage_key, false, clock_timestamp());
        PERFORM souqak.add_file_line(gone, 'delete', jsonb_build_object('name', gone.name, 'bytes', gone.bytes));
    END LOOP;
END
$$;

-- For the approval of an application: files at a person's record become files of a store. They keep
-- their IDs, and from then on only the store's rights count. Give the person their membership
-- first: files of anyone who is not an active member are 'missing', so a wrong ID never opens a
-- stranger's file.
-- Null: done. Otherwise nothing moved: 'missing', 'refused' by the virus scan, 'too_many', 'full',
-- or the new purpose does not take such a file.
CREATE FUNCTION souqak.hand_over_files(ids text[], store_id text, purpose_name text, parent text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    old souqak.files%ROWTYPE;
    saved souqak.files%ROWTYPE;
    found_files integer;
    size bigint;
    infected boolean;
    refusal text;
    last_position integer;
BEGIN
    IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN NULL; END IF;
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name AND p.owner_kind = 'store';
    IF NOT FOUND OR store_id IS NULL OR parent IS NULL THEN RETURN 'missing'; END IF;
    PERFORM souqak.lock_files(store_id, purpose_name, parent);
    SELECT count(*), sum(o.bytes), bool_or(o.scan = 'refused'),
        min(souqak.file_misfit(rule, o.media_type, o.bytes, o.width, o.height))
    INTO found_files, size, infected, refusal FROM (
        SELECT * FROM souqak.files f
        WHERE f.id = ANY(ids) AND f.parent_id IS NOT NULL AND f.person_id IN (
            SELECT m.user_id FROM souqak.memberships m WHERE m.merchant_id = store_id AND m.active)
        ORDER BY f.id FOR UPDATE) o;
    refusal := CASE WHEN found_files <> cardinality(ids) THEN 'missing' WHEN infected THEN 'refused'
        ELSE coalesce(refusal, souqak.files_refusal(store_id, purpose_name, parent, found_files, size, size)) END;
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    SELECT coalesce(max(f.position), 0) INTO last_position FROM souqak.files_at(store_id, purpose_name, parent) f;
    FOR old IN SELECT * FROM souqak.files f WHERE f.id = ANY(ids) LOOP
        UPDATE souqak.files f SET merchant_id = store_id, person_id = NULL, purpose = purpose_name,
            parent_id = parent, position = last_position + array_position(ids, f.id), revision = f.revision + 1
        WHERE f.id = old.id RETURNING * INTO saved;
        PERFORM souqak.add_file_line(saved, 'hand_over', jsonb_build_object('name', saved.name,
            'purpose', jsonb_build_object('from', old.purpose, 'to', saved.purpose),
            'parentId', jsonb_build_object('from', old.parent_id, 'to', saved.parent_id)));
    END LOOP;
    RETURN NULL;
END
$$;

-- A deleted product takes its pictures along.
CREATE FUNCTION souqak.delete_product_files() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM souqak.delete_files_of(OLD.merchant_id, 'product-picture', OLD.id);
    RETURN NULL;
END
$$;
CREATE TRIGGER delete_product_files AFTER DELETE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.delete_product_files();

INSERT INTO souqak.file_purposes
    (name, owner_kind, media_types, max_bytes, max_files, max_total_bytes, max_owner_bytes, min_side,
     read_permissions, write_permissions, gate, public) VALUES
    ('product-picture', 'store', '{image/jpeg,image/png}', 10485760, 8, NULL, NULL, 600,
        '{vendor.catalog.read,supplier.catalog.read}', '{vendor.catalog.write,supplier.catalog.write}',
        'souqak.product_files', true),
    -- What an approved application hands over, and what the store adds later.
    ('store-document', 'store', '{application/pdf,image/jpeg,image/png}', 33554432, NULL, 5368709120, 5368709120, NULL,
        '{business.document.read}', '{business.document.write}', NULL, false),
    ('manufacturing-attachment', 'store', '{application/pdf,image/jpeg,image/png}', 26214400, 20, NULL, 5368709120, NULL,
        '{supplier.attachment.read}', '{supplier.attachment.write}', NULL, false),
    -- Only drafts until piece 14 sets the gate.
    ('application-document', 'person', '{application/pdf,image/jpeg,image/png}', 33554432, NULL, 5368709120,
        5368709120, NULL, '{shopper.file.own}', '{shopper.file.own}', NULL, false),
    -- The logo and the cover.
    ('application-picture', 'person', '{image/jpeg,image/png,image/gif}', 3250585, 2, NULL, 52428800, NULL,
        '{shopper.file.own}', '{shopper.file.own}', NULL, false),
    -- Closed until the piece that owns the record names its permissions and its gate.
    ('message-attachment', 'person', '{application/pdf,image/jpeg,image/png,image/gif}', 10485760, 10, NULL,
        1073741824, NULL, '{}', '{}', NULL, false),
    ('quote-attachment', 'store', '{application/pdf,image/jpeg,image/png}', 10485760, 10, NULL, NULL, NULL,
        '{}', '{}', NULL, false),
    ('store-picture', 'store', '{image/jpeg,image/png,image/gif}', 3250585, 1, NULL, NULL, NULL,
        '{}', '{}', NULL, true),
    -- Souqak's own pictures. Its staff have no store, so they are personal, and the gate decides.
    ('catalogue-picture', 'person', '{image/jpeg,image/png,image/gif}', 3250585, 1, NULL, NULL, NULL,
        '{}', '{}', NULL, true);

-- ---------------------------------------------------------------- For lib/server/files.ts

-- The answer when this click has already saved a file. Null: it has not.
CREATE FUNCTION souqak.clicked_file(store_id text, purpose_name text, click_key uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN f.merchant_id IS NOT DISTINCT FROM store_id AND f.purpose = purpose_name
        THEN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(f))
        ELSE jsonb_build_object('outcome', 'key_used') END
    FROM souqak.files f WHERE f.uploaded_by = souqak.request_user() AND f.upload_key = click_key
$$;

-- Before the content is read: may it come? The content key is noted as a leftover until the
-- upload is finished, so an upload that dies in between is cleaned like any other.
CREATE FUNCTION souqak.begin_upload(
    content_key uuid, click_key uuid, store_id text, purpose_name text, parent text, size bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    answer jsonb;
    refusal text;
BEGIN
    -- The server never sends such a record or size. Without this the content would be stored first.
    IF size IS NULL OR size < 1 OR length(parent) > 128 OR parent COLLATE "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
        OR NOT souqak.file_allowed(store_id, purpose_name, parent, 'add') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The person alone: their own uploads take turns here, nobody else waits.
    PERFORM souqak.lock_files(NULL, purpose_name, NULL);
    answer := souqak.clicked_file(store_id, purpose_name, click_key);
    IF answer IS NOT NULL THEN RETURN answer; END IF;
    refusal := CASE WHEN size > (SELECT p.max_bytes FROM souqak.file_purposes p WHERE p.name = purpose_name)
        THEN 'too_large' ELSE souqak.files_refusal(store_id, purpose_name, parent, 1, size, size) END;
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    -- The limits count saved files only, so uploads under way have a small limit of their own.
    IF (SELECT count(*) >= 10 OR sum(l.bytes) + size > 134217728 FROM souqak.file_leftovers l
        WHERE l.person_id = souqak.request_user() AND l.uploading AND l.due > clock_timestamp()) THEN
        RETURN jsonb_build_object('outcome', 'busy');
    END IF;
    -- Longer than the server lets an upload take.
    INSERT INTO souqak.file_leftovers
    VALUES (content_key, true, clock_timestamp() + interval '10 minutes', souqak.request_user(), size);
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- After the whole content is stored. Everything is checked again: minutes may have passed. When a
-- double click was faster, the answer is its file, and this content stays a leftover.
CREATE FUNCTION souqak.finish_upload(
    content_key uuid, click_key uuid, store_id text, purpose_name text, parent text, new_id text, content jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    saved souqak.files%ROWTYPE;
    answer jsonb;
    refusal text;
    size bigint := (content->>'bytes')::bigint;
BEGIN
    PERFORM souqak.lock_membership();
    IF NOT souqak.file_allowed(store_id, purpose_name, parent, 'add') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(store_id, purpose_name, parent);
    answer := souqak.clicked_file(store_id, purpose_name, click_key);
    IF answer IS NOT NULL THEN RETURN answer; END IF;
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    refusal := coalesce(souqak.file_misfit(rule, content->>'mediaType', size,
            (content->>'width')::integer, (content->>'height')::integer),
        souqak.files_refusal(store_id, purpose_name, parent, 1, size, size));
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    -- Cleaning may have given up on this upload and deleted the content.
    DELETE FROM souqak.file_leftovers l WHERE l.storage_key = content_key AND l.uploading;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'expired');
    END IF;
    INSERT INTO souqak.files (id, merchant_id, person_id, purpose, parent_id, position, name, media_type, bytes,
        width, height, sha256, storage_key, uploaded_by, upload_key)
    VALUES (new_id, store_id, CASE WHEN store_id IS NULL THEN souqak.request_user() END, purpose_name, parent,
        CASE WHEN parent IS NOT NULL THEN (SELECT coalesce(max(f.position), 0) + 1
            FROM souqak.files_at(store_id, purpose_name, parent) f) END,
        content->>'name', content->>'mediaType', size, (content->>'width')::integer,
        (content->>'height')::integer, content->>'sha256', content_key, souqak.request_user(), click_key)
    RETURNING * INTO saved;
    IF parent IS NOT NULL THEN
        PERFORM souqak.add_file_line(saved, 'add', jsonb_build_object('name', saved.name, 'bytes', saved.bytes));
        PERFORM souqak.pictures_changed(saved.purpose, saved.parent_id);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(saved));
END
$$;

-- The first half of a replacement or deletion: may this person, and is it still the version they saw?
CREATE FUNCTION souqak.file_change_refusal(target_id text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    old souqak.files%ROWTYPE;
    saved souqak.files%ROWTYPE;
BEGIN
    PERFORM souqak.lock_membership();
    SELECT * INTO old FROM souqak.files f WHERE f.id = target_id;
    IF NOT FOUND OR NOT souqak.file_allowed(old, 'read') THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF NOT souqak.file_allowed(old, 'change') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(old.merchant_id, old.purpose, old.parent_id);
    SELECT * INTO saved FROM souqak.files f WHERE f.id = target_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF saved.revision IS DISTINCT FROM expected
        -- The right was checked for the old place. While this waited for the lock, a draft can have
        -- become part of a record that is already sent, and its next revision is easy to guess.
        OR (saved.merchant_id, saved.person_id, saved.purpose, saved.parent_id)
            IS DISTINCT FROM (old.merchant_id, old.person_id, old.purpose, old.parent_id) THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    RETURN NULL;
END
$$;

-- The file keeps its ID and its place and takes over the content of the person's own draft.
CREATE FUNCTION souqak.replace_file(target_id text, expected bigint, draft_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    old souqak.files%ROWTYPE;
    draft souqak.files%ROWTYPE;
    saved souqak.files%ROWTYPE;
    answer jsonb := souqak.file_change_refusal(target_id, expected);
    refusal text;
BEGIN
    SELECT * INTO old FROM souqak.files f WHERE f.id = target_id;
    IF answer->>'outcome' = 'stale' AND old.from_draft = draft_id THEN
        -- A double click: this very replacement is already done.
        RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(old));
    ELSIF answer IS NOT NULL THEN
        RETURN answer;
    END IF;
    SELECT * INTO draft FROM souqak.files f
    WHERE f.id = draft_id AND f.id <> target_id AND f.parent_id IS NULL AND f.uploaded_by = souqak.request_user()
      AND f.merchant_id IS NOT DISTINCT FROM old.merchant_id AND f.purpose = old.purpose FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    refusal := CASE WHEN draft.scan = 'refused' THEN 'refused' ELSE
        souqak.files_refusal(old.merchant_id, old.purpose, old.parent_id, 0, draft.bytes - old.bytes, 0) END;
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    DELETE FROM souqak.files f WHERE f.id = draft_id;
    UPDATE souqak.files f SET person_id = draft.person_id, name = draft.name, media_type = draft.media_type,
        bytes = draft.bytes, width = draft.width, height = draft.height, sha256 = draft.sha256,
        storage_key = draft.storage_key, scan = draft.scan, scan_due = draft.scan_due,
        uploaded_by = draft.uploaded_by, uploaded_at = draft.uploaded_at, upload_key = draft.upload_key,
        from_draft = draft_id, revision = f.revision + 1
    WHERE f.id = target_id RETURNING * INTO saved;
    INSERT INTO souqak.file_leftovers VALUES (old.storage_key, false, clock_timestamp());
    IF saved.parent_id IS NOT NULL THEN
        PERFORM souqak.add_file_line(saved, 'replace', jsonb_build_object(
            'name', jsonb_build_object('from', old.name, 'to', saved.name),
            'bytes', jsonb_build_object('from', old.bytes, 'to', saved.bytes)));
        PERFORM souqak.pictures_changed(saved.purpose, saved.parent_id);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(saved));
END
$$;

CREATE FUNCTION souqak.delete_file(target_id text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    gone souqak.files%ROWTYPE;
    answer jsonb := souqak.file_change_refusal(target_id, expected);
BEGIN
    IF answer IS NOT NULL THEN RETURN answer; END IF;
    DELETE FROM souqak.files f WHERE f.id = target_id RETURNING * INTO gone;
    INSERT INTO souqak.file_leftovers VALUES (gone.storage_key, false, clock_timestamp());
    IF gone.parent_id IS NOT NULL THEN
        PERFORM souqak.add_file_line(gone, 'delete', jsonb_build_object('name', gone.name, 'bytes', gone.bytes));
        PERFORM souqak.pictures_changed(gone.purpose, gone.parent_id);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- The whole order at once: every file of the record, and the person's own drafts to add.
-- Somebody else's upload, replacement, deletion or reordering in between makes it stale.
CREATE FUNCTION souqak.arrange_files(store_id text, purpose_name text, parent text, ids text[], expected bigint[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    old souqak.files%ROWTYPE;
    saved souqak.files%ROWTYPE;
    current_ids text[];
    refusal text;
    place integer;
BEGIN
    PERFORM souqak.lock_membership();
    IF parent IS NULL OR NOT souqak.file_allowed(store_id, purpose_name, parent, 'change') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(store_id, purpose_name, parent);
    current_ids := ARRAY(SELECT f.id FROM souqak.files_at(store_id, purpose_name, parent) f ORDER BY f.position, f.id);
    -- Nothing to do, for example after a double click.
    IF current_ids <> ids THEN
        IF EXISTS (
            SELECT FROM souqak.files f LEFT JOIN unnest(ids, expected) AS wanted(id, revision) ON wanted.id = f.id
            WHERE f.id = ANY(current_ids) AND f.revision IS DISTINCT FROM wanted.revision
        ) THEN
            RETURN jsonb_build_object('outcome', 'stale');
        END IF;
        refusal := souqak.attach_files(store_id, purpose_name, parent, ARRAY(
            SELECT wanted.id FROM unnest(ids) WITH ORDINALITY AS wanted(id, place)
            WHERE wanted.id <> ALL(current_ids) ORDER BY wanted.place));
        IF refusal IS NOT NULL THEN
            RETURN jsonb_build_object('outcome', refusal);
        END IF;
        FOR old IN SELECT * FROM souqak.files_at(store_id, purpose_name, parent) LOOP
            place := array_position(ids, old.id);
            CONTINUE WHEN place = old.position;
            UPDATE souqak.files f SET position = place, revision = f.revision + 1
            WHERE f.id = old.id RETURNING * INTO saved;
            PERFORM souqak.add_file_line(saved, 'move', jsonb_build_object('position',
                jsonb_build_object('from', old.position, 'to', place)));
        END LOOP;
        PERFORM souqak.pictures_changed(purpose_name, parent);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'files', souqak.files_of(store_id, purpose_name, parent));
END
$$;

-- Without a parent: the person's own drafts, so that a reloaded form finds them again.
CREATE FUNCTION souqak.read_files(store_id text, purpose_name text, parent text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    member boolean := souqak.acts_for(store_id);
    lines jsonb;
BEGIN
    IF NOT souqak.file_allowed(store_id, purpose_name, parent, CASE WHEN parent IS NULL THEN 'add' ELSE 'read' END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    ELSIF parent IS NULL THEN
        RETURN jsonb_build_object('outcome', 'ok', 'history', jsonb_build_array(), 'files', (
            SELECT coalesce(jsonb_agg(souqak.file_view(f) ORDER BY f.uploaded_at, f.id), '[]') FROM souqak.files f
            WHERE f.uploaded_by = souqak.request_user() AND f.merchant_id IS NOT DISTINCT FROM store_id
              AND f.purpose = purpose_name AND f.parent_id IS NULL));
    END IF;
    -- The history names people. All of it is for the owning store. Anyone else who may read the
    -- files, such as the other side of a request, sees only their own lines.
    SELECT coalesce(jsonb_agg(jsonb_build_object('fileId', h.file_id, 'action', h.action,
        -- Souqak's staff hand over and its scanner scans. The store sees that, not who.
        'actor', CASE WHEN h.action NOT IN ('hand_over', 'scan') THEN h.actor END,
        'revision', h.revision::text, 'at', to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changes', h.changes) ORDER BY h.id DESC), '[]') INTO lines
    FROM (SELECT * FROM souqak.file_history x
          WHERE x.merchant_id IS NOT DISTINCT FROM store_id AND x.purpose = purpose_name AND x.parent_id = parent
            AND (member OR x.actor = souqak.request_user())
          ORDER BY x.id DESC LIMIT 100) h;
    RETURN jsonb_build_object('outcome', 'ok', 'history', lines,
        'files', souqak.files_of(store_id, purpose_name, parent));
END
$$;

-- "missing" for everything the person may not read: the answer never tells that a file exists. A
-- reader learns that a file is still "waiting" or "refused", and nobody gets the content of it.
CREATE FUNCTION souqak.open_file(target_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.files%ROWTYPE;
    open_to_all boolean;
    answer jsonb;
BEGIN
    SELECT * INTO saved FROM souqak.files f WHERE f.id = target_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    open_to_all := saved.scan = 'clean' AND souqak.file_allowed(saved, 'public');
    IF NOT open_to_all AND NOT souqak.file_allowed(saved, 'read') THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    answer := jsonb_build_object('outcome', saved.scan, 'public', open_to_all, 'file', souqak.file_view(saved),
        -- For the server only: whose file it is.
        'store', saved.merchant_id,
        'permissions', (SELECT CASE WHEN saved.parent_id IS NULL THEN p.write_permissions ELSE p.read_permissions END
                        FROM souqak.file_purposes p WHERE p.name = saved.purpose));
    IF saved.scan <> 'clean' THEN RETURN answer; END IF;
    RETURN answer || jsonb_build_object('outcome', 'ok', 'storageKey', saved.storage_key, 'sha256', saved.sha256);
END
$$;

-- The pictures of a published product, the main one first. For the shop and its guests.
CREATE FUNCTION souqak.product_pictures(product_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'width', f.width, 'height', f.height)
        ORDER BY f.position, f.id), '[]')
    FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
    CROSS JOIN LATERAL souqak.files_at(p.merchant_id, 'product-picture', p.id) f
    WHERE p.slug = product_slug AND p.published AND f.scan = 'clean'
$$;

-- What the storage must delete now. Asked again later for anything it does not confirm.
CREATE FUNCTION souqak.next_file_cleaning(most integer) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    keys uuid[];
BEGIN
    -- Drafts that nobody attached to a record within a week.
    WITH old AS (
        DELETE FROM souqak.files f WHERE f.id IN (
            SELECT d.id FROM souqak.files d
            WHERE d.parent_id IS NULL AND d.uploaded_at < clock_timestamp() - interval '7 days'
            ORDER BY d.uploaded_at LIMIT most FOR UPDATE SKIP LOCKED) RETURNING f.storage_key)
    INSERT INTO souqak.file_leftovers SELECT o.storage_key, false, clock_timestamp() FROM old o;
    WITH due AS (
        UPDATE souqak.file_leftovers l SET uploading = false, due = clock_timestamp() + interval '10 minutes'
        WHERE l.storage_key IN (SELECT x.storage_key FROM souqak.file_leftovers x
            WHERE x.due <= clock_timestamp() ORDER BY x.due LIMIT most FOR UPDATE SKIP LOCKED)
        RETURNING l.storage_key)
    SELECT coalesce(array_agg(d.storage_key), '{}') INTO keys FROM due d;
    RETURN keys;
END
$$;

CREATE FUNCTION souqak.file_cleaned(content_key uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM souqak.file_leftovers l WHERE l.storage_key = content_key
$$;

-- ---------------------------------------------------------------- For the virus scanner only
-- No role of the app may call these two, so nobody can mark their own file as clean.

-- What to scan now. Asked again later for anything without a result.
CREATE FUNCTION souqak.next_file_scans(most integer) RETURNS uuid[]
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH next AS (
        UPDATE souqak.files f SET scan_due = clock_timestamp() + interval '10 minutes'
        WHERE f.id IN (SELECT x.id FROM souqak.files x WHERE x.scan = 'waiting' AND x.scan_due <= clock_timestamp()
            ORDER BY x.scan_due LIMIT most FOR UPDATE SKIP LOCKED)
        RETURNING f.storage_key)
    SELECT coalesce(array_agg(n.storage_key), '{}') FROM next n
$$;

-- The result belongs to the content that was scanned, not to the file: a replacement in between
-- waits for its own scan. A later scan may still refuse what was clean. A refusal is final.
-- False: there is no such content any more, or nothing changed.
CREATE FUNCTION souqak.set_scan_result(content_key uuid, result text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.files%ROWTYPE;
BEGIN
    IF result IS NULL OR result NOT IN ('clean', 'refused') THEN
        RAISE EXCEPTION 'A scan ends clean or refused' USING ERRCODE = '22023';
    END IF;
    -- While this waits for a replacement, the content moves from the draft to the file that takes it
    -- over. Only a second look finds it there, and a refusal must not get lost.
    FOR look IN 1..2 LOOP
        UPDATE souqak.files f SET scan = result
        WHERE f.storage_key = content_key AND f.scan <> result AND f.scan <> 'refused' RETURNING * INTO saved;
        EXIT WHEN saved.id IS NOT NULL;
    END LOOP;
    IF saved.id IS NULL THEN RETURN false; END IF;
    IF saved.parent_id IS NOT NULL THEN
        PERFORM souqak.add_file_line(saved, 'scan', jsonb_build_object('name', saved.name, 'result', result));
    END IF;
    RETURN true;
END
$$;

REVOKE ALL ON FUNCTION souqak.next_file_scans(integer), souqak.set_scan_result(uuid,text),
    souqak.product_files(text,text,text), souqak.pictures_changed(text,text), souqak.acts_for(text), souqak.file_allowed(text,text,text,text),
    souqak.file_allowed(souqak.files,text), souqak.files_at(text,text,text), souqak.file_view(souqak.files),
    souqak.file_limits(text), souqak.add_file_line(souqak.files,text,jsonb), souqak.lock_membership(),
    souqak.lock_files(text,text,text),
    souqak.file_misfit(souqak.file_purposes,text,bigint,integer,integer),
    souqak.files_refusal(text,text,text,integer,bigint,bigint),
    souqak.attach_files(text,text,text,text[]), souqak.files_of(text,text,text),
    souqak.delete_files_of(text,text,text), souqak.hand_over_files(text[],text,text,text),
    souqak.delete_product_files(), souqak.clicked_file(text,text,uuid),
    souqak.begin_upload(uuid,uuid,text,text,text,bigint),
    souqak.finish_upload(uuid,uuid,text,text,text,text,jsonb), souqak.file_change_refusal(text,bigint),
    souqak.replace_file(text,bigint,text), souqak.delete_file(text,bigint),
    souqak.arrange_files(text,text,text,text[],bigint[]),
    souqak.read_files(text,text,text), souqak.open_file(text), souqak.product_pictures(text),
    souqak.next_file_cleaning(integer), souqak.file_cleaned(uuid) FROM PUBLIC;
-- The app login belongs to both roles. A person without a store calls the same functions.
GRANT EXECUTE ON FUNCTION souqak.file_limits(text), souqak.begin_upload(uuid,uuid,text,text,text,bigint),
    souqak.finish_upload(uuid,uuid,text,text,text,text,jsonb), souqak.replace_file(text,bigint,text),
    souqak.delete_file(text,bigint), souqak.arrange_files(text,text,text,text[],bigint[]),
    souqak.read_files(text,text,text), souqak.next_file_cleaning(integer), souqak.file_cleaned(uuid)
    TO sq_member, sq_shopper;
GRANT EXECUTE ON FUNCTION souqak.open_file(text), souqak.product_pictures(text) TO sq_guest, sq_member, sq_shopper;

COMMIT;
