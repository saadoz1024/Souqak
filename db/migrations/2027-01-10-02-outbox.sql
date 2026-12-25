-- Sending mail and SMS from the outbox. Apply after 2027-01-10-01, which gives sq_worker the schema, under the same owner.
--
-- The outbox gets a real sender. Until now nothing read souqak.simulated_outbox. The table keeps its name,
-- because the released app and its tests use it. souqak.notify() stays as it is.
--
-- The state of a row:
--   waiting  to be sent from due_at on
--   sending  one sender holds it. The claim is saved before the message leaves
--   sent     the company took it
--   failed   it ended without that, see reason
--   off      nobody sends it: every push notice, and all rows from before this file
--
-- Only sq_worker may call the three functions at the end, and it may read no table. The person's address
-- leaves the database only with a claim.
BEGIN;

-- Rows from before were a simulation. Sending them now would surprise people with old news.
ALTER TABLE souqak.simulated_outbox
    ADD COLUMN state text NOT NULL DEFAULT 'off' CHECK (state IN ('waiting', 'sending', 'sent', 'failed', 'off')),
    ADD COLUMN due_at timestamptz,
    ADD COLUMN tries integer NOT NULL DEFAULT 0 CHECK (tries >= 0),
    -- Of the last sender. It stays, so that a late answer still finds its row.
    ADD COLUMN claim uuid,
    ADD COLUMN claimed_at timestamptz,
    ADD COLUMN ended_at timestamptz,
    ADD COLUMN reason text CHECK (reason IN (
        'refused',     -- the company will never take it
        'tries',       -- it did not take it in six tries
        'unanswered',  -- it may have arrived. Sending again could deliver it twice
        'expired',     -- too old to be news
        'address',     -- the person has no confirmed address or phone
        'withdrawn',   -- the person lost the permission the notice was for
        'limit'        -- the person had the SMS of a day
    )),
    -- Only for "your email address changed" and until that ends: the old address, see start_outbox_row.
    ADD COLUMN address text;
UPDATE souqak.simulated_outbox SET due_at = send_after;
ALTER TABLE souqak.simulated_outbox
    ALTER COLUMN state SET DEFAULT 'waiting',
    ALTER COLUMN due_at SET NOT NULL,
    ADD CHECK ((state = 'failed') = (reason IS NOT NULL)),
    ADD CHECK (state <> 'sending' OR claim IS NOT NULL AND claimed_at IS NOT NULL),
    -- There is no push company. No mistake elsewhere may call such a row sent.
    ADD CHECK (channel <> 'push' OR state = 'off');
CREATE INDEX simulated_outbox_due ON souqak.simulated_outbox (due_at, id) WHERE state = 'waiting';
CREATE INDEX simulated_outbox_held ON souqak.simulated_outbox (claimed_at) WHERE state = 'sending';
-- For the SMS one person had in a day.
CREATE INDEX simulated_outbox_sms ON souqak.simulated_outbox (person_id, claimed_at) WHERE channel = 'sms';

CREATE FUNCTION souqak.start_outbox_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    NEW.due_at := NEW.send_after;
    IF NEW.channel = 'push' THEN
        NEW.state := 'off';
    END IF;
    -- This warning is for whoever had the account until now. The account has the new address already, and the
    -- profile keeps the old one only until the next sign-in.
    IF NEW.channel = 'email' THEN
        SELECT p.email INTO NEW.address FROM souqak.notifications n
        JOIN souqak.shopper_profiles p ON p.account_id = n.person_id
        WHERE n.id = NEW.notification_id AND n.kind = 'account.email.changed'
          AND NOT souqak.owns_email(p.account_id, p.email);
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.start_outbox_row() FROM PUBLIC;
CREATE TRIGGER start_outbox_row BEFORE INSERT ON souqak.simulated_outbox
    FOR EACH ROW EXECUTE FUNCTION souqak.start_outbox_row();

