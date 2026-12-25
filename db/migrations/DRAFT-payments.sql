-- DRAFT, never applied yet. The lead gives it its number after C0, and only then it goes into
-- db/pilot/migrations.json. Apply after 2027-01-10-01, which makes the role sq_payments, under the same owner.
--
-- Payments through a payment company. The simulated payment stays for tests, as something of its own.
--
-- WHO MAY CALL WHAT
--   sq_app       begin_payment (the person, for an own order)
--   nobody yet   for staff: money_payment_troubles, money_refund_again, money_return_other_amount. Their GRANT to
--                sq_app comes with the server code that asks for them, because sq_app holds no right that
--                nothing uses
--   sq_payments  payment_started, settle_payment, next_payment_to_look_up, next_refund, settle_refund
--   Guests, shoppers and the server share sq_app. So nothing that says "this is paid" or "this went back"
--   may ever be granted to it. That is also why settle_simulated_payment is taken from sq_app here: only a
--   local or a test database gives it back, in its own setup:
--     GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app;
--
-- MONEY THAT GOES BACK. The ledger stays the one place that decides it (souqak.refund_part). A line there
-- about an order that a company was paid for puts a refund in the queue, in the same transaction, whoever caused
-- it: a cancelled part, a return, a dispute. The server then asks the company, with the same key each time.
-- What was never sold is in no ledger: a payment that came too late goes back by itself, and another amount
-- than ours when staff say so. After a no of the company staff can ask again, which is a try with its own key.
BEGIN;

---------------------------------------------------------------------------------------------------
-- The payment of an order. provider: 'simulated', 'none' when there was nothing to pay, or a company.

ALTER TABLE souqak.shopper_order_payments DROP CONSTRAINT shopper_order_payments_provider_check;
ALTER TABLE souqak.shopper_order_payments
    ADD CONSTRAINT shopper_order_payments_provider_check CHECK (provider COLLATE "C" ~ '^[a-z][a-z0-9-]{0,39}$'),
    -- The company's name for the payment, and its page for the shopper.
    ADD COLUMN reference text CHECK (length(reference) BETWEEN 1 AND 200),
    ADD COLUMN page_url text CHECK (length(page_url) BETWEEN 1 AND 2000),
    -- What the company said in the end. The order can have ended otherwise: see souqak.late_payments.
    ADD COLUMN company_result text CHECK (company_result IN ('succeeded', 'failed', 'abandoned')),
    ADD COLUMN looks integer NOT NULL DEFAULT 0 CHECK (looks >= 0),
    ADD COLUMN next_look_at timestamptz,
    -- When the company last said that it is still open.
    ADD COLUMN answered_at timestamptz,
    ADD CONSTRAINT shopper_order_payments_company CHECK (
        (reference IS NULL) = (page_url IS NULL) AND (reference IS NULL) = (next_look_at IS NULL)
        AND (reference IS NOT NULL OR company_result IS NULL)
        AND (reference IS NULL OR provider NOT IN ('simulated', 'none'))),
    ADD CONSTRAINT shopper_order_payments_reference UNIQUE (provider, reference);
CREATE INDEX shopper_order_payments_unknown ON souqak.shopper_order_payments (next_look_at)
    WHERE reference IS NOT NULL AND company_result IS NULL;

-- Each event of a company counts once. Another result is another event, also under the same id: some companies name
-- the event after the payment, and after a refused card the next one pays.
CREATE TABLE souqak.payment_events (
    provider text NOT NULL,
    event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 200),
    order_id text NOT NULL REFERENCES souqak.shopper_orders,
    result text NOT NULL CHECK (result IN ('succeeded', 'failed', 'abandoned')),
    -- As the company said it, also when it is not ours.
    amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
    currency text NOT NULL CHECK (currency COLLATE "C" ~ '^[A-Z]{3}$'),
    outcome text NOT NULL CHECK (outcome IN ('ok', 'conflict', 'mismatch')),
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (provider, event_id, result)
);
CREATE INDEX payment_events_other_amount ON souqak.payment_events (order_id) WHERE outcome = 'mismatch';

