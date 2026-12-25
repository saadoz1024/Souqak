-- Apply after 2027-01-10-19-staff-payment-troubles.sql, under the same owner.
--
-- Money that somebody could send to a buyer twice, or that could stay at the company (code review, 25 December 2026):
-- 1. The list of late payments says what the company does with each of them. Until now it asked staff for money
--    that was already on its way.
-- 2. Another amount than ours goes back only when its order is over. Until then the buyer can still pay it.
-- 3. A refund that the company refused can end because staff paid it another way: who, when and how.
BEGIN;

-- As in 2026-12-25-money.sql, and atCompany: the last try of the company to send this money back. waiting: it is on its
-- way, so nobody may send it as well. failed: the company said no. Null: no company was asked.
CREATE OR REPLACE FUNCTION money.late_payment_view(l souqak.late_payments) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('orderId', l.order_id, 'orderStatus', l.order_status, 'method', l.method,
        'amountMinor', l.amount_minor, 'currency', l.currency, 'receivedAt', l.received_at, 'state', l.state,
        'returnedAt', l.returned_at, 'revision', l.revision::text,
        'atCompany', (SELECT r.state FROM souqak.payment_refunds r WHERE r.source = 'late:' || l.order_id
            ORDER BY r.again DESC LIMIT 1))
$$;

---------------------------------------------------------------------------------------------------
-- elsewhere: the company said no, and then staff paid it another way. Like every state but failed it ends the money for
-- good: no new try, no second refund of this payment, and ours no longer buys anything with it.
ALTER TABLE souqak.payment_refunds DROP CONSTRAINT payment_refunds_state_check;
ALTER TABLE souqak.payment_refunds
    ADD COLUMN elsewhere_by text, ADD COLUMN elsewhere_at timestamptz, ADD COLUMN elsewhere_how text,
    ADD CONSTRAINT payment_refunds_state_check CHECK (state IN ('waiting', 'succeeded', 'failed', 'elsewhere')),
    ADD CONSTRAINT payment_refunds_elsewhere_check CHECK (CASE WHEN state = 'elsewhere'
        THEN num_nulls(elsewhere_by, elsewhere_at, elsewhere_how) = 0 AND length(btrim(elsewhere_how)) BETWEEN 1 AND 300
        ELSE num_nonnulls(elsewhere_by, elsewhere_at, elsewhere_how) = 0 END);

-- Only for a line of money_payment_troubles with byHand. A late payment has its own step, money_return_late.
-- ok: written down, also when somebody did it before: the first words stay. conflict: read the list again.
CREATE FUNCTION souqak.money_refund_paid_elsewhere(refund_key text, how text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    refused souqak.payment_refunds%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.manage') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    IF (length(btrim(how)) BETWEEN 1 AND 300) IS NOT TRUE THEN
        RETURN '{"outcome": "invalid"}';
    END IF;
    SELECT * INTO refused FROM souqak.payment_refunds r WHERE r.key = refund_key;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    -- One after the other with money_refund_again and settle_payment, which lock the payment too.
    PERFORM 1 FROM souqak.shopper_order_payments p WHERE p.order_id = refused.order_id FOR UPDATE;
    SELECT * INTO refused FROM souqak.payment_refunds r WHERE r.source = refused.source ORDER BY r.again DESC LIMIT 1;
    IF refused.key <> refund_key OR refused.state NOT IN ('failed', 'elsewhere') OR refused.source LIKE 'late:%'
        OR NOT souqak.refund_still_owed(refused) THEN
        RETURN '{"outcome": "conflict"}';
    END IF;
    IF refused.state = 'failed' THEN
        UPDATE souqak.payment_refunds r SET state = 'elsewhere', elsewhere_by = souqak.request_user(),
            elsewhere_at = clock_timestamp(), elsewhere_how = btrim(how)
        WHERE r.key = refund_key RETURNING * INTO refused;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'refund', souqak.refund_view(refused));
END
$$;
REVOKE ALL ON FUNCTION souqak.money_refund_paid_elsewhere(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.money_refund_paid_elsewhere(text,text) TO sq_app;

---------------------------------------------------------------------------------------------------
-- As in 2027-01-10-03-payments.sql, but not before the order is over.
CREATE OR REPLACE FUNCTION souqak.money_return_other_amount(company text, event text) RETURNS jsonb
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
    -- Until the order is over, ours can still come and buy it. A payment that already went back would buy nothing.
    IF EXISTS (SELECT FROM souqak.shopper_orders o WHERE o.id = told.order_id AND o.status = 'awaiting_payment') THEN
        RETURN '{"outcome": "conflict"}';
    END IF;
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

-- As in 2027-01-10-03-payments.sql, with the same problems, but another amount only when its order is over. byHand: the
-- line can also end with money_refund_paid_elsewhere(key, how).
CREATE OR REPLACE FUNCTION souqak.money_payment_troubles() RETURNS jsonb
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
            JOIN souqak.shopper_orders o ON o.id = e.order_id AND o.status <> 'awaiting_payment'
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
            'at', souqak.order_time(t.at), 'key', t.key, 'eventId', t.event_id,
            'byHand', t.problem = 'refund_refused' AND t.key NOT LIKE 'late:%') ORDER BY t.at DESC, t.order_id), '[]')
        FROM counted t JOIN souqak.shopper_order_payments p ON p.order_id = t.order_id WHERE t.place <= 100));
END
$$;

COMMIT;
