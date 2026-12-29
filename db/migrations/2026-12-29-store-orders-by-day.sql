BEGIN;

-- How many paid orders a store received on each Riyadh day, for the chart on the vendor overview.
-- The same orders as in the store's list: an unpaid part is never counted, a cancelled one is.
CREATE FUNCTION souqak.store_orders_by_day(from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    -- The overview needs both rights in an active store, so losing any of them while the page is being made refuses the
    -- chart too. allowed() does not look at the store itself for these two rights.
    IF (souqak.allowed(store, 'vendor.order.read') AND souqak.allowed(store, 'vendor.catalog.read')
        AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.active)) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Only days of this century, and at most 92, which hold any three months. CASE does the subtraction last, when both
    -- days are known to be ordinary ones: it fails on an endless day. A missing day makes no comparison true.
    IF (CASE WHEN from_day >= DATE '2000-01-01' AND to_day <= DATE '2099-12-31' AND from_day <= to_day
             THEN to_day - from_day < 92 END) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    RETURN (
        WITH placed AS (
            SELECT (s.placed_at AT TIME ZONE 'Asia/Riyadh')::date AS day, count(*) AS orders
            FROM souqak.shopper_order_stores s
            WHERE s.merchant_id = store AND s.status <> 'unpaid'
              AND s.placed_at >= from_day::timestamp AT TIME ZONE 'Asia/Riyadh'
              AND s.placed_at < (to_day + 1)::timestamp AT TIME ZONE 'Asia/Riyadh'
            GROUP BY 1
        )
        SELECT jsonb_build_object('outcome', 'ok', 'days', jsonb_agg(
            jsonb_build_object('day', d.day, 'orders', coalesce(p.orders, 0)) ORDER BY d.day))
        FROM (SELECT from_day + n AS day FROM generate_series(0, to_day - from_day) n) d
        LEFT JOIN placed p ON p.day = d.day);
END
$$;

REVOKE ALL ON FUNCTION souqak.store_orders_by_day(date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.store_orders_by_day(date,date) TO sq_app;

COMMIT;
