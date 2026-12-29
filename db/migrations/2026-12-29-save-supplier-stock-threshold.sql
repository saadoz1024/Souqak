BEGIN;

-- From how many pieces down a business calls a product low. The owner decided on 29 December 2026 that
-- each business sets its own number and that there is no default: without a number nothing is called low.
-- One line per business of any kind. Today only suppliers have a screen and functions for it.
CREATE TABLE souqak.stock_thresholds (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    -- Null: set once and taken away again. The upper limit only keeps out slips of the keyboard.
    units integer CHECK (units BETWEEN 1 AND 1000000),
    revision bigint NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE TRIGGER stamp_setting BEFORE INSERT OR UPDATE ON souqak.stock_thresholds
    FOR EACH ROW EXECUTE FUNCTION souqak.stamp_setting();
ALTER TABLE souqak.stock_thresholds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.stock_thresholds FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- A supplier's stock needs both rights: to read the products, and to read stock numbers as
-- souqak.list_products asks for it. The threshold is read with the same two.
CREATE FUNCTION souqak.reads_supplier_stock(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        AND souqak.catalog_allowed(store, 'read')
        AND EXISTS (
            SELECT FROM inventory.entitlements e
            WHERE e.user_id = souqak.request_user() AND e.merchant_id = store
              AND inventory.authorized(e.user_id, e.merchant_id, e.membership_version, 'inventory.read'))
$$;

-- Revision 0: nothing was ever saved.
CREATE FUNCTION souqak.read_stock_threshold() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    saved souqak.stock_thresholds%ROWTYPE;
BEGIN
    IF NOT souqak.reads_supplier_stock(store) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.stock_thresholds t WHERE t.merchant_id = store;
    RETURN jsonb_build_object('outcome', 'ok', 'threshold',
        jsonb_build_object('units', saved.units, 'revision', coalesce(saved.revision, 0)::text));
END
$$;

-- `wanted` null takes the threshold away. `expected` is the revision the person was looking at.
CREATE FUNCTION souqak.save_stock_threshold(wanted bigint, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    before souqak.stock_thresholds%ROWTYPE;
    saved souqak.stock_thresholds%ROWTYPE;
BEGIN
    -- The right itself and not souqak.stock_right, which would let a vendor in.
    IF NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        OR NOT souqak.may_change_options('supplier.stock.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    ELSIF wanted NOT BETWEEN 1 AND 1000000 THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'units', 'error', 'invalid');
    END IF;
    SELECT * INTO before FROM souqak.stock_thresholds t WHERE t.merchant_id = store FOR UPDATE;
    IF coalesce(before.revision, 0) IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale');
    END IF;
    IF before.units IS NOT DISTINCT FROM wanted THEN
        -- Nothing to change: no new revision and no line in the history.
        saved := before;
    ELSE
        IF before.merchant_id IS NULL THEN
            -- Two first saves at once: there is no row to lock yet, so the second one waits here.
            INSERT INTO souqak.stock_thresholds (merchant_id, units) VALUES (store, wanted)
            ON CONFLICT (merchant_id) DO NOTHING RETURNING * INTO saved;
            IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'stale'); END IF;
        ELSE
            UPDATE souqak.stock_thresholds t SET units = wanted WHERE t.merchant_id = store RETURNING * INTO saved;
        END IF;
        PERFORM souqak.add_setting_line(store, 'stock_threshold', store,
            CASE WHEN before.merchant_id IS NULL THEN 'create' ELSE 'edit' END, saved.revision,
            jsonb_build_object('units', jsonb_build_object('from', before.units, 'to', saved.units)));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'threshold',
        jsonb_build_object('units', saved.units, 'revision', coalesce(saved.revision, 0)::text));
END
$$;

-- Whether anybody counted this size or colour. A new one starts with 0 pieces, which is no count: false.
-- Null: it is older than this mark, and nobody can tell. Without a default first, so that old rows stay null.
ALTER TABLE souqak.product_combinations ADD COLUMN stock_counted boolean;
ALTER TABLE souqak.product_combinations ALTER COLUMN stock_counted SET DEFAULT false;

-- As in 2026-12-24-17-product-options.sql, and it marks the number as counted. A first count is a change
-- even when the number is the one that stood there, so the 0 of a new size becomes a confirmed 0.
-- A line without a number still changes nothing.
CREATE OR REPLACE FUNCTION souqak.count_option_stock(target text, counted bigint, seen bigint, field text) RETURNS void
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
    UPDATE souqak.product_combinations c SET on_hand = counted, stock_revision = c.stock_revision + 1, stock_counted = true
    WHERE c.id = target AND counted IS NOT NULL AND (c.on_hand <> counted OR c.stock_counted IS NOT TRUE);
END
$$;

-- The mark follows what other functions do to the row. They do not know it.
CREATE FUNCTION souqak.keep_stock_counted() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF OLD.retired_at IS NOT NULL AND NEW.retired_at IS NULL THEN
        -- Offered again it starts empty, so what was counted before says nothing.
        NEW.stock_counted := false;
    ELSIF OLD.retired_at IS NULL AND NEW.retired_at IS NULL AND NEW.stock_counted IS NULL
        AND OLD.on_hand > 0 AND NEW.on_hand = 0 THEN
        -- An older number above 0 was entered by somebody. Sold out, its 0 is known too.
        NEW.stock_counted := true;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_stock_counted BEFORE UPDATE ON souqak.product_combinations
    FOR EACH ROW EXECUTE FUNCTION souqak.keep_stock_counted();

-- How many of a product a supplier's stock page shows. No row or null: not known, which is never a zero.
-- One size or colour on offer that nobody counted makes the whole product unknown, because a sum of the
-- others would look complete. An older row above 0 was counted, an older 0 may be either.
-- The only place where that page gets a quantity from. souqak.product_stock stays as it is.
CREATE VIEW souqak.supplier_stock_units AS
    SELECT s.product_id, CASE WHEN NOT EXISTS (
            SELECT FROM souqak.product_combinations c
            WHERE c.product_id = s.product_id AND c.retired_at IS NULL
              AND (SELECT o.stock_per_option FROM souqak.option_settings o)
              AND (c.stock_counted IS FALSE OR (c.stock_counted IS NULL AND c.on_hand = 0))
        ) THEN s.on_hand END AS units
    FROM souqak.product_stock s;
REVOKE ALL ON souqak.supplier_stock_units FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- One page of the supplier's stock, newest product first, with the threshold and the figures above it.
-- The figures cover the whole store, whatever was searched for. Archived products are left out.
-- STABLE, so that every number comes from the same moment. This is the one place that names a state:
-- unknown (nobody entered a number), out (0), low (1 up to the threshold, included) and in (above it).
-- A page after the last one gives the last one.
CREATE FUNCTION souqak.list_supplier_stock(words text, wanted text, page_number integer, page_size integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := greatest(1, least(page_size, 100));
    threshold integer;
BEGIN
    IF NOT souqak.reads_supplier_stock(store) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT t.units INTO threshold FROM souqak.stock_thresholds t WHERE t.merchant_id = store;
    RETURN (
        WITH mine AS (
            SELECT p.id, p.number, p.name_ar, p.name_en, s.units AS stock,
                CASE WHEN s.units IS NULL THEN 'unknown'
                     WHEN s.units = 0 THEN 'out'
                     WHEN s.units <= threshold THEN 'low'
                     ELSE 'in' END AS state
            FROM souqak.products p LEFT JOIN souqak.supplier_stock_units s ON s.product_id = p.id
            WHERE p.merchant_id = store AND p.archived_at IS NULL
        ), found AS (
            SELECT m.id, m.number, m.stock, m.state FROM mine m
            WHERE (wanted IS NULL OR m.state = wanted)
              AND (plain = '' OR position(plain IN souqak.plain_text(m.name_ar)) > 0
                              OR position(plain IN souqak.plain_text(m.name_en)) > 0)
        ), size AS (
            SELECT count(*) AS total,
                greatest(1, least(page_number, ceil(count(*)::numeric / most))) AS page FROM found
        )
        SELECT jsonb_build_object('outcome', 'ok', 'threshold', threshold,
            'total', z.total, 'page', z.page, 'size', most,
            'items', (
                SELECT coalesce(jsonb_agg(souqak.product_view(p) - 'descriptionAr' - 'descriptionEn'
                    || jsonb_build_object('stock', f.stock, 'state', f.state) ORDER BY f.number DESC), '[]')
                FROM (SELECT * FROM found ORDER BY number DESC
                      LIMIT most OFFSET ((z.page - 1) * most)::bigint) f
                JOIN souqak.products p ON p.id = f.id),
            'counts', (
                SELECT jsonb_build_object('all', count(*),
                    'in', count(*) FILTER (WHERE m.state = 'in'),
                    'low', count(*) FILTER (WHERE m.state = 'low'),
                    'out', count(*) FILTER (WHERE m.state = 'out'),
                    'unknown', count(*) FILTER (WHERE m.state = 'unknown'))
                FROM mine m))
        FROM size z);
END
$$;

REVOKE ALL ON FUNCTION souqak.keep_stock_counted(), souqak.reads_supplier_stock(text), souqak.read_stock_threshold(),
    souqak.save_stock_threshold(bigint,bigint), souqak.list_supplier_stock(text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_stock_threshold(), souqak.save_stock_threshold(bigint,bigint),
    souqak.list_supplier_stock(text,text,integer,integer) TO sq_app;

COMMIT;
