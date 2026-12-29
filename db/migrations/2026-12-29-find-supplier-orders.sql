BEGIN;

-- Apply the period and product filters before counting stages and selecting a page.
CREATE FUNCTION souqak.find_wholesale(wanted text, search text, from_day date, to_day date,
    product text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    first_placed timestamptz := from_day::timestamp AT TIME ZONE 'Asia/Riyadh';
    next_placed timestamptz := (to_day + 1)::timestamp AT TIME ZONE 'Asia/Riyadh';
BEGIN
    IF NOT souqak.allowed(store, 'supplier.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT w.order_id, w.placed_at, souqak.stage(w.order_id, w.supplier_id, w.status) AS stage
            FROM souqak.wholesale_orders w JOIN sourcing.quotes q ON q.id = w.quote_id
            WHERE w.supplier_id = store
              AND (first_placed IS NULL OR w.placed_at >= first_placed)
              AND (next_placed IS NULL OR w.placed_at < next_placed)
              AND (search IS NULL OR strpos(lower(w.order_id), lower(ltrim(search, '#'))) > 0
                   OR sourcing.name_matches(sourcing.partner_view(q, 'supplier'), search))
              AND (product IS NULL OR EXISTS (
                  SELECT FROM sourcing.lines l
                  WHERE l.quote_id = q.id AND l.version = q.version
                    AND (strpos(lower(l.name_ar), lower(product)) > 0
                         OR strpos(lower(l.name_en), lower(product)) > 0)
              ))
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

REVOKE ALL ON FUNCTION souqak.find_wholesale(text,text,date,date,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.find_wholesale(text,text,date,date,text,integer,integer) TO sq_app;

COMMIT;
