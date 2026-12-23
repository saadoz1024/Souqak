-- What the older server files need on the app's one connection. Apply after the app connection,
-- dashboard, directory, document and team migrations, under the same owner. No table changes.
-- The row rules and gates that exist still decide what a person sees.
-- Granted to sq_app only: an older personal login holds sq_member, and stays refused as before.
-- So the role sq_app must exist before this file. db/pilot/app-roles.sql makes it for the pilot.
BEGIN;

GRANT USAGE ON SCHEMA dashboard TO sq_app;
GRANT EXECUTE ON FUNCTION dashboard.reader(text,text,text) TO sq_app;
GRANT SELECT ON dashboard.activity TO sq_app;

GRANT USAGE ON SCHEMA directory TO sq_app;
GRANT EXECUTE ON FUNCTION directory.snapshot(text,text,text) TO sq_app;

GRANT USAGE ON SCHEMA document_private TO sq_app;
GRANT SELECT (id) ON document_private.bound_ids TO sq_app;
GRANT SELECT (document_id, merchant_id, order_id, request_id, media_type, bytes, expires_at, retain_until)
    ON document_private.metadata TO sq_app;

-- The person's own place in one store's team, with the version that the stock and document gates
-- compare. Nobody else in the team, no invitation and no history.
CREATE FUNCTION souqak.my_team_place(wanted text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN count(*) = 1 THEN (jsonb_agg(jsonb_build_object(
        'permissions', member->1->'permissions', 'membershipVersion', member->1->'membershipVersion')))->0 END
    FROM team_private.state t
    CROSS JOIN jsonb_array_elements(t.payload->'members') AS members(member)
    WHERE t.merchant_id = wanted AND wanted = current_setting('souqak.merchant_id', true)
      AND member->>0 = souqak.request_user()
      AND EXISTS (SELECT FROM souqak.memberships m
                  WHERE m.user_id = souqak.request_user() AND m.merchant_id = wanted AND m.active)
$$;
REVOKE ALL ON FUNCTION souqak.my_team_place(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.my_team_place(text) TO sq_app;

COMMIT;
