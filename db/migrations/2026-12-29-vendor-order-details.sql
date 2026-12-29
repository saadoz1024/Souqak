BEGIN;

-- One paid part of a store's order, for the details that the vendor's home opens from its list. It only reads.
-- Every field is named here, and none is about the customer: no name, address, phone, email, delivery, payment, coupon or
-- history. souqak.store_order_view gives a store more than that, so it is not used.
-- Another store's order, an unpaid one and one that never existed all give the same answer.
CREATE FUNCTION souqak.read_store_order_details(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    details jsonb;
BEGIN
    -- The home needs both rights in an active store, so losing any of them while the page is being made refuses this too.
    -- allowed() does not look at the store itself for these two rights.
    IF (souqak.allowed(store, 'vendor.order.read') AND souqak.allowed(store, 'vendor.catalog.read')
        AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.active)) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT jsonb_build_object(
        'id', s.order_id, 'number', '#' || upper(s.order_id), 'status', s.status,
        'placedAt', souqak.order_time(s.placed_at), 'currency', s.currency,
        -- Of this store's part, never of the whole order.
        'itemsMinor', s.items_minor, 'discountMinor', s.discount_minor, 'shippingMinor', s.shipping_minor,
        'taxMinor', s.tax_minor, 'totalMinor', s.total_minor,
        -- amountMinor is the price times the pieces. The discount of the order is not taken off a line.
        'lines', (SELECT jsonb_agg(jsonb_build_object(
                'line', l.line, 'nameAr', l.name_ar, 'nameEn', l.name_en,
                'optionAr', l.option_ar, 'optionEn', l.option_en, 'quantity', l.quantity,
                'unitPriceMinor', l.unit_price_minor, 'amountMinor', l.unit_price_minor * l.quantity) ORDER BY l.line)
            FROM souqak.shopper_order_lines l WHERE l.order_id = s.order_id AND l.merchant_id = store))
    INTO details
    FROM souqak.shopper_order_stores s
    WHERE s.order_id = target AND s.merchant_id = store AND s.status <> 'unpaid';
    IF details IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'order', details);
END
$$;

REVOKE ALL ON FUNCTION souqak.read_store_order_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.read_store_order_details(text) TO sq_app;

COMMIT;
