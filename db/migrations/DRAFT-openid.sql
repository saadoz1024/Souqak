-- DRAFT of T1.7. The lead gives it its number and adds it to db/pilot/migrations.json.
-- Signing in with Google or Apple. Apply after 2026-12-24-09-account-security.sql, under the same migration owner.
-- An account belongs to a company's SUBJECT, never to an email address alone. Subjects, addresses, states, tickets
-- and sessions arrive hashed. Every bigint time is in milliseconds from the app's clock.
-- The app's login may run the functions granted at the end and reads no table.
BEGIN;

CREATE TABLE auth_private.openid_links (
    company text NOT NULL CHECK (company IN ('google', 'apple')),
    subject text NOT NULL CHECK (subject ~ '^[a-f0-9]{64}$'),
    account_id text NOT NULL REFERENCES auth_private.accounts ON DELETE CASCADE,
    linked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (company, subject)
);
CREATE INDEX openid_links_by_account ON auth_private.openid_links (account_id);

-- One row for each browser that is at the company now. Reading it deletes it, so a state counts once.
CREATE TABLE auth_private.openid_asks (
    state text PRIMARY KEY CHECK (state ~ '^[a-f0-9]{64}$'),
    company text NOT NULL CHECK (company IN ('google', 'apple')),
    next text NOT NULL CHECK (next ~ '^/' AND length(next) <= 1000),
    expires_at bigint NOT NULL
);
CREATE INDEX openid_asks_by_expiry ON auth_private.openid_asks (expires_at);

-- A checked subject whose address has an account already. It waits for that account's password.
CREATE TABLE auth_private.openid_waiting (
    ticket text PRIMARY KEY CHECK (ticket ~ '^[a-f0-9]{64}$'),
    company text NOT NULL CHECK (company IN ('google', 'apple')),
    subject text NOT NULL CHECK (subject ~ '^[a-f0-9]{64}$'),
    email_key text NOT NULL CHECK (email_key ~ '^[a-f0-9]{64}$'),
    next text NOT NULL CHECK (next ~ '^/' AND length(next) <= 1000),
    expires_at bigint NOT NULL,
    -- After the right password: the held session that still waits for its two-step code.
    session_key text UNIQUE CHECK (session_key ~ '^[a-f0-9]{64}$')
);
CREATE INDEX openid_waiting_by_expiry ON auth_private.openid_waiting (expires_at);

ALTER TABLE auth_private.openid_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_private.openid_asks ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_private.openid_waiting ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_private.openid_links, auth_private.openid_asks, auth_private.openid_waiting FROM PUBLIC;

-- Two more lines for the person's security history. The detail names the company.
ALTER TABLE auth_private.history DROP CONSTRAINT history_event_check;
ALTER TABLE auth_private.history ADD CONSTRAINT history_event_check CHECK (event IN (
    'signed_in', 'tries_blocked', 'password_changed', 'password_reset', 'password_confirmed',
    'email_changed', 'two_step_on', 'two_step_off', 'recovery_code_used',
    'recovery_codes_renewed', 'sessions_ended', 'company_linked', 'company_unlinked'));

-- Told for every new link, because it is one more way into the account.
INSERT INTO souqak.notification_kinds
    (kind, topic, subject, important, email, sms, push, title_ar, title_en, text_ar, text_en)
VALUES ('account.company.linked', 'security', 'account', true, true, false, true,
    'طريقة جديدة لتسجيل الدخول', 'New way to sign in',
    'يمكن الآن تسجيل الدخول إلى حسابك بحساب جوجل أو آبل. إذا لم تكن أنت، فغيّر كلمة المرور وأزل الربط.',
    'A Google or Apple account can now sign in to your Souqak account. If this was not you, change your password and remove the link.');