-- One line for each try to send money back.
CREATE TABLE souqak.payment_refunds (
    -- Why: refund:return:ret-... or refund:cancel:ord-...:shop-a as in the ledger, late:ord-... for a payment
    -- that came too late, other:ord-... for another amount than ours.
    source text NOT NULL CHECK (length(source) BETWEEN 1 AND 220),
    -- 0, and one more each time staff ask again.
    again integer NOT NULL DEFAULT 0 CHECK (again >= 0),
    -- The company gets it too. The same key is never paid back twice, and always gets the same answer.
    key text PRIMARY KEY GENERATED ALWAYS AS
        (source || CASE WHEN again > 0 THEN ':again-' || again::text ELSE '' END) STORED,
    order_id text NOT NULL REFERENCES souqak.shopper_order_payments,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    -- Ours, or for another amount the one that the company named.
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency COLLATE "C" ~ '^[A-Z]{3}$'),
    state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'succeeded', 'failed')),
    -- The company's name for the refund.
    reference text CHECK (length(reference) BETWEEN 1 AND 200),
    -- When the company last said how it stands.
    answered_at timestamptz,
    -- Null: nobody had to.
    asked_by text,
    asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    tries integer NOT NULL DEFAULT 0 CHECK (tries >= 0),
    next_try_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    CHECK ((state = 'waiting') = (ended_at IS NULL))
);
-- One try at a time, and none after the money went back.
CREATE UNIQUE INDEX payment_refunds_one_try ON souqak.payment_refunds (source) WHERE state <> 'failed';
CREATE INDEX payment_refunds_by_source ON souqak.payment_refunds (source, again);
CREATE INDEX payment_refunds_due ON souqak.payment_refunds (next_try_at) WHERE state = 'waiting';

ALTER TABLE souqak.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.payment_refunds ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions below are the only way in.
REVOKE ALL ON souqak.payment_events, souqak.payment_refunds
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper, sq_app, sq_payments;

-- 1, 2, 4 ... minutes, at most 6 hours.
CREATE FUNCTION souqak.payment_pause(tries integer) RETURNS interval
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT make_interval(mins => least(360, power(2, least(greatest(tries, 0), 10))::integer))
$$;

---------------------------------------------------------------------------------------------------
-- Starting.

