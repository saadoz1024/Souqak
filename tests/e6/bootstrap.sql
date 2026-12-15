-- Only in the empty memory-backed test cluster. No login roles or passwords.
CREATE ROLE e6_owner NOLOGIN;
CREATE ROLE sq_publish NOLOGIN;
GRANT sq_publish TO e6_owner WITH INHERIT FALSE, SET TRUE;
GRANT CREATE ON DATABASE postgres TO e6_owner;
CREATE ROLE sq_guest NOLOGIN;
CREATE ROLE sq_member NOLOGIN;
CREATE ROLE e6_guest NOLOGIN IN ROLE sq_guest;
CREATE ROLE e6_alice NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_bob NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_investor NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_files NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_revoked NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_publisher NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_parents NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_supplier NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_factory NOLOGIN IN ROLE sq_member;
CREATE ROLE e6_mismatch NOLOGIN IN ROLE sq_member;

CREATE SCHEMA test;
GRANT USAGE ON SCHEMA test TO e6_owner, sq_guest, sq_member, sq_publish;
CREATE FUNCTION test.ok(passed boolean, label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF passed IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Policy assertion failed: %', label;
    END IF;
END
$$;

-- A positive result under an owner or BYPASSRLS role is not evidence.
CREATE FUNCTION test.check_actor(actor name) RETURNS void
LANGUAGE sql AS $$
    SELECT test.ok(session_user = actor AND current_user = actor AND
                   NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = actor)
                   AND (SELECT count(*) = 7 AND bool_and(row_security_active(c.oid))
                        FROM pg_class c WHERE relnamespace = to_regnamespace('souqak') AND relkind = 'r'),
                   'non-owner with active RLS')
$$;

-- The migration runs with the database creation privilege scoped to schema creation.
SET ROLE e6_owner;
