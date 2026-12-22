-- Files: product pictures, application documents and attachments.
-- Apply after the app connection, accounts, permissions and products, under the same owner.
--
-- The content is kept outside the database, in the store behind lib/server/file-store.ts.
-- A row in souqak.files exists only when its whole content is stored. Content that belongs to
-- no file (an upload under way, a replaced or deleted file) has a line in
-- souqak.file_leftovers, so nothing in the store is ever forgotten.
--
-- HOW ANOTHER PIECE JOINS, in its own later migration:
-- 1. One function says who may do what with the files of its record:
--      CREATE FUNCTION souqak.<piece>_files(owner_id text, parent text, step text) RETURNS boolean
--    step is 'read', 'add' or 'change' (replace, reorder, delete). The person is
--    souqak.request_user() and the active business current_setting('souqak.merchant_id', true).
--    parent is null for a file that is not attached yet: may this person prepare one at all?
--    It alone decides. Answer false for 'change' once the record has been sent.
-- 2. UPDATE souqak.file_purposes SET gate = 'souqak.<piece>_files',
--      read_permissions = '{...}', write_permissions = '{...}' WHERE name = '<purpose>';
--    The server checks the same names against the session.
-- 3. In the function that saves the record, in the same transaction:
--      refusal := souqak.attach_files(owner_id, '<purpose>', record_id, file_ids);
--    Null: done. Otherwise nothing moved: 'missing', 'too_many' or 'full'. Do not save the record.
--    souqak.files_of(...) lists them, souqak.delete_files_of(...) removes them with the record.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.document.read', 'business'), ('vendor.document.write', 'business'),
    ('supplier.attachment.read', 'business'), ('supplier.attachment.write', 'business');

