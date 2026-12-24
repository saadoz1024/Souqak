-- DRAFT, never applied yet. The lead gives it its number after C0, and only then it goes into
-- db/pilot/migrations.json. Apply after 2027-01-10-01, which makes the role sq_payments, under the same owner.
--
-- Payments through a payment company. The simulated payment stays for tests, as something of its own.
--
-- WHO MAY CALL WHAT
--   sq_app       begin_payment (the person, for an own order). money_payment_troubles (staff) gets its GRANT with
--                the server code that asks for it, because sq_app holds no right that nothing uses
--   sq_payments  payment_started, settle_payment, payments_to_look_up, claim_refunds, settle_refund
--   Guests, shoppers and the server share sq_app. So nothing that says "this is paid" or "this went back"
--   may ever be granted to it. That is also why settle_simulated_payment is taken from sq_app here: only a
--   local or a test database gives it back, in its own setup:
--     GRANT EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) TO sq_app;
--
-- MONEY THAT GOES BACK. The ledger stays the one place that decides it (souqak.refund_part). A line there
-- about an order that a company was paid for puts a refund in the queue, in the same transaction, whoever caused
-- it: a cancelled part, a return, a dispute. The server then asks the company, with the same key each time.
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
    ADD CONSTRAINT shopper_order_payments_company CHECK (
        (reference IS NULL) = (page_url IS NULL) AND (reference IS NULL) = (next_look_at IS NULL)
        AND (reference IS NOT NULL OR company_result IS NULL)
        AND (reference IS NULL OR provider NOT IN ('simulated', 'none'))),
    ADD CONSTRAINT shopper_order_payments_reference UNIQUE (provider, reference);
CREATE INDEX shopper_order_payments_unknown ON souqak.shopper_order_payments (next_look_at)
    WHERE reference IS NOT NULL AND company_result IS NULL;

-- Each event of a company counts once.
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
    PRIMARY KEY (provider, event_id)
);
CREATE INDEX payment_events_by_order ON souqak.payment_events (order_id);

CREATE TABLE souqak.payment_refunds (
    -- From the source: refund:return:ret-..., refund:cancel:ord-...:shop-a, late:ord-...
    -- The company gets it too, and never pays the same key back twice.
    key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 220),
    order_id text NOT NULL REFERENCES souqak.shopper_order_payments,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'succeeded', 'failed')),
    -- The company's name for the refund.
    reference text CHECK (length(reference) BETWEEN 1 AND 200),
    asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    tries integer NOT NULL DEFAULT 0 CHECK (tries >= 0),
    next_try_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    CHECK ((state = 'waiting') = (ended_at IS NULL))
);
CREATE INDEX payment_refunds_due ON souqak.payment_refunds (next_try_at) WHERE state = 'waiting';
CREATE INDEX payment_refunds_by_order ON souqak.payment_refunds (order_id);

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
    UPDATE souqak.shopper_order_payments p SET provider = company WHERE p.order_id = target AND p.provider <> company;
    RETURN jsonb_build_object('outcome', 'ok', 'payment', jsonb_build_object('paid', false,
        'url', payment.page_url, 'amountMinor', payment.amount_minor, 'currency', payment.currency,
        'method', payment.method, 'key', 'order:' || target));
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
-- nothing is sold and nothing ends. Neither tells the company anything about the order or the person.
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

    SELECT * INTO earlier FROM souqak.payment_events e WHERE e.provider = company AND e.event_id = event;
    IF FOUND THEN
        IF (earlier.order_id, earlier.result, earlier.amount_minor, earlier.currency)
           IS DISTINCT FROM (target, told, amount, told_currency) THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', earlier.outcome);
    END IF;

    IF amount <> payment.amount_minor OR told_currency <> payment.currency THEN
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
            INSERT INTO souqak.payment_refunds (key, order_id, amount_minor)
            VALUES ('late:' || target, target, payment.amount_minor) ON CONFLICT (key) DO NOTHING;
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

-- Payments whose end nobody told us, for three days. An order that ran out of time is asked about too: that
-- is how money is found that came too late. Taking one sets its next turn, so two workers never ask at once.
CREATE FUNCTION souqak.payments_to_look_up(company text, batch integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    due_now jsonb;
BEGIN
    WITH due AS (
        SELECT p.order_id FROM souqak.shopper_order_payments p
        WHERE p.provider = company AND p.reference IS NOT NULL AND p.company_result IS NULL
          AND p.next_look_at <= now() AND p.started_at > now() - interval '3 days'
        ORDER BY p.next_look_at LIMIT least(greatest(batch, 0), 100) FOR UPDATE SKIP LOCKED
    ), taken AS (
        UPDATE souqak.shopper_order_payments p
        SET looks = p.looks + 1, next_look_at = clock_timestamp() + souqak.payment_pause(p.looks + 1)
        FROM due WHERE p.order_id = due.order_id RETURNING p.reference
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('reference', t.reference)), '[]') INTO due_now FROM taken t;
    RETURN jsonb_build_object('outcome', 'ok', 'payments', due_now);
END
$$;

---------------------------------------------------------------------------------------------------
-- Refunds.

