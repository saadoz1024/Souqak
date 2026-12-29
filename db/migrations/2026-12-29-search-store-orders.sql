BEGIN;

-- One store's paid parts, for its own list and the figures above it. It only reads.
-- The vendor's home needs both rights, so one that was withdrawn after the page looked is refused here too.
-- wanted: new, processing (accepted or shipped), completed or cancelled. Null is all of them.
-- from_day: the first day in Riyadh. Null is all time.
-- The period and the search apply before the counts and the page. The counts leave out only wanted.
CREATE FUNCTION souqak.find_store_orders(wanted text, search text, from_day date, page integer, size integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    first_placed timestamptz := from_day::timestamp AT TIME ZONE 'Asia/Riyadh';
    -- Text without a letter or digit to look for, such as # alone, is no search.
    needle text := nullif(ltrim(souqak.plain_text(search), '# '), '');
BEGIN
    IF NOT (souqak.allowed(store, 'vendor.order.read') AND souqak.allowed(store, 'vendor.catalog.read')) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT s.order_id, s.placed_at,
                CASE WHEN s.status IN ('accepted', 'shipped') THEN 'processing' ELSE s.status END AS state
            FROM souqak.shopper_order_stores s
            WHERE s.merchant_id = store AND s.status <> 'unpaid'
              AND (first_placed IS NULL OR s.placed_at >= first_placed)
              AND (needle IS NULL OR strpos(lower(s.order_id), needle) > 0
                   OR EXISTS (
                       SELECT FROM souqak.shopper_order_lines l
                       WHERE l.order_id = s.order_id AND l.merchant_id = store
                         AND (strpos(souqak.plain_text(l.name_ar), needle) > 0
                              OR strpos(souqak.plain_text(l.name_en), needle) > 0)))
        ), chosen AS (
            SELECT * FROM found f WHERE wanted IS NULL OR f.state = wanted
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM chosen),
            'counts', (SELECT jsonb_build_object('all', count(*),
                    'new', count(*) FILTER (WHERE f.state = 'new'),
                    'processing', count(*) FILTER (WHERE f.state = 'processing'),
                    'completed', count(*) FILTER (WHERE f.state = 'completed'),
                    'cancelled', count(*) FILTER (WHERE f.state = 'cancelled')) FROM found f),
            'orders', (SELECT coalesce(jsonb_agg(souqak.store_order_view(p.order_id, store)
                    ORDER BY p.placed_at DESC, p.order_id), '[]')
                FROM (SELECT * FROM chosen ORDER BY placed_at DESC, order_id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) p))));
END
$$;

REVOKE ALL ON FUNCTION souqak.find_store_orders(text,text,date,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.find_store_orders(text,text,date,integer,integer) TO sq_app;

COMMIT;
