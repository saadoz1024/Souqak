-- Investors: the three figures of a store that its public page shows too. How many products are in the
-- shop, the average of its ratings with how many there are, and its followers.
-- DRAFT: the number comes at the join. Apply after the investors and store-opening migrations, under
-- the same owner. It adds one function and changes nothing that stands.
--
-- All three are public already, so no group of the consent stands before them. Only stores in the
-- investors' list are answered, and since the store-opening migration that list holds only shops that
-- the public can see: one that never agreed, one that withdrew, one that is closed and one that does
-- not exist are left out alike.
BEGIN;

-- {"stores": [...]}: up to 50, as many as one page of the list holds. Answered in the order asked.
CREATE FUNCTION souqak.investor_shop_figures(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    chosen text[];
BEGIN
    -- The list and the page of a store open with the first right, the comparison with the second.
    IF coalesce(souqak.investor_business('investor.store.read'),
        souqak.investor_business('investor.compare')) IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF jsonb_typeof(wanted->'stores') IS DISTINCT FROM 'array' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'stores', 'error', 'required');
    END IF;
    chosen := ARRAY(SELECT jsonb_array_elements_text(wanted->'stores'));
    IF cardinality(chosen) NOT BETWEEN 1 AND 50
        OR cardinality(chosen) <> (SELECT count(DISTINCT c) FROM unnest(chosen) c) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'field', 'stores', 'error', 'invalid');
    END IF;
    -- Each figure is counted as the public page counts it.
    RETURN jsonb_build_object('outcome', 'ok', 'stores',
        (SELECT coalesce(jsonb_agg(jsonb_build_object('store', c.id,
                'products', (SELECT count(*) FROM souqak.products p WHERE p.merchant_id = c.id AND p.published),
                -- The average is null while nobody has rated. Never the number that stands on a product.
                'rating', r.rating->'average', 'ratings', r.rating->'ratings',
                'followers', souqak.store_followers(c.id)->'followers') ORDER BY c.place), '[]')
            FROM unnest(chosen) WITH ORDINALITY c(id, place)
            CROSS JOIN LATERAL (SELECT souqak.store_rating(c.id) AS rating) r
            WHERE souqak.investor_listed(c.id)));
END
$$;

REVOKE ALL ON FUNCTION souqak.investor_shop_figures(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.investor_shop_figures(jsonb) TO sq_app;

COMMIT;
