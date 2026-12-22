-- Password change, two-step sign-in, a person's own sessions and the security history.
-- Apply after 2026-12-23-accounts.sql and 2026-12-23-permissions.sql, under the same migration
-- owner. The app's login may run the functions granted at the end and reads no table.
-- Every bigint time is in milliseconds from the app's clock, as in the accounts migration.
-- A timestamptz comes from the database.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.security.read', 'shopper'),
    ('shopper.password.change', 'shopper'),
    ('shopper.password.confirm', 'shopper'),
    ('shopper.two-step.change', 'shopper'),
    ('shopper.session.end', 'shopper');

CREATE TABLE auth_private.history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id text NOT NULL REFERENCES souqak.identities,
    event text NOT NULL CHECK (event IN (
        'signed_in', 'tries_blocked', 'password_changed', 'password_reset', 'password_confirmed',
        'email_changed', 'two_step_on', 'two_step_off', 'recovery_code_used',
        'recovery_codes_renewed', 'sessions_ended')),
    -- One word that says more: which limit, which step, which sessions. Never an address.
    detail text CHECK (detail ~ '^[A-Za-z0-9-]{1,40}$'),
    -- The server names the browser and system for one transaction, such as chrome/windows.
    device text DEFAULT nullif(current_setting('souqak.device', true), '')
        CHECK (device ~ '^[a-z]{1,20}/[a-z]{1,20}$'),
    at timestamptz NOT NULL DEFAULT now(),
    xact xid8 NOT NULL DEFAULT pg_current_xact_id()
);
CREATE INDEX history_by_account ON auth_private.history (account_id, at, id);

CREATE TABLE auth_private.two_step (
    account_id text PRIMARY KEY REFERENCES souqak.identities,
    -- 20 bytes sealed by the server. The key is not in the database, so this table alone
    -- gives nobody a code. The length keeps an unsealed secret out.
    secret bytea NOT NULL CHECK (octet_length(secret) = 48),
    on_since timestamptz,
    setup_expires bigint,
    -- The 30 seconds that the last used code belongs to. A code works once.
    last_step bigint NOT NULL DEFAULT 0,
    -- Keyed hashes. A used one is removed.
    recovery_codes text[] NOT NULL DEFAULT '{}'
        CHECK (array_to_string(recovery_codes, ',', '') ~ '^([a-f0-9]{64}(,[a-f0-9]{64}){0,9})?$'),
    CONSTRAINT on_or_in_setup CHECK ((on_since IS NULL) <> (setup_expires IS NULL))
);

ALTER TABLE auth_private.sessions
    -- What the person's list calls this session. Never the key.
    ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD COLUMN device text DEFAULT nullif(current_setting('souqak.device', true), '')
        CHECK (device ~ '^[a-z]{1,20}/[a-z]{1,20}$'),
    ADD COLUMN started_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN used_at timestamptz NOT NULL DEFAULT now();
-- The end of the window for which the person was told that tries are blocked.
ALTER TABLE auth_private.budgets ADD COLUMN told_end bigint;
-- A held session has a negative version. No account may ever have the same one.
ALTER TABLE auth_private.accounts ADD CONSTRAINT accounts_version_check CHECK (version >= 0);

ALTER TABLE auth_private.history ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_private.two_step ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_private.history, auth_private.two_step FROM PUBLIC;

-- With two-step on, the right password alone opens a held session. Every reader compares the
-- version with the account's, so a held one opens nothing until finish_sign_in. It is done here
-- so that no caller of create_session can forget the second step. create_session has locked the
-- account row, and confirm_two_step locks it too, so neither can miss the other.
CREATE FUNCTION auth_private.hold_or_record_sign_in() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM auth_private.two_step t
               WHERE t.account_id = NEW.account_id AND t.on_since IS NOT NULL) THEN
        NEW.version := -1 - NEW.version;
    ELSE
        INSERT INTO auth_private.history (account_id, event) VALUES (NEW.account_id, 'signed_in');
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER hold_or_record_sign_in BEFORE INSERT ON auth_private.sessions
    FOR EACH ROW EXECUTE FUNCTION auth_private.hold_or_record_sign_in();

