BEGIN;

-- Only isolated fixtures supply consent records until a consent workflow is approved.
CREATE TABLE souqak.watchlist_consents (
    store_id text PRIMARY KEY REFERENCES souqak.stores ON DELETE CASCADE,
    revoked_at timestamptz
);

ALTER TABLE souqak.watchlist_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.watchlist_consents
    FROM PUBLIC, sq_guest, sq_member, sq_shopper, sq_publish, sq_app;

CREATE OR REPLACE FUNCTION souqak.investor_may_see(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM souqak.stores s
        JOIN souqak.watchlist_consents c ON c.store_id = s.id
        WHERE s.id = store AND s.active AND c.revoked_at IS NULL
    )
$$;

COMMIT;
