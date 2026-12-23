-- Permanent accounts, sessions and one-time codes. Apply after
-- 2026-12-24-01-app-connection.sql, which lets an identity have no database principal.
-- Provision the NOLOGIN role sq_accounts before applying, and grant it to sq_app
-- only. It may run these functions and nothing else: no
-- table access, so password hashes cannot be listed or read by another route.
-- Times are milliseconds from the app's clock. Addresses, codes and session
-- tokens arrive already hashed.
BEGIN;

-- Every confirmed account may keep its own basket. The same name is in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES ('shopper.basket.own', 'shopper');
CREATE SCHEMA auth_private;
REVOKE ALL ON SCHEMA auth_private FROM PUBLIC;

CREATE TABLE auth_private.accounts (
    id text PRIMARY KEY CHECK (id ~ '^[a-f0-9-]{36}$'),
    email_key text NOT NULL UNIQUE CHECK (email_key ~ '^[a-f0-9]{64}$'),
    salt bytea NOT NULL CHECK (octet_length(salt) >= 16),
    hash bytea NOT NULL CHECK (octet_length(hash) = 64),
    kdf_n integer NOT NULL CHECK (kdf_n >= 32768),
    kdf_r integer NOT NULL CHECK (kdf_r >= 8),
    kdf_p integer NOT NULL CHECK (kdf_p >= 1),
    version integer NOT NULL DEFAULT 0,
    confirm_digest text UNIQUE CHECK (confirm_digest ~ '^[a-f0-9]{64}$'),
    confirm_expires bigint,
    recovery_digest text UNIQUE CHECK (recovery_digest ~ '^[a-f0-9]{64}$'),
    recovery_expires bigint,
    change_version integer NOT NULL DEFAULT 0,
    change_session text CHECK (change_session ~ '^[a-f0-9]{64}$'),
    change_target text CHECK (change_target ~ '^[a-f0-9]{64}$'),
    change_digest text CHECK (change_digest ~ '^[a-f0-9]{64}$'),
    change_expires bigint
);
CREATE TABLE auth_private.sessions (
    key text PRIMARY KEY CHECK (key ~ '^[a-f0-9]{64}$'),
    account_id text NOT NULL REFERENCES auth_private.accounts ON DELETE CASCADE,
    version integer NOT NULL,
    expires_at bigint NOT NULL
);
CREATE INDEX sessions_by_account ON auth_private.sessions (account_id);
CREATE TABLE auth_private.budgets (
    key text PRIMARY KEY,
    ends_at bigint NOT NULL,
    tries integer NOT NULL
);
-- For the occasional prune.
CREATE INDEX budgets_by_end ON auth_private.budgets (ends_at);
CREATE INDEX sessions_by_expiry ON auth_private.sessions (expires_at);
CREATE INDEX unconfirmed_by_expiry ON auth_private.accounts (confirm_expires)
    WHERE confirm_expires IS NOT NULL;
ALTER TABLE auth_private.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_private.budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA auth_private FROM PUBLIC;

CREATE FUNCTION auth_private.throttle(p_key text, p_limit integer, p_window bigint, p_time bigint)
RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO auth_private.budgets AS b VALUES (p_key, p_time + p_window, 1)
    ON CONFLICT (key) DO UPDATE SET
        ends_at = CASE WHEN b.ends_at <= p_time THEN p_time + p_window ELSE b.ends_at END,
        tries = CASE WHEN b.ends_at <= p_time THEN 1 ELSE least(b.tries, p_limit) + 1 END
    RETURNING CASE WHEN tries > p_limit THEN ends_at - p_time END
$$;