CREATE FUNCTION auth_private.record_account_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.hash <> OLD.hash THEN
        -- change_password runs for a named person. A recovery by email names nobody.
        INSERT INTO auth_private.history (account_id, event) VALUES (NEW.id,
            CASE WHEN souqak.request_user() = NEW.id THEN 'password_changed' ELSE 'password_reset' END);
        -- Whoever knew the old password may have started this setup.
        DELETE FROM auth_private.two_step WHERE account_id = NEW.id AND on_since IS NULL;
        -- Those tries were against the old password. Wrong codes stay counted: otherwise a
        -- person who knows the password could change it again and again to guess more codes.
        DELETE FROM auth_private.budgets
        WHERE key IN ('wrong:signIn:' || NEW.email_key, 'wrong:password:' || NEW.id);
    END IF;
    IF NEW.email_key <> OLD.email_key THEN
        INSERT INTO auth_private.history (account_id, event) VALUES (NEW.id, 'email_changed');
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER record_account_change AFTER UPDATE OF hash, email_key ON auth_private.accounts
    FOR EACH ROW EXECUTE FUNCTION auth_private.record_account_change();

-- Tells the person in the same transaction, so a notice that fails takes its change back with it.
-- The notices have their own migration, which runs after this one. Without it nobody is told.
-- A sign-in is told only when its browser and system are new to an account that was used before.
CREATE FUNCTION auth_private.tell_the_person() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    notice text := CASE NEW.event
        WHEN 'password_changed' THEN 'account.password.changed'
        WHEN 'password_reset' THEN 'account.password.changed'
        WHEN 'email_changed' THEN 'account.email.changed'
        WHEN 'two_step_on' THEN 'account.two-step.on'
        WHEN 'two_step_off' THEN 'account.two-step.off'
        WHEN 'signed_in' THEN 'account.sign-in.new' END;
BEGIN
    IF notice IS NULL OR to_regproc('souqak.notify') IS NULL THEN
        RETURN NULL;
    END IF;
    IF NEW.event = 'signed_in' AND (SELECT bool_and(o.device IS DISTINCT FROM NEW.device)
        FROM auth_private.history o
        WHERE o.account_id = NEW.account_id AND o.event = 'signed_in' AND o.id < NEW.id) IS NOT TRUE THEN
        RETURN NULL;
    END IF;
    -- The line's id is the step, because the same thing can happen to one account again.
    PERFORM souqak.notify(notice, NEW.account_id, person => NEW.account_id, step => NEW.id::text);
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_the_person AFTER INSERT ON auth_private.history
    FOR EACH ROW EXECUTE FUNCTION auth_private.tell_the_person();

-- For another piece's own SQL: true only in the transaction in which this person gave the
-- password for this step. The start time is compared too, because a restored copy of the database
-- counts its transactions from a lower number and can come to the same one again.
CREATE FUNCTION souqak.password_confirmed(step text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM auth_private.history h
        WHERE h.xact = pg_current_xact_id_if_assigned() AND h.at = now()
          AND h.account_id = souqak.request_user()
          AND h.event = 'password_confirmed' AND h.detail = password_confirmed.step)
$$;
REVOKE ALL ON FUNCTION souqak.password_confirmed(text) FROM PUBLIC;

-- Answers like session(key) and notes the use, at most every 5 minutes.
CREATE FUNCTION auth_private.open_session(p_key text)
RETURNS TABLE (account_id text, expires_at bigint)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.sessions s SET used_at = now()
    WHERE s.key = p_key AND s.version >= 0 AND s.used_at < now() - interval '5 minutes';
    SELECT o.account_id, o.expires_at FROM auth_private.session(p_key) o;
$$;

