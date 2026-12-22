-- Apply after the app connection and synthetic checkout migrations, under the same migration owner.
BEGIN;

-- The app connection migration provides request_user() and runs first by file name. This is
-- only for a tree without it: the database-login mapping that every gate uses today.
DO $do$
BEGIN
    IF to_regprocedure('souqak.request_user()') IS NULL THEN
        CREATE FUNCTION souqak.request_user() RETURNS text
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
            SELECT user_id FROM souqak.identities WHERE principal = session_user
        $fn$;
        REVOKE ALL ON FUNCTION souqak.request_user() FROM PUBLIC;
    END IF;
END
$do$;

-- New grants only. Nobody's current access changes.
ALTER TABLE souqak.memberships
    DROP CONSTRAINT memberships_permissions_check,
    ADD CONSTRAINT memberships_permissions_check CHECK (
        permissions <@ ARRAY[
            'vendor.catalog.read','vendor.catalog.write','vendor.catalog.publish','vendor.catalog.archive',
            'supplier.order.read','supplier.document.read','investor.metrics.read',
            'factory.request.read','factory.attachment.read'
        ] AND coalesce(array_ndims(permissions), 1) = 1
    );

ALTER TABLE souqak.products
    ADD COLUMN currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    ADD COLUMN archived_at timestamptz,
    ADD CONSTRAINT products_archived_is_hidden CHECK (archived_at IS NULL OR NOT published);

-- The existing publish function must refuse an archived product, not raise.
ALTER POLICY publish_draft ON souqak.products
    USING (NOT published AND archived_at IS NULL AND souqak.allowed(merchant_id, 'vendor.catalog.publish'));

-- No foreign key to products: the history outlives a deleted draft.
CREATE TABLE souqak.product_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'publish', 'unpublish', 'archive', 'delete')),
    revision bigint NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    changes jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX product_history_by_product ON souqak.product_history (merchant_id, product_id, id);
ALTER TABLE souqak.product_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.product_history FROM PUBLIC, sq_guest, sq_member, sq_publish;

-- A trigger, so that every path that changes a product leaves a line, including publish_product.
CREATE FUNCTION souqak.record_product_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    product souqak.products%ROWTYPE;
    step text;
    diff jsonb := '{}';
BEGIN
    IF TG_OP = 'DELETE' THEN
        product := OLD;
        step := 'delete';
    ELSIF TG_OP = 'INSERT' THEN
        product := NEW;
        step := 'create';
    ELSE
        product := NEW;
        IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NULL; END IF;
        step := CASE
            WHEN OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN 'archive'
            WHEN NOT OLD.published AND NEW.published THEN 'publish'
            WHEN OLD.published AND NOT NEW.published THEN 'unpublish'
            ELSE 'edit' END;
        SELECT coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)), '{}')
        INTO diff
        FROM jsonb_each(to_jsonb(NEW) - 'revision' - 'cost_halalas') n
        JOIN jsonb_each(to_jsonb(OLD)) o USING (key)
        WHERE n.value IS DISTINCT FROM o.value;
    END IF;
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

-- Even the schema owner cannot delete a product that somebody ordered.
CREATE FUNCTION souqak.keep_ordered_products() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.lines @> jsonb_build_array(jsonb_build_object('productId', OLD.id))
    ) THEN
        RAISE EXCEPTION 'An ordered product cannot be deleted' USING ERRCODE = '23503';
    END IF;
    RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION souqak.keep_ordered_products() FROM PUBLIC;
CREATE TRIGGER keep_ordered_products BEFORE DELETE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_ordered_products();

-- Writes lock the membership, so that a revocation and the write have a definite order.
-- Identity stays in souqak.allowed: the caller picks a store, never a person.
CREATE FUNCTION souqak.may_change_catalog(owner_id text, permission text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM set_config('souqak.merchant_id', owner_id, true);
    PERFORM 1 FROM souqak.identities i
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE i.user_id = souqak.request_user() AND m.merchant_id = owner_id AND s.active
    FOR SHARE OF m, s;
    RETURN FOUND AND souqak.allowed(owner_id, permission);
END
$$;
REVOKE ALL ON FUNCTION souqak.may_change_catalog(text, text) FROM PUBLIC;

-- Cost is left out on purpose.
CREATE FUNCTION souqak.product_view(p souqak.products) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'id', p.id, 'slug', p.slug,
        'status', CASE WHEN p.archived_at IS NOT NULL THEN 'archived'
                       WHEN p.published THEN 'published' ELSE 'draft' END,
        'nameAr', p.name_ar, 'nameEn', p.name_en,
        'descriptionAr', p.description_ar, 'descriptionEn', p.description_en,
        'priceMinor', p.price_halalas, 'originalPriceMinor', p.original_halalas,
        'currency', p.currency, 'revision', p.revision::text)
