-- What a signed-in person may read about themselves. Apply after the permissions migration,
-- under the same migration owner.
-- No table is opened. Each function takes no parameter and answers for souqak.request_user()
-- only, so nobody can ask about another person. Both work before a store is chosen.
BEGIN;

-- Active memberships only: a withdrawn one is gone with the next request.
CREATE FUNCTION souqak.my_memberships()
RETURNS TABLE (merchant_id text, store_active boolean, permissions text[], name_ar text, name_en text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT m.merchant_id, s.active, m.permissions, n.name_ar, n.name_en
    FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    CROSS JOIN LATERAL souqak.order_store_name(s.id) n
    WHERE m.user_id = souqak.request_user() AND m.active
    ORDER BY m.merchant_id COLLATE "C"
$$;
REVOKE ALL ON FUNCTION souqak.my_memberships() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.my_memberships() TO sq_member;

-- Empty for everybody who is not active Souqak staff.
CREATE FUNCTION souqak.my_staff_rights() RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce((
        SELECT s.permissions FROM souqak.staff s
        WHERE s.user_id = souqak.request_user() AND s.active), '{}')
$$;
REVOKE ALL ON FUNCTION souqak.my_staff_rights() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.my_staff_rights() TO sq_member;

COMMIT;