-- The person who asks, when this session is theirs and still open. Otherwise null. With p_lock
-- the account stays locked until the transaction ends, so its changes happen one after another
-- and a typed code is checked against the secret that is then used.
CREATE FUNCTION auth_private.caller(p_session text, p_permission text, p_time bigint, p_lock boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := souqak.request_user();
BEGIN
    IF me IS NULL THEN
        RETURN NULL;
    END IF;
    IF NOT souqak.shopper_allowed(p_permission) THEN
        RAISE EXCEPTION 'Permission % is needed', p_permission USING ERRCODE = '42501';
    END IF;
    IF p_lock THEN
        PERFORM FROM auth_private.accounts a WHERE a.id = me FOR UPDATE;
    END IF;
    -- After the lock, so that a change which ended this session a moment ago is seen.
    RETURN (SELECT a.id FROM auth_private.sessions s
        JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
        WHERE s.key = p_session AND s.expires_at > p_time AND a.id = me);
END
$$;

-- Uses up one authenticator code or one recovery code. The caller has locked the account.
CREATE FUNCTION auth_private.use_code(p_account text, p_step bigint, p_recovery text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE codes_left integer;
BEGIN
    IF NOT EXISTS (SELECT FROM auth_private.two_step t
                   WHERE t.account_id = p_account AND t.on_since IS NOT NULL) THEN
        RETURN 'off';
    END IF;
    IF p_recovery IS NULL THEN
        UPDATE auth_private.two_step t SET last_step = p_step
        WHERE t.account_id = p_account AND t.last_step < p_step;
        RETURN CASE WHEN FOUND THEN 'ok' ELSE 'wrong' END;
    END IF;
    UPDATE auth_private.two_step t SET recovery_codes = array_remove(t.recovery_codes, p_recovery)
    WHERE t.account_id = p_account AND p_recovery = ANY(t.recovery_codes)
    RETURNING cardinality(t.recovery_codes) INTO codes_left;
    IF NOT FOUND THEN
        RETURN 'wrong';
    END IF;
    INSERT INTO auth_private.history (account_id, event, detail)
    VALUES (p_account, 'recovery_code_used', codes_left::text);
    RETURN 'ok';
END
$$;

-- Everything on the person's security page. Null when the session is not theirs or is over.
CREATE FUNCTION auth_private.security_page(p_session text, p_time bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    iso constant text := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
    me text := auth_private.caller(p_session, 'shopper.security.read', p_time, false);
BEGIN
    IF me IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object(
        'passwordChangedAt', (SELECT to_char(max(h.at) AT TIME ZONE 'UTC', iso)
            FROM auth_private.history h
            WHERE h.account_id = me AND h.event IN ('password_changed', 'password_reset')),
        'twoStep', coalesce((SELECT jsonb_build_object('on', true,
                'since', to_char(t.on_since AT TIME ZONE 'UTC', iso),
                'recoveryCodesLeft', cardinality(t.recovery_codes))
            FROM auth_private.two_step t WHERE t.account_id = me AND t.on_since IS NOT NULL),
            jsonb_build_object('on', false, 'since', NULL, 'recoveryCodesLeft', 0)),
        'sessions', (SELECT jsonb_agg(jsonb_build_object('id', l.id, 'device', l.device,
                'current', l.current, 'startedAt', to_char(l.started_at AT TIME ZONE 'UTC', iso),
                'usedAt', to_char(l.used_at AT TIME ZONE 'UTC', iso)) ORDER BY l.current DESC, l.used_at DESC)
            FROM (SELECT s.*, s.key = p_session AS current FROM auth_private.sessions s
                JOIN auth_private.accounts a ON a.id = s.account_id AND a.version = s.version
                WHERE a.id = me AND s.expires_at > p_time
                ORDER BY current DESC, s.used_at DESC LIMIT 50) l),
        'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id::text, 'event', l.event,
                'detail', l.detail, 'device', l.device,
                'at', to_char(l.at AT TIME ZONE 'UTC', iso)) ORDER BY l.at DESC, l.id DESC), '[]')
            FROM (SELECT * FROM auth_private.history h WHERE h.account_id = me
                ORDER BY h.at DESC, h.id DESC LIMIT 20) l));
END
$$;

