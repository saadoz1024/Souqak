BEGIN;

-- Register the capability without granting it to any existing membership or role.
INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.catalog.export', 'business');

CREATE FUNCTION souqak.export_vendor_products(numbers bigint[], words text, in_status text, from_day date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    first_made timestamptz := from_day::timestamp AT TIME ZONE 'Asia/Riyadh';
    items jsonb;
BEGIN
    IF (EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor' AND s.active)
        AND souqak.allowed(store, 'vendor.order.read')
        AND souqak.allowed(store, 'vendor.catalog.read')
        AND souqak.allowed(store, 'vendor.catalog.export')) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    IF numbers IS NOT NULL AND (cardinality(numbers) NOT BETWEEN 1 AND 100
        OR array_ndims(numbers) <> 1 OR words IS NOT NULL OR in_status IS NOT NULL OR from_day IS NOT NULL) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'numbers', 'error', 'invalid');
    END IF;
    IF in_status IS NOT NULL AND in_status NOT IN ('published', 'waiting', 'draft', 'archived') THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'status', 'error', 'invalid');
    END IF;

    -- Match find_products for filtered exports. An explicit selection may span pages and filters.
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'number', p.number::text, 'nameAr', p.name_ar, 'nameEn', p.name_en,
        'priceMinor', p.price_halalas::text, 'currency', p.currency, 'status', product.state)
        ORDER BY p.number DESC), '[]')
    INTO items
    FROM souqak.products p
    CROSS JOIN LATERAL (SELECT CASE WHEN p.archived_at IS NOT NULL THEN 'archived'
        WHEN p.published THEN 'published' WHEN p.waiting THEN 'waiting' ELSE 'draft' END AS state) product
    WHERE p.merchant_id = store AND (
        (numbers IS NOT NULL AND p.number = ANY(numbers))
        OR (numbers IS NULL
            AND (product.state = in_status OR (in_status IS NULL AND product.state <> 'archived'))
            AND (plain = '' OR position(plain IN souqak.plain_text(p.name_ar)) > 0
                            OR position(plain IN souqak.plain_text(p.name_en)) > 0)
            AND (first_made IS NULL OR EXISTS (
                SELECT FROM souqak.product_history h WHERE h.merchant_id = store AND h.product_id = p.id
                    AND h.action = 'create' AND h.at >= first_made)))
    );
    -- A deleted product and a number from another store both make the selection unavailable.
    IF numbers IS NOT NULL AND jsonb_array_length(items) <> cardinality(numbers) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'items', items);
END
$$;

REVOKE ALL ON FUNCTION souqak.export_vendor_products(bigint[],text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.export_vendor_products(bigint[],text,text,date) TO sq_app;

COMMIT;
