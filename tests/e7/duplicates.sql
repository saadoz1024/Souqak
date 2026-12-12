-- The database reserves the slug even for a draft or a store that is not active.
-- The synthetic array projection only compares visible entries.
DO $$
DECLARE
    candidate text;
BEGIN
    FOREACH candidate IN ARRAY ARRAY['ipad', 'draft-demo', 'inactive-demo']
    LOOP
        BEGIN
            UPDATE souqak.products SET slug = 'watch' WHERE slug = candidate;
            RAISE EXCEPTION 'Duplicate slug unexpectedly allowed for %', candidate;
        EXCEPTION WHEN unique_violation THEN NULL;
        END;
    END LOOP;
END $$;
