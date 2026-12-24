-- The order list of a store, as its page needs it: search, a period, a number on every tab.
-- DRAFT: it gets its date and its line in db/pilot/migrations.json when it is joined.
-- Apply after the orders, the fulfilment and the reports.
--
-- A function of its own. souqak.list_store_orders stays as it is: the page of a product finds its waybills with it.
BEGIN;

-- stages: words of souqak.stage, or null for all. search: part of the order's number or of the buyer's name, with or
-- without "#", capitals, Arabic marks and Arabic digits. days: today in Riyadh and the days before it, or null for all.
-- counts follow the search and the days but not the stages, so that every tab can show its number.
-- all is every order of the store, whatever is chosen, for the figures above the list.
-- from and to are the first and the last day of the period, so that an export takes exactly the same days.
CREATE FUNCTION souqak.search_store_orders(stages text[], search text, days integer, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
#variable_conflict use_variable
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    needle text := nullif(ltrim(souqak.plain_text(search), '# '), '');
    last_day date := CASE WHEN days IS NOT NULL THEN souqak.riyadh_today() END;
    first_day date := last_day - days + 1;
    most integer := least(size, 50);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH every AS MATERIALIZED (
            SELECT s.order_id, s.placed_at, souqak.stage(s.order_id, s.merchant_id, s.status) AS word
            FROM souqak.shopper_order_stores s
            WHERE s.merchant_id = store AND s.status <> 'unpaid'
        ), found AS MATERIALIZED (
            SELECT e.* FROM every e
            WHERE (first_day IS NULL OR e.placed_at >= souqak.riyadh_start(first_day))
                AND (needle IS NULL OR strpos(e.order_id, needle) > 0 OR EXISTS (
                    SELECT FROM souqak.shopper_orders o
                    WHERE o.id = e.order_id AND strpos(souqak.plain_text(o.ship_to->>'name'), needle) > 0))
        ), chosen AS (
            SELECT * FROM found f WHERE stages IS NULL OR f.word = ANY (stages)
        )
        SELECT jsonb_build_object('outcome', 'ok', 'page', jsonb_build_object(
            'page', page, 'size', most, 'total', (SELECT count(*) FROM chosen), 'from', first_day, 'to', last_day,
            'counts', (SELECT coalesce(jsonb_object_agg(c.word, c.n), '{}')
                       FROM (SELECT f.word, count(*) AS n FROM found f GROUP BY f.word) c),
            'all', (SELECT coalesce(jsonb_object_agg(c.word, c.n), '{}')
                    FROM (SELECT e.word, count(*) AS n FROM every e GROUP BY e.word) c),
            'orders', (SELECT coalesce(jsonb_agg(souqak.store_order_view(p.order_id, store)
                    || jsonb_build_object('stage', p.word) ORDER BY p.placed_at DESC, p.order_id), '[]')
                FROM (SELECT * FROM chosen ORDER BY placed_at DESC, order_id
                      LIMIT most OFFSET (page - 1)::bigint * most) p))));
END
$$;
REVOKE ALL ON FUNCTION souqak.search_store_orders(text[], text, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.search_store_orders(text[], text, integer, integer, integer) TO sq_app;

COMMIT;