CREATE FUNCTION auth_private.prune(p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM auth_private.budgets WHERE ends_at <= p_time;
    DELETE FROM auth_private.sessions WHERE expires_at <= p_time;
    DELETE FROM auth_private.accounts WHERE confirm_expires <= p_time;
$$;

-- Pruning only tidies up: every reader refuses expired rows by itself.
CREATE FUNCTION auth_private.by_email(p_email text, p_time bigint)
RETURNS TABLE (id text, salt bytea, hash bytea, kdf_n integer, kdf_r integer, kdf_p integer,
    confirmed boolean, version integer, change_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id, a.salt, a.hash, a.kdf_n, a.kdf_r, a.kdf_p,
        a.confirm_digest IS NULL, a.version, a.change_version
    FROM auth_private.accounts a
    WHERE a.email_key = p_email AND (a.confirm_expires IS NULL OR a.confirm_expires > p_time)
$$;

CREATE FUNCTION auth_private.by_code(p_purpose text, p_digest text, p_time bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id FROM auth_private.accounts a
    WHERE (p_purpose = 'confirmation' AND a.confirm_digest = p_digest AND a.confirm_expires > p_time)
       OR (p_purpose = 'recovery' AND a.recovery_digest = p_digest AND a.recovery_expires > p_time)
$$;

CREATE FUNCTION auth_private.claim(p_email text, p_id text, p_salt bytea, p_hash bytea,
    p_n integer, p_r integer, p_p integer, p_digest text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    DELETE FROM auth_private.accounts WHERE email_key = p_email AND confirm_expires <= p_time;
    INSERT INTO auth_private.accounts
        (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p, confirm_digest, confirm_expires)
    VALUES (p_id, p_email, p_salt, p_hash, p_n, p_r, p_p, p_digest, p_expires)
    ON CONFLICT (email_key) DO NOTHING;
    IF FOUND THEN
        -- A proof must never revive if the address is claimed and later freed.
        UPDATE auth_private.accounts
        SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
        WHERE change_target = p_email;
    END IF;
END
$$;

-- A second caller waits on the row lock, then matches nothing: a code works once.
CREATE FUNCTION auth_private.confirm(p_digest text, p_time bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
    UPDATE auth_private.accounts SET confirm_digest = NULL, confirm_expires = NULL
    WHERE confirm_digest = p_digest AND confirm_expires > p_time
    RETURNING id INTO target;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    -- A confirmed person exists for the row rules. No membership or role is granted here.
    INSERT INTO souqak.identities (user_id, principal) VALUES (target, NULL) ON CONFLICT DO NOTHING;
    RETURN true;
END
$$;

CREATE FUNCTION auth_private.set_recovery(p_id text, p_version integer, p_digest text, p_expires bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.accounts SET recovery_digest = p_digest, recovery_expires = p_expires
    WHERE id = p_id AND version = p_version AND confirm_digest IS NULL
$$;

CREATE FUNCTION auth_private.reset(p_digest text, p_time bigint, p_salt bytea, p_hash bytea,
    p_n integer, p_r integer, p_p integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
    UPDATE auth_private.accounts SET salt = p_salt, hash = p_hash, kdf_n = p_n, kdf_r = p_r,
        kdf_p = p_p, version = version + 1, recovery_digest = NULL, recovery_expires = NULL,
        change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE recovery_digest = p_digest AND recovery_expires > p_time
    RETURNING id INTO target;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    -- The raised version already ends these. Deleting them only tidies up.
    DELETE FROM auth_private.sessions WHERE account_id = target;
    RETURN true;
END
$$;

-- The share lock and version check stop a sign-in that raced a password reset.
CREATE FUNCTION auth_private.create_session(p_key text, p_id text, p_version integer, p_expires bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO auth_private.sessions
    SELECT p_key, a.id, a.version, p_expires FROM auth_private.accounts a
    WHERE a.id = p_id AND a.version = p_version AND a.confirm_digest IS NULL
    FOR SHARE;
    RETURN FOUND;
END
$$;

CREATE FUNCTION auth_private.session(p_key text)
RETURNS TABLE (account_id text, expires_at bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT s.account_id, s.expires_at FROM auth_private.sessions s
    JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
    WHERE s.key = p_key
$$;

CREATE FUNCTION auth_private.end_session(p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.accounts
    SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE change_session = p_key;
    DELETE FROM auth_private.sessions WHERE key = p_key;
$$;

CREATE FUNCTION auth_private.owner(p_key text, p_time bigint)
RETURNS TABLE (id text, salt bytea, hash bytea, kdf_n integer, kdf_r integer, kdf_p integer,
    confirmed boolean, version integer, change_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id, a.salt, a.hash, a.kdf_n, a.kdf_r, a.kdf_p, true, a.version, a.change_version
    FROM auth_private.sessions s
    JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
    WHERE s.key = p_key AND s.expires_at > p_time
$$;

CREATE FUNCTION auth_private.set_change(p_id text, p_change_version integer, p_session text,
    p_target text, p_digest text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.accounts a
    SET change_version = a.change_version + 1, change_session = p_session,
        change_target = p_target, change_digest = p_digest, change_expires = p_expires
    FROM auth_private.sessions s
    WHERE a.id = p_id AND a.change_version = p_change_version AND s.key = p_session
      AND s.account_id = a.id AND s.version = a.version AND s.expires_at > p_time
      AND NOT EXISTS (SELECT FROM auth_private.accounts o WHERE o.email_key = p_target
          AND (o.confirm_expires IS NULL OR o.confirm_expires > p_time))
$$;

CREATE FUNCTION auth_private.apply_change(p_session text, p_digest text, p_time bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    owner_id text;
    target text;
BEGIN
    SELECT a.id, a.change_target INTO owner_id, target
    FROM auth_private.sessions s
    JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
    WHERE s.key = p_session AND s.expires_at > p_time AND a.change_session = p_session
      AND a.change_digest = p_digest AND a.change_expires > p_time
    FOR UPDATE OF a;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    DELETE FROM auth_private.accounts WHERE email_key = target AND confirm_expires <= p_time;
    BEGIN
        UPDATE auth_private.accounts SET email_key = target, version = version + 1,
            recovery_digest = NULL, recovery_expires = NULL, change_session = NULL,
            change_target = NULL, change_digest = NULL, change_expires = NULL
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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth_private FROM PUBLIC;
-- A missing role stops the migration. A skipped grant would be recorded as done and never made.
GRANT USAGE ON SCHEMA auth_private TO sq_accounts;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth_private TO sq_accounts;
COMMIT;