-- An address that no longer belongs to the account is not kept longer than its notice needs it.
CREATE FUNCTION souqak.end_outbox_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    NEW.address := NULL;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.end_outbox_row() FROM PUBLIC;
CREATE TRIGGER end_outbox_row BEFORE UPDATE ON souqak.simulated_outbox
    FOR EACH ROW WHEN (NEW.state IN ('sent', 'failed')) EXECUTE FUNCTION souqak.end_outbox_row();

-- The next notice to send on these channels, or null. The caller must commit before it sends.
-- sms_per_day: the most SMS for one person in 24 hours, because each costs money. A fifth of them is kept for
-- safety: otherwise a store with many orders would not hear by SMS that its password changed.
CREATE FUNCTION souqak.claim_outbox(channels text[], sms_per_day integer DEFAULT 10) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    moment timestamptz := clock_timestamp();
    next souqak.simulated_outbox%ROWTYPE;
    told souqak.notifications%ROWTYPE;
    profile souqak.shopper_profiles%ROWTYPE;
    quiet_until timestamptz;
    target text;
    problem text;
    safety boolean;
BEGIN
    -- One after the other, so that two senders cannot both see room for the last SMS of a day.
    IF 'sms' = ANY(channels) THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('souqak.claim_outbox', 0));
    END IF;

    -- A sender that stopped halfway. Ten minutes is far more than one message may take.
    UPDATE souqak.simulated_outbox o SET state = 'failed', reason = 'unanswered', ended_at = moment
    WHERE o.id IN (SELECT x.id FROM souqak.simulated_outbox x
        WHERE x.state = 'sending' AND x.claimed_at < moment - interval '10 minutes' FOR UPDATE SKIP LOCKED);
    -- No news any more, on every channel. Nobody asks for one without a company, so its rows would stay for ever,
    -- and each search below would first read past all of them.
    UPDATE souqak.simulated_outbox o SET state = 'failed', reason = 'expired', ended_at = moment
    WHERE o.id IN (SELECT x.id FROM souqak.simulated_outbox x
        WHERE x.state = 'waiting' AND x.due_at < moment - interval '2 days'
        ORDER BY x.due_at LIMIT 1000 FOR UPDATE SKIP LOCKED);

    -- Every turn moves its row away, so the next one meets another. The limit keeps one call short.
    FOR turn IN 1..1000 LOOP
        SELECT * INTO next FROM souqak.simulated_outbox o
        WHERE o.state = 'waiting' AND o.due_at <= moment AND o.channel = ANY(channels)
        ORDER BY o.due_at, o.id LIMIT 1 FOR UPDATE SKIP LOCKED;
        IF NOT FOUND THEN
            RETURN NULL;
        END IF;
        SELECT * INTO told FROM souqak.notifications n WHERE n.id = next.notification_id;
        SELECT * INTO profile FROM souqak.shopper_profiles p WHERE p.account_id = next.person_id;
        target := CASE next.channel
            WHEN 'email' THEN CASE WHEN told.kind = 'account.email.changed' THEN next.address
                WHEN souqak.owns_email(next.person_id, profile.email) THEN profile.email END
            WHEN 'sms' THEN profile.phone END;
        problem := CASE
            WHEN next.send_after < moment - interval '2 days' THEN 'expired'
            WHEN told.merchant_id IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.memberships m
                WHERE m.user_id = next.person_id AND m.merchant_id = told.merchant_id AND m.active
                    AND told.permission = ANY(m.permissions)) THEN 'withdrawn'
            WHEN target IS NULL THEN 'address' END;
        IF problem IS NOT NULL THEN
            UPDATE souqak.simulated_outbox o SET state = 'failed', reason = problem, ended_at = moment
            WHERE o.id = next.id;
            CONTINUE;
        END IF;

        -- Asked again now: the notice may have waited, or the person changed the hours since.
        SELECT k.topic = 'security' INTO safety FROM souqak.notification_kinds k WHERE k.kind = told.kind;
        quiet_until := NULL;
        SELECT souqak.after_quiet_hours(moment, s.quiet_from, s.quiet_to) INTO quiet_until
        FROM souqak.notification_settings s
        WHERE s.person_id = next.person_id AND s.quiet AND NOT safety;
        IF quiet_until > moment THEN
            UPDATE souqak.simulated_outbox o SET due_at = quiet_until WHERE o.id = next.id;
            CONTINUE;
        END IF;

        -- One that was not taken costs nothing and does not count. An unknown limit is none left.
        IF next.channel = 'sms' AND ((SELECT count(*) FROM souqak.simulated_outbox o
                WHERE o.person_id = next.person_id AND o.channel = 'sms' AND o.claimed_at > moment - interval '1 day'
                    AND (o.state IN ('sending', 'sent') OR o.reason = 'unanswered'))
            < sms_per_day - CASE WHEN safety THEN 0 ELSE sms_per_day / 5 END) IS NOT TRUE THEN
            UPDATE souqak.simulated_outbox o SET state = 'failed', reason = 'limit', ended_at = moment
            WHERE o.id = next.id;
            CONTINUE;
        END IF;

        UPDATE souqak.simulated_outbox o SET state = 'sending', tries = o.tries + 1, claim = gen_random_uuid(),
            claimed_at = moment
        WHERE o.id = next.id RETURNING * INTO next;
        RETURN jsonb_build_object('id', next.id, 'claim', next.claim, 'channel', next.channel, 'address', target,
            'language', profile.language, 'titleAr', next.title_ar, 'titleEn', next.title_en,
            'textAr', next.text_ar, 'textEn', next.text_en);
    END LOOP;
    RETURN NULL;
