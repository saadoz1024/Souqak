-- The roles of the website's connection, the accounts, the worker and the payments. The pilot runner applies this as
-- the database administrator on EVERY run, before the migrations, on a new and on an existing database:
-- the migration owner may not create roles. So everything here must be safe to run again. No login or
-- password is created here. It only ever adds what is listed, and stops when a role holds more.
DO $$
DECLARE
    wanted name;
BEGIN
    FOREACH wanted IN ARRAY ARRAY['sq_accounts', 'sq_app', 'sq_worker', 'sq_payments'] LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = wanted) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN', wanted);
        ELSIF EXISTS (SELECT FROM pg_roles WHERE rolname = wanted
                AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
            RAISE EXCEPTION 'Role % exists with more rights than a group role may have (LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION)', wanted;
        END IF;
    END LOOP;
END
$$;

GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
GRANT CONNECT ON DATABASE souqak_merchant_pilot TO sq_app, sq_worker, sq_payments;

DO $$
BEGIN
    -- sq_app holds these four, without SET or ADMIN, and the other three hold nothing.
    IF EXISTS (SELECT FROM pg_auth_members
               WHERE (member = 'sq_app'::regrole
                      AND (roleid NOT IN ('sq_guest'::regrole, 'sq_member'::regrole, 'sq_shopper'::regrole, 'sq_accounts'::regrole)
                           OR NOT inherit_option OR set_option OR admin_option))
                  OR member IN ('sq_accounts'::regrole, 'sq_worker'::regrole, 'sq_payments'::regrole)) THEN
        RAISE EXCEPTION 'One of sq_app, sq_accounts, sq_worker and sq_payments belongs to more roles, or with more options, than db/pilot/app-roles.sql gives';
    END IF;
END
$$;