-- The shopper is about to pay for an own order. Says how much, and gives the page when there is one already.
-- After this only the company ends the payment. The amount is the one in the order, never one that was sent.
CREATE FUNCTION souqak.begin_payment(target text, company text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    paying souqak.shopper_orders%ROWTYPE;
    payment souqak.shopper_order_payments%ROWTYPE;
    closes timestamptz;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF (company COLLATE "C" ~ '^[a-z][a-z0-9-]{0,39}$' AND company NOT IN ('simulated', 'none')) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    -- The same order of locks as when an order is placed.
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR NO KEY UPDATE;
    SELECT * INTO paying FROM souqak.shopper_orders o
    WHERE o.id = target AND o.account_id = person FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF paying.status = 'awaiting_payment' AND paying.held_until <= clock_timestamp() THEN
        PERFORM souqak.finish_order(target, 'expired');
        paying.status := 'expired';
    END IF;
    SELECT * INTO payment FROM souqak.shopper_order_payments p WHERE p.order_id = target FOR UPDATE;
    -- Over, or begun with another company before the settings changed.
    IF paying.status <> 'awaiting_payment' OR (payment.reference IS NOT NULL AND payment.provider <> company) THEN
        RETURN jsonb_build_object('outcome', 'conflict', 'order', souqak.order_view(target));
    END IF;
    -- A coupon can pay for everything, and a company takes no payment of 0.
    IF payment.amount_minor = 0 THEN
        UPDATE souqak.shopper_order_payments p SET provider = 'none' WHERE p.order_id = target;
        PERFORM souqak.finish_order(target, 'paid');
        RETURN jsonb_build_object('outcome', 'ok', 'payment', jsonb_build_object('paid', true, 'url', NULL));
    END IF;
    -- The company's page closes 3 minutes before the order ends, so that a payment made in time also arrives in time.
    -- Counted from the order and not from now: the same key must always bring the company the same request.
    closes := paying.held_until - interval '3 minutes';
    IF payment.reference IS NULL AND closes <= clock_timestamp() THEN
        -- Too late to open a page, and nobody ever had one.
        PERFORM souqak.finish_order(target, 'expired');
        RETURN jsonb_build_object('outcome', 'conflict', 'order', souqak.order_view(target));
    END IF;
    UPDATE souqak.shopper_order_payments p SET provider = company WHERE p.order_id = target AND p.provider <> company;
    RETURN jsonb_build_object('outcome', 'ok', 'payment', jsonb_build_object('paid', false,
        'url', payment.page_url, 'amountMinor', payment.amount_minor, 'currency', payment.currency,
        'method', payment.method, 'key', 'order:' || target, 'expiresAt', souqak.order_time(closes)));
END
$$;

-- The company made the payment. Also kept when the order ended meanwhile: money may still come.
CREATE FUNCTION souqak.payment_started(target text, company text, company_reference text, page text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    payment souqak.shopper_order_payments%ROWTYPE;
BEGIN
    IF company_reference IS NULL OR page IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    SELECT * INTO payment FROM souqak.shopper_order_payments p
    WHERE p.order_id = target AND p.provider = company AND company NOT IN ('simulated', 'none') FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF payment.reference IS NOT NULL THEN
        RETURN jsonb_build_object('outcome',
            CASE WHEN payment.reference = company_reference THEN 'ok' ELSE 'conflict' END);
    END IF;
    UPDATE souqak.shopper_order_payments p
    SET reference = company_reference, page_url = page, next_look_at = clock_timestamp() + souqak.payment_pause(1)
    WHERE p.order_id = target;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

---------------------------------------------------------------------------------------------------
-- Ending. The rules of settle_simulated_payment, with the word of the company in place of the shopper's.

-- ok: the order ended this way. conflict: it had ended otherwise. mismatch: not our amount or currency, so
-- nothing is sold and nothing ends. None of them tells the company anything about the order or the person.
-- reused: the same event and result came before, with another amount or for another payment. Nothing is saved, and
-- the company gets no yes, so that somebody looks. waiting: nothing ended, also when the notice is about something else.
CREATE FUNCTION souqak.settle_payment(
    company text, company_reference text, event text, told text, amount bigint, told_currency text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted text := CASE told WHEN 'succeeded' THEN 'paid' WHEN 'failed' THEN 'payment_failed'
        WHEN 'abandoned' THEN 'abandoned' END;
    target text;
    buyer text;
    paying souqak.shopper_orders%ROWTYPE;
    payment souqak.shopper_order_payments%ROWTYPE;
    earlier souqak.payment_events%ROWTYPE;
    answer text;
BEGIN
    IF told = 'waiting' THEN
        -- Written down, so that staff see only the payments that the company says nothing about.
        UPDATE souqak.shopper_order_payments p SET answered_at = clock_timestamp()
        WHERE p.provider = company AND p.reference = company_reference;
        RETURN jsonb_build_object('outcome', 'waiting');
    END IF;
    IF (wanted IS NOT NULL AND length(event) BETWEEN 1 AND 200 AND amount >= 0
        AND told_currency COLLATE "C" ~ '^[A-Z]{3}$') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    SELECT o.id, o.account_id INTO target, buyer
    FROM souqak.shopper_order_payments p JOIN souqak.shopper_orders o ON o.id = p.order_id
    WHERE p.provider = company AND p.reference = company_reference;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = buyer FOR NO KEY UPDATE;
    SELECT * INTO paying FROM souqak.shopper_orders o WHERE o.id = target FOR UPDATE;
    SELECT * INTO payment FROM souqak.shopper_order_payments p WHERE p.order_id = target FOR UPDATE;

    SELECT * INTO earlier FROM souqak.payment_events e
    WHERE e.provider = company AND e.event_id = event AND e.result = told;
    IF FOUND THEN
        IF (earlier.order_id, earlier.amount_minor, earlier.currency) IS DISTINCT FROM (target, amount, told_currency) THEN
            RETURN jsonb_build_object('outcome', 'reused');
        END IF;
        RETURN jsonb_build_object('outcome', earlier.outcome);
    END IF;

    IF amount <> payment.amount_minor OR told_currency <> payment.currency
       -- Another amount of this payment went back or is on its way. It cannot also buy something, or go back twice.
       OR (told = 'succeeded' AND EXISTS (SELECT FROM souqak.payment_refunds r
           WHERE r.source = 'other:' || target AND r.state <> 'failed')) THEN
        answer := 'mismatch';
    ELSE
        IF paying.status = 'awaiting_payment' THEN
            -- After the time ran out the pieces may be promised to others, so a late yes is no sale.
            paying.status := CASE WHEN paying.held_until > clock_timestamp() THEN wanted ELSE 'expired' END;
            PERFORM souqak.finish_order(target, paying.status);
        END IF;
        IF wanted = 'paid' AND paying.status <> 'paid' THEN
            INSERT INTO souqak.late_payments (order_id, order_status, method, amount_minor, currency)
            VALUES (target, paying.status, payment.method, payment.amount_minor, payment.currency)
            ON CONFLICT (order_id) DO NOTHING;
            INSERT INTO souqak.payment_refunds (source, order_id, amount_minor)
            VALUES ('late:' || target, target, payment.amount_minor) ON CONFLICT DO NOTHING;
        END IF;
        -- A payment can fail first and succeed after all. Once paid it stays paid.
        UPDATE souqak.shopper_order_payments p SET company_result = told
        WHERE p.order_id = target AND p.company_result IS DISTINCT FROM 'succeeded';
        answer := CASE WHEN paying.status = wanted THEN 'ok' ELSE 'conflict' END;
    END IF;
    INSERT INTO souqak.payment_events (provider, event_id, order_id, result, amount_minor, currency, outcome)
    VALUES (company, event, target, told, amount, told_currency, answer);
    RETURN jsonb_build_object('outcome', answer);
END
$$;

-- A payment whose end nobody told us, for three days. An order that ran out of time is asked about too: that
-- is how money is found that came too late. Null: none is due.
-- Always one, here and in next_refund. Taking it sets its next turn, 2 minutes later at first, and our server waits
-- 30 seconds at most for the company (lib/server/payments.ts). Whoever took many would still ask about the last ones when a second
-- worker takes them again.
CREATE FUNCTION souqak.next_payment_to_look_up(company text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    taken jsonb;
BEGIN
    WITH due AS (
        SELECT p.order_id FROM souqak.shopper_order_payments p
        WHERE p.provider = company AND p.reference IS NOT NULL AND p.company_result IS NULL
          AND p.next_look_at <= now() AND p.started_at > now() - interval '3 days'
        ORDER BY p.next_look_at LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE souqak.shopper_order_payments p
    SET looks = p.looks + 1, next_look_at = clock_timestamp() + souqak.payment_pause(p.looks + 1)
    FROM due WHERE p.order_id = due.order_id
    RETURNING jsonb_build_object('reference', p.reference) INTO taken;
    RETURN jsonb_build_object('outcome', 'ok', 'payment', taken);
END
$$;

---------------------------------------------------------------------------------------------------
-- Refunds.

CREATE FUNCTION money.queue_company_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.payment_refunds (source, order_id, amount_minor)
    SELECT NEW.key, p.order_id, NEW.gross_minor FROM souqak.shopper_order_payments p
    WHERE p.order_id = NEW.order_id AND p.company_result = 'succeeded'
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;
CREATE TRIGGER queue_company_refund AFTER INSERT ON money.events
    FOR EACH ROW WHEN (NEW.kind = 'refund' AND NEW.source = 'shop') EXECUTE FUNCTION money.queue_company_refund();

-- The next refund, one at a time. Null: none is due. refundReference: the company's name for it, once it has answered.
-- From then on it is only asked about and never sent again: some companies forget a key after a day.
CREATE FUNCTION souqak.next_refund(company text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    taken jsonb;
BEGIN
    WITH due AS (
        SELECT r.key, p.reference FROM souqak.payment_refunds r
        JOIN souqak.shopper_order_payments p ON p.order_id = r.order_id
        WHERE r.state = 'waiting' AND r.next_try_at <= now() AND p.provider = company
        ORDER BY r.next_try_at LIMIT 1 FOR UPDATE OF r SKIP LOCKED
    )
    UPDATE souqak.payment_refunds r
    SET tries = r.tries + 1, next_try_at = clock_timestamp() + souqak.payment_pause(r.tries + 1)
    FROM due WHERE r.key = due.key
    RETURNING jsonb_build_object('key', r.key, 'reference', due.reference,
        'amountMinor', r.amount_minor, 'currency', r.currency, 'refundReference', r.reference) INTO taken;
    RETURN jsonb_build_object('outcome', 'ok', 'refund', taken);
END
$$;

-- What the company said about a refund. waiting: we ask later how it stands, by the company's name for it.
CREATE FUNCTION souqak.settle_refund(refund_key text, company_reference text, told text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    refund souqak.payment_refunds%ROWTYPE;
BEGIN
    IF (told IN ('succeeded', 'failed', 'waiting') AND company_reference IS NOT NULL) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    SELECT * INTO refund FROM souqak.payment_refunds r WHERE r.key = refund_key FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF refund.state <> 'waiting' THEN
        RETURN jsonb_build_object('outcome', CASE WHEN refund.state = told THEN 'ok' ELSE 'conflict' END);
    END IF;
    UPDATE souqak.payment_refunds r SET state = told, reference = company_reference, answered_at = clock_timestamp(),
        ended_at = CASE WHEN told <> 'waiting' THEN clock_timestamp() END
    WHERE r.key = refund_key;
    IF told = 'succeeded' AND refund.source = 'late:' || refund.order_id THEN
        UPDATE souqak.late_payments l SET state = 'returned', returned_by = session_user,
            returned_at = clock_timestamp(), revision = l.revision + 1
        WHERE l.order_id = refund.order_id AND l.state = 'to_return';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- As in 2026-12-25-money.sql, but money that a company holds goes back through the company. While that is on its
-- way nobody may say by hand that it went back, or send it a second time another way. After a no they may.
CREATE OR REPLACE FUNCTION souqak.money_return_late(target text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    late souqak.late_payments%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.manage') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    SELECT * INTO late FROM souqak.late_payments l WHERE l.order_id = target FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    IF late.state = 'to_return' THEN
        IF EXISTS (SELECT FROM souqak.payment_refunds r WHERE r.source = 'late:' || target AND r.state <> 'failed') THEN
            RETURN '{"outcome": "conflict"}';
        END IF;
        IF late.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', late.revision::text);
        END IF;
        UPDATE souqak.late_payments l SET state = 'returned', returned_by = souqak.request_user(),
            returned_at = clock_timestamp(), revision = l.revision + 1
        WHERE l.order_id = target RETURNING * INTO late;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'payment', money.late_payment_view(late) || '{"simulated": true}');
END
$$;

-- False when a try needs no other one after it: staff gave the late payment back by hand, or after another
-- amount ours came as well.
CREATE FUNCTION souqak.refund_still_owed(r souqak.payment_refunds) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE r.source
        WHEN 'late:' || r.order_id THEN EXISTS (SELECT FROM souqak.late_payments l
            WHERE l.order_id = r.order_id AND l.state = 'to_return')
        WHEN 'other:' || r.order_id THEN EXISTS (SELECT FROM souqak.shopper_order_payments p
            WHERE p.order_id = r.order_id AND p.company_result IS DISTINCT FROM 'succeeded')
        ELSE true END
$$;

CREATE FUNCTION souqak.refund_view(r souqak.payment_refunds) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('key', r.key, 'state', r.state, 'amountMinor', r.amount_minor, 'currency', r.currency)
$$;

-- Staff ask again for a refund that the company refused. The old key would only get the old answer.
-- ok: it is on its way or back, also when somebody asked before. conflict: nothing was asked, read the list again.
CREATE FUNCTION souqak.money_refund_again(refund_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    refused souqak.payment_refunds%ROWTYPE;
    last souqak.payment_refunds%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.manage') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    SELECT * INTO refused FROM souqak.payment_refunds r WHERE r.key = refund_key;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    -- One after the other, also with settle_payment (the payment) and money_return_late (the late payment).
    PERFORM 1 FROM souqak.shopper_order_payments p WHERE p.order_id = refused.order_id FOR UPDATE;
    PERFORM 1 FROM souqak.late_payments l WHERE l.order_id = refused.order_id FOR UPDATE;
    SELECT * INTO last FROM souqak.payment_refunds r WHERE r.source = refused.source ORDER BY r.again DESC LIMIT 1;
    IF last.key = refund_key AND last.state = 'failed' AND souqak.refund_still_owed(last) THEN
        INSERT INTO souqak.payment_refunds (source, again, order_id, amount_minor, currency, asked_by)
        VALUES (last.source, last.again + 1, last.order_id, last.amount_minor, last.currency, souqak.request_user())
        RETURNING * INTO last;
    ELSIF last.key = refund_key OR last.state = 'failed' THEN
        RETURN '{"outcome": "conflict"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'refund', souqak.refund_view(last));
END
$$;

-- Staff send another amount than ours back, as the company named it. Once for each order.
-- The same answers.
CREATE FUNCTION souqak.money_return_other_amount(company text, event text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    told souqak.payment_events%ROWTYPE;
    payment souqak.shopper_order_payments%ROWTYPE;
    last souqak.payment_refunds%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.manage') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    -- The same id can also stand for a card that was refused. Only money that came can go back.
    SELECT * INTO told FROM souqak.payment_events e WHERE e.provider = company AND e.event_id = event
    ORDER BY (e.result = 'succeeded') DESC LIMIT 1;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    -- One after the other with settle_payment: our amount can come at this moment.
    SELECT * INTO payment FROM souqak.shopper_order_payments p WHERE p.order_id = told.order_id FOR UPDATE;
    SELECT * INTO last FROM souqak.payment_refunds r WHERE r.source = 'other:' || told.order_id
    ORDER BY r.again DESC LIMIT 1;
    -- Nothing was paid, or our own amount came as well, before or after this one.
    IF told.result <> 'succeeded' OR told.amount_minor = 0 OR payment.company_result IS NOT DISTINCT FROM 'succeeded' THEN
        RETURN '{"outcome": "conflict"}';
    END IF;
    -- A refused try of the same amount is asked again with money_refund_again.
    IF last.key IS NULL OR (last.state = 'failed'
        AND (last.amount_minor, last.currency) <> (told.amount_minor, told.currency)) THEN
        INSERT INTO souqak.payment_refunds (source, again, order_id, amount_minor, currency, asked_by)
        VALUES ('other:' || told.order_id, coalesce(last.again + 1, 0), told.order_id, told.amount_minor, told.currency,
            souqak.request_user())
        RETURNING * INTO last;
    ELSIF last.state = 'failed' OR (last.amount_minor, last.currency) <> (told.amount_minor, told.currency) THEN
        RETURN '{"outcome": "conflict"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'refund', souqak.refund_view(last));
END
$$;

-- What only a person can solve. The newest 100 of each problem, so that many of one never hide another.
--   refund_refused      the company said no: money_refund_again(key). A late payment can also go back by hand
--   refund_unanswered   a day without an answer, or nobody sent it: look at the worker and at the company
--   other_amount        not our amount or currency, so nothing was sold: money_return_other_amount(provider, eventId)
--   only_at_company     the same, but nothing here can send it back: look at the company. Another amount of this payment
--                       already went back or is on its way, or the company named an amount of 0
--   payment_unanswered  after 3 days nobody knows how it ended, and we stopped asking: look at the company. Not when it
--                       said on the last day that the payment is still open: then the shopper only closed the page
CREATE FUNCTION souqak.money_payment_troubles() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'troubles', (
        WITH troubles AS (
            SELECT CASE r.state WHEN 'failed' THEN 'refund_refused' ELSE 'refund_unanswered' END AS problem,
                r.order_id, r.amount_minor, r.currency, r.asked_at AS at, r.key, NULL AS event_id
            FROM souqak.payment_refunds r
            WHERE (r.state = 'failed' OR (r.state = 'waiting'
                  AND coalesce(r.answered_at, r.asked_at) <= now() - interval '1 day'))
              AND souqak.refund_still_owed(r)
              AND NOT EXISTS (SELECT FROM souqak.payment_refunds later
                  WHERE later.source = r.source AND later.again > r.again)
            UNION ALL
            -- The company's last word about this order, unless the last try is about that money. other_amount only when
            -- money_return_other_amount would do it.
            SELECT CASE WHEN e.amount_minor = 0 OR latest.state <> 'failed' THEN 'only_at_company' ELSE 'other_amount' END,
                e.order_id, e.amount_minor, e.currency, e.received_at, NULL, e.event_id
            FROM souqak.payment_events e JOIN souqak.shopper_order_payments p ON p.order_id = e.order_id
            LEFT JOIN LATERAL (SELECT r.state, r.amount_minor, r.currency FROM souqak.payment_refunds r
                WHERE r.source = 'other:' || e.order_id ORDER BY r.again DESC LIMIT 1) latest ON true
            WHERE e.outcome = 'mismatch' AND e.result = 'succeeded' AND p.company_result IS DISTINCT FROM 'succeeded'
              AND NOT EXISTS (SELECT FROM souqak.payment_events later WHERE later.order_id = e.order_id
                  AND later.outcome = 'mismatch' AND later.result = 'succeeded'
                  AND (later.received_at, later.event_id) > (e.received_at, e.event_id))
              AND (latest.amount_minor, latest.currency) IS DISTINCT FROM (e.amount_minor, e.currency)
            UNION ALL
            SELECT 'payment_unanswered', p.order_id, p.amount_minor, p.currency, p.started_at, NULL, NULL
            FROM souqak.shopper_order_payments p
            WHERE p.reference IS NOT NULL AND p.company_result IS NULL AND p.started_at <= now() - interval '3 days'
              AND coalesce(p.answered_at, p.started_at) <= p.started_at + interval '2 days'
              AND NOT EXISTS (SELECT FROM souqak.payment_events e WHERE e.order_id = p.order_id AND e.outcome = 'mismatch')
        ), counted AS (
            SELECT t.*, row_number() OVER (PARTITION BY t.problem ORDER BY t.at DESC, t.order_id) AS place FROM troubles t
        )
        SELECT coalesce(jsonb_agg(jsonb_build_object('problem', t.problem, 'orderId', t.order_id,
            'provider', p.provider, 'reference', p.reference, 'amountMinor', t.amount_minor, 'currency', t.currency,
            'at', souqak.order_time(t.at), 'key', t.key, 'eventId', t.event_id) ORDER BY t.at DESC, t.order_id), '[]')
        FROM counted t JOIN souqak.shopper_order_payments p ON p.order_id = t.order_id WHERE t.place <= 100));
END
$$;

---------------------------------------------------------------------------------------------------
-- As in 2026-12-24-16-orders.sql, but only while the payment is a simulated one. Without this a shopper could
-- end a payment that a company is taking.
CREATE OR REPLACE FUNCTION souqak.settle_simulated_payment(target text, result text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    wanted text := CASE result WHEN 'succeeded' THEN 'paid' WHEN 'failed' THEN 'payment_failed'
        WHEN 'abandoned' THEN 'abandoned' END;
    paying souqak.shopper_orders%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR NO KEY UPDATE;
    SELECT * INTO paying FROM souqak.shopper_orders o
    WHERE o.id = target AND o.account_id = person FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF EXISTS (SELECT FROM souqak.shopper_order_payments p WHERE p.order_id = target AND p.provider <> 'simulated') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF paying.status = 'awaiting_payment' THEN
        -- After the time ran out the pieces may be promised to others, so a late yes is no sale.
        paying.status := CASE WHEN paying.held_until > clock_timestamp() THEN wanted ELSE 'expired' END;
        PERFORM souqak.finish_order(target, paying.status);
    END IF;
    IF wanted = 'paid' AND paying.status <> 'paid' THEN
        INSERT INTO souqak.late_payments (order_id, order_status, method, amount_minor, currency)
        SELECT p.order_id, paying.status, p.method, p.amount_minor, p.currency
        FROM souqak.shopper_order_payments p WHERE p.order_id = target
        ON CONFLICT (order_id) DO NOTHING;
    END IF;
    -- The same answer twice is the same answer. Another one later meets what really happened.
    RETURN jsonb_build_object('outcome', CASE WHEN paying.status = wanted THEN 'ok' ELSE 'conflict' END,
        'order', souqak.order_view(target));
END
$$;

---------------------------------------------------------------------------------------------------
-- Every function of this file. tools/migrate.mjs refuses the whole run when PUBLIC can still call one.
REVOKE ALL ON FUNCTION souqak.payment_pause(integer), souqak.begin_payment(text,text),
    souqak.payment_started(text,text,text,text), souqak.settle_payment(text,text,text,text,bigint,text),
    souqak.next_payment_to_look_up(text), money.queue_company_refund(), souqak.next_refund(text),
    souqak.settle_refund(text,text,text), souqak.money_return_late(text,bigint),
    souqak.refund_still_owed(souqak.payment_refunds), souqak.refund_view(souqak.payment_refunds),
    souqak.money_refund_again(text), souqak.money_return_other_amount(text,text),
    souqak.money_payment_troubles() FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.settle_simulated_payment(text,text) FROM PUBLIC, sq_app;
GRANT EXECUTE ON FUNCTION souqak.begin_payment(text,text) TO sq_app;
GRANT USAGE ON SCHEMA souqak TO sq_payments;
GRANT EXECUTE ON FUNCTION souqak.payment_started(text,text,text,text),
    souqak.settle_payment(text,text,text,text,bigint,text), souqak.next_payment_to_look_up(text),
    souqak.next_refund(text), souqak.settle_refund(text,text,text) TO sq_payments;

COMMIT;
