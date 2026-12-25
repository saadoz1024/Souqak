-- DRAFT: the lead gives it its number and its line in migrations.json. It changes nothing that exists.
-- S009, the supplier's own list: souqak.list_products with the picture, the SKU, the minimum order, "low" and the total stock.
-- "Low" means: there is stock, but less than the minimum order, so no trader can order the product. No other limit
-- is stored anywhere, and a product without a minimum order is never low. The search also finds a SKU.
BEGIN;
CREATE FUNCTION souqak.list_supplier_products(words text, in_category text, in_status text, in_stock text,
    page_number integer, page_size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := least(page_size, 100);
    sees_stock boolean;
BEGIN
    IF NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        OR NOT souqak.catalog_allowed(store, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Stock numbers keep the right they have on the stock screen. Without it they stay null.
    sees_stock := EXISTS (
        SELECT FROM inventory.entitlements e
        WHERE e.user_id = souqak.request_user() AND e.merchant_id = store
          AND inventory.authorized(e.user_id, e.merchant_id, e.membership_version, 'inventory.read'));
    IF in_stock IS NOT NULL AND NOT sees_stock THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH mine AS (
            SELECT p.id, p.number, p.category, p.name_ar, p.name_en, p.published, p.waiting,
                p.archived_at IS NOT NULL AS archived, d.sku, least_order.quantity AS minimum,
                CASE WHEN sees_stock THEN s.on_hand END AS stock,
                CASE WHEN sees_stock THEN coalesce(s.on_hand > 0 AND s.on_hand < least_order.quantity, false) END AS low
            FROM souqak.products p
            LEFT JOIN souqak.product_stock s ON s.product_id = p.id
            LEFT JOIN souqak.product_details d ON d.product_id = p.id
            LEFT JOIN sourcing.minimums least_order ON least_order.product_id = p.id
            WHERE p.merchant_id = store
        ), found AS (
            SELECT m.id, m.number, m.stock, m.sku, m.minimum, m.low FROM mine m
            WHERE CASE in_status
                    WHEN 'published' THEN m.published
                    WHEN 'waiting' THEN m.waiting
                    WHEN 'draft' THEN NOT m.published AND NOT m.waiting AND NOT m.archived
                    WHEN 'archived' THEN m.archived
                    ELSE in_status IS NULL AND NOT m.archived END
              AND CASE in_stock
                    WHEN 'in' THEN m.stock > 0
                    WHEN 'low' THEN m.low
                    WHEN 'out' THEN m.stock = 0
                    ELSE in_stock IS NULL END
              AND (in_category IS NULL OR m.category = in_category)
              AND (plain = '' OR position(plain IN souqak.plain_text(m.name_ar)) > 0
                              OR position(plain IN souqak.plain_text(m.name_en)) > 0
                              OR position(plain IN souqak.plain_text(m.sku)) > 0
                              OR EXISTS (SELECT FROM souqak.product_combinations c
                                  WHERE c.product_id = m.id AND c.retired_at IS NULL
                                    AND position(plain IN souqak.plain_text(c.sku)) > 0))
        )
        SELECT jsonb_build_object('outcome', 'ok',
            'store', (
                SELECT jsonb_build_object('id', s.id, 'active', s.active,
                    'name', jsonb_build_object('ar', n.name_ar, 'en', n.name_en))
                FROM souqak.stores s, souqak.order_store_name(s.id) n WHERE s.id = store),
            'items', (
                SELECT coalesce(jsonb_agg(souqak.product_view(p) - 'descriptionAr' - 'descriptionEn'
                    || jsonb_build_object('stock', f.stock, 'sku', f.sku, 'minimum', f.minimum, 'low', f.low,
                        -- The first picture that passed the scan, of a draft too. /api/files/{id}?as={store} shows it.
                        'pictureId', (SELECT picture.id FROM souqak.files_at(store, 'product-picture', p.id) picture
                            WHERE picture.scan = 'clean' ORDER BY picture.position, picture.id LIMIT 1))
                    ORDER BY f.number DESC), '[]')
                FROM (SELECT * FROM found ORDER BY number DESC
                      LIMIT most OFFSET (page_number - 1)::bigint * most) f
                JOIN souqak.products p ON p.id = f.id),
            'total', (SELECT count(*) FROM found),
            'counts', (
                SELECT jsonb_build_object(
                    'all', count(*) FILTER (WHERE NOT m.archived),
                    'published', count(*) FILTER (WHERE m.published),
                    'waiting', count(*) FILTER (WHERE m.waiting),
                    'draft', count(*) FILTER (WHERE NOT m.published AND NOT m.waiting AND NOT m.archived),
                    'archived', count(*) FILTER (WHERE m.archived),
                    'outOfStock', CASE WHEN sees_stock THEN count(*) FILTER (WHERE m.stock = 0 AND NOT m.archived) END,
                    'low', CASE WHEN sees_stock THEN count(*) FILTER (WHERE m.low AND NOT m.archived) END,
                    'totalStock', CASE WHEN sees_stock THEN coalesce(sum(m.stock) FILTER (WHERE NOT m.archived), 0) END)
                FROM mine m),
            'categories', (
                SELECT coalesce(jsonb_agg(DISTINCT m.category ORDER BY m.category), '[]')
                FROM mine m WHERE NOT m.archived)));
END
$$;
REVOKE ALL ON FUNCTION souqak.list_supplier_products(text,text,text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.list_supplier_products(text,text,text,text,integer,integer) TO sq_app;
COMMIT;
