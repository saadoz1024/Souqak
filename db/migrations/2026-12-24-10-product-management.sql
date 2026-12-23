-- Apply after the permissions and synthetic checkout migrations, under the same migration owner.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.catalog.write', 'business'),
    ('vendor.catalog.archive', 'business'),
    ('supplier.catalog.read', 'business'),
    ('supplier.catalog.write', 'business'),
    ('supplier.catalog.publish', 'business'),
    ('supplier.catalog.archive', 'business');

-- What a store is. A store from before this file sells to the public. Whoever forgets to say what a
-- new store is leaves it unusable, not public: a supplier's rights do not open a vendor's products.
ALTER TABLE souqak.stores ADD COLUMN kind text NOT NULL DEFAULT 'vendor'
        CHECK (kind IN ('vendor', 'supplier', 'factory', 'investor')),
    -- The name for people, which the first product takes over. The next ones take the name that the
    -- store's products carry. Null for a store from before this file.
    ADD COLUMN label text CHECK (btrim(label) <> '');

-- The one place that says which stores the public may buy from. A supplier sells to traders only.
-- Every reader for shoppers and guests joins this instead of souqak.stores. FOR SHARE works through
-- it: it locks the store and looks at the condition again after waiting.
CREATE VIEW souqak.open_shops AS
    SELECT s.id FROM souqak.stores s WHERE s.active AND s.kind = 'vendor';
REVOKE ALL ON souqak.open_shops FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Otherwise what a supplier showed to traders would be in the shop the next moment. Every
-- publication locks the store first, so it cannot pass this check in the middle.
CREATE FUNCTION souqak.keep_store_kind() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM souqak.products p WHERE p.merchant_id = OLD.id AND p.published) THEN
        RAISE EXCEPTION 'A store with a published product keeps its kind' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.keep_store_kind() FROM PUBLIC;
CREATE TRIGGER keep_store_kind BEFORE UPDATE ON souqak.stores
    FOR EACH ROW WHEN (NEW.kind IS DISTINCT FROM OLD.kind) EXECUTE FUNCTION souqak.keep_store_kind();

CREATE OR REPLACE VIEW souqak.public_catalog WITH (security_barrier = true) AS
SELECT p.slug, p.name_ar, p.name_en, p.description_ar, p.description_en, p.category, p.brand,
       p.price_halalas, p.original_halalas, p.rating, p.store_label,
       '/design/' || p.slug || '.webp' AS image
FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
WHERE p.published;

-- The older checkout reads the products itself. Only the condition changes, the rest of each body
-- stays as reviewed. A body that does not match the expected text stops the migration.
DO $$
DECLARE
    gate regprocedure;
    body text;
BEGIN
    FOREACH gate IN ARRAY ARRAY[
        'souqak.reserve_basket_stock(text,text,text,text,bigint,integer,uuid)',
        'souqak.submit_basket_checkout(text,text,bigint,uuid)'
    ]::regprocedure[] LOOP
        body := replace(replace(pg_get_functiondef(gate),
            'JOIN souqak.stores s ON', 'JOIN souqak.open_shops s ON'),
            'p.published AND s.active FOR SHARE', 'p.published FOR SHARE');
        IF position('souqak.open_shops s ON' IN body) = 0 OR body ~ 'souqak\.stores|s\.active' THEN
            RAISE EXCEPTION 'Unexpected store check in %', gate;
        END IF;
        EXECUTE body;
    END LOOP;
END
$$;