-- Ends every other session and gives this one a new key, so a copied cookie stops working too.
-- The server has checked the old password against this session's account. A session never
-- outlives its password, so a session that is still open proves that it was the current one.
CREATE FUNCTION auth_private.change_password(p_session text, p_new_session text, p_salt bytea,
    p_hash bytea, p_n integer, p_r integer, p_p integer, p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.password.change', p_time, true);
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    UPDATE auth_private.accounts a SET salt = p_salt, hash = p_hash, kdf_n = p_n, kdf_r = p_r,
        kdf_p = p_p, version = a.version + 1, recovery_digest = NULL, recovery_expires = NULL,
        change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
    WHERE a.id = me;
    DELETE FROM auth_private.sessions s WHERE s.account_id = me AND s.key <> p_session;
    UPDATE auth_private.sessions s SET key = p_new_session, version = s.version + 1, used_at = now()
    WHERE s.key = p_session;
    RETURN 'ok';
END
$$;

CREATE FUNCTION auth_private.begin_two_step(p_session text, p_secret bytea, p_expires bigint, p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.two-step.change', p_time, true);
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    INSERT INTO auth_private.two_step AS t (account_id, secret, setup_expires)
    VALUES (me, p_secret, p_expires)
    ON CONFLICT (account_id) DO UPDATE
        SET secret = excluded.secret, setup_expires = excluded.setup_expires
        WHERE t.on_since IS NULL;
    RETURN CASE WHEN FOUND THEN 'ok' ELSE 'on' END;
END
$$;

-- The sealed secret, so that the server can check a typed code. Use the answer in the same
-- transaction: the account is locked until it ends.
CREATE FUNCTION auth_private.own_two_step(p_session text, p_time bigint)
RETURNS TABLE (state text, secret bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.two-step.change', p_time, true);
BEGIN
    IF me IS NULL THEN
        RETURN QUERY SELECT 'signed_out', NULL::bytea;
        RETURN;
    END IF;
    RETURN QUERY SELECT CASE WHEN t.on_since IS NULL THEN 'setup' ELSE 'on' END, t.secret
        FROM auth_private.two_step t
        WHERE t.account_id = me AND (t.on_since IS NOT NULL OR t.setup_expires > p_time);
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'off', NULL::bytea;
    END IF;
END
$$;

-- p_step is the 30 seconds of the code that the server has just checked. It cannot be used again.
CREATE FUNCTION auth_private.confirm_two_step(p_session text, p_step bigint, p_codes text[], p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.two-step.change', p_time, true);
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    UPDATE auth_private.two_step t
    SET on_since = now(), setup_expires = NULL, last_step = p_step, recovery_codes = p_codes
    WHERE t.account_id = me AND t.setup_expires > p_time;
    IF NOT FOUND THEN
        RETURN CASE WHEN EXISTS (SELECT FROM auth_private.two_step t
            WHERE t.account_id = me AND t.on_since IS NOT NULL) THEN 'on' ELSE 'off' END;
    END IF;
    INSERT INTO auth_private.history (account_id, event) VALUES (me, 'two_step_on');
    RETURN 'ok';
END
$$;

CREATE FUNCTION auth_private.end_two_step(p_session text, p_step bigint, p_recovery text, p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := auth_private.caller(p_session, 'shopper.two-step.change', p_time, true);
    outcome text;
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    outcome := auth_private.use_code(me, p_step, p_recovery);
    IF outcome = 'ok' THEN
        DELETE FROM auth_private.two_step t WHERE t.account_id = me;
        INSERT INTO auth_private.history (account_id, event) VALUES (me, 'two_step_off');
    END IF;
    RETURN outcome;
END
$$;

CREATE FUNCTION auth_private.renew_recovery_codes(p_session text, p_step bigint, p_recovery text,
    p_codes text[], p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := auth_private.caller(p_session, 'shopper.two-step.change', p_time, true);
    outcome text;
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    outcome := auth_private.use_code(me, p_step, p_recovery);
    IF outcome = 'ok' THEN
        UPDATE auth_private.two_step t SET recovery_codes = p_codes WHERE t.account_id = me;
        INSERT INTO auth_private.history (account_id, event) VALUES (me, 'recovery_codes_renewed');
    END IF;
    RETURN outcome;
END
$$;

-- The account behind a held session, and its sealed secret. A held session waits for its code
-- only while its own end is later than p_after. Locks the account, like own_two_step.
CREATE FUNCTION auth_private.held_two_step(p_held text, p_after bigint)
RETURNS TABLE (account_id text, secret bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM FROM auth_private.accounts a
    WHERE a.id = (SELECT s.account_id FROM auth_private.sessions s WHERE s.key = p_held) FOR UPDATE;
    RETURN QUERY SELECT t.account_id, t.secret FROM auth_private.sessions s
        JOIN auth_private.accounts a ON a.id = s.account_id AND s.version = -1 - a.version
        JOIN auth_private.two_step t ON t.account_id = a.id AND t.on_since IS NOT NULL
        WHERE s.key = p_held AND s.expires_at > p_after;
END
$$;

-- The second step. It turns the held row into the open session, because a new row would be held
-- again. The new key keeps a cookie that was seen before the code from opening anything.
CREATE FUNCTION auth_private.finish_sign_in(p_held text, p_new_session text, p_step bigint,
    p_recovery text, p_after bigint, p_expires bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := (SELECT h.account_id FROM auth_private.held_two_step(p_held, p_after) h);
    outcome text;
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    outcome := auth_private.use_code(me, p_step, p_recovery);
    IF outcome = 'ok' THEN
        UPDATE auth_private.sessions s SET key = p_new_session, version = -1 - s.version,
            expires_at = p_expires, started_at = now(), used_at = now()
        WHERE s.key = p_held;
        INSERT INTO auth_private.history (account_id, event) VALUES (me, 'signed_in');
    END IF;
    RETURN outcome;
END
$$;

-- p_which: 'one' takes the id from the list, 'others' keeps this session, 'all' ends it too.
-- Held sessions end as well. An id that is unknown, over or somebody else's ends nothing and
-- gives the same answer, so a second click is harmless and tells nobody anything.
CREATE FUNCTION auth_private.end_sessions(p_session text, p_which text, p_id uuid, p_time bigint)
RETURNS TABLE (outcome text, ended integer, own boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := auth_private.caller(p_session, 'shopper.session.end', p_time, true);
    keys text[];
BEGIN
    IF me IS NULL THEN
        RETURN QUERY SELECT 'signed_out', 0, false;
        RETURN;
    END IF;
    WITH gone AS (
        DELETE FROM auth_private.sessions s WHERE s.account_id = me AND CASE p_which
            WHEN 'one' THEN s.id = p_id WHEN 'others' THEN s.key <> p_session WHEN 'all' THEN true END
        RETURNING s.key)
    SELECT coalesce(array_agg(gone.key), '{}') INTO keys FROM gone;
    IF cardinality(keys) > 0 THEN
        -- As end_session does: a change of address ends with the session that asked for it.
        UPDATE auth_private.accounts a
        SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
        WHERE a.id = me AND a.change_session = ANY(keys);
        INSERT INTO auth_private.history (account_id, event, detail) VALUES (me, 'sessions_ended', p_which);
    END IF;
    RETURN QUERY SELECT 'ok', cardinality(keys), p_session = ANY(keys);
END
$$;

-- Notes that the server has just checked the password for a sensitive step, such as 'payout'.
-- Call it first in the transaction that makes the change. See souqak.password_confirmed(step).
CREATE FUNCTION auth_private.confirm_step(p_session text, p_step text, p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.password.confirm', p_time, true);
BEGIN
    IF me IS NULL THEN
        RETURN 'signed_out';
    END IF;
    IF p_step IS NULL THEN
        RAISE EXCEPTION 'A confirmed password belongs to a step' USING ERRCODE = '22023';
    END IF;
    INSERT INTO auth_private.history (account_id, event, detail) VALUES (me, 'password_confirmed', p_step);
    RETURN 'ok';
END
$$;

-- Takes back one try for each key. Only for a try that throttle let through and that was not a
-- wrong answer: giving back a refused one would open the way for more guesses.
CREATE FUNCTION auth_private.give_back(p_keys text[])
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE auth_private.budgets SET tries = tries - 1 WHERE key = ANY(p_keys) AND tries > 0
$$;

-- After a wrong answer: one history line for each window in which the tries ran out. The owner is
-- the hashed address for 'signIn', otherwise the account. An address without an account has no
-- history, and the caller learns nothing from this function.
CREATE FUNCTION auth_private.tries_spent(p_kind text, p_owner text, p_limit integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE auth_private.budgets b SET told_end = b.ends_at
    WHERE b.key = 'wrong:' || p_kind || ':' || p_owner AND b.tries >= p_limit
      AND b.told_end IS DISTINCT FROM b.ends_at;
    IF FOUND THEN
        INSERT INTO auth_private.history (account_id, event, detail)
        SELECT a.id, 'tries_blocked', p_kind FROM auth_private.accounts a
        WHERE a.confirm_digest IS NULL
          AND ((p_kind = 'signIn' AND a.email_key = p_owner) OR (p_kind <> 'signIn' AND a.id = p_owner));
    END IF;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth_private FROM PUBLIC;
-- By name: the triggers, caller and use_code are not for the app's login.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sq_accounts') THEN
        GRANT EXECUTE ON FUNCTION
            auth_private.open_session(text),
            auth_private.security_page(text, bigint),
            auth_private.change_password(text, text, bytea, bytea, integer, integer, integer, bigint),
            auth_private.begin_two_step(text, bytea, bigint, bigint),
            auth_private.own_two_step(text, bigint),
            auth_private.confirm_two_step(text, bigint, text[], bigint),
            auth_private.end_two_step(text, bigint, text, bigint),
            auth_private.renew_recovery_codes(text, bigint, text, text[], bigint),
            auth_private.held_two_step(text, bigint),
            auth_private.finish_sign_in(text, text, bigint, text, bigint, bigint),
            auth_private.end_sessions(text, text, uuid, bigint),
            auth_private.confirm_step(text, text, bigint),
            auth_private.give_back(text[]),
            auth_private.tries_spent(text, text, integer)
        TO sq_accounts;
    END IF;
END
$$;
COMMIT;
