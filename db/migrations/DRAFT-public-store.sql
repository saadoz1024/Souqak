-- DRAFT of T3.7: the lead gives it a number and puts it into db/pilot/migrations.json. Apply after the store pictures
-- (2026-12-28), under the same migration owner.
--
-- What the public page of a store still needed: the id of the store, to follow it and to list its products, whether
-- the reader follows it, and a picture for each of its categories. Nothing here opens anything new: the page stays
-- closed until SOUQAK_PUBLIC_STORES is on, and an id of a store already goes out with every product of it.
BEGIN;

-- The newest product of a store in one category: the picture of a category card. "New" is the first publication, as in
-- souqak.public_arrivals. A product from before that history comes last.
CREATE FUNCTION souqak.category_image(owner_id text, in_category text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT c.image FROM souqak.products p JOIN souqak.public_catalog c ON c.slug = p.slug
    WHERE p.merchant_id = owner_id AND p.category = in_category AND p.published
    ORDER BY (SELECT min(h.at) FROM souqak.product_history h
        WHERE h.product_id = p.id AND h.merchant_id = p.merchant_id AND h.action = 'publish') DESC NULLS LAST, p.slug
    LIMIT 1
$$;
REVOKE ALL ON FUNCTION souqak.category_image(text,text) FROM PUBLIC;

-- As of 2026-12-27, and new: id, followed, and the picture of each category.
CREATE OR REPLACE FUNCTION souqak.public_store(wanted text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text := souqak.store_of_handle(wanted);
    page jsonb := souqak.live_page(owner_id);
    reader text := souqak.request_user();
BEGIN
    IF page IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'store', souqak.store_card(owner_id) || jsonb_build_object(
        'id', owner_id,
        -- Null for a guest: nobody is asked, which is not the same as "no".
        'followed', CASE WHEN reader IS NOT NULL THEN EXISTS (SELECT FROM souqak.shopper_follows f
            WHERE f.account_id = reader AND f.store_id = owner_id) END,
        'contact', page #> '{profile,contact}', 'hours', page #> '{profile,hours}',
        'policies', page #> '{profile,policies}',
        'categories', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.category, 'productCount', c.held,
                    'image', souqak.category_image(owner_id, c.category))
                ORDER BY c.held DESC, c.category), '[]')
            FROM (SELECT p.category, count(*) AS held FROM souqak.products p
                  WHERE p.merchant_id = owner_id AND p.published GROUP BY p.category) c),
        'branchCount', (SELECT count(*) FROM souqak.store_locations l
            WHERE l.merchant_id = owner_id AND l.published)));
END
$$;
REVOKE ALL ON FUNCTION souqak.public_store(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.public_store(text) TO sq_app;

COMMIT;