-- Notes a state, and removes what has ended: a hundred at most, and never a wait for a row in use.
CREATE FUNCTION auth_private.openid_ask(p_state text, p_company text, p_next text, p_expires bigint, p_time bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM auth_private.openid_asks WHERE state IN (SELECT a.state FROM auth_private.openid_asks a
        WHERE a.expires_at <= p_time ORDER BY a.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED);
    DELETE FROM auth_private.openid_waiting WHERE ticket IN (SELECT w.ticket FROM auth_private.openid_waiting w
        WHERE w.expires_at <= p_time ORDER BY w.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED);
    INSERT INTO auth_private.openid_asks (state, company, next, expires_at)
    VALUES (p_state, p_company, p_next, p_expires);
$$;

-- A second caller waits on the row lock, then finds nothing.
CREATE FUNCTION auth_private.openid_take(p_state text, p_company text, p_time bigint)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM auth_private.openid_asks
    WHERE state = p_state AND company = p_company AND expires_at > p_time
    RETURNING next
$$;

-- The link, its line in the history and the notice are saved together or not at all.
CREATE FUNCTION auth_private.openid_link(p_company text, p_subject text, p_account text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH made AS (
        INSERT INTO auth_private.openid_links (company, subject, account_id)
        VALUES (p_company, p_subject, p_account) ON CONFLICT DO NOTHING RETURNING company),
    line AS (INSERT INTO auth_private.history (account_id, event, detail)
        SELECT p_account, 'company_linked', company FROM made RETURNING id)
    SELECT souqak.notify('account.company.linked', p_account, person => p_account, step => line.id::text) FROM line
$$;

-- Ends the links to one company, or to all with null. True when there was one. The caller has locked the account.
CREATE FUNCTION auth_private.openid_end(p_account text, p_company text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    WITH gone AS (DELETE FROM auth_private.openid_links l
        WHERE l.account_id = p_account AND l.company = coalesce(p_company, l.company) RETURNING l.company)
    INSERT INTO auth_private.history (account_id, event, detail)
    SELECT DISTINCT p_account, 'company_unlinked', gone.company FROM gone;
    RETURN FOUND;
END
$$;

-- The server has checked the token. p_email is null when the company has not checked the address.
-- p_open: whether a new account may be made now.
CREATE FUNCTION auth_private.openid_sign_in(p_company text, p_subject text, p_email text, p_open boolean,
    p_id text, p_salt bytea, p_hash bytea, p_session text, p_session_expires bigint,
    p_ticket text, p_ticket_expires bigint, p_next text, p_device text, p_time bigint)
RETURNS TABLE (outcome text, person_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    found_id text;
    opened integer;
BEGIN
    PERFORM set_config('souqak.device', coalesce(p_device, ''), true);
    -- Two first sign-ins of one subject at once: the second waits, then finds the account of the first.
    PERFORM pg_advisory_xact_lock(hashtextextended('auth_private.openid:' || p_company || ':' || p_subject, 0));
    -- As confirm and apply_change do: whoever gives an address to an account takes this lock before any row.
    IF p_email IS NOT NULL THEN
        PERFORM auth_private.lock_address(p_email);
    END IF;
    SELECT l.account_id INTO found_id FROM auth_private.openid_links l
    WHERE l.company = p_company AND l.subject = p_subject;
    IF found_id IS NOT NULL THEN
        -- A recovery, a new address and a removal end the link. Wait for one that runs now, then look again: this
        -- sign-in gets the same answer as one that comes a moment later.
        PERFORM FROM auth_private.accounts a WHERE a.id = found_id FOR SHARE;
        SELECT l.account_id INTO found_id FROM auth_private.openid_links l
        WHERE l.company = p_company AND l.subject = p_subject;
    END IF;
    IF found_id IS NULL THEN
        IF p_email IS NULL THEN
            RETURN QUERY SELECT 'email', NULL::text;
            RETURN;
        END IF;
        IF EXISTS (SELECT FROM auth_private.accounts a WHERE a.email_key = p_email AND a.confirm_digest IS NULL) THEN
            INSERT INTO auth_private.openid_waiting (ticket, company, subject, email_key, next, expires_at)
            VALUES (p_ticket, p_company, p_subject, p_email, p_next, p_ticket_expires);
            RETURN QUERY SELECT 'join', NULL::text;
            RETURN;
        END IF;
        IF p_open IS NOT TRUE THEN
            RETURN QUERY SELECT 'closed', NULL::text;
            RETURN;
        END IF;
        INSERT INTO auth_private.accounts (id, email_key, salt, hash, kdf_n, kdf_r, kdf_p)
        VALUES (p_id, p_email, p_salt, p_hash, 32768, 8, 1);
        -- As confirm does: a proof must never revive if the address is given away and later freed.
        UPDATE auth_private.accounts a
        SET change_session = NULL, change_target = NULL, change_digest = NULL, change_expires = NULL
        WHERE a.change_target = p_email;
        INSERT INTO souqak.identities (user_id, principal) VALUES (p_id, NULL) ON CONFLICT DO NOTHING;
        PERFORM auth_private.openid_link(p_company, p_subject, p_id);
        found_id := p_id;
    END IF;
    -- The trigger on sessions records the sign-in, or holds the session until the two-step code is given.
    INSERT INTO auth_private.sessions AS s (key, account_id, version, expires_at)
    SELECT p_session, a.id, a.version, p_session_expires FROM auth_private.accounts a
    WHERE a.id = found_id AND a.confirm_digest IS NULL FOR SHARE
    RETURNING s.version INTO STRICT opened;
    RETURN QUERY SELECT CASE WHEN opened < 0 THEN 'code' ELSE 'done' END, found_id;
END
$$;

CREATE FUNCTION auth_private.openid_waiting_for(p_ticket text, p_time bigint)
RETURNS TABLE (company text, email_key text, next text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.company, w.email_key, w.next FROM auth_private.openid_waiting w
    WHERE w.ticket = p_ticket AND w.expires_at > p_time AND w.session_key IS NULL
$$;

-- The server has just checked the password of the ticket's address and opened p_session with it.
CREATE FUNCTION auth_private.openid_join(p_ticket text, p_session text, p_expires bigint, p_time bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    waiting auth_private.openid_waiting;
    owner_id text;
    held boolean;
BEGIN
    SELECT * INTO waiting FROM auth_private.openid_waiting w
    WHERE w.ticket = p_ticket AND w.expires_at > p_time AND w.session_key IS NULL FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'missing';
    END IF;
    SELECT a.id, s.version < 0 INTO owner_id, held FROM auth_private.sessions s
    JOIN auth_private.accounts a ON a.id = s.account_id AND s.version IN (a.version, -1 - a.version)
    WHERE s.key = p_session AND s.expires_at > p_time AND a.email_key = waiting.email_key AND a.confirm_digest IS NULL
    -- A recovery or a new address that runs now ends this session. Without the lock the link would be made after it.
    FOR SHARE OF a;
    IF NOT FOUND THEN
        RETURN 'missing';
    END IF;
    IF held THEN
        UPDATE auth_private.openid_waiting w SET session_key = p_session, expires_at = p_expires WHERE w.ticket = p_ticket;
        RETURN 'code';
    END IF;
    PERFORM auth_private.openid_link(waiting.company, waiting.subject, owner_id);
    DELETE FROM auth_private.openid_waiting w WHERE w.ticket = p_ticket;
    RETURN 'done';
END
$$;

-- finish_sign_in turns a held session into an open one under a new key. Only then a ticket that waits for it
-- counts: the password alone must not leave a way in behind.
CREATE FUNCTION auth_private.openid_join_after_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE waiting auth_private.openid_waiting;
BEGIN
    DELETE FROM auth_private.openid_waiting w WHERE w.session_key = OLD.key RETURNING * INTO waiting;
    IF FOUND THEN
        PERFORM auth_private.openid_link(waiting.company, waiting.subject, NEW.account_id);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER openid_join_after_code AFTER UPDATE OF key ON auth_private.sessions
    FOR EACH ROW WHEN (OLD.version < 0 AND NEW.version >= 0)
    EXECUTE FUNCTION auth_private.openid_join_after_code();

-- A company can say that somebody has an address which has another owner by now. The owner takes the account over
-- with a recovery code from the mailbox, and then no older way in may stay. The same when the account moves to
-- another address: its company account belongs to the old one. A person who had used the company gives the password
-- once and is joined again. Nobody is named during a recovery (see record_account_change).
CREATE FUNCTION auth_private.openid_end_links() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.email_key <> OLD.email_key OR souqak.request_user() IS DISTINCT FROM NEW.id THEN
        PERFORM auth_private.openid_end(NEW.id, NULL);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER openid_end_links AFTER UPDATE OF hash, email_key ON auth_private.accounts
    FOR EACH ROW WHEN (NEW.hash <> OLD.hash OR NEW.email_key <> OLD.email_key)
    EXECUTE FUNCTION auth_private.openid_end_links();

-- For the person's security page: one line for each company that opens the account. Null when the session is over.
CREATE FUNCTION auth_private.openid_own_links(p_session text, p_time bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.security.read', p_time, false);
BEGIN
    IF me IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('company', l.company,
            'linkedAt', to_char(l.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY l.company), '[]')
        FROM (SELECT o.company, max(o.linked_at) AS at FROM auth_private.openid_links o
            WHERE o.account_id = me GROUP BY o.company) l);
END
$$;

-- Only after the right password for this step. Whoever came in through the company may still be signed in somewhere,
-- so every other session ends too, as after a new password.
CREATE FUNCTION auth_private.openid_unlink(p_session text, p_company text, p_time bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE me text := auth_private.caller(p_session, 'shopper.session.end', p_time, true);
BEGIN
    IF me IS NULL OR NOT souqak.password_confirmed('company-unlink') THEN
        RAISE EXCEPTION 'Removing a company needs the password' USING ERRCODE = '42501';
    END IF;
    IF auth_private.openid_end(me, p_company) THEN
        PERFORM auth_private.end_sessions(p_session, 'others', NULL, p_time);
    END IF;
END
$$;

-- By name: the triggers, openid_link and openid_end are not for the app's login.
REVOKE ALL ON FUNCTION
    auth_private.openid_ask(text, text, text, bigint, bigint),
    auth_private.openid_take(text, text, bigint),
    auth_private.openid_link(text, text, text),
    auth_private.openid_end(text, text),
    auth_private.openid_sign_in(text, text, text, boolean, text, bytea, bytea, text, bigint, text, bigint, text, text, bigint),
    auth_private.openid_waiting_for(text, bigint),
    auth_private.openid_join(text, text, bigint, bigint),
    auth_private.openid_join_after_code(),
    auth_private.openid_end_links(),
    auth_private.openid_own_links(text, bigint),
    auth_private.openid_unlink(text, text, bigint)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
    auth_private.openid_ask(text, text, text, bigint, bigint),
    auth_private.openid_take(text, text, bigint),
    auth_private.openid_sign_in(text, text, text, boolean, text, bytea, bytea, text, bigint, text, bigint, text, text, bigint),
    auth_private.openid_waiting_for(text, bigint),
    auth_private.openid_join(text, text, bigint, bigint),
    auth_private.openid_own_links(text, bigint),
    auth_private.openid_unlink(text, text, bigint)
TO sq_accounts;
COMMIT;
