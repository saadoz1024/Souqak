-- A logo or cover that was deleted after the store page was saved never goes out as a dead id. Apply after the
-- website pages, under the same migration owner.
BEGIN;

-- Both ways out pass here: the store page published by itself, and the first publication of the website.
-- An older version may still be shown again. Its missing picture is an empty place, see store_card.
-- The rest of the function stays exactly as it was reviewed.
DO $$
DECLARE
    before text := pg_get_functiondef('souqak.go_live(text,bigint,text)'::regprocedure);
    place text := 'refusal := souqak.handle_refusal(owner_id, wanted);';
    after text := replace(before, place, $new$IF action = 'publish' THEN
        SELECT min(n.name) INTO refusal FROM unnest(ARRAY['logoFileId', 'coverFileId']) n(name)
        WHERE page #>> ARRAY['profile', n.name] IS NOT NULL
          AND souqak.store_picture(owner_id, page #>> ARRAY['profile', n.name]) IS NULL;
        IF refusal IS NOT NULL THEN
            RETURN jsonb_build_object('outcome', 'wrong', 'field', 'profile.' || refusal);
        END IF;
    END IF;
    $new$ || place);
BEGIN
    IF after = before THEN
        RAISE EXCEPTION 'Unexpected text in souqak.go_live';
    END IF;
    EXECUTE after;
END
$$;

-- The id of a store picture while the file exists and belongs to the store, otherwise null.
CREATE FUNCTION souqak.store_picture(owner_id text, file_id text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT f.id FROM souqak.files f
    WHERE f.id = file_id AND f.merchant_id = owner_id AND f.purpose = 'store-picture'
$$;
REVOKE ALL ON FUNCTION souqak.store_picture(text,text) FROM PUBLIC;

-- What shoppers read of a store, in the list and on its page. New: only pictures that still exist.
CREATE OR REPLACE FUNCTION souqak.store_card(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('handle', p.profile->'handle', 'name', p.profile->'name',
        'description', p.profile->'description',
        'logoFileId', souqak.store_picture(owner_id, p.profile->>'logoFileId'),
        'coverFileId', souqak.store_picture(owner_id, p.profile->>'coverFileId'), 'rating', souqak.store_rating(owner_id),
        'productCount', (SELECT count(*) FROM souqak.products x WHERE x.merchant_id = owner_id AND x.published),
        'takesOffers', EXISTS (SELECT FROM souqak.store_investment i WHERE i.merchant_id = owner_id AND i.takes_offers))
    FROM (SELECT souqak.live_page(owner_id)->'profile' AS profile) p WHERE p.profile IS NOT NULL
$$;

COMMIT;