CREATE FUNCTION money.queue_company_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.payment_refunds (key, order_id, amount_minor)
    SELECT NEW.key, p.order_id, NEW.gross_minor FROM souqak.shopper_order_payments p
    WHERE p.order_id = NEW.order_id AND p.company_result = 'succeeded'
    ON CONFLICT (key) DO NOTHING;
    RETURN NULL;
END
$$;
CREATE TRIGGER queue_company_refund AFTER INSERT ON money.events
    FOR EACH ROW WHEN (NEW.kind = 'refund' AND NEW.source = 'shop') EXECUTE FUNCTION money.queue_company_refund();

-- The next refunds to send. Taking one sets its next turn, for when nobody says how it went.
CREATE FUNCTION souqak.claim_refunds(company text, batch integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    due_now jsonb;
BEGIN
    WITH due AS (
        SELECT r.key, p.reference FROM souqak.payment_refunds r
        JOIN souqak.shopper_order_payments p ON p.order_id = r.order_id
        WHERE r.state = 'waiting' AND r.next_try_at <= now() AND p.provider = company
        ORDER BY r.next_try_at LIMIT least(greatest(batch, 0), 100) FOR UPDATE OF r SKIP LOCKED
    ), taken AS (
        UPDATE souqak.payment_refunds r
        SET tries = r.tries + 1, next_try_at = clock_timestamp() + souqak.payment_pause(r.tries + 1)
        FROM due WHERE r.key = due.key RETURNING r.key, due.reference, r.amount_minor
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('key', t.key, 'reference', t.reference,
        'amountMinor', t.amount_minor)), '[]') INTO due_now FROM taken t;
    RETURN jsonb_build_object('outcome', 'ok', 'refunds', due_now);
END
$$;

-- What the company said about a refund. waiting: it is asked again later, with the same key.
CREATE FUNCTION souqak.settle_refund(refund_key text, company_reference text, told text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    refund souqak.payment_refunds%ROWTYPE;
BEGIN
    IF (told IN ('succeeded', 'failed', 'waiting')) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;
    SELECT * INTO refund FROM souqak.payment_refunds r WHERE r.key = refund_key FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF refund.state <> 'waiting' THEN
        RETURN jsonb_build_object('outcome', CASE WHEN refund.state = told THEN 'ok' ELSE 'conflict' END);
    END IF;
    UPDATE souqak.payment_refunds r SET state = told, reference = company_reference,
        ended_at = CASE WHEN told <> 'waiting' THEN clock_timestamp() END
    WHERE r.key = refund_key;
    IF told = 'succeeded' AND refund_key = 'late:' || refund.order_id THEN
        UPDATE souqak.late_payments l SET state = 'returned', returned_by = session_user,
            returned_at = clock_timestamp(), revision = l.revision + 1
        WHERE l.order_id = refund.order_id AND l.state = 'to_return';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- As in 2026-12-25-money.sql, but money that a company holds goes back through the company. By hand nobody may
-- say that it did, and nobody sends it a second time another way.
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
        IF EXISTS (SELECT FROM souqak.payment_refunds r WHERE r.key = 'late:' || target) THEN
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

-- What only a person can solve: a refund the company refused or does not answer, and a payment of another
-- amount. The newest 100.
CREATE FUNCTION souqak.money_payment_troubles() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'troubles', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('problem', t.problem, 'orderId', t.order_id,
            'provider', p.provider, 'reference', p.reference, 'amountMinor', t.amount_minor,
            'currency', t.currency, 'at', souqak.order_time(t.at)) ORDER BY t.at DESC), '[]')
        FROM (
            SELECT * FROM (
                SELECT CASE r.state WHEN 'failed' THEN 'refund_refused' ELSE 'refund_unanswered' END AS problem,
                    r.order_id, r.amount_minor, 'SAR' AS currency, r.asked_at AS at
                FROM souqak.payment_refunds r WHERE r.state = 'failed' OR (r.state = 'waiting' AND r.tries >= 5)
                UNION ALL
                SELECT 'other_amount', e.order_id, e.amount_minor, e.currency, e.received_at
                FROM souqak.payment_events e WHERE e.outcome = 'mismatch' AND e.result = 'succeeded'
            ) one ORDER BY one.at DESC LIMIT 100
        ) t JOIN souqak.shopper_order_payments p ON p.order_id = t.order_id));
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
REVOKE ALL ON FUNCTION souqak.payment_pause(integer), souqak.begin_payment(text,text),
    souqak.payment_started(text,text,text,text), souqak.settle_payment(text,text,text,text,bigint,text),
    souqak.payments_to_look_up(text,integer), money.queue_company_refund(), souqak.claim_refunds(text,integer),
    souqak.settle_refund(text,text,text), souqak.money_payment_troubles() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION souqak.settle_simulated_payment(text,text) FROM PUBLIC, sq_app;
GRANT EXECUTE ON FUNCTION souqak.begin_payment(text,text) TO sq_app;
GRANT USAGE ON SCHEMA souqak TO sq_payments;
GRANT EXECUTE ON FUNCTION souqak.payment_started(text,text,text,text),
    souqak.settle_payment(text,text,text,text,bigint,text), souqak.payments_to_look_up(text,integer),
    souqak.claim_refunds(text,integer), souqak.settle_refund(text,text,text) TO sq_payments;

COMMIT;