$$;
REVOKE ALL ON FUNCTION souqak.product_view(souqak.products) FROM PUBLIC;

CREATE FUNCTION souqak.create_product(owner_id text, new_id text, fields jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.products%ROWTYPE;
BEGIN
    IF NOT souqak.may_change_catalog(owner_id, 'vendor.catalog.write') THEN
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
                  WHERE p.merchant_id = owner_id ORDER BY p.id LIMIT 1), owner_id), 0)
    RETURNING * INTO saved;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved));
END
$$;

CREATE FUNCTION souqak.change_product(
    owner_id text, target_id text, expected bigint, step text, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.products%ROWTYPE;
    required text;
BEGIN
    required := CASE step
        WHEN 'edit' THEN 'vendor.catalog.write'
        WHEN 'publish' THEN 'vendor.catalog.publish'
        WHEN 'unpublish' THEN 'vendor.catalog.publish'
        WHEN 'archive' THEN 'vendor.catalog.archive'
        WHEN 'delete' THEN 'vendor.catalog.archive' END;
    IF required IS NULL OR NOT souqak.may_change_catalog(owner_id, required) THEN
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
        IF EXISTS (
            SELECT FROM inventory.checkout_orders o
            WHERE o.lines @> jsonb_build_array(jsonb_build_object('productId', target_id))
        ) OR EXISTS (
            SELECT FROM inventory.basket_stock_holds h WHERE h.product_id = target_id AND NOT h.released
        ) THEN
            RETURN jsonb_build_object('outcome', 'bought');
        END IF;
        DELETE FROM souqak.products p WHERE p.id = target_id;
        RETURN jsonb_build_object('outcome', 'ok');
    ELSIF step = 'publish' THEN
        IF saved.published THEN
            RETURN jsonb_build_object('outcome', 'published');
        END IF;
        IF NOT souqak.publish_product(target_id) THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        SELECT * INTO saved FROM souqak.products p WHERE p.id = target_id;
    ELSIF step = 'unpublish' THEN
        IF NOT saved.published THEN
            RETURN jsonb_build_object('outcome', 'draft');
        END IF;
        UPDATE souqak.products p SET published = false WHERE p.id = target_id RETURNING * INTO saved;
    ELSIF step = 'archive' THEN
        UPDATE souqak.products p SET published = false, archived_at = clock_timestamp()
        WHERE p.id = target_id RETURNING * INTO saved;
    ELSE
        -- Changing what shoppers already see is publishing too.
        IF saved.published AND NOT souqak.may_change_catalog(owner_id, 'vendor.catalog.publish') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        UPDATE souqak.products p SET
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

CREATE FUNCTION souqak.read_product(owner_id text, target_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.products%ROWTYPE;
    lines jsonb;
BEGIN
    PERFORM set_config('souqak.merchant_id', owner_id, true);
    IF NOT souqak.allowed(owner_id, 'vendor.catalog.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'actor', h.actor, 'action', h.action, 'revision', h.revision::text,
        'at', to_char(h.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'changes', h.changes) ORDER BY h.id DESC), '[]')
    INTO lines
    FROM (SELECT * FROM souqak.product_history x
          WHERE x.merchant_id = owner_id AND x.product_id = target_id
          ORDER BY x.id DESC LIMIT 100) h;
    SELECT * INTO saved FROM souqak.products p WHERE p.id = target_id AND p.merchant_id = owner_id;
    IF NOT FOUND THEN
        -- A deleted draft keeps its history and has no product.
        IF lines = '[]' THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'product', NULL, 'history', lines);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved), 'history', lines);
END
$$;

REVOKE ALL ON FUNCTION souqak.create_product(text,text,jsonb),
    souqak.change_product(text,text,bigint,text,jsonb), souqak.read_product(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.create_product(text,text,jsonb),
    souqak.change_product(text,text,bigint,text,jsonb), souqak.read_product(text,text) TO sq_member;

-- change_product runs as the migration owner and publishes through the existing function,
-- which only its owner sq_publish can grant.
DO $$
DECLARE
    migrator name := current_user;
BEGIN
    SET LOCAL ROLE sq_publish;
    EXECUTE format('GRANT EXECUTE ON FUNCTION souqak.publish_product(text) TO %I', migrator);
    EXECUTE format('SET LOCAL ROLE %I', migrator);
END
$$;

COMMIT;