-- One line per kind of upload box. The limits are the ones written on the screens.
CREATE TABLE souqak.file_purposes (
    name text PRIMARY KEY CHECK (name COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    media_types text[] NOT NULL CHECK (cardinality(media_types) > 0
        AND media_types <@ ARRAY['image/jpeg','image/png','image/gif','application/pdf']),
    max_bytes integer NOT NULL CHECK (max_bytes BETWEEN 1 AND 33554432),
    -- For all files of one record together. Null means no limit.
    max_files integer CHECK (max_files > 0),
    max_total_bytes bigint CHECK (max_total_bytes > 0),
    -- Smallest width and height of a picture, in pixels.
    min_side integer CHECK (min_side > 0),
    -- Any one of these names is enough. Without a gate they must be held in the owning business.
    read_permissions text[] NOT NULL DEFAULT '{}',
    write_permissions text[] NOT NULL DEFAULT '{}',
    gate text CHECK (gate COLLATE "C" ~ '^[a-z_]+\.[a-z0-9_]+$'),
    -- The gate is then also asked the step 'public': may everyone see it now?
    public boolean NOT NULL DEFAULT false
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
    merchant_id text NOT NULL REFERENCES souqak.stores,
    purpose text NOT NULL REFERENCES souqak.file_purposes,
    -- The product, application, request or message. Null: a draft only its uploader can see.
    parent_id text CHECK (length(parent_id) <= 128 AND parent_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    position integer CHECK (position > 0),
    name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 260),
    media_type text NOT NULL,
    bytes integer NOT NULL CHECK (bytes > 0),
    width integer CHECK (width > 0),
    height integer CHECK (height > 0),
    sha256 text NOT NULL CHECK (sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
    -- Never leaves the server.
    storage_key uuid NOT NULL UNIQUE,
    revision bigint NOT NULL DEFAULT 1,
    uploaded_by text NOT NULL,
    uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Chosen by the browser for one upload, so that a double click saves one file.
    upload_key uuid NOT NULL,
    UNIQUE (uploaded_by, upload_key),
    CHECK ((parent_id IS NULL) = (position IS NULL))
);
CREATE INDEX files_by_record ON souqak.files (merchant_id, purpose, parent_id, position);
CREATE INDEX file_drafts_by_age ON souqak.files (uploaded_at) WHERE parent_id IS NULL;

-- Everything in the store that is not the content of a file.
CREATE TABLE souqak.file_leftovers (
    storage_key uuid PRIMARY KEY,
    -- True while the upload may still finish. False: only waits to be deleted from the store.
    uploading boolean NOT NULL,
    due timestamptz NOT NULL
);
CREATE INDEX file_leftovers_by_due ON souqak.file_leftovers (due);

-- No foreign key to files: the history outlives a deleted file.
CREATE TABLE souqak.file_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    file_id text NOT NULL,
    merchant_id text NOT NULL,
    purpose text NOT NULL,
    parent_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('add', 'replace', 'move', 'delete')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL
);
CREATE INDEX file_history_by_record ON souqak.file_history (merchant_id, purpose, parent_id, id);

ALTER TABLE souqak.file_purposes ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.file_leftovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.file_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.file_purposes, souqak.files, souqak.file_leftovers, souqak.file_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- ---------------------------------------------------------------- Who may

-- Pictures of a product: hidden with a draft, public with a published product of an active store.
CREATE FUNCTION souqak.product_files(owner_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    product souqak.products%ROWTYPE;
BEGIN
    IF step = 'public' THEN
        RETURN EXISTS (SELECT FROM souqak.products p JOIN souqak.stores s ON s.id = p.merchant_id
            WHERE p.id = parent AND p.merchant_id = owner_id AND p.published AND s.active);
    ELSIF step = 'read' THEN
        RETURN souqak.allowed(owner_id, 'vendor.catalog.read');
    ELSIF NOT souqak.allowed(owner_id, 'vendor.catalog.write') THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN true;
    END IF;
    -- The lock keeps the product from being published or archived in the middle.
    SELECT * INTO product FROM souqak.products p
    WHERE p.id = parent AND p.merchant_id = owner_id FOR SHARE;
    -- Changing what shoppers already see is publishing too.
    RETURN FOUND AND product.archived_at IS NULL
        AND (NOT product.published OR souqak.allowed(owner_id, 'vendor.catalog.publish'));
END
$$;

CREATE FUNCTION souqak.file_allowed(owner_id text, purpose_name text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    answer boolean;
BEGIN
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    IF step = 'public' THEN
        IF rule.public IS NOT TRUE OR rule.gate IS NULL THEN RETURN false; END IF;
    ELSIF souqak.request_user() IS NULL THEN
        RETURN false;
    END IF;
    IF rule.gate IS NOT NULL THEN
        -- Only a migration can write this name.
        EXECUTE format('SELECT %s($1,$2,$3)', rule.gate) INTO answer USING owner_id, parent, step;
        RETURN coalesce(answer, false);
    END IF;
    RETURN EXISTS (
        SELECT FROM unnest(CASE step WHEN 'read' THEN rule.read_permissions ELSE rule.write_permissions END) AS n
        WHERE souqak.allowed(owner_id, n));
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

CREATE FUNCTION souqak.file_view(f souqak.files) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', f.id, 'purpose', f.purpose, 'parentId', f.parent_id,
        'name', f.name, 'mediaType', f.media_type, 'bytes', f.bytes, 'width', f.width, 'height', f.height,
        'uploadedAt', to_char(f.uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'revision', f.revision::text)
$$;

CREATE FUNCTION souqak.file_limits(purpose_name text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('mediaTypes', p.media_types, 'maxBytes', p.max_bytes, 'maxFiles', p.max_files,
        'maxTotalBytes', p.max_total_bytes, 'minSide', p.min_side,
        'readPermissions', p.read_permissions, 'writePermissions', p.write_permissions)
    FROM souqak.file_purposes p WHERE p.name = purpose_name
$$;

CREATE FUNCTION souqak.add_file_line(f souqak.files, step text, details jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO souqak.file_history (file_id, merchant_id, purpose, parent_id, actor, action, revision, changes)
    VALUES (f.id, f.merchant_id, f.purpose, f.parent_id,
        coalesce(souqak.request_user(), session_user::text), step, f.revision, details)
$$;

-- Every change takes its locks in this order: membership, the record, its files, the rows. The
-- first lock gives a withdrawn permission and the change a definite order.
CREATE FUNCTION souqak.lock_membership() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.memberships m WHERE m.user_id = souqak.request_user()
        AND m.merchant_id = current_setting('souqak.merchant_id', true) FOR SHARE;
END
$$;

-- One change at a time, so that two uploads cannot pass a limit together.
CREATE FUNCTION souqak.lock_files(owner_id text, purpose_name text, parent text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_advisory_xact_lock(hashtextextended(CASE WHEN parent IS NULL
        THEN concat_ws('/', 'souqak.file-drafts', souqak.request_user())
        ELSE concat_ws('/', 'souqak.files', owner_id, purpose_name, parent) END, 0))
$$;

-- Is there room for more files? Null means yes.
CREATE FUNCTION souqak.files_refusal(owner_id text, purpose_name text, parent text, more integer, size bigint)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    held integer;
    total bigint;
BEGIN
    IF parent IS NULL THEN
        SELECT count(*), coalesce(sum(f.bytes), 0) INTO held, total FROM souqak.files f
        WHERE f.uploaded_by = souqak.request_user() AND f.parent_id IS NULL;
        -- Drafts expire. This only stops one person from filling the store with them.
        RETURN CASE WHEN held + more > 50 OR total + size > 524288000 THEN 'too_many' END;
    END IF;
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    SELECT count(*), coalesce(sum(f.bytes), 0) INTO held, total FROM souqak.files f
    WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent;
    RETURN CASE WHEN held + more > rule.max_files THEN 'too_many'
                WHEN total + size > rule.max_total_bytes THEN 'full' END;
END
$$;

-- ---------------------------------------------------------------- For the other pieces
-- No permission is checked in these three. The function that calls them has done it.

-- Moves the person's own drafts to a record, in the order given, after the files it already has.
-- Null: done. 'missing', 'too_many' or 'full': none of them moved.
CREATE FUNCTION souqak.attach_files(owner_id text, purpose_name text, parent text, ids text[]) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.files%ROWTYPE;
    found_files integer;
    size bigint;
    refusal text;
    last_position integer;
BEGIN
    IF ids IS NULL OR cardinality(ids) = 0 THEN RETURN NULL; END IF;
    IF parent IS NULL THEN RETURN 'missing'; END IF;
    PERFORM souqak.lock_files(owner_id, purpose_name, parent);
    SELECT count(*), sum(d.bytes) INTO found_files, size FROM (
        SELECT f.bytes FROM souqak.files f
        WHERE f.id = ANY(ids) AND f.parent_id IS NULL AND f.uploaded_by = souqak.request_user()
          AND f.merchant_id = owner_id AND f.purpose = purpose_name
        ORDER BY f.id FOR UPDATE) d;
    -- An ID that is given twice is refused here too.
    refusal := CASE WHEN found_files <> cardinality(ids) THEN 'missing'
        ELSE souqak.files_refusal(owner_id, purpose_name, parent, found_files, size) END;
    IF refusal IS NOT NULL THEN RETURN refusal; END IF;
    SELECT coalesce(max(f.position), 0) INTO last_position FROM souqak.files f
    WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent;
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

CREATE FUNCTION souqak.files_of(owner_id text, purpose_name text, parent text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(souqak.file_view(f) ORDER BY f.position, f.id), '[]') FROM souqak.files f
    WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent
$$;

-- For a record that is deleted. The next cleaning removes the content.
CREATE FUNCTION souqak.delete_files_of(owner_id text, purpose_name text, parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    gone souqak.files%ROWTYPE;
BEGIN
    FOR gone IN
        DELETE FROM souqak.files f
        WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent RETURNING f.*
    LOOP
        INSERT INTO souqak.file_leftovers VALUES (gone.storage_key, false, clock_timestamp());
        PERFORM souqak.add_file_line(gone, 'delete', jsonb_build_object('name', gone.name, 'bytes', gone.bytes));
    END LOOP;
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
    (name, media_types, max_bytes, max_files, max_total_bytes, min_side, read_permissions, write_permissions,
     gate, public) VALUES
    ('product-picture', '{image/jpeg,image/png}', 10485760, 8, NULL, 600,
        '{vendor.catalog.read}', '{vendor.catalog.write}', 'souqak.product_files', true),
    ('application-document', '{application/pdf,image/jpeg,image/png}', 33554432, NULL, 5368709120, NULL,
        '{vendor.document.read}', '{vendor.document.write}', NULL, false),
    ('manufacturing-attachment', '{application/pdf,image/jpeg,image/png}', 26214400, 20, NULL, NULL,
        '{supplier.attachment.read}', '{supplier.attachment.write}', NULL, false),
    -- Closed until the piece that owns the record names its permissions and its gate.
    ('message-attachment', '{application/pdf,image/jpeg,image/png,image/gif}', 10485760, 10, NULL, NULL,
        '{}', '{}', NULL, false),
    ('quote-attachment', '{application/pdf,image/jpeg,image/png}', 10485760, 10, NULL, NULL,
        '{}', '{}', NULL, false),
    ('store-picture', '{image/jpeg,image/png,image/gif}', 3250585, 1, NULL, NULL, '{}', '{}', NULL, true),
    ('catalogue-picture', '{image/jpeg,image/png,image/gif}', 3250585, 1, NULL, NULL, '{}', '{}', NULL, true);

-- ---------------------------------------------------------------- For lib/server/files.ts

-- Before the content is read: may it come, and where in the store does it go?
CREATE FUNCTION souqak.begin_upload(
    content_key uuid, click_key uuid, owner_id text, purpose_name text, parent text, size bigint
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    saved souqak.files%ROWTYPE;
    refusal text;
BEGIN
    IF NOT souqak.file_allowed(owner_id, purpose_name, parent, 'add') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.files f
    WHERE f.uploaded_by = souqak.request_user() AND f.upload_key = click_key;
    IF FOUND THEN
        IF saved.merchant_id <> owner_id OR saved.purpose <> purpose_name THEN
            RETURN jsonb_build_object('outcome', 'key_used');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(saved));
    END IF;
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    refusal := CASE WHEN size > rule.max_bytes THEN 'too_large'
        ELSE souqak.files_refusal(owner_id, purpose_name, parent, 1, coalesce(size, 1)) END;
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    -- Longer than the server lets an upload take.
    INSERT INTO souqak.file_leftovers VALUES (content_key, true, clock_timestamp() + interval '10 minutes');
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- After the whole content is stored. Everything is checked again: minutes may have passed.
CREATE FUNCTION souqak.finish_upload(
    content_key uuid, click_key uuid, owner_id text, purpose_name text, parent text, new_id text, content jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rule souqak.file_purposes%ROWTYPE;
    saved souqak.files%ROWTYPE;
    refusal text;
    size bigint := (content->>'bytes')::bigint;
BEGIN
    PERFORM souqak.lock_membership();
    IF NOT souqak.file_allowed(owner_id, purpose_name, parent, 'add') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(owner_id, purpose_name, parent);
    -- A double click: the other upload was first. This content stays a leftover.
    SELECT * INTO saved FROM souqak.files f
    WHERE f.uploaded_by = souqak.request_user() AND f.upload_key = click_key;
    IF FOUND THEN
        RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(saved), 'spare', true);
    END IF;
    SELECT * INTO rule FROM souqak.file_purposes p WHERE p.name = purpose_name;
    refusal := CASE WHEN size > rule.max_bytes THEN 'too_large'
        WHEN content->>'mediaType' <> ALL(rule.media_types) THEN 'wrong_type'
        WHEN least((content->>'width')::integer, (content->>'height')::integer) < rule.min_side THEN 'too_small'
        ELSE souqak.files_refusal(owner_id, purpose_name, parent, 1, size) END;
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    -- Cleaning may have given up on this upload and deleted the content.
    DELETE FROM souqak.file_leftovers l WHERE l.storage_key = content_key AND l.uploading;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'expired');
    END IF;
    INSERT INTO souqak.files (id, merchant_id, purpose, parent_id, position, name, media_type, bytes,
        width, height, sha256, storage_key, uploaded_by, upload_key)
    VALUES (new_id, owner_id, purpose_name, parent,
        CASE WHEN parent IS NOT NULL THEN (SELECT coalesce(max(f.position), 0) + 1 FROM souqak.files f
            WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent) END,
        content->>'name', content->>'mediaType', size, (content->>'width')::integer,
        (content->>'height')::integer, content->>'sha256', content_key, souqak.request_user(), click_key)
    RETURNING * INTO saved;
    IF parent IS NOT NULL THEN
        PERFORM souqak.add_file_line(saved, 'add', jsonb_build_object('name', saved.name, 'bytes', saved.bytes));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(saved));
END
$$;

-- The first half of a replacement or deletion: may this person, and is it still the version they saw?
CREATE FUNCTION souqak.file_change_refusal(target_id text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    old souqak.files%ROWTYPE;
BEGIN
    PERFORM souqak.lock_membership();
    SELECT * INTO old FROM souqak.files f WHERE f.id = target_id;
    IF NOT FOUND OR NOT souqak.file_allowed(old, 'read') THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF NOT souqak.file_allowed(old, 'change') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(old.merchant_id, old.purpose, old.parent_id);
    SELECT * INTO old FROM souqak.files f WHERE f.id = target_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF old.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', old.revision::text);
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
    IF answer->>'outcome' = 'stale' AND EXISTS (SELECT FROM souqak.file_history h
            WHERE h.file_id = target_id AND h.revision = old.revision AND h.changes->>'draft' = draft_id) THEN
        -- A double click: this very replacement is already done.
        RETURN jsonb_build_object('outcome', 'ok', 'file', souqak.file_view(old));
    ELSIF answer IS NOT NULL THEN
        RETURN answer;
    END IF;
    SELECT * INTO draft FROM souqak.files f
    WHERE f.id = draft_id AND f.parent_id IS NULL AND f.uploaded_by = souqak.request_user()
      AND f.merchant_id = old.merchant_id AND f.purpose = old.purpose FOR UPDATE;
    IF NOT FOUND OR old.parent_id IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    refusal := souqak.files_refusal(old.merchant_id, old.purpose, old.parent_id, 0, draft.bytes - old.bytes);
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    DELETE FROM souqak.files f WHERE f.id = draft_id;
    UPDATE souqak.files f SET name = draft.name, media_type = draft.media_type, bytes = draft.bytes,
        width = draft.width, height = draft.height, sha256 = draft.sha256, storage_key = draft.storage_key,
        uploaded_by = draft.uploaded_by, uploaded_at = draft.uploaded_at, upload_key = draft.upload_key,
        revision = f.revision + 1
    WHERE f.id = target_id RETURNING * INTO saved;
    INSERT INTO souqak.file_leftovers VALUES (old.storage_key, false, clock_timestamp());
    PERFORM souqak.add_file_line(saved, 'replace', jsonb_build_object('draft', draft_id,
        'name', jsonb_build_object('from', old.name, 'to', saved.name),
        'bytes', jsonb_build_object('from', old.bytes, 'to', saved.bytes)));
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
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- The whole order at once: every file of the record, and the person's own drafts to add.
-- Somebody else's upload, replacement, deletion or reordering in between makes it stale.
CREATE FUNCTION souqak.arrange_files(owner_id text, purpose_name text, parent text, ids text[], expected bigint[])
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
    IF parent IS NULL OR NOT souqak.file_allowed(owner_id, purpose_name, parent, 'change') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM souqak.lock_files(owner_id, purpose_name, parent);
    current_ids := ARRAY(SELECT f.id FROM souqak.files f WHERE f.merchant_id = owner_id
        AND f.purpose = purpose_name AND f.parent_id = parent ORDER BY f.position, f.id);
    -- Nothing to do, for example after a double click.
    IF current_ids <> ids THEN
        IF EXISTS (
            SELECT FROM souqak.files f LEFT JOIN unnest(ids, expected) AS wanted(id, revision) ON wanted.id = f.id
            WHERE f.id = ANY(current_ids) AND f.revision IS DISTINCT FROM wanted.revision
        ) THEN
            RETURN jsonb_build_object('outcome', 'stale');
        END IF;
        refusal := souqak.attach_files(owner_id, purpose_name, parent, ARRAY(
            SELECT wanted.id FROM unnest(ids) WITH ORDINALITY AS wanted(id, place)
            WHERE wanted.id <> ALL(current_ids) ORDER BY wanted.place));
        IF refusal IS NOT NULL THEN
            RETURN jsonb_build_object('outcome', refusal);
        END IF;
        FOR old IN SELECT * FROM souqak.files f
            WHERE f.merchant_id = owner_id AND f.purpose = purpose_name AND f.parent_id = parent
        LOOP
            place := array_position(ids, old.id);
            CONTINUE WHEN place = old.position;
            UPDATE souqak.files f SET position = place, revision = f.revision + 1
            WHERE f.id = old.id RETURNING * INTO saved;
            PERFORM souqak.add_file_line(saved, 'move', jsonb_build_object('position',
                jsonb_build_object('from', old.position, 'to', place)));
        END LOOP;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'files', souqak.files_of(owner_id, purpose_name, parent));
END
$$;

-- Without a parent: the person's own drafts, so that a reloaded form finds them again.
CREATE FUNCTION souqak.read_files(owner_id text, purpose_name text, parent text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    lines jsonb;
BEGIN
    IF NOT souqak.file_allowed(owner_id, purpose_name, parent, CASE WHEN parent IS NULL THEN 'add' ELSE 'read' END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    ELSIF parent IS NULL THEN
        RETURN jsonb_build_object('outcome', 'ok', 'history', jsonb_build_array(), 'files', (
            SELECT coalesce(jsonb_agg(souqak.file_view(f) ORDER BY f.uploaded_at, f.id), '[]') FROM souqak.files f
            WHERE f.uploaded_by = souqak.request_user() AND f.merchant_id = owner_id
              AND f.purpose = purpose_name AND f.parent_id IS NULL));
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('fileId', h.file_id, 'actor', h.actor, 'action', h.action,
        'revision', h.revision::text, 'at', to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changes', h.changes) ORDER BY h.id DESC), '[]') INTO lines
    FROM (SELECT * FROM souqak.file_history x
          WHERE x.merchant_id = owner_id AND x.purpose = purpose_name AND x.parent_id = parent
          ORDER BY x.id DESC LIMIT 100) h;
    RETURN jsonb_build_object('outcome', 'ok', 'history', lines,
        'files', souqak.files_of(owner_id, purpose_name, parent));
END
$$;

-- "missing" for everything the person may not open: the answer never tells that a file exists.
CREATE FUNCTION souqak.open_file(target_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.files%ROWTYPE;
    open_to_all boolean;
BEGIN
    SELECT * INTO saved FROM souqak.files f WHERE f.id = target_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    open_to_all := souqak.file_allowed(saved, 'public');
    IF NOT open_to_all AND NOT souqak.file_allowed(saved, 'read') THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'public', open_to_all, 'file', souqak.file_view(saved),
        'storageKey', saved.storage_key, 'sha256', saved.sha256,
        'permissions', (SELECT CASE WHEN saved.parent_id IS NULL THEN p.write_permissions ELSE p.read_permissions END
                        FROM souqak.file_purposes p WHERE p.name = saved.purpose));
END
$$;

-- The pictures of a published product, the main one first. For the shop and its guests.
CREATE FUNCTION souqak.product_pictures(product_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'width', f.width, 'height', f.height)
        ORDER BY f.position, f.id), '[]')
    FROM souqak.products p JOIN souqak.stores s ON s.id = p.merchant_id
    JOIN souqak.files f ON f.merchant_id = p.merchant_id AND f.purpose = 'product-picture' AND f.parent_id = p.id
    WHERE p.slug = product_slug AND p.published AND s.active
$$;

-- What the store must delete now. Asked again later for anything it does not confirm.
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

REVOKE ALL ON FUNCTION souqak.product_files(text,text,text), souqak.file_allowed(text,text,text,text),
    souqak.file_allowed(souqak.files,text), souqak.file_view(souqak.files), souqak.file_limits(text),
    souqak.add_file_line(souqak.files,text,jsonb), souqak.files_refusal(text,text,text,integer,bigint),
    souqak.lock_membership(), souqak.lock_files(text,text,text),
    souqak.attach_files(text,text,text,text[]), souqak.files_of(text,text,text),
    souqak.delete_files_of(text,text,text), souqak.delete_product_files(),
    souqak.begin_upload(uuid,uuid,text,text,text,bigint),
    souqak.finish_upload(uuid,uuid,text,text,text,text,jsonb), souqak.file_change_refusal(text,bigint),
    souqak.replace_file(text,bigint,text), souqak.delete_file(text,bigint),
    souqak.arrange_files(text,text,text,text[],bigint[]),
    souqak.read_files(text,text,text), souqak.open_file(text), souqak.product_pictures(text),
    souqak.next_file_cleaning(integer), souqak.file_cleaned(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.file_limits(text), souqak.begin_upload(uuid,uuid,text,text,text,bigint),
    souqak.finish_upload(uuid,uuid,text,text,text,text,jsonb), souqak.replace_file(text,bigint,text),
    souqak.delete_file(text,bigint), souqak.arrange_files(text,text,text,text[],bigint[]),
    souqak.read_files(text,text,text), souqak.next_file_cleaning(integer), souqak.file_cleaned(uuid) TO sq_member;
GRANT EXECUTE ON FUNCTION souqak.open_file(text), souqak.product_pictures(text) TO sq_guest, sq_member;

COMMIT;
