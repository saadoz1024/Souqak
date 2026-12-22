-- Codes that belong to one request each. Apply after the accounts migration, under the same owner.
-- A registration keeps its own password and its own code, so an unconfirmed one never stands in the
-- way of the next, and a code confirms only the password that was typed with it. A new recovery code
-- leaves the earlier ones alone; using one ends them all.
BEGIN;

-- Several registrations may wait for one address. Only one account can be confirmed there.
ALTER TABLE auth_private.accounts DROP CONSTRAINT accounts_email_key_key;
CREATE UNIQUE INDEX accounts_confirmed_email ON auth_private.accounts (email_key) WHERE confirm_digest IS NULL;
CREATE INDEX accounts_by_email ON auth_private.accounts (email_key);

-- A code counts only for the version it was made for, so a new password or address ends it.
-- The columns recovery_digest and recovery_expires of accounts are no longer used.
CREATE TABLE auth_private.recoveries (
    digest text PRIMARY KEY CHECK (digest ~ '^[a-f0-9]{64}$'),
    account_id text NOT NULL REFERENCES auth_private.accounts ON DELETE CASCADE,
    version integer NOT NULL,
    expires_at bigint NOT NULL
);
CREATE INDEX recoveries_by_account ON auth_private.recoveries (account_id);
CREATE INDEX recoveries_by_expiry ON auth_private.recoveries (expires_at);
ALTER TABLE auth_private.recoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_private.recoveries FROM PUBLIC;

CREATE OR REPLACE FUNCTION auth_private.prune(p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM auth_private.budgets WHERE ends_at <= p_time;
    DELETE FROM auth_private.sessions WHERE expires_at <= p_time;
    DELETE FROM auth_private.recoveries WHERE expires_at <= p_time;
    DELETE FROM auth_private.accounts WHERE confirm_expires <= p_time;
$$;

-- The confirmed account at this address. `confirmed` is therefore always true.
CREATE OR REPLACE FUNCTION auth_private.by_email(p_email text, p_time bigint)
RETURNS TABLE (id text, salt bytea, hash bytea, kdf_n integer, kdf_r integer, kdf_p integer,
    confirmed boolean, version integer, change_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id, a.salt, a.hash, a.kdf_n, a.kdf_r, a.kdf_p, true, a.version, a.change_version
    FROM auth_private.accounts a
    WHERE a.email_key = p_email AND a.confirm_digest IS NULL
$$;

-- Whether an account or a waiting registration has this address.
CREATE FUNCTION auth_private.taken(p_email text, p_time bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM auth_private.accounts a
        WHERE a.email_key = p_email AND (a.confirm_expires IS NULL OR a.confirm_expires > p_time))
$$;

CREATE OR REPLACE FUNCTION auth_private.claim(p_email text, p_id text, p_salt bytea, p_hash bytea,
    p_n integer, p_r integer, p_p integer, p_digest text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO auth_private.accounts
        (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p, confirm_digest, confirm_expires)
    SELECT p_id, p_email, p_salt, p_hash, p_n, p_r, p_p, p_digest, p_expires
    WHERE NOT EXISTS (SELECT FROM auth_private.accounts a
        WHERE a.email_key = p_email AND a.confirm_digest IS NULL);
    IF FOUND THEN
        -- A proof must never revive if the address is claimed and later freed.
        UPDATE auth_private.accounts
        SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
        WHERE change_target = p_email;
    END IF;
END
$$;

-- The registration that a code belongs to, with the password that was typed with it.
CREATE FUNCTION auth_private.unconfirmed(p_digest text, p_time bigint)
RETURNS TABLE (id text, salt bytea, hash bytea, kdf_n integer, kdf_r integer, kdf_p integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id, a.salt, a.hash, a.kdf_n, a.kdf_r, a.kdf_p FROM auth_private.accounts a
    WHERE a.confirm_digest = p_digest AND a.confirm_expires > p_time
$$;

-- Other registrations for the address stay until they expire. The unique index refuses their codes.
CREATE OR REPLACE FUNCTION auth_private.confirm(p_digest text, p_time bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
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
    -- A confirmed person exists for the row rules. No membership or role is granted here.
    INSERT INTO souqak.identities (user_id, principal) VALUES (target, NULL) ON CONFLICT DO NOTHING;
    RETURN true;
END
$$;

DROP FUNCTION auth_private.by_code(text, text, bigint);
CREATE FUNCTION auth_private.recovering(p_digest text, p_time bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.id FROM auth_private.recoveries r
    JOIN auth_private.accounts a ON a.id = r.account_id AND a.version = r.version
    WHERE r.digest = p_digest AND r.expires_at > p_time
$$;

CREATE OR REPLACE FUNCTION auth_private.set_recovery(p_id text, p_version integer, p_digest text, p_expires bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO auth_private.recoveries
    SELECT p_digest, a.id, a.version, p_expires FROM auth_private.accounts a
    WHERE a.id = p_id AND a.version = p_version AND a.confirm_digest IS NULL
$$;

CREATE OR REPLACE FUNCTION auth_private.reset(p_digest text, p_time bigint, p_salt bytea, p_hash bytea,
    p_n integer, p_r integer, p_p integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE target text;
BEGIN
    -- A second caller, with this code or another one, waits here and then finds a newer version.
    SELECT a.id INTO target FROM auth_private.recoveries r
    JOIN auth_private.accounts a ON a.id = r.account_id AND a.version = r.version
    WHERE r.digest = p_digest AND r.expires_at > p_time
    FOR UPDATE OF a;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    UPDATE auth_private.accounts SET salt = p_salt, hash = p_hash, kdf_n = p_n, kdf_r = p_r,
        kdf_p = p_p, version = version + 1,
        change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE id = target;
    -- The raised version already ends these. Deleting them only tidies up.
    DELETE FROM auth_private.recoveries WHERE account_id = target;
    DELETE FROM auth_private.sessions WHERE account_id = target;
    RETURN true;
END
$$;

-- By name: a replaced function keeps the rights it had.
REVOKE ALL ON FUNCTION auth_private.taken(text, bigint), auth_private.unconfirmed(text, bigint),
    auth_private.recovering(text, bigint) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sq_accounts') THEN
        GRANT EXECUTE ON FUNCTION auth_private.taken(text, bigint), auth_private.unconfirmed(text, bigint),
            auth_private.recovering(text, bigint) TO sq_accounts;
    END IF;
END
$$;
COMMIT;
