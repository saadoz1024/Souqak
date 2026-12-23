-- The orders of a store by stage and by product, so that the page of a product finds the waybills to print.
-- Apply after the owner's money.
--
-- The three first arguments stay in their places, so a server from before this file still gets its list.
BEGIN;

-- wanted: a status or null. stage: a word of souqak.stage or null. product: only orders with this product in the
-- store's own part. The counts follow the status and the product but not the stage, so that every tab can show one.
DROP FUNCTION souqak.list_store_orders(text, integer, integer);
CREATE FUNCTION souqak.list_store_orders(wanted text, page integer, size integer,
    stage text DEFAULT NULL, product text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
#variable_conflict use_variable
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT s.order_id, s.placed_at, souqak.stage(s.order_id, s.merchant_id, s.status) AS word
            FROM souqak.shopper_order_stores s
            WHERE s.merchant_id = store AND s.status <> 'unpaid' AND (wanted IS NULL OR s.status = wanted)
                AND (product IS NULL OR EXISTS (SELECT FROM souqak.shopper_order_lines l
                    WHERE l.order_id = s.order_id AND l.merchant_id = store AND l.product_id = product))
        ), chosen AS (
            SELECT * FROM found f WHERE stage IS NULL OR f.word = stage
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM chosen),
            'counts', (SELECT coalesce(jsonb_object_agg(c.word, c.n), '{}')
                       FROM (SELECT f.word, count(*) AS n FROM found f GROUP BY f.word) c),
            'orders', (SELECT coalesce(jsonb_agg(souqak.store_order_view(p.order_id, store)
                    || jsonb_build_object('stage', p.word) ORDER BY p.placed_at DESC, p.order_id), '[]')
                FROM (SELECT * FROM chosen ORDER BY placed_at DESC, order_id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) p))));
END
$$;
REVOKE ALL ON FUNCTION souqak.list_store_orders(text, integer, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.list_store_orders(text, integer, integer, text, text) TO sq_app;

COMMIT;
