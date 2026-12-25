-- One language is enough for the words of a manufacturing request and of a production step (the plan's decision 2).
-- The other language stays out of the row. Nobody copies one into the other. Apply after the bookings, under the same
-- migration owner.
--
-- The rule only becomes looser: every saved row keeps it, and the running server, which still asks for both languages,
-- saves as before.
BEGIN;

CREATE OR REPLACE FUNCTION manufacturing.is_label(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(v) = 'object' THEN v <> '{}' AND v - 'ar' - 'en' = '{}'
        -- A language that is there says something. An empty one is left out, not kept as "".
        AND (NOT v ? 'ar' OR jsonb_typeof(v->'ar') = 'string' AND btrim(v->>'ar') <> '' AND length(v->>'ar') <= 120)
        AND (NOT v ? 'en' OR jsonb_typeof(v->'en') = 'string' AND btrim(v->>'en') <> '' AND length(v->>'en') <= 120)
    ELSE false END
$$;

COMMIT;
