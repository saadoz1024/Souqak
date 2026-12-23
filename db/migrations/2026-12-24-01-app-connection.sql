-- Apply in file-name order, under the same migration owner. No login or password is created here.
-- Later migrations must identify the person with souqak.request_user(), never with
-- principal = session_user: an app person has no database login.
-- Later migrations grant what they add to sq_app alone, never to sq_guest, sq_member or sq_shopper:
-- an older personal login holds those and would pass the server's checks by. tests/old-logins.mjs
-- reads every right from the database and names the few exceptions.
-- The app uses ONE limited login. An administrator provisions it, outside the repository.
-- BEFORE migration 2026-12-24-03, which grants to this role:
--   CREATE ROLE sq_app NOLOGIN;
-- Any time later:
--   GRANT sq_guest, sq_member, sq_shopper TO sq_app WITH INHERIT TRUE, SET FALSE;
--   (and, in the same way, sq_accounts once the accounts migration provides it: functions only)
--   CREATE ROLE <app login> LOGIN PASSWORD '<secret>' IN ROLE sq_app;
--   REVOKE CONNECT ON DATABASE <database> FROM PUBLIC;
--   GRANT CONNECT ON DATABASE <database> TO <app login>;
--   On a Linux server, so that a cancelled statement stops early:
--   ALTER ROLE <app login> SET client_connection_check_interval = '1s';
-- Roles belong to the whole server, so give each environment another login name.
-- lib/server/db.ts refuses any other kind of login.
-- Before an identity that has its own login is changed or removed, set that login to
-- NOLOGIN and end its sessions.
BEGIN;

-- People who sign in through the app have no database login of their own.
ALTER TABLE souqak.identities ALTER COLUMN principal DROP NOT NULL;

-- The single source of "who is asking". Members of sq_app are the trusted server:
-- it names the person for one transaction. Every other login is bound to its own
-- identity and the setting is ignored. Superusers are never treated as the app.
-- USAGE, not MEMBER: whoever creates a role is a member of it, but without its rights.
-- The row rules ask this for every row. So each lookup must use an index, and the language is
-- PL/pgSQL, which plans once for a session: an SQL function is planned again on every call.
CREATE FUNCTION souqak.request_user() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM pg_catalog.pg_roles app, pg_catalog.pg_roles me
               WHERE app.rolname = 'sq_app' AND me.rolname = session_user AND NOT me.rolsuper
                 AND pg_has_role(me.oid, app.oid, 'USAGE')) THEN
        RETURN (SELECT i.user_id FROM souqak.identities i
                WHERE i.user_id = current_setting('souqak.person_id', true));
    END IF;
    RETURN (SELECT i.user_id FROM souqak.identities i WHERE i.principal = session_user);
END
$$;
REVOKE ALL ON FUNCTION souqak.request_user() FROM PUBLIC;

CREATE OR REPLACE FUNCTION souqak.shopper_id() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.request_user()
$$;

-- Rewrite only the identity test in each gate, so the rest of every body stays exactly
-- as reviewed. CREATE OR REPLACE keeps owners and grants. Any gate that does not match
-- the expected text stops the whole migration.
DO $$
DECLARE
    gate regprocedure;
    before text;
    after text;
BEGIN
    FOREACH gate IN ARRAY ARRAY[
        'souqak.allowed(text,text)',
        'dashboard.reader(text,text,text)',
        'inventory.authorized(text,text,text,text)',
        'inventory.adjust_stock(text,text,text,text,text,jsonb)',
        'inventory.lock_basket_stock_permission(text,text,text)',
        'appearance_private.access_draft(text,text,text,bigint,jsonb)',
        'appearance_private.publish_draft(text,text,text,bigint)'
    ]::regprocedure[] LOOP
        before := pg_get_functiondef(gate);
        after := replace(replace(before,
            'i.principal = session_user', 'i.user_id = souqak.request_user()'),
            'r.rolname = i.principal', 'r.rolname = session_user');
        IF after = before OR position('i.principal' IN after) > 0 THEN
            RAISE EXCEPTION 'Unexpected identity check in %', gate;
        END IF;
        EXECUTE after;
    END LOOP;
END
$$;

COMMIT;
