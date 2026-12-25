-- What a list shows of a product and of its store: the real first picture, the number of ratings, whether there is
-- something to choose, the logo and the "verified" mark. The basket, the orders and the store's own list get the same.
-- Also repaired: the search read the rating that stands on the product, which no review ever changes. Its stars, its
-- filter and its order said something else than the page of the product.
-- DRAFT: it gets its number when it is joined, after 2027-01-10-07-one-language.sql. Both change souqak.search_catalog in place.
BEGIN;

-- ---------------------------------------------------------------- A store

-- Souqak has approved its application. A store that somebody entered by hand has none, and shows no mark.
CREATE FUNCTION souqak.store_verified(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM service_private.applications a WHERE a.store_id = store AND a.status = 'approved')
$$;

-- The id of a store picture that a page can really show: it still exists, and the virus scan let it through.
CREATE FUNCTION souqak.shown_store_picture(store text, file_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT f.id FROM souqak.files f
    WHERE f.id = file_id AND f.merchant_id = store AND f.purpose = 'store-picture' AND f.scan = 'clean'
$$;

-- The logo on the published page of the store, or null.
CREATE FUNCTION souqak.store_logo(store text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.shown_store_picture(store, souqak.live_page(store) #>> '{profile,logoFileId}')
$$;

-- What shoppers read of a store, in the list and on its page. New: verified, and only pictures that open.
CREATE OR REPLACE FUNCTION souqak.store_card(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('handle', p.profile->'handle', 'name', p.profile->'name',
        'description', p.profile->'description', 'verified', souqak.store_verified(owner_id),
        'logoFileId', souqak.shown_store_picture(owner_id, p.profile->>'logoFileId'),
        'coverFileId', souqak.shown_store_picture(owner_id, p.profile->>'coverFileId'),
        'rating', souqak.store_rating(owner_id),
        'productCount', (SELECT count(*) FROM souqak.products x WHERE x.merchant_id = owner_id AND x.published),
        'takesOffers', EXISTS (SELECT FROM souqak.store_investment i WHERE i.merchant_id = owner_id AND i.takes_offers))
    FROM (SELECT souqak.live_page(owner_id)->'profile' AS profile) p WHERE p.profile IS NOT NULL
$$;

-- ---------------------------------------------------------------- The picture of a product

-- The first one that the virus scan let through. Of drafts too, so only for people who may read the product.
CREATE FUNCTION souqak.first_picture(product text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT f.id FROM souqak.files f WHERE f.purpose = 'product-picture' AND f.parent_id = product AND f.scan = 'clean'
    ORDER BY f.position, f.id LIMIT 1
$$;

-- The address of the picture that everybody may open: that of the chosen combination, or else the first one. Null when
-- the product is not for sale. Until a store uploads a picture it is the drawing of a sample product, and the server
-- leaves out a drawing that does not exist (lib/product-picture.ts).
CREATE FUNCTION souqak.public_image(product text, option text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce('/api/files/' || coalesce((
            SELECT f.id FROM souqak.product_combinations c JOIN souqak.files f ON f.id = c.picture_id
            WHERE c.id = option AND c.product_id = p.id
                AND f.purpose = 'product-picture' AND f.parent_id = p.id AND f.scan = 'clean'),
        souqak.first_picture(p.id)), '/design/' || p.slug || '.webp')
    FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id WHERE p.id = product AND p.published
$$;

-- The same in the public list. It stands inside the view, because a guest runs the functions of a view with their own
-- rights, and because every page of the shop reads the whole list. Only this column is rewritten.
DO $$
DECLARE
    before text := pg_get_viewdef('souqak.public_catalog'::regclass);
    place text := '((''/design/''::text || p.slug) || ''.webp''::text)';
BEGIN
    IF array_length(string_to_array(before, place), 1) IS DISTINCT FROM 2 THEN
        RAISE EXCEPTION 'Unexpected image in souqak.public_catalog';
    END IF;
    EXECUTE 'CREATE OR REPLACE VIEW souqak.public_catalog WITH (security_barrier = true) AS ' || replace(before, place,
        'coalesce((SELECT ''/api/files/'' || f.id FROM souqak.files f WHERE f.purpose = ''product-picture'' '
        || 'AND f.parent_id = p.id AND f.scan = ''clean'' ORDER BY f.position, f.id LIMIT 1), ' || place || ')');
END
$$;

-- ---------------------------------------------------------------- Lists of products

-- What a list of products shows beside each one: its store, the store's name in both languages, its logo and mark,
-- whether it is sold out, as in public_product: yes or no, never a number, whether there is something to choose, and how
-- many people rated it. In one pass, because sale_line for each combination is slow for a whole list. Only products that
-- are for sale to the public. New columns, so the function is made again.
DROP FUNCTION souqak.public_labels(text[]);
CREATE FUNCTION souqak.public_labels(slugs text[])
RETURNS TABLE (slug text, store_id text, store_ar text, store_en text, sold_out boolean, has_options boolean,
    ratings integer, verified boolean, logo_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH shown AS MATERIALIZED (
        SELECT p.id, p.slug, p.merchant_id, coalesce(st.on_hand - st.held, 0) AS free
        FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
        LEFT JOIN inventory.stock st ON st.product_id = p.id AND st.merchant_id = p.merchant_id
        WHERE p.published AND p.slug = ANY($1)
    ), named AS MATERIALIZED (
        SELECT m.merchant_id, n.name_ar, n.name_en, souqak.store_verified(m.merchant_id) AS verified,
            souqak.store_logo(m.merchant_id) AS logo_id
        FROM (SELECT DISTINCT w.merchant_id FROM shown w) m
        CROSS JOIN LATERAL souqak.order_store_name(m.merchant_id) n
    ), offered AS (
        SELECT c.product_id, max(CASE WHEN o.stock_per_option THEN coalesce(c.on_hand - c.held, 0) ELSE w.free END) AS free
        FROM shown w JOIN souqak.product_combinations c ON c.product_id = w.id AND c.retired_at IS NULL
        CROSS JOIN souqak.option_settings o
        GROUP BY c.product_id
    )
    SELECT w.slug, w.merchant_id, n.name_ar, n.name_en, coalesce(f.free, w.free) < 1, f.product_id IS NOT NULL,
        (SELECT count(*)::integer FROM souqak.reviews r WHERE r.product_id = w.id AND r.hidden_reason IS NULL),
        n.verified, n.logo_id
    FROM shown w JOIN named n ON n.merchant_id = w.merchant_id LEFT JOIN offered f ON f.product_id = w.id
$$;

-- The rest of each function stays exactly as it was reviewed. Only for this file, and gone at its end. A place never
-- spans two lines, because the line ends inside a function are those of the computer that made the database.
CREATE FUNCTION souqak.teach(target regprocedure, place text, new_text text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    before text := pg_get_functiondef(target);
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in %', target;
    END IF;
    EXECUTE replace(before, place, new_text);
END
$$;
REVOKE ALL ON FUNCTION souqak.teach(regprocedure,text,text) FROM PUBLIC;

-- The average of the ratings, as in souqak.public_catalog. A product without one keeps the rating it has.
SELECT souqak.teach('souqak.search_catalog(jsonb)',
    'FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id',
    'FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
        LEFT JOIN (SELECT r.product_id, round(avg(r.stars), 1) AS average FROM souqak.reviews r
            WHERE r.hidden_reason IS NULL GROUP BY r.product_id) v ON v.product_id = p.id');
SELECT souqak.teach('souqak.search_catalog(jsonb)', 'p.rating, p.store_label',
    'coalesce(v.average, p.rating) AS rating, p.store_label');
SELECT souqak.teach('souqak.search_catalog(jsonb)', '''image'', ''/design/'' || s.slug || ''.webp'', ''rating''',
    '''image'', souqak.public_image(s.id, NULL), ''rating''');
SELECT souqak.teach('souqak.search_catalog(jsonb)', '''soldOut'', n.sold_out)',
    '''soldOut'', n.sold_out, ''hasOptions'', n.has_options, ''ratings'', n.ratings,
                ''storeVerified'', n.verified, ''logoFileId'', n.logo_id)');

-- All pictures of one product, and a combination only names one that opens.
SELECT souqak.teach('souqak.public_product(text)', '''sku'', detail.sku,',
    '''sku'', detail.sku, ''pictures'', souqak.product_pictures(product.slug),');
SELECT souqak.teach('souqak.public_product(text)', '''sku'', c.sku, ''pictureId'', c.picture_id,',
    '''sku'', c.sku, ''pictureId'', (SELECT f.id FROM souqak.files f WHERE f.id = c.picture_id
                    AND f.purpose = ''product-picture'' AND f.parent_id = product.id AND f.scan = ''clean''),');

-- What a person saved: the same marks as in the search, from the same place.
SELECT souqak.teach('souqak.list_saved(integer,integer)', 'SELECT s.*, n.name_ar AS store_ar, n.name_en AS store_en',
    'SELECT s.*, n.store_ar, n.store_en, n.sold_out, n.has_options, n.ratings, n.verified, n.logo_id');
SELECT souqak.teach('souqak.list_saved(integer,integer)',
    'FROM part s CROSS JOIN LATERAL souqak.order_store_name(s.merchant_id) n',
    'FROM part s JOIN souqak.public_labels(ARRAY(SELECT x.slug FROM part x)) n ON n.slug = s.slug');
SELECT souqak.teach('souqak.list_saved(integer,integer)', '''image'', s.image) ORDER BY',
    '''image'', s.image, ''soldOut'', s.sold_out, ''hasOptions'', s.has_options, ''ratings'', s.ratings,
            ''storeVerified'', s.verified, ''logoFileId'', s.logo_id) ORDER BY');

-- The store's own list. pictureId is also there for a draft: people of the store open it with their right to read.
-- Not in souqak.product_view: the history of a product compares two of those.
SELECT souqak.teach('souqak.list_products(text,text,text,text,integer,integer)', 'jsonb_build_object(''stock'', f.stock)',
    'jsonb_build_object(''stock'', f.stock, ''pictureId'', souqak.first_picture(p.id),
                        ''sku'', (SELECT d.sku FROM souqak.product_details d WHERE d.product_id = p.id))');

-- ---------------------------------------------------------------- Orders

-- The lines of an order with their pictures. An order keeps none, so it is the picture of today, and null once the
-- product left the shop. The SKU is for the store only, as it is today, to find the goods on the shelf.
-- Not in souqak.order_lines_view: the money lists show those lines too.
CREATE FUNCTION souqak.order_lines_shown(target text, store text, for_store boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_agg(l.line || jsonb_build_object('image',
            souqak.public_image(l.line->>'productId', l.line->>'optionId'))
        || CASE WHEN for_store THEN jsonb_build_object('sku', CASE WHEN l.line->>'optionId' IS NULL
                THEN (SELECT d.sku FROM souqak.product_details d WHERE d.product_id = l.line->>'productId')
                ELSE (SELECT c.sku FROM souqak.product_combinations c WHERE c.id = l.line->>'optionId') END)
            ELSE '{}' END ORDER BY l.place)
    FROM jsonb_array_elements(souqak.order_lines_view(target, store)) WITH ORDINALITY AS l(line, place)
$$;

SELECT souqak.teach('souqak.order_view(text)', 'souqak.order_lines_view(s.order_id, s.merchant_id)',
    'souqak.order_lines_shown(s.order_id, s.merchant_id, false)');
SELECT souqak.teach('souqak.order_view(text)', '''merchantId'', s.merchant_id, ''nameAr''',
    '''merchantId'', s.merchant_id, ''verified'', souqak.store_verified(s.merchant_id),
                    ''logoFileId'', souqak.store_logo(s.merchant_id), ''nameAr''');
SELECT souqak.teach('souqak.store_order_view(text,text)', 'souqak.order_lines_view(s.order_id, s.merchant_id)',
    'souqak.order_lines_shown(s.order_id, s.merchant_id, true)');
-- So that the store never takes a payment of the tests for money.
SELECT souqak.teach('souqak.store_order_view(text,text)', '''paymentMethod'', p.method,',
    '''paymentMethod'', p.method, ''paymentSimulated'', p.provider = ''simulated'',');

-- ---------------------------------------------------------------- The store's own pages

SELECT souqak.teach('service_private.opening_view(text)', '''openedAt'', service_private.utc(s.opened_at),',
    '''openedAt'', service_private.utc(s.opened_at), ''verified'', souqak.store_verified(s.id),');

DROP FUNCTION souqak.teach(regprocedure, text, text);

REVOKE ALL ON FUNCTION souqak.store_verified(text), souqak.shown_store_picture(text,text), souqak.store_logo(text),
    souqak.first_picture(text), souqak.public_image(text,text), souqak.public_labels(text[]),
    souqak.order_lines_shown(text,text,boolean) FROM PUBLIC;
-- public_image answers only about products that are for sale. The basket asks it for its lines.
GRANT EXECUTE ON FUNCTION souqak.public_labels(text[]), souqak.public_image(text,text) TO sq_app;

COMMIT;
