-- The database roles of Souqak, for any PostgreSQL 17 server. tools/migrate.mjs applies this on EVERY
-- run, before the migrations, so everything here must be safe to run again. The local pilot has its own
-- files in db/pilot.
--
-- The login that runs it need not be a superuser: on Supabase and Google Cloud SQL nobody gets one. It
-- needs CREATEROLE and must own the database. PostgreSQL makes whoever creates a role a member of it,
-- with ADMIN and without its rights, and that is enough for every GRANT below.
--
-- No login and no password is made here: tools/migrate.mjs does that from the three addresses the app
-- and the worker use. Rights that PUBLIC has on the database and on the schema "public" stay as they
-- are, because Supabase's own services live from them. Nothing of ours is kept in "public".
--
-- Roles belong to the whole server, not to one database. Two systems on one server would share all of
-- these: the website of the one could read the other. So every system, test or real, has a server of its
-- own, and tools/migrate.mjs refuses one where sq_app already has a right on another database.
--
--   sq_owner      owns every schema, table and function. The runner steps into it, nobody signs in as it
--   sq_publish    owns souqak.publish_product, so that this function obeys the row rules
--   sq_app        the website, through one login. It holds the four below it and nothing else
--     sq_guest, sq_member, sq_shopper, sq_accounts
--   sq_worker     the background worker, through a login of its own: file scans, outbox, expiry
--   sq_payments   settles payments and refunds, through a login of its own
-- sq_worker and sq_payments get only the right to connect here. Migrations grant them functions, never a table.
DO $$
DECLARE
    wanted name;
BEGIN
    FOREACH wanted IN ARRAY ARRAY['sq_owner', 'sq_publish', 'sq_guest', 'sq_member', 'sq_shopper',
            'sq_accounts', 'sq_app', 'sq_worker', 'sq_payments'] LOOP
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = wanted) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN', wanted);
        ELSIF EXISTS (SELECT FROM pg_roles WHERE rolname = wanted
                AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
            RAISE EXCEPTION 'Role % exists with more rights than a group role may have (LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION)', wanted;
        END IF;
    END LOOP;
END
$$;

-- Without INHERIT the two owners' rights apply only after an explicit SET ROLE.
GRANT sq_owner TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
GRANT sq_publish TO sq_owner WITH INHERIT FALSE, SET TRUE;
GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;

DO $$
BEGIN
    EXECUTE format('GRANT CREATE ON DATABASE %I TO sq_owner', current_database());
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO sq_app, sq_worker, sq_payments', current_database());
    -- Our groups belong to nothing besides what is written above.
    IF EXISTS (
        SELECT FROM pg_auth_members m
        JOIN pg_roles member ON member.oid = m.member
        JOIN pg_roles held ON held.oid = m.roleid
        WHERE member.rolname IN ('sq_owner', 'sq_publish', 'sq_guest', 'sq_member', 'sq_shopper',
                'sq_accounts', 'sq_app', 'sq_worker', 'sq_payments')
          AND NOT (NOT m.admin_option AND CASE member.rolname
              WHEN 'sq_owner' THEN held.rolname = 'sq_publish' AND NOT m.inherit_option
              WHEN 'sq_app' THEN held.rolname IN ('sq_guest', 'sq_member', 'sq_shopper', 'sq_accounts')
                  AND m.inherit_option AND NOT m.set_option
              ELSE false END)
    ) THEN
        RAISE EXCEPTION 'One of the sq_ roles belongs to more roles, or with more options, than db/roles.sql gives';
    END IF;
END
$$;
