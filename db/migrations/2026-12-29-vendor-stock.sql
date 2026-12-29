BEGIN;

-- A vendor reads its own stock and sets its own low-stock number. The table, the limits and the meaning of the states are
-- those of 2026-12-29-save-supplier-stock-threshold.sql, whose functions refuse a vendor and stay as they are. The rule for
-- a quantity that is not known is not repeated here: it is in souqak.supplier_stock_units, which covers every product.
-- tests/vendor-stock.mjs compares both kinds of store on the same numbers.

-- It needs both rights of the vendor home, and the right to read stock numbers as souqak.list_products asks for it.
-- The threshold is read with the same three.
CREATE FUNCTION souqak.reads_vendor_stock(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor')
        AND souqak.catalog_allowed(store, 'read')
        AND souqak.allowed(store, 'vendor.order.read')
        AND EXISTS (
            SELECT FROM inventory.entitlements e
            WHERE e.user_id = souqak.request_user() AND e.merchant_id = store
              AND inventory.authorized(e.user_id, e.merchant_id, e.membership_version, 'inventory.read'))
$$;

-- Revision 0: nothing was ever saved.
CREATE FUNCTION souqak.read_vendor_threshold() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    saved souqak.stock_thresholds%ROWTYPE;
BEGIN
    IF NOT souqak.reads_vendor_stock(store) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.stock_thresholds t WHERE t.merchant_id = store;
    RETURN jsonb_build_object('outcome', 'ok', 'threshold',
        jsonb_build_object('units', saved.units, 'revision', coalesce(saved.revision, 0)::text));
END
$$;

-- `wanted` null takes the threshold away. `expected` is the revision the person was looking at.
CREATE FUNCTION souqak.save_vendor_threshold(wanted bigint, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    before souqak.stock_thresholds%ROWTYPE;
    saved souqak.stock_thresholds%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor')
        OR NOT souqak.may_change_options('vendor.stock.write') THEN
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

-- One page of the vendor's stock, newest product first, with the threshold and the figures above it.
-- The figures cover the whole store, whatever was searched for. Archived products are left out.
-- STABLE, so that the rights and every number come from the same moment. The states: unknown (nobody entered a number),
-- out (0), low (1 up to the threshold, included) and in (above it). A page after the last one gives the last one.
CREATE FUNCTION souqak.list_vendor_stock(words text, wanted text, page_number integer, page_size integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := greatest(1, least(page_size, 100));
    threshold integer;
BEGIN
    IF NOT souqak.reads_vendor_stock(store) THEN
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

REVOKE ALL ON FUNCTION souqak.reads_vendor_stock(text), souqak.read_vendor_threshold(),
    souqak.save_vendor_threshold(bigint,bigint), souqak.list_vendor_stock(text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_vendor_threshold(), souqak.save_vendor_threshold(bigint,bigint),
    souqak.list_vendor_stock(text,text,integer,integer) TO sq_app;

COMMIT;
