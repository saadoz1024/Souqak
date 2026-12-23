-- Tidying up in small steps, and one order for two changes to the same address.
-- Apply after 2026-12-24-07-sign-in-codes.sql, under the same owner. Replaced functions keep their rights.
BEGIN;

-- At most this many rows of each kind in one call, and never a wait for a row that is in use.
-- The rest goes with the next call. Every reader refuses expired rows by itself.
CREATE OR REPLACE FUNCTION auth_private.prune(p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM auth_private.budgets WHERE key IN (SELECT b.key FROM auth_private.budgets b
        WHERE b.ends_at <= p_time ORDER BY b.ends_at LIMIT 5000 FOR UPDATE SKIP LOCKED);
    DELETE FROM auth_private.sessions WHERE key IN (SELECT s.key FROM auth_private.sessions s
        WHERE s.expires_at <= p_time ORDER BY s.expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED);
    DELETE FROM auth_private.recoveries WHERE digest IN (SELECT r.digest FROM auth_private.recoveries r
        WHERE r.expires_at <= p_time ORDER BY r.expires_at LIMIT 5000 FOR UPDATE SKIP LOCKED);
    DELETE FROM auth_private.accounts WHERE id IN (SELECT a.id FROM auth_private.accounts a
        WHERE a.confirm_expires <= p_time ORDER BY a.confirm_expires LIMIT 5000 FOR UPDATE SKIP LOCKED);
$$;

-- confirm and apply_change both give an address to an account and touch every account that waits for
-- it. Whoever comes second waits here, before holding any row, so they can never wait for each other.
CREATE FUNCTION auth_private.lock_address(p_email text)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('auth_private.address:' || p_email, 0))
$$;
REVOKE ALL ON FUNCTION auth_private.lock_address(text) FROM PUBLIC;

-- Anybody can register any address, so a registration that nobody has confirmed takes nothing away:
-- it neither blocks nor ends a change to that address. The confirmed one does, in confirm.
DROP FUNCTION auth_private.taken(text, bigint);
CREATE OR REPLACE FUNCTION auth_private.claim(p_email text, p_id text, p_salt bytea, p_hash bytea,
    p_n integer, p_r integer, p_p integer, p_digest text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO auth_private.accounts
        (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p, confirm_digest, confirm_expires)
    SELECT p_id, p_email, p_salt, p_hash, p_n, p_r, p_p, p_digest, p_expires
    WHERE NOT EXISTS (SELECT FROM auth_private.accounts a
        WHERE a.email_key = p_email AND a.confirm_digest IS NULL)
$$;

CREATE OR REPLACE FUNCTION auth_private.confirm(p_digest text, p_time bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    target text;
    address text;
BEGIN
    SELECT a.email_key INTO address FROM auth_private.accounts a WHERE a.confirm_digest = p_digest;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    PERFORM auth_private.lock_address(address);
    BEGIN
        UPDATE auth_private.accounts SET confirm_digest = NULL, confirm_expires = NULL
        WHERE confirm_digest = p_digest AND confirm_expires > p_time
        RETURNING id INTO target;
    EXCEPTION WHEN unique_violation THEN
        RETURN false;
    END;
    IF target IS NULL THEN
        RETURN false;
    END IF;
    -- A proof must never revive if the address is given away and later freed.
    UPDATE auth_private.accounts
    SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE change_target = address;
    -- A confirmed person exists for the row rules. No membership or role is granted here.
    INSERT INTO souqak.identities (user_id, principal) VALUES (target, NULL) ON CONFLICT DO NOTHING;
    RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION auth_private.set_change(p_id text, p_change_version integer, p_session text,
    p_target text, p_digest text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.accounts a
    SET change_version = a.change_version + 1, change_session = p_session,
        change_target = p_target, change_digest = p_digest, change_expires = p_expires
    FROM auth_private.sessions s
    WHERE a.id = p_id AND a.change_version = p_change_version AND s.key = p_session
      AND s.account_id = a.id AND s.version = a.version AND s.expires_at > p_time
      AND NOT EXISTS (SELECT FROM auth_private.accounts o
          WHERE o.email_key = p_target AND o.confirm_digest IS NULL)
$$;

CREATE OR REPLACE FUNCTION auth_private.apply_change(p_session text, p_digest text, p_time bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text;
    target text;
BEGIN
    SELECT a.change_target INTO target
    FROM auth_private.sessions s JOIN auth_private.accounts a ON a.id = s.account_id
    WHERE s.key = p_session AND a.change_digest = p_digest;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    PERFORM auth_private.lock_address(target);
    -- Everything is checked again, because it may have changed during the wait.
    SELECT a.id INTO owner_id
    FROM auth_private.sessions s
    JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
    WHERE s.key = p_session AND s.expires_at > p_time AND a.change_session = p_session
      AND a.change_digest = p_digest AND a.change_expires > p_time AND a.change_target = target
    FOR UPDATE OF a;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    BEGIN
        UPDATE auth_private.accounts SET email_key = target, version = version + 1,
            change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
        WHERE id = owner_id;
    EXCEPTION WHEN unique_violation THEN
        RETURN false;
    END;
    DELETE FROM auth_private.sessions WHERE account_id = owner_id;
    UPDATE auth_private.accounts
    SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE change_target = target;
    RETURN true;
END
$$;
COMMIT;
