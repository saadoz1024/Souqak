-- The stock of a product without options. Until now only the closed stock screen of the pilot could enter it,
-- so such a product counted as sold out for ever. Apply after the kept drafts, under the same migration owner.
--
-- It is counted where sizes and colours are counted, with the same right (vendor.stock.write or
-- supplier.stock.write) and the same history. A line without an id is the product itself.
BEGIN;

-- Where the goods of a product are counted: with its combinations, or in one number for the product.
CREATE FUNCTION souqak.counts_per_option(target text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.has_options(target) AND (SELECT s.stock_per_option FROM souqak.option_settings s)
$$;
REVOKE ALL ON FUNCTION souqak.counts_per_option(text) FROM PUBLIC;

-- New in the view: stock. Null when the options are counted instead. onHand null: never entered, so not for sale.
-- The rest of the function stays exactly as it was reviewed.
DO $$
DECLARE
    before text := pg_get_functiondef('souqak.product_options_view(text)'::regprocedure);
    place text := '''categoryId'', d.category_id,';
    after text := replace(before, place, $new$'stock', CASE WHEN NOT souqak.counts_per_option(target) THEN coalesce(
            (SELECT jsonb_build_object('onHand', st.on_hand, 'held', st.held, 'stockRevision', st.revision::text)
             FROM inventory.stock st WHERE st.product_id = target),
            '{"onHand": null, "held": 0, "stockRevision": "0"}') END,
        $new$ || place);
BEGIN
    IF after = before THEN
        RAISE EXCEPTION 'Unexpected text in souqak.product_options_view';
    END IF;
    EXECUTE after;
END
$$;

-- A number in stock is nothing that Souqak approves, so counting never sends a product back to be looked at.
CREATE OR REPLACE FUNCTION souqak.shopper_part(view jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_set(view - ARRAY['revision', 'stock', 'stockPerOption', 'sku', 'weightGrams', 'lengthMm', 'widthMm', 'heightMm'],
        '{combinations}', (
        SELECT coalesce(jsonb_agg(x - ARRAY['onHand', 'held', 'stockRevision', 'priceMinor', 'originalPriceMinor', 'sku']
            ORDER BY i), '[]')
        FROM jsonb_array_elements(view->'combinations') WITH ORDINALITY AS given(x, i)))
$$;

-- Sets the counted number of a product without options. seen is the stock version the person was looking at,
-- 0 when nobody has counted yet.
CREATE FUNCTION souqak.count_product_stock(target text, store text, counted bigint, seen bigint, field text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    goods inventory.stock%ROWTYPE;
BEGIN
    IF seen = 0 THEN
        INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES (target, store, counted, 1)
        ON CONFLICT DO NOTHING;
        IF FOUND THEN RETURN; END IF;
    END IF;
    SELECT * INTO goods FROM inventory.stock st WHERE st.product_id = target AND st.merchant_id = store FOR UPDATE;
    -- A sale in between has changed the number that the person corrected.
    IF goods.revision IS DISTINCT FROM seen THEN
        PERFORM souqak.refuse_change(jsonb_build_object('outcome', 'stock_changed',
            'errors', jsonb_build_object(field, 'changed')));
    ELSIF counted < goods.held THEN
        PERFORM souqak.refuse_field(field, 'below_held');
    END IF;
    UPDATE inventory.stock st SET on_hand = counted, revision = st.revision + 1
    WHERE st.product_id = target AND st.merchant_id = store AND st.on_hand <> counted;
END
$$;
REVOKE ALL ON FUNCTION souqak.count_product_stock(text,text,bigint,bigint,text) FROM PUBLIC;

-- New: a line without an id. A product is locked against a change of its options meanwhile, as before.
DO $$
DECLARE
    before text := pg_get_functiondef('souqak.set_option_stock(text,jsonb)'::regprocedure);
    place text := 'IF NOT EXISTS (SELECT FROM souqak.product_combinations c';
    after text := replace(before, place, $new$IF line->>'id' IS NULL THEN
            IF souqak.counts_per_option(target_id) THEN
                PERFORM souqak.refuse_field(format('stock.%s.id', n), 'required');
            END IF;
            PERFORM souqak.count_product_stock(target_id, store, (line->>'onHand')::bigint,
                (line->>'stockRevision')::bigint, format('stock.%s.onHand', n));
            CONTINUE;
        END IF;
        $new$ || place);
BEGIN
    IF after = before THEN
        RAISE EXCEPTION 'Unexpected text in souqak.set_option_stock';
    END IF;
    EXECUTE after;
END
$$;

COMMIT;
