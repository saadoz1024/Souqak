BEGIN;

-- Register capabilities without giving them to any account or team.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('supplier.order.export', 'business'),
    ('supplier.order.export.number', 'business'),
    ('supplier.order.export.trader-name', 'business'),
    ('supplier.order.export.total', 'business'),
    ('supplier.order.export.stage', 'business'),
    ('supplier.order.export.products', 'business'),
    ('supplier.order.export.quantity', 'business'),
    ('supplier.order.export.placed-at', 'business');

CREATE FUNCTION souqak.filtered_wholesale(store text, search text, from_day date, to_day date,
    product text, by_trader boolean) RETURNS TABLE (order_id text, placed_at timestamptz, stage text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.order_id, w.placed_at, souqak.stage(w.order_id, w.supplier_id, w.status) AS stage
    FROM souqak.wholesale_orders w JOIN sourcing.quotes q ON q.id = w.quote_id
    WHERE w.supplier_id = store
      AND (from_day IS NULL OR w.placed_at >= (from_day::timestamp AT TIME ZONE 'Asia/Riyadh'))
      AND (to_day IS NULL OR w.placed_at < ((to_day + 1)::timestamp AT TIME ZONE 'Asia/Riyadh'))
      AND (search IS NULL OR strpos(lower(w.order_id), lower(ltrim(search, '#'))) > 0
           OR (by_trader AND sourcing.name_matches(sourcing.partner_view(q, 'supplier'), search)))
      AND (product IS NULL OR EXISTS (
          SELECT FROM sourcing.lines l
          WHERE l.quote_id = q.id AND l.version = q.version
            AND (strpos(lower(l.name_ar), lower(product)) > 0
                 OR strpos(lower(l.name_en), lower(product)) > 0)
      ))
$$;
REVOKE ALL ON FUNCTION souqak.filtered_wholesale(text,text,date,date,text,boolean) FROM PUBLIC;

CREATE OR REPLACE FUNCTION souqak.find_wholesale(wanted text, search text, from_day date, to_day date,
    product text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'supplier.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT * FROM souqak.filtered_wholesale(store, search, from_day, to_day, product, true)
        ), chosen AS (
            SELECT * FROM found f WHERE wanted IS NULL OR f.stage = wanted
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM chosen),
            'counts', (SELECT coalesce(jsonb_object_agg(c.stage, c.n), '{}')
                       FROM (SELECT f.stage, count(*) AS n FROM found f GROUP BY f.stage) c),
            'orders', (SELECT coalesce(jsonb_agg(souqak.wholesale_view(p.order_id, 'supplier')
                    ORDER BY p.placed_at DESC, p.order_id), '[]')
                FROM (SELECT * FROM chosen ORDER BY placed_at DESC, order_id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) p))));
END
$$;

CREATE FUNCTION souqak.export_wholesale(wanted text, search text, from_day date, to_day date,
    product text, lang text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    columns text[];
    exported jsonb;
BEGIN
    IF NOT souqak.allowed(store, 'supplier.order.export') OR NOT EXISTS (
        SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier' AND s.active
    ) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    columns := array_remove(ARRAY[
        CASE WHEN souqak.allowed(store, 'supplier.order.export.number') THEN 'order_number' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.trader-name') THEN 'trader_name' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.total') THEN 'total_sar' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.stage') THEN 'status' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.products') THEN 'products' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.quantity') THEN 'quantity' END,
        CASE WHEN souqak.allowed(store, 'supplier.order.export.placed-at') THEN 'placed_at' END
    ], NULL);
    IF cardinality(columns) = 0 THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    -- Searching by a trader's name would disclose it even if the column were excluded.
    WITH chosen AS MATERIALIZED (
        SELECT f.* FROM souqak.filtered_wholesale(store, search, from_day, to_day, product,
            'trader_name' = ANY(columns)) f
        WHERE wanted IS NULL OR f.stage = wanted
        ORDER BY f.placed_at DESC, f.order_id
        LIMIT 10001
    )
    SELECT CASE WHEN (SELECT count(*) FROM chosen) > 10000 THEN jsonb_build_object('tooMany', true)
        ELSE jsonb_build_object('columns', columns,
            'rows', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                'order_number', CASE WHEN 'order_number' = ANY(columns) THEN '#' || upper(p.order_id) END,
                'trader_name', CASE WHEN 'trader_name' = ANY(columns) THEN sourcing.partner_view(q, 'supplier')->'name'->>lang END,
                'total_sar', CASE WHEN 'total_sar' = ANY(columns) THEN v.total_halalas / 100.0 END,
                'status', CASE WHEN 'status' = ANY(columns) THEN p.stage END,
                'products', CASE WHEN 'products' = ANY(columns) THEN lines.products END,
                'quantity', CASE WHEN 'quantity' = ANY(columns) THEN lines.quantity END,
                'placed_at', CASE WHEN 'placed_at' = ANY(columns) THEN souqak.order_time(p.placed_at) END
            )) ORDER BY p.placed_at DESC, p.order_id), '[]'))
        END INTO exported
    FROM chosen p
    JOIN souqak.wholesale_orders w ON w.order_id = p.order_id
    JOIN sourcing.quotes q ON q.id = w.quote_id
    JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = q.version
    LEFT JOIN LATERAL (
        SELECT count(*) AS products, coalesce(sum(l.quantity), 0) AS quantity
        FROM sourcing.lines l
        WHERE l.quote_id = q.id AND l.version = q.version
    ) lines ON columns && ARRAY['products', 'quantity'];

    RETURN jsonb_build_object('outcome', 'ok') || exported;
END
$$;

REVOKE ALL ON FUNCTION souqak.export_wholesale(text,text,date,date,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.export_wholesale(text,text,date,date,text,text) TO sq_app;

COMMIT;
