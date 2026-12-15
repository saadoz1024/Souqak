-- Apply after directory-consent as the same owner. Synthetic profiles only.
BEGIN;
LOCK TABLE souqak.stores, directory.profiles IN ACCESS EXCLUSIVE MODE;

-- Reserve each slug permanently to one namespace, even after rename/deletion.
-- The primary key arbitrates concurrent writers in either order.
CREATE TABLE directory.identifiers (
    id text PRIMARY KEY,
    is_store boolean NOT NULL
);
ALTER TABLE directory.identifiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON directory.identifiers FROM PUBLIC;
INSERT INTO directory.identifiers SELECT id,true FROM souqak.stores;

-- Neither side of an ambiguous legacy public pair inherits approval.
WITH ambiguous AS (
    SELECT item->>'id' AS id FROM directory.profiles GROUP BY 1 HAVING count(*) > 1
    UNION ALL SELECT id FROM souqak.stores
)
UPDATE directory.profiles
SET profile=jsonb_set(profile,'{id}',to_jsonb(gen_random_uuid()::text)), listed=false
WHERE item->>'id' IN (SELECT id FROM ambiguous);

CREATE UNIQUE INDEX directory_global_id ON directory.profiles ((item->>'id'));
INSERT INTO directory.identifiers SELECT item->>'id',false FROM directory.profiles;

CREATE FUNCTION directory.reserve_identifier() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store boolean := TG_TABLE_SCHEMA='souqak';
    slug text;
BEGIN
    IF store THEN
        slug := NEW.id;
        IF TG_OP='UPDATE' AND OLD.id=slug THEN RETURN NULL; END IF;
    ELSE
        slug := NEW.item->>'id';
        IF TG_OP='UPDATE' AND OLD.item->>'id'=slug THEN RETURN NULL; END IF;
    END IF;
    INSERT INTO directory.identifiers AS held VALUES (slug,store)
    ON CONFLICT (id) DO UPDATE SET is_store=excluded.is_store
        WHERE held.is_store=excluded.is_store;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Identifier reserved' USING ERRCODE='23505';
    END IF;
    RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION directory.reserve_identifier() FROM PUBLIC;
CREATE TRIGGER reserve_store AFTER INSERT OR UPDATE ON souqak.stores
    FOR EACH ROW EXECUTE FUNCTION directory.reserve_identifier();
CREATE TRIGGER reserve_profile AFTER INSERT OR UPDATE ON directory.profiles
    FOR EACH ROW EXECUTE FUNCTION directory.reserve_identifier();

ALTER TABLE directory.profiles ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN approved_revision uuid;
UPDATE directory.profiles SET approved_revision=revision WHERE listed;
ALTER TABLE directory.profiles ADD CONSTRAINT exact_consent CHECK (
    (listed AND approved_revision IS NOT NULL AND approved_revision=revision)
    OR (NOT listed AND approved_revision IS NULL)
);

-- Trusted curator reads profile + revision together, then separately sets
-- listed=true and approved_revision=<that reviewed UUID>. Never fetch a
-- fresh UUID on behalf of a stale decision. Opt-out also retires the UUID.
CREATE FUNCTION directory.review_profile() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP='INSERT' OR (NEW.profile,NEW.kind,NEW.merchant_id)
        IS DISTINCT FROM (OLD.profile,OLD.kind,OLD.merchant_id)
        OR (OLD.listed AND NOT NEW.listed) THEN
        NEW.revision := gen_random_uuid();
        NEW.listed := false;
        NEW.approved_revision := NULL;
    ELSE
        NEW.revision := OLD.revision;
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION directory.review_profile() FROM PUBLIC;
CREATE TRIGGER review_profile BEFORE INSERT OR UPDATE ON directory.profiles
    FOR EACH ROW EXECUTE FUNCTION directory.review_profile();

-- Unchanged read API compares two READ COMMITTED snapshots. A withdrawal
-- committed after the last snapshot can still leave that response visible.
-- The actor check after release does not provide cross-transaction atomicity.
COMMIT;