-- What a member may do with the products: read, write, publish or archive. The right carries the kind
-- of the store, so a vendor's right opens no supplier's store, and the other way round.
CREATE FUNCTION souqak.catalog_allowed(store_id text, step text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (
        SELECT FROM souqak.stores s
        WHERE s.id = store_id AND s.kind IN ('vendor', 'supplier') AND (s.active OR step <> 'publish')
          AND souqak.allowed(s.id, s.kind || '.catalog.' || step));
END
$$;
REVOKE ALL ON FUNCTION souqak.catalog_allowed(text, text) FROM PUBLIC;
-- The row rules ask it as these two roles.
GRANT EXECUTE ON FUNCTION souqak.catalog_allowed(text, text) TO sq_member, sq_publish;
ALTER POLICY product_read ON souqak.products USING (souqak.catalog_allowed(merchant_id, 'read'));
ALTER POLICY publication_target ON souqak.products USING (souqak.catalog_allowed(merchant_id, 'publish'));

ALTER TABLE souqak.products
    ADD COLUMN currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    ADD COLUMN archived_at timestamptz,
    -- For people: "#100001" on the screen. It never changes, so it also orders the vendor's list.
    ADD COLUMN number bigint GENERATED ALWAYS AS IDENTITY (START WITH 100001) UNIQUE,
    ADD CONSTRAINT products_archived_is_hidden CHECK (archived_at IS NULL OR NOT published);

-- Souqak's approval before a product is published. The switch is off until a staff member turns it
-- on: 2026-12-24-listing-review.sql, which also holds the decision. The newest line is the switch.
CREATE TABLE souqak.listing_review_switch (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    is_on boolean NOT NULL,
    actor text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE souqak.listing_review_switch ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.listing_review_switch FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
CREATE FUNCTION souqak.listing_review_on() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN coalesce((SELECT w.is_on FROM souqak.listing_review_switch w ORDER BY w.id DESC LIMIT 1), false);
END
$$;
REVOKE ALL ON FUNCTION souqak.listing_review_on() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.listing_review_on() TO sq_publish;

ALTER TABLE souqak.products
    ADD COLUMN waiting boolean NOT NULL DEFAULT false,
    -- When it was last sent to Souqak. It stays after the decision, to find the next page of the queue.
    ADD COLUMN sent_at timestamptz,
    -- The staff member of the last decision, and why it was refused. Sending it again clears both.
    ADD COLUMN decided_by text,
    ADD COLUMN refusal text CHECK (btrim(refusal) <> '' AND length(refusal) <= 1000),
    ADD CONSTRAINT products_waiting CHECK (NOT waiting OR (NOT published AND archived_at IS NULL
        AND sent_at IS NOT NULL AND decided_by IS NULL AND refusal IS NULL));
CREATE INDEX products_waiting_queue ON souqak.products (sent_at, id) WHERE waiting;

-- Whatever changes a product: while the switch is on, nothing gets into the shop without a decision,
-- neither a product nor new words for it.
CREATE FUNCTION souqak.keep_listing_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT NEW.published THEN RETURN NEW; END IF;
    IF souqak.listing_review_on() AND (TG_OP = 'INSERT'
        OR NOT OLD.published AND (NOT OLD.waiting OR NEW.decided_by IS NULL)
        OR OLD.published AND (NEW.name_ar, NEW.name_en, NEW.description_ar, NEW.description_en)
            IS DISTINCT FROM (OLD.name_ar, OLD.name_en, OLD.description_ar, OLD.description_en)) THEN
        RAISE EXCEPTION 'Souqak approves a product before it is published' USING ERRCODE = '23514';
    END IF;
    -- Published without a decision, because the switch is off again.
    NEW.waiting := false;
    NEW.refusal := NULL;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.keep_listing_review() FROM PUBLIC;
CREATE TRIGGER keep_listing_review BEFORE INSERT OR UPDATE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_listing_review();

-- For whoever changes the pictures or other content of a published product: it waits again when the
-- switch is on. False when nothing had to happen.
CREATE FUNCTION souqak.review_again(target_id text) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE souqak.products p SET published = false, waiting = true, sent_at = clock_timestamp(),
        decided_by = NULL, refusal = NULL
    WHERE p.id = target_id AND p.published AND souqak.listing_review_on();
    RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION souqak.review_again(text) FROM PUBLIC;

-- The existing publish function must refuse an archived product and one that needs a decision, not raise.
ALTER POLICY publish_draft ON souqak.products
    USING (NOT published AND archived_at IS NULL AND NOT souqak.listing_review_on()
        AND souqak.catalog_allowed(merchant_id, 'publish'))
    WITH CHECK (published AND souqak.catalog_allowed(merchant_id, 'publish'));

-- No foreign key to products: the history outlives a deleted draft.
CREATE TABLE souqak.product_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'publish', 'unpublish', 'archive', 'delete',
        'send', 'approve', 'refuse')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}',
    -- A vendor always learns why.
    CHECK (action <> 'refuse' OR coalesce(btrim(changes #>> '{refusal,to}'), '') <> '')
);
CREATE INDEX product_history_by_product ON souqak.product_history (merchant_id, product_id, id);
ALTER TABLE souqak.product_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.product_history FROM PUBLIC, sq_guest, sq_member, sq_publish;

-- Cost is left out on purpose. The list calls this for every row, so it is plpgsql:
-- PostgreSQL plans an SQL function again on every call.
CREATE FUNCTION souqak.product_view(p souqak.products) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN jsonb_build_object(
        'id', p.id, 'number', p.number, 'slug', p.slug,
        'status', CASE WHEN p.archived_at IS NOT NULL THEN 'archived'
                       WHEN p.published THEN 'published'
                       WHEN p.waiting THEN 'waiting' ELSE 'draft' END,
        'refusal', p.refusal,
        'nameAr', p.name_ar, 'nameEn', p.name_en,
        'descriptionAr', p.description_ar, 'descriptionEn', p.description_en,
        'category', p.category,
        'priceMinor', p.price_halalas, 'originalPriceMinor', p.original_halalas,
        'currency', p.currency, 'revision', p.revision::text);
END
$$;
REVOKE ALL ON FUNCTION souqak.product_view(souqak.products) FROM PUBLIC;

-- A trigger, so that every path that changes a product leaves a line, including publish_product.
-- The changes carry the names of product_view, which the screens know. What the view leaves out, such
-- as the cost, still leaves a line, with nothing in it.
CREATE FUNCTION souqak.record_product_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    -- NEW and OLD cannot be passed to product_view themselves.
    old_row souqak.products%ROWTYPE;
    new_row souqak.products%ROWTYPE;
    product souqak.products%ROWTYPE;
    before jsonb := '{}';
    after jsonb := '{}';
    step text;
    diff jsonb;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        old_row := OLD;
        product := old_row;
        before := jsonb_strip_nulls(souqak.product_view(old_row)) - 'id' - 'revision';
    END IF;
    IF TG_OP <> 'DELETE' THEN
        new_row := NEW;
        product := new_row;
        after := jsonb_strip_nulls(souqak.product_view(new_row)) - 'id' - 'revision';
    END IF;
    IF TG_OP = 'DELETE' THEN
        step := 'delete';
    ELSIF TG_OP = 'INSERT' THEN
        step := 'create';
    ELSE
        IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
        step := CASE
            WHEN OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN 'archive'
            WHEN OLD.waiting AND NEW.decided_by IS NOT NULL
                THEN CASE WHEN NEW.published THEN 'approve' ELSE 'refuse' END
            WHEN NOT OLD.published AND NEW.published THEN 'publish'
            WHEN NOT OLD.published AND NOT OLD.waiting AND NEW.waiting THEN 'send'
            WHEN (OLD.published OR OLD.waiting) AND NOT NEW.published AND NOT NEW.waiting THEN 'unpublish'
            ELSE 'edit' END;
    END IF;
    SELECT coalesce(jsonb_object_agg(key, jsonb_build_object('from', o.value, 'to', n.value)), '{}')
    INTO diff
    FROM jsonb_each(before) o FULL JOIN jsonb_each(after) n USING (key)
    WHERE n.value IS DISTINCT FROM o.value;
    INSERT INTO souqak.product_history (product_id, merchant_id, actor, action, revision, changes)
    VALUES (product.id, product.merchant_id,
        coalesce(souqak.request_user(), session_user::text),
        step, product.revision, diff);
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION souqak.record_product_history() FROM PUBLIC;
CREATE TRIGGER record_product_history AFTER INSERT OR UPDATE OR DELETE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.record_product_history();

-- True when somebody ordered the product. The orders piece replaces only this function.
-- No app role may run it: it answers for every store. The body says $1, because a table column
-- called product_id could be taken for the parameter, and the answer would then always be true.
CREATE FUNCTION souqak.product_is_ordered(product_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.lines @> jsonb_build_array(jsonb_build_object('productId', $1)));
END
$$;
REVOKE ALL ON FUNCTION souqak.product_is_ordered(text) FROM PUBLIC;

-- Even the schema owner cannot delete a product that somebody ordered.
CREATE FUNCTION souqak.keep_ordered_products() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF souqak.product_is_ordered(OLD.id) THEN
        RAISE EXCEPTION 'An ordered product cannot be deleted' USING ERRCODE = '23503';
    END IF;
    RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION souqak.keep_ordered_products() FROM PUBLIC;
CREATE TRIGGER keep_ordered_products BEFORE DELETE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_ordered_products();

-- Writes lock the membership, so that a revocation and the write have a definite order.
-- Identity stays in souqak.allowed, which also refuses every store but the one of this request.
-- Other pieces ask it too, each with the full name of its own permission.
CREATE FUNCTION souqak.may_change_catalog(owner_id text, permission text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.identities i
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE i.user_id = souqak.request_user() AND m.merchant_id = owner_id AND s.active
    FOR SHARE OF m, s;
    RETURN FOUND AND souqak.allowed(owner_id, permission);
END
$$;
REVOKE ALL ON FUNCTION souqak.may_change_catalog(text, text) FROM PUBLIC;

-- The same for a step with the products. The kind of the store is looked at again once it is locked.
CREATE FUNCTION souqak.may_change_products(owner_id text, step text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN souqak.may_change_catalog(owner_id,
            (SELECT s.kind || '.catalog.' || step FROM souqak.stores s WHERE s.id = owner_id))
        AND souqak.catalog_allowed(owner_id, step);
END
$$;
REVOKE ALL ON FUNCTION souqak.may_change_products(text, text) FROM PUBLIC;

-- Hiding a product is the one change that a closed store may still make: it shows nobody anything.
-- souqak.allowed refuses the right to publish in a closed store, so this reads the membership itself.
CREATE FUNCTION souqak.may_hide_products(owner_id text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.active AND m.merchant_id = owner_id
      AND m.merchant_id = current_setting('souqak.merchant_id', true)
      AND s.kind IN ('vendor', 'supplier') AND s.kind || '.catalog.publish' = ANY (m.permissions)
    FOR SHARE OF m, s;
    RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION souqak.may_hide_products(text) FROM PUBLIC;

-- Text as a search compares it: without case, marks, Arabic spelling variants and Arabic digits.
-- The shop search in lib/catalog.ts folds the same way.
CREATE FUNCTION souqak.plain_text(value text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN btrim(regexp_replace(translate(
        regexp_replace(lower(normalize(value, NFKD)),
            '[\u0300-\u036F\u0610-\u061A\u0640\u064B-\u065F\u0670\u200B-\u200F\u061C]', '', 'g'),
        'ٱىة٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', 'ايه01234567890123456789'), '\s+', ' ', 'g'));
END
$$;
REVOKE ALL ON FUNCTION souqak.plain_text(text) FROM PUBLIC;

-- How many of a product the store has, the number the stock screen shows. No row: never entered.
-- Whoever counts per size or colour later replaces only this view, with the same two columns.
CREATE VIEW souqak.product_stock AS
    SELECT s.product_id, s.on_hand FROM inventory.stock s;
REVOKE ALL ON souqak.product_stock FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- One page of the vendor's list, newest product first, with the figures above it. The figures and
-- the categories cover the whole store, whatever was searched for. An archived product appears only
-- when asked for. STABLE, so that every number comes from the same moment.
CREATE FUNCTION souqak.list_products(words text, in_category text, in_status text, in_stock text,
    page_number integer, page_size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := least(page_size, 100);
    sees_stock boolean;
BEGIN
    IF NOT souqak.catalog_allowed(store, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Stock numbers keep the right they have on the stock screen. Without it they stay null.
    sees_stock := EXISTS (
        SELECT FROM inventory.entitlements e
        WHERE e.user_id = souqak.request_user() AND e.merchant_id = store
          AND inventory.authorized(e.user_id, e.merchant_id, e.membership_version, 'inventory.read'));
    IF in_stock IS NOT NULL AND NOT sees_stock THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH mine AS (
            SELECT p.id, p.number, p.category, p.name_ar, p.name_en, p.published, p.waiting,
                p.archived_at IS NOT NULL AS archived,
                CASE WHEN sees_stock THEN s.on_hand END AS stock
            FROM souqak.products p LEFT JOIN souqak.product_stock s ON s.product_id = p.id
            WHERE p.merchant_id = store
        ), found AS (
            SELECT m.id, m.number, m.stock FROM mine m
            WHERE CASE in_status
                    WHEN 'published' THEN m.published
                    WHEN 'waiting' THEN m.waiting
                    WHEN 'draft' THEN NOT m.published AND NOT m.waiting AND NOT m.archived
                    WHEN 'archived' THEN m.archived
                    ELSE in_status IS NULL AND NOT m.archived END
              AND CASE in_stock
                    WHEN 'in' THEN m.stock > 0
                    WHEN 'out' THEN m.stock = 0
                    ELSE in_stock IS NULL END
              AND (in_category IS NULL OR m.category = in_category)
              AND (plain = '' OR position(plain IN souqak.plain_text(m.name_ar)) > 0
                              OR position(plain IN souqak.plain_text(m.name_en)) > 0)
        )
        SELECT jsonb_build_object('outcome', 'ok',
            'store', (
                SELECT jsonb_build_object('id', s.id, 'active', s.active,
                    'name', jsonb_build_object('ar', n.name_ar, 'en', n.name_en))
                FROM souqak.stores s, souqak.order_store_name(s.id) n WHERE s.id = store),
            'items', (
                SELECT coalesce(jsonb_agg(souqak.product_view(p) - 'descriptionAr' - 'descriptionEn'
                    || jsonb_build_object('stock', f.stock) ORDER BY f.number DESC), '[]')
                FROM (SELECT * FROM found ORDER BY number DESC
                      LIMIT most OFFSET (page_number - 1)::bigint * most) f
                JOIN souqak.products p ON p.id = f.id),
            'total', (SELECT count(*) FROM found),
            'counts', (
                SELECT jsonb_build_object(
                    'all', count(*) FILTER (WHERE NOT m.archived),
                    'published', count(*) FILTER (WHERE m.published),
                    'waiting', count(*) FILTER (WHERE m.waiting),
                    'draft', count(*) FILTER (WHERE NOT m.published AND NOT m.waiting AND NOT m.archived),
                    'archived', count(*) FILTER (WHERE m.archived),
                    'outOfStock', CASE WHEN sees_stock
                        THEN count(*) FILTER (WHERE m.stock = 0 AND NOT m.archived) END)
                FROM mine m),
            'categories', (
                SELECT coalesce(jsonb_agg(DISTINCT m.category ORDER BY m.category), '[]')
                FROM mine m WHERE NOT m.archived)));
END
$$;
REVOKE ALL ON FUNCTION souqak.list_products(text,text,text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.list_products(text,text,text,text,integer,integer) TO sq_member;

-- The page makes the key once, so a double click finds the product of the first click.
CREATE FUNCTION souqak.create_product(request_key uuid, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := current_setting('souqak.merchant_id', true);
    new_id text := 'p-' || request_key;
    saved souqak.products%ROWTYPE;
BEGIN
    IF NOT souqak.may_change_products(owner_id, 'write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Category, brand, rating, cost and pictures belong to later pieces. The catalogue
    -- needs text in the first two, so a new product carries neutral placeholders.
    INSERT INTO souqak.products (id, merchant_id, slug, published, name_ar, name_en,
        description_ar, description_en, category, brand, price_halalas, original_halalas,
        currency, rating, store_label, cost_halalas)
    VALUES (new_id, owner_id, new_id, false, fields->>'nameAr', fields->>'nameEn',
        fields->>'descriptionAr', fields->>'descriptionEn', 'uncategorized', 'unbranded',
        (fields->>'priceMinor')::bigint, (fields->>'originalPriceMinor')::bigint,
        fields->>'currency', 0,
        coalesce((SELECT p.store_label FROM souqak.products p
                  WHERE p.merchant_id = owner_id ORDER BY p.number LIMIT 1),
                 (SELECT s.label FROM souqak.stores s WHERE s.id = owner_id), owner_id), 0)
    RETURNING * INTO saved;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved));
EXCEPTION WHEN unique_violation THEN
    SELECT * INTO saved FROM souqak.products p WHERE p.id = new_id AND p.merchant_id = owner_id;
    IF FOUND AND souqak.product_view(saved) @> fields THEN
        RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved));
    END IF;
    -- Another store's product, one that says something else by now, or a deleted draft.
    RETURN jsonb_build_object('outcome', 'used');
END
$$;

CREATE FUNCTION souqak.change_product(
    target_id text, expected bigint, step text, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := current_setting('souqak.merchant_id', true);
    saved souqak.products%ROWTYPE;
    required text;
    again boolean;
BEGIN
    required := CASE step
        WHEN 'edit' THEN 'write'
        WHEN 'publish' THEN 'publish'
        WHEN 'unpublish' THEN 'publish'
        WHEN 'archive' THEN 'archive'
        WHEN 'delete' THEN 'archive' END;
    IF required IS NULL OR NOT (CASE step WHEN 'unpublish' THEN souqak.may_hide_products(owner_id)
            ELSE souqak.may_change_products(owner_id, required) END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    -- The row lock makes a second editor wait, then see the new version.
    SELECT * INTO saved FROM souqak.products p
    WHERE p.id = target_id AND p.merchant_id = owner_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF saved.archived_at IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'archived');
    END IF;

    IF step = 'delete' THEN
        IF saved.published THEN
            RETURN jsonb_build_object('outcome', 'published');
        END IF;
        -- A stock hold does not count: holds never expire, so one abandoned basket would block this for ever.
        IF souqak.product_is_ordered(target_id) THEN
            RETURN jsonb_build_object('outcome', 'bought');
        END IF;
        DELETE FROM souqak.products p WHERE p.id = target_id;
        RETURN jsonb_build_object('outcome', 'ok');
    ELSIF step = 'publish' THEN
        IF saved.published THEN
            RETURN jsonb_build_object('outcome', 'published');
        END IF;
        IF souqak.listing_review_on() THEN
            IF saved.waiting THEN
                RETURN jsonb_build_object('outcome', 'waiting');
            END IF;
            UPDATE souqak.products p SET waiting = true, sent_at = clock_timestamp(), decided_by = NULL, refusal = NULL
            WHERE p.id = target_id RETURNING * INTO saved;
        ELSE
            IF NOT souqak.publish_product(target_id) THEN
                RETURN jsonb_build_object('outcome', 'denied');
            END IF;
            SELECT * INTO saved FROM souqak.products p WHERE p.id = target_id;
        END IF;
    ELSIF step = 'unpublish' THEN
        -- Also takes back a product that waits for its approval.
        IF NOT saved.published AND NOT saved.waiting THEN
            RETURN jsonb_build_object('outcome', 'draft');
        END IF;
        UPDATE souqak.products p SET published = false, waiting = false WHERE p.id = target_id RETURNING * INTO saved;
    ELSIF step = 'archive' THEN
        UPDATE souqak.products p SET published = false, waiting = false, archived_at = clock_timestamp()
        WHERE p.id = target_id RETURNING * INTO saved;
    ELSE
        -- Changing what shoppers already see is publishing too, or will see once Souqak approves it.
        IF (saved.published OR saved.waiting) AND NOT souqak.may_change_products(owner_id, 'publish') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        -- New words need a new approval, a new price does not. A waiting product keeps its place.
        again := saved.published AND souqak.listing_review_on() AND
            (saved.name_ar, saved.name_en, saved.description_ar, saved.description_en) IS DISTINCT FROM
            (fields->>'nameAr', fields->>'nameEn', fields->>'descriptionAr', fields->>'descriptionEn');
        UPDATE souqak.products p SET
            published = p.published AND NOT again, waiting = p.waiting OR again,
            sent_at = CASE WHEN again THEN clock_timestamp() ELSE p.sent_at END,
            decided_by = CASE WHEN NOT again THEN p.decided_by END,
            name_ar = fields->>'nameAr', name_en = fields->>'nameEn',
            description_ar = fields->>'descriptionAr', description_en = fields->>'descriptionEn',
            price_halalas = (fields->>'priceMinor')::bigint,
            original_halalas = (fields->>'originalPriceMinor')::bigint,
            currency = fields->>'currency'
        WHERE p.id = target_id RETURNING * INTO saved;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved));
END
$$;

-- The newest 100 lines of the history, and how many there are.
CREATE FUNCTION souqak.read_product(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := current_setting('souqak.merchant_id', true);
    saved souqak.products%ROWTYPE;
    lines jsonb;
    all_lines bigint;
BEGIN
    IF NOT souqak.catalog_allowed(owner_id, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        -- The vendor learns that Souqak decided, not who.
        'actor', CASE WHEN h.action NOT IN ('approve', 'refuse') THEN h.actor END, 'action', h.action, 'revision', h.revision::text,
        'at', to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changes', h.changes) ORDER BY h.id DESC), '[]')
    INTO lines
    FROM (SELECT * FROM souqak.product_history x
          WHERE x.merchant_id = owner_id AND x.product_id = target_id
          ORDER BY x.id DESC LIMIT 100) h;
    SELECT count(*) INTO all_lines FROM souqak.product_history x
    WHERE x.merchant_id = owner_id AND x.product_id = target_id;
    SELECT * INTO saved FROM souqak.products p WHERE p.id = target_id AND p.merchant_id = owner_id;
    IF NOT FOUND THEN
        -- A deleted draft keeps its history and has no product.
        IF lines = '[]' THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'product', NULL, 'history', lines, 'historyTotal', all_lines);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved),
        'history', lines, 'historyTotal', all_lines);
END
$$;

REVOKE ALL ON FUNCTION souqak.create_product(uuid,jsonb),
    souqak.change_product(text,bigint,text,jsonb), souqak.read_product(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.create_product(uuid,jsonb),
    souqak.change_product(text,bigint,text,jsonb), souqak.read_product(text) TO sq_member;

-- A member may call publish_product directly, past change_product. So it locks the store itself, before
-- its update looks at the kind and the rights. Only the store of this request: nobody blocks another one.
CREATE FUNCTION souqak.hold_store_of(target_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.stores s JOIN souqak.products p ON p.merchant_id = s.id
    WHERE p.id = target_id AND s.id = current_setting('souqak.merchant_id', true) FOR SHARE OF s;
END
$$;
REVOKE ALL ON FUNCTION souqak.hold_store_of(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.hold_store_of(text) TO sq_publish;

-- change_product runs as the migration owner and publishes through the existing function,
-- which only its owner sq_publish can change and grant.
GRANT CREATE ON SCHEMA souqak TO sq_publish;
DO $$
DECLARE
    migrator name := current_user;
BEGIN
    SET LOCAL ROLE sq_publish;
    CREATE OR REPLACE FUNCTION souqak.publish_product(target_id text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $body$
    BEGIN
        PERFORM souqak.hold_store_of(target_id);
        UPDATE souqak.products SET published = true WHERE id = target_id;
        RETURN FOUND;
    END
    $body$;
    EXECUTE format('GRANT EXECUTE ON FUNCTION souqak.publish_product(text) TO %I', migrator);
    EXECUTE format('SET LOCAL ROLE %I', migrator);
END
$$;
REVOKE CREATE ON SCHEMA souqak FROM sq_publish;

COMMIT;