END
$$;

-- Both marks are safe to repeat, and false when the row belongs to another claim. A late answer still
-- corrects "unanswered".
CREATE FUNCTION souqak.mark_outbox_sent(row_id bigint, row_claim uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE souqak.simulated_outbox o SET state = 'sent', reason = NULL, ended_at = clock_timestamp()
    WHERE o.id = row_id AND o.claim = row_claim AND (o.state = 'sending' OR o.reason = 'unanswered');
    RETURN FOUND;
END
$$;

-- outcome: 'later' tries again after 1 minute, 5 minutes, 30 minutes, 2 hours and 6 hours.
-- 'refused' and 'unanswered' end it.
CREATE FUNCTION souqak.mark_outbox_failed(row_id bigint, row_claim uuid, outcome text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    pauses interval[] := ARRAY['1 minute', '5 minutes', '30 minutes', '2 hours', '6 hours'];
BEGIN
    IF outcome IS NULL OR outcome NOT IN ('later', 'refused', 'unanswered') THEN
        RAISE EXCEPTION 'A try ends later, refused or unanswered' USING ERRCODE = '22023';
    END IF;
    UPDATE souqak.simulated_outbox o SET
        state = CASE WHEN outcome = 'later' AND o.tries <= cardinality(pauses) THEN 'waiting' ELSE 'failed' END,
        reason = CASE WHEN outcome <> 'later' THEN outcome WHEN o.tries > cardinality(pauses) THEN 'tries' END,
        due_at = CASE WHEN outcome = 'later' THEN coalesce(clock_timestamp() + pauses[o.tries], o.due_at)
            ELSE o.due_at END,
        ended_at = CASE WHEN outcome <> 'later' OR o.tries > cardinality(pauses) THEN clock_timestamp() END
    WHERE o.id = row_id AND o.claim = row_claim AND o.state = 'sending';
    RETURN FOUND;
END
$$;

REVOKE ALL ON FUNCTION souqak.claim_outbox(text[], integer), souqak.mark_outbox_sent(bigint, uuid),
    souqak.mark_outbox_failed(bigint, uuid, text) FROM PUBLIC;
GRANT USAGE ON SCHEMA souqak TO sq_worker;
GRANT EXECUTE ON FUNCTION souqak.claim_outbox(text[], integer), souqak.mark_outbox_sent(bigint, uuid),
    souqak.mark_outbox_failed(bigint, uuid, text) TO sq_worker;

COMMIT;
