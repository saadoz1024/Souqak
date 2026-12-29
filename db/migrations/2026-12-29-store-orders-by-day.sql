BEGIN;

-- How many paid orders a store received on each Riyadh day, for the chart on the vendor overview.
-- The same orders as in the store's list: an unpaid part is never counted, a cancelled one is.
CREATE FUNCTION souqak.store_orders_by_day(from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF souqak.allowed(store, 'vendor.order.read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- 92 days hold any three months. The comparison is also not true for a missing or endless day.
    IF (isfinite(from_day) AND isfinite(to_day) AND to_day - from_day BETWEEN 0 AND 91) IS NOT TRUE THEN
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
