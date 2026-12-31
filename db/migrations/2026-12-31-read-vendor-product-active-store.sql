BEGIN;

-- Recheck whether the vendor store is active at the same time as its product and order rights.
CREATE OR REPLACE FUNCTION souqak.read_vendor_product(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    details jsonb;
BEGIN
    IF (EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor' AND s.active)
        AND souqak.allowed(store, 'vendor.catalog.read')
        AND souqak.allowed(store, 'vendor.order.read')) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT jsonb_build_object(
        'id', v.seen->'id', 'number', v.seen->'number', 'status', v.seen->'status',
        'nameAr', v.seen->'nameAr', 'nameEn', v.seen->'nameEn',
        'descriptionAr', v.seen->'descriptionAr', 'descriptionEn', v.seen->'descriptionEn',
        'priceMinor', v.seen->'priceMinor', 'currency', v.seen->'currency',
        -- The legacy label only applies before a taxonomy category has been assigned.
        'category', CASE WHEN d.category_id IS NULL THEN v.seen->'category' END,
        -- Null for a product with options: each combination has its own.
        'sku', d.sku,
        -- As in public_categories, a category under a hidden category is hidden too.
        'categoryNames', (
            SELECT CASE WHEN bool_and(c.published) THEN jsonb_build_object(
                'ar', (array_agg(c.name_ar ORDER BY c.level DESC))[1],
                'en', (array_agg(c.name_en ORDER BY c.level DESC))[1]) END
            FROM souqak.category_path(d.category_id) c))
    INTO details
    FROM (SELECT p.id, souqak.product_view(p) AS seen FROM souqak.products p
          WHERE p.id = target_id AND p.merchant_id = store) v
    LEFT JOIN souqak.product_details d ON d.product_id = v.id;
    IF details IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', details);
END
$$;

COMMIT;
