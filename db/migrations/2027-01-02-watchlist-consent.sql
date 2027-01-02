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

CREATE OR REPLACE FUNCTION souqak.list_watched(page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := souqak.heart_business('investor.watchlist.own');
    result jsonb;
BEGIN
    IF business IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT h.target_id, h.added_at FROM souqak.business_hearts h
        WHERE h.account_id = souqak.request_user() AND h.merchant_id = business AND h.kind = 'investment'
    ), shown AS (
        SELECT m.target_id, m.added_at, s.label FROM mine m
        JOIN souqak.stores s ON s.id = m.target_id WHERE souqak.investor_may_see(m.target_id)
    ), part AS (
        SELECT * FROM shown ORDER BY added_at DESC, target_id LIMIT size OFFSET (page - 1) * size
    ), choices AS (
        SELECT s.id, s.label FROM souqak.watchlist_consents c
        JOIN souqak.stores s ON s.id = c.store_id
        WHERE s.label IS NOT NULL AND souqak.investor_may_see(s.id)
          AND NOT EXISTS (SELECT FROM mine m WHERE m.target_id = s.id)
        ORDER BY s.label COLLATE "C", s.id LIMIT 500
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'size', size,
        'total', (SELECT count(*) FROM shown),
        'hidden', (SELECT count(*) FROM mine) - (SELECT count(*) FROM shown),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('store', s.target_id, 'name', s.label,
            'addedAt', souqak.utc_text(s.added_at)) ORDER BY s.added_at DESC, s.target_id) FROM part s), '[]'),
        'choices', coalesce((SELECT jsonb_agg(jsonb_build_object('store', c.id, 'name', c.label)
            ORDER BY c.label COLLATE "C", c.id) FROM choices c), '[]')) INTO result;
    RETURN result;
END
$$;

COMMIT;
