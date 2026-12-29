BEGIN;

-- One store's products, for the vendor home. It only reads. It asks for both rights of that home in the same moment
-- as it reads, so that nothing is answered when one of them was withdrawn after the page had checked them.
-- in_status: published, waiting, draft or archived. Null is all but archived, as in list_products.
-- from_day: the first day in Riyadh. Null is all time.
-- A product is dated by the line its creation left in product_history. One stored before that history
-- was kept has no such line: it belongs to all time, never to a period, and undated counts it.
-- The period and the search apply before the counts and the page. The counts leave out only in_status,
-- and undated leaves out only the period.
CREATE FUNCTION souqak.find_products(words text, in_status text, from_day date,
    page_number integer, page_size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := least(page_size, 100);
    first_made timestamptz := from_day::timestamp AT TIME ZONE 'Asia/Riyadh';
BEGIN
    IF NOT souqak.catalog_allowed(store, 'read')
       OR souqak.allowed(store, 'vendor.order.read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH named AS MATERIALIZED (
            SELECT p.id, p.number,
                CASE WHEN p.archived_at IS NOT NULL THEN 'archived'
                     WHEN p.published THEN 'published'
                     WHEN p.waiting THEN 'waiting' ELSE 'draft' END AS state,
                (SELECT max(h.at) FROM souqak.product_history h
                 WHERE h.merchant_id = store AND h.product_id = p.id AND h.action = 'create') AS made
            FROM souqak.products p
            WHERE p.merchant_id = store
              AND (plain = '' OR position(plain IN souqak.plain_text(p.name_ar)) > 0
                              OR position(plain IN souqak.plain_text(p.name_en)) > 0)
        ), found AS (
            SELECT * FROM named n WHERE first_made IS NULL OR n.made >= first_made
        ), chosen AS (
            SELECT * FROM found f
            WHERE f.state = in_status OR (in_status IS NULL AND f.state <> 'archived')
        )
        SELECT jsonb_build_object('outcome', 'ok',
            'items', (
                SELECT coalesce(jsonb_agg(souqak.product_view(p) - 'descriptionAr' - 'descriptionEn'
                    ORDER BY c.number DESC), '[]')
                FROM (SELECT * FROM chosen ORDER BY number DESC
                      LIMIT most OFFSET (page_number - 1)::bigint * most) c
                JOIN souqak.products p ON p.id = c.id),
            'total', (SELECT count(*) FROM chosen),
            'counts', (
                SELECT jsonb_build_object(
                    'all', count(*) FILTER (WHERE f.state <> 'archived'),
                    'published', count(*) FILTER (WHERE f.state = 'published'),
                    'waiting', count(*) FILTER (WHERE f.state = 'waiting'),
                    'draft', count(*) FILTER (WHERE f.state = 'draft'),
                    'archived', count(*) FILTER (WHERE f.state = 'archived'))
                FROM found f),
            'undated', (
                SELECT count(*) FROM named n
                WHERE n.made IS NULL
                  AND (n.state = in_status OR (in_status IS NULL AND n.state <> 'archived')))));
END
$$;

REVOKE ALL ON FUNCTION souqak.find_products(text,text,date,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.find_products(text,text,date,integer,integer) TO sq_app;

COMMIT;
