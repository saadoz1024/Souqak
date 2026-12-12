BEGIN;
SET LOCAL SESSION AUTHORIZATION e6_guest;
SELECT test.check_actor('e6_guest');
SET LOCAL souqak.merchant_id = 'merchant-a';
SET LOCAL souqak.user_id = 'user-a';
SELECT test.ok(ARRAY(SELECT slug FROM souqak.public_catalog ORDER BY slug) = ARRAY['cup','lamp'],
               'only published products of active stores');
SELECT test.ok((SELECT count(*) FROM souqak.public_catalog WHERE name_en IN ('bowl','desk','bag')) = 0,
               'hidden-only search');
SELECT test.ok((SELECT count(*) FROM souqak.public_catalog WHERE name_ar LIKE U&'%\0643\0648\0628%') = 2,
               'Arabic search counts only visible rows');
SELECT test.ok((SELECT image = '/design/cup.webp' AND price_halalas = 1200
                FROM souqak.public_catalog WHERE slug = 'cup'), 'public detail');
SELECT test.ok(NOT EXISTS (SELECT FROM souqak.public_catalog WHERE slug = 'desk'), 'inactive detail');
SELECT test.ok(ARRAY(SELECT column_name::text FROM information_schema.columns
                     WHERE table_schema = 'souqak' AND table_name = 'public_catalog' ORDER BY column_name) =
  ARRAY['brand','category','description_ar','description_en','image','name_ar','name_en',
        'original_halalas','price_halalas','rating','slug','store_label'], 'guest field allowlist');
DO $$
DECLARE
    relation text;
BEGIN
    FOREACH relation IN ARRAY ARRAY['identities','memberships','stores','products','orders','requests','documents']
    LOOP
        BEGIN
            EXECUTE format('SELECT 1 FROM souqak.%I', relation);
            RAISE EXCEPTION 'guest read of %', relation;
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
    END LOOP;
    BEGIN
        UPDATE souqak.products SET published = true;
        RAISE EXCEPTION 'guest write';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM souqak.publish_product('p2');
        RAISE EXCEPTION 'guest publication';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM souqak.order_count();
        RAISE EXCEPTION 'guest metric access';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
END $$;
ROLLBACK;
