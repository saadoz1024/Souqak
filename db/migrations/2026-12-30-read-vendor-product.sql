BEGIN;

-- One product of a vendor's store, for the details that the vendor's home opens from its list (VEN-014). It only reads.
-- souqak.read_product also answers a supplier's store, asks for the right to the products alone and gives the history
-- with the people in it, so it is not used here and stays as it is.
-- It asks for a vendor's store and for both rights of that home in the same moment as it reads, so that nothing is
-- answered when one of them was withdrawn after the page had checked them.
-- Every field is named here. The status words are those of product_view, so an archived product opens too.
-- Another store's product, a deleted draft and one that never existed all give the same answer.
CREATE FUNCTION souqak.read_vendor_product(target_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    details jsonb;
BEGIN
    IF (EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor')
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
        -- The names the store gave the category itself. A hidden one needs vendor.taxonomy.read, so its names stay out:
        -- as in public_categories, one under a hidden category is hidden too.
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

REVOKE ALL ON FUNCTION souqak.read_vendor_product(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_vendor_product(text) TO sq_app;

COMMIT;
