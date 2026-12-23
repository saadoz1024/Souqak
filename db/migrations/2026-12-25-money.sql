-- SIMULATED money: a ledger, balances, withdrawals, plans and invoices. No bank, no payment company,
-- no real money. Apply after the orders, quotes and account security migrations, under the same owner.
--
-- THE LEDGER. One event is one thing that happened, with a key made from its source, so it counts
-- once. Its entries add up to zero over four accounts:
--   store   what Souqak owes a store          buyers  what came from and goes back to buyers
--   fees    what Souqak keeps                 bank    what left for a store's bank
-- Nothing is ever changed or deleted: a mistake is corrected by a new event. A balance is always the
-- sum of entries. No balance is stored.
--
-- HOW MONEY ARRIVES, by triggers, in the transaction of the thing that happened:
--   shop      a part goes from 'unpaid' to 'new' (the payment)        -> sale, and fee when one is set
--             a part becomes 'cancelled'                              -> everything left goes back
--   wholesale a quote is accepted (there is no payment step for it)   -> sale, and fee when one is set
--             the supplier order becomes 'cancelled' or 'completed'   -> back, or received
--
-- WHEN IT MAY BE WITHDRAWN: release_days after the buyer received the goods and while no hold is on
-- it. Until then it is 'on its way'.
--
-- HOW ANOTHER PIECE JOINS. Call these from your own SECURITY DEFINER function, after your own
-- permission check. Nobody can call them directly.
--   souqak.refund_part(order_id, store, amount_minor, key, reason)  null amount: all that is left
--   souqak.hold_part_money(order_id, store, key)                    e.g. while a return is open
--   souqak.release_part_money(key)
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.money.read', 'business'),
    ('vendor.money.withdraw', 'business'),
    ('supplier.money.read', 'business'),
    ('supplier.money.withdraw', 'business'),
    ('business.plan.manage', 'business'),
    ('staff.money.read', 'staff'),
    ('staff.money.manage', 'staff');

CREATE SCHEMA money;
REVOKE ALL ON SCHEMA money FROM PUBLIC;

---------------------------------------------------------------------------------------------------
-- Settings. Starting values, not the owner's decisions yet.

CREATE TABLE money.settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    release_days integer NOT NULL DEFAULT 7 CHECK (release_days BETWEEN 0 AND 365),
    withdrawal_fee_minor bigint NOT NULL DEFAULT 0 CHECK (withdrawal_fee_minor BETWEEN 0 AND 9007199254740991)
);
INSERT INTO money.settings DEFAULT VALUES;

-- Souqak's fee on the goods, without delivery and tax. 250 is 2.5 percent.
CREATE TABLE money.fee_rates (
    store_kind text PRIMARY KEY CHECK (store_kind IN ('vendor', 'supplier', 'factory', 'investor')),
    basis_points integer NOT NULL DEFAULT 0 CHECK (basis_points BETWEEN 0 AND 10000)
);
INSERT INTO money.fee_rates (store_kind) VALUES ('vendor'), ('supplier'), ('factory'), ('investor');

---------------------------------------------------------------------------------------------------
-- The ledger.

CREATE TABLE money.events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Made from the source, such as sale:ord-...:shop-a.
    key text NOT NULL UNIQUE,
    kind text NOT NULL CHECK (kind IN ('sale', 'fee', 'refund', 'withdrawal', 'withdrawal_cancelled')),
    -- No link, here and below: a line outlives whatever it came from.
    merchant_id text NOT NULL,
    -- Null for a withdrawal.
    source text CHECK (source IN ('shop', 'wholesale')),
    order_id text,
    withdrawal_id uuid,
    -- What was paid, refunded, charged or withdrawn, always positive. The entries carry the signs.
    gross_minor bigint NOT NULL CHECK (gross_minor > 0),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    -- The fee rate of the day of the sale. A later change never alters an old sale.
    fee_basis_points integer,
    occurred_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor text NOT NULL,
    reason text CHECK (length(reason) <= 200),
    CHECK ((source IS NULL) = (order_id IS NULL)),
    CHECK ((source IS NULL) = (kind IN ('withdrawal', 'withdrawal_cancelled'))),
    CHECK ((withdrawal_id IS NOT NULL) = (source IS NULL))
);
CREATE INDEX events_by_store ON money.events (merchant_id, occurred_at DESC, id DESC);
CREATE INDEX events_by_order ON money.events (order_id, merchant_id);

CREATE TABLE money.entries (
    event_id bigint NOT NULL REFERENCES money.events,
    account text NOT NULL CHECK (account IN ('store', 'buyers', 'fees', 'bank')),
    amount_minor bigint NOT NULL CHECK (amount_minor <> 0),
    PRIMARY KEY (event_id, account)
);

CREATE FUNCTION money.never_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'The ledger is only added to' USING ERRCODE = '23514';
END
$$;
CREATE TRIGGER never_change BEFORE UPDATE OR DELETE ON money.events
    FOR EACH ROW EXECUTE FUNCTION money.never_change();
CREATE TRIGGER never_empty BEFORE TRUNCATE ON money.events
    FOR EACH STATEMENT EXECUTE FUNCTION money.never_change();
CREATE TRIGGER never_change BEFORE UPDATE OR DELETE ON money.entries
    FOR EACH ROW EXECUTE FUNCTION money.never_change();
CREATE TRIGGER never_empty BEFORE TRUNCATE ON money.entries
    FOR EACH STATEMENT EXECUTE FUNCTION money.never_change();

-- Checked when the transaction ends, so that the entries of one event can be written one by one. By
-- then it runs as whoever saves, who may not read the ledger, so it reads with the owner's rights.
CREATE FUNCTION money.check_balanced() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    target bigint := coalesce((to_jsonb(NEW)->>'event_id')::bigint, (to_jsonb(NEW)->>'id')::bigint);
BEGIN
    IF (SELECT count(*) < 2 OR sum(e.amount_minor) <> 0 FROM money.entries e WHERE e.event_id = target) THEN
        RAISE EXCEPTION 'The entries of an event add up to zero' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON money.events DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION money.check_balanced();
CREATE CONSTRAINT TRIGGER balanced AFTER INSERT ON money.entries DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION money.check_balanced();

-- One row for each store that money left or could leave. Whoever takes money out locks it first, so
-- that two cannot both take the same riyals. It holds no amount.
CREATE TABLE money.wallets (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores
);

CREATE TABLE money.holds (
    key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 200),
    order_id text NOT NULL,
    merchant_id text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    released_at timestamptz
);
CREATE INDEX holds_by_part ON money.holds (order_id, merchant_id) WHERE released_at IS NULL;

-- When a supplier order was received. The wholesale order itself keeps no time.
CREATE TABLE money.wholesale_received (
    order_id text PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

---------------------------------------------------------------------------------------------------
-- Writing.

CREATE FUNCTION money.lock_wallet(store text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO money.wallets (merchant_id) VALUES (store) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM money.wallets w WHERE w.merchant_id = store FOR UPDATE;
END
$$;

-- Null when an event with this key exists already. Entries of 0 are left out.
CREATE FUNCTION money.post(
    new_key text, what text, store text, from_source text, from_order text, from_withdrawal uuid,
    gross bigint, rate integer, moment timestamptz, why text,
    to_store bigint, to_buyers bigint, to_fees bigint, to_bank bigint
) RETURNS bigint
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    new_id bigint;
BEGIN
    INSERT INTO money.events (key, kind, merchant_id, source, order_id, withdrawal_id, gross_minor,
        fee_basis_points, occurred_at, actor, reason)
    VALUES (new_key, what, store, from_source, from_order, from_withdrawal, gross, rate, moment,
        coalesce(souqak.request_user(), session_user::text), why)
    ON CONFLICT (key) DO NOTHING RETURNING id INTO new_id;
    IF new_id IS NOT NULL THEN
        INSERT INTO money.entries (event_id, account, amount_minor)
        SELECT new_id, l.account, l.amount
        FROM (VALUES ('store', to_store), ('buyers', to_buyers), ('fees', to_fees), ('bank', to_bank))
            AS l(account, amount)
        WHERE l.amount <> 0;
    END IF;
    RETURN new_id;
END
$$;

-- base is what the fee is worked out on. Halves of a halala are rounded up.
CREATE FUNCTION money.record_sale(
    from_source text, from_order text, store text, paid bigint, base bigint, moment timestamptz
) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    rate integer;
    fee bigint;
BEGIN
    -- A part that costs nothing moves no money.
    IF paid <= 0 THEN
        RETURN;
    END IF;
    SELECT f.basis_points INTO rate FROM money.fee_rates f
    JOIN souqak.stores s ON s.kind = f.store_kind WHERE s.id = store;
    rate := coalesce(rate, 0);
    fee := least(paid, div(base::numeric * rate + 5000, 10000)::bigint);
    IF money.post('sale:' || from_order || ':' || store, 'sale', store, from_source, from_order, NULL,
        paid, rate, moment, NULL, paid, -paid, 0, 0) IS NOT NULL AND fee > 0 THEN
        PERFORM money.post('fee:' || from_order || ':' || store, 'fee', store, from_source, from_order,
            NULL, fee, rate, moment, NULL, -fee, 0, fee, 0);
    END IF;
END
$$;

-- SIMULATED: money goes back to the buyer. amount null: all that is left. key comes from the source
-- of the refund, so the same call twice refunds once. The fee goes back in the same proportion, worked
-- out on the total refunded so far, so that a whole refund returns exactly the whole fee.
-- Outcomes: ok, nothing (all went back before), missing (no sale), too_much, conflict, invalid.
CREATE FUNCTION souqak.refund_part(target text, store text, amount bigint, key text, why text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    sale money.events%ROWTYPE;
    earlier money.events%ROWTYPE;
    refunded bigint;
    fee bigint;
    fee_back bigint;
    back bigint;
    event_key text := 'refund:' || key;
BEGIN
    IF key IS NULL OR length(key) NOT BETWEEN 1 AND 200 OR amount <= 0 OR length(why) > 200 THEN
        RETURN '{"outcome": "invalid", "simulated": true}';
    END IF;
    -- One refund of a part at a time.
    PERFORM 1 FROM souqak.shopper_order_stores s
    WHERE s.order_id = target AND s.merchant_id = store FOR NO KEY UPDATE;
    PERFORM money.lock_wallet(s.id) FROM souqak.stores s WHERE s.id = store;
    SELECT * INTO sale FROM money.events e WHERE e.key = 'sale:' || target || ':' || store;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing", "simulated": true}';
    END IF;
    SELECT coalesce(sum(e.gross_minor), 0) INTO refunded FROM money.events e
    WHERE e.order_id = target AND e.merchant_id = store AND e.kind = 'refund';

    SELECT * INTO earlier FROM money.events e WHERE e.key = event_key;
    IF FOUND THEN
        IF (earlier.order_id, earlier.merchant_id) IS DISTINCT FROM (target, store)
           OR (amount IS NOT NULL AND earlier.gross_minor <> amount) THEN
            RETURN '{"outcome": "conflict", "simulated": true}';
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'simulated', true, 'amountMinor', earlier.gross_minor,
            'leftMinor', sale.gross_minor - refunded);
    END IF;

    back := coalesce(amount, sale.gross_minor - refunded);
    IF back = 0 THEN
        RETURN '{"outcome": "nothing", "simulated": true}';
    END IF;
    IF back > sale.gross_minor - refunded THEN
        RETURN jsonb_build_object('outcome', 'too_much', 'simulated', true,
            'leftMinor', sale.gross_minor - refunded);
    END IF;
    SELECT coalesce(sum(e.gross_minor), 0) INTO fee FROM money.events e
    WHERE e.order_id = target AND e.merchant_id = store AND e.kind = 'fee';
    fee_back := div(fee::numeric * (refunded + back) * 2 + sale.gross_minor, sale.gross_minor * 2::numeric)
        - div(fee::numeric * refunded * 2 + sale.gross_minor, sale.gross_minor * 2::numeric);
    PERFORM money.post(event_key, 'refund', store, sale.source, target, NULL, back, sale.fee_basis_points,
        clock_timestamp(), why, fee_back - back, back, -fee_back, 0);
    RETURN jsonb_build_object('outcome', 'ok', 'simulated', true, 'amountMinor', back,
        'leftMinor', sale.gross_minor - refunded - back);
END
$$;

CREATE FUNCTION souqak.hold_part_money(target text, store text, key text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM money.lock_wallet(s.id) FROM souqak.stores s WHERE s.id = store;
    INSERT INTO money.holds (key, order_id, merchant_id) VALUES (hold_part_money.key, target, store)
    ON CONFLICT DO NOTHING;
END
$$;

CREATE FUNCTION souqak.release_part_money(key text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE money.holds h SET released_at = clock_timestamp()
    WHERE h.key = release_part_money.key AND h.released_at IS NULL;
END
$$;

CREATE FUNCTION money.shop_part_moved() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF OLD.status = 'unpaid' AND NEW.status = 'new' THEN
        PERFORM money.record_sale('shop', NEW.order_id, NEW.merchant_id, NEW.total_minor,
            NEW.items_minor - NEW.discount_minor, o.paid_at)
        FROM souqak.shopper_orders o WHERE o.id = NEW.order_id;
    ELSIF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
        PERFORM souqak.refund_part(NEW.order_id, NEW.merchant_id, NULL,
            'cancel:' || NEW.order_id || ':' || NEW.merchant_id);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER record_money AFTER UPDATE ON souqak.shopper_order_stores
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION money.shop_part_moved();

CREATE FUNCTION money.record_wholesale_sale(quote sourcing.quotes) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM money.record_sale('wholesale', quote.order_id, quote.supplier_id, v.total_halalas,
        v.subtotal_halalas - v.discount_halalas, quote.closed_at)
    FROM sourcing.versions v WHERE v.quote_id = quote.id AND v.version = quote.version;
END
$$;

CREATE FUNCTION money.quote_accepted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM money.record_wholesale_sale(NEW);
    RETURN NULL;
END
$$;
CREATE TRIGGER record_money AFTER UPDATE ON sourcing.quotes
    FOR EACH ROW WHEN (NEW.state = 'accepted' AND OLD.state <> 'accepted')
    EXECUTE FUNCTION money.quote_accepted();

CREATE FUNCTION money.wholesale_order_moved() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status = 'completed' THEN
        INSERT INTO money.wholesale_received (order_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
    ELSIF NEW.status = 'cancelled' THEN
        PERFORM souqak.refund_part(NEW.id, NEW.merchant_id, NULL, 'cancel:' || NEW.id || ':' || NEW.merchant_id);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER record_money AFTER UPDATE ON souqak.orders
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION money.wholesale_order_moved();

---------------------------------------------------------------------------------------------------
-- Reading. 'mature' means the money of this line may be withdrawn.

CREATE VIEW money.store_lines AS
    SELECT e.id, e.merchant_id, e.kind, e.source, e.order_id, e.withdrawal_id, e.gross_minor,
        e.fee_basis_points, e.occurred_at, (e.occurred_at AT TIME ZONE 'Asia/Riyadh')::date AS day,
        coalesce(n.amount_minor, 0) AS amount_minor,
        CASE e.source
            WHEN 'shop' THEN coalesce(p.status = 'cancelled'
                OR (p.received_at + make_interval(days => c.release_days) <= now() AND h.order_id IS NULL), false)
            WHEN 'wholesale' THEN coalesce(o.status = 'cancelled'
                OR (r.at + make_interval(days => c.release_days) <= now() AND h.order_id IS NULL), false)
            ELSE true END AS mature
    FROM money.events e
    CROSS JOIN money.settings c
    LEFT JOIN money.entries n ON n.event_id = e.id AND n.account = 'store'
    LEFT JOIN souqak.shopper_order_stores p
        ON e.source = 'shop' AND p.order_id = e.order_id AND p.merchant_id = e.merchant_id
    LEFT JOIN souqak.orders o ON e.source = 'wholesale' AND o.id = e.order_id
    LEFT JOIN money.wholesale_received r ON e.source = 'wholesale' AND r.order_id = e.order_id
    LEFT JOIN LATERAL (
        SELECT x.order_id FROM money.holds x
        WHERE x.order_id = e.order_id AND x.merchant_id = e.merchant_id AND x.released_at IS NULL LIMIT 1) h ON true;

CREATE TABLE money.destinations (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    label text NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
    bank_name text NOT NULL CHECK (length(bank_name) BETWEEN 1 AND 80),
    -- Never more of an account number than this.
    last_four text NOT NULL CHECK (last_four COLLATE "C" ~ '^[0-9A-Z]{4}$'),
    revision bigint NOT NULL DEFAULT 1
);
CREATE TABLE money.destination_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    label text NOT NULL,
    bank_name text NOT NULL,
    last_four text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE money.withdrawals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    merchant_id text NOT NULL REFERENCES souqak.stores,
    request_key uuid NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    fee_minor bigint NOT NULL CHECK (fee_minor >= 0 AND fee_minor < amount_minor),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    -- As it was when the money was asked for.
    label text NOT NULL,
    bank_name text NOT NULL,
    last_four text NOT NULL,
    state text NOT NULL DEFAULT 'in_transfer' CHECK (state IN ('in_transfer', 'paid', 'cancelled')),
    requested_by text NOT NULL,
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    closed_by text,
    closed_at timestamptz,
    revision bigint NOT NULL DEFAULT 1,
    UNIQUE (merchant_id, request_key),
    CHECK ((state = 'in_transfer') = (closed_at IS NULL))
);
CREATE INDEX withdrawals_by_state ON money.withdrawals (state, requested_at);

-- A request is only ever closed, once. Its amount and account never change.
CREATE FUNCTION money.keep_withdrawal() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'DELETE' OR OLD.state <> 'in_transfer'
       OR to_jsonb(NEW) - '{state,closed_by,closed_at,revision}'::text[]
          <> to_jsonb(OLD) - '{state,closed_by,closed_at,revision}'::text[] THEN
        RAISE EXCEPTION 'A withdrawal is only closed' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_withdrawal BEFORE UPDATE OR DELETE ON money.withdrawals
    FOR EACH ROW EXECUTE FUNCTION money.keep_withdrawal();

CREATE FUNCTION money.available(store text) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT coalesce(sum(l.amount_minor), 0)::bigint FROM money.store_lines l
            WHERE l.merchant_id = store AND l.mature);
END
$$;

-- The chosen store, when the person holds 'vendor.money.<step>' or 'supplier.money.<step>' there,
-- by the kind of the store. Otherwise null.
CREATE FUNCTION money.acting_store(step text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    what text;
BEGIN
    SELECT s.kind INTO what FROM souqak.stores s WHERE s.id = store;
    IF what IN ('vendor', 'supplier') AND souqak.allowed(store, what || '.money.' || step) THEN
        RETURN store;
    END IF;
    RETURN NULL;
END
$$;

CREATE FUNCTION money.destination_view(store text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (SELECT jsonb_build_object('label', d.label, 'bankName', d.bank_name, 'lastFour', d.last_four,
        'revision', d.revision::text) FROM money.destinations d WHERE d.merchant_id = store)
$$;

CREATE FUNCTION money.withdrawal_view(w money.withdrawals) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', w.id, 'amountMinor', w.amount_minor, 'feeMinor', w.fee_minor,
        'receiveMinor', w.amount_minor - w.fee_minor, 'currency', w.currency, 'state', w.state,
        'label', w.label, 'bankName', w.bank_name, 'lastFour', w.last_four,
        'requestedAt', souqak.order_time(w.requested_at), 'closedAt', souqak.order_time(w.closed_at),
        'revision', w.revision::text)
$$;

-- The figures of the wallet page. Days are days of Riyadh. from_day null: since the beginning, and
-- then there is no period before to compare with. Earnings are sales less fees and refunds.
CREATE FUNCTION souqak.money_overview(from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('read');
    today date := (now() AT TIME ZONE 'Asia/Riyadh')::date;
    span integer := to_day - from_day + 1;
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN (
        WITH lines AS (SELECT * FROM money.store_lines l WHERE l.merchant_id = store),
        earned AS (SELECT day, amount_minor FROM lines WHERE source IS NOT NULL),
        days AS (
            SELECT today - n AS day, n, coalesce(sum(e.amount_minor), 0) AS amount
            FROM generate_series(0, 59) n LEFT JOIN earned e ON e.day = today - n GROUP BY n)
        SELECT jsonb_build_object('outcome', 'ok', 'overview', jsonb_build_object(
            'simulated', true, 'currency', 'SAR', 'asOf', souqak.order_time(now()),
            'availableMinor', (SELECT coalesce(sum(amount_minor), 0) FROM lines WHERE mature),
            'onTheWayMinor', (SELECT coalesce(sum(amount_minor), 0) FROM lines WHERE NOT mature),
            'inTransferMinor', (SELECT coalesce(sum(w.amount_minor), 0) FROM money.withdrawals w
                WHERE w.merchant_id = store AND w.state = 'in_transfer'),
            'earnedMinor', (SELECT coalesce(sum(amount_minor), 0) FROM earned
                WHERE (from_day IS NULL OR day >= from_day) AND day <= coalesce(to_day, today)),
            'previousEarnedMinor', CASE WHEN from_day IS NOT NULL THEN
                (SELECT coalesce(sum(amount_minor), 0) FROM earned
                 WHERE day >= from_day - span AND day < from_day) END,
            'earnedTodayMinor', (SELECT amount FROM days WHERE n = 0),
            'last30', (SELECT jsonb_agg(jsonb_build_object('day', day, 'amountMinor', amount) ORDER BY day)
                       FROM days WHERE n < 30),
            'previous30', (SELECT jsonb_agg(jsonb_build_object('day', day, 'amountMinor', amount) ORDER BY day)
                           FROM days WHERE n >= 30))));
END
$$;

-- A withdrawal line carries the state of its request, every other line whether its money may be
-- taken out already.
CREATE FUNCTION money.history_lines(store text) RETURNS TABLE (
    id bigint, kind text, state text, source text, order_id text, withdrawal_id uuid,
    amount_minor bigint, occurred_at timestamptz, day date)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT l.id, l.kind,
        CASE WHEN w.id IS NOT NULL THEN w.state WHEN l.mature THEN 'available' ELSE 'on_the_way' END,
        l.source, l.order_id, l.withdrawal_id, l.amount_minor, l.occurred_at, l.day
    FROM money.store_lines l LEFT JOIN money.withdrawals w ON w.id = l.withdrawal_id
    WHERE l.merchant_id = store
$$;

CREATE FUNCTION money.line_view(l jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', (l->>'id'), 'kind', l->'kind', 'state', l->'state', 'source', l->'source',
        'orderId', l->'order_id', 'number', '#' || upper(l->>'order_id'), 'withdrawalId', l->'withdrawal_id',
        'amountMinor', l->'amount_minor', 'at', souqak.order_time((l->>'occurred_at')::timestamptz))
$$;

-- month is 'YYYY-MM' of Riyadh. kinds and states count inside the chosen month, for the tabs.
CREATE FUNCTION souqak.money_history(
    wanted_kind text, wanted_state text, wanted_month date, page integer, size integer
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('read');
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN (
        WITH month AS (
            SELECT * FROM money.history_lines(store) l
            WHERE wanted_month IS NULL OR (l.day >= wanted_month AND l.day < wanted_month + interval '1 month')
        ), found AS (
            SELECT * FROM month m WHERE (wanted_kind IS NULL OR m.kind = wanted_kind)
                AND (wanted_state IS NULL OR m.state = wanted_state)
        )
        SELECT jsonb_build_object('outcome', 'ok', 'history', jsonb_build_object(
            'simulated', true, 'currency', 'SAR', 'page', page, 'size', size,
            'total', (SELECT count(*) FROM found),
            'kinds', (SELECT coalesce(jsonb_object_agg(k.kind, k.n), '{}')
                      FROM (SELECT kind, count(*) AS n FROM month GROUP BY kind) k),
            'states', (SELECT coalesce(jsonb_object_agg(k.state, k.n), '{}')
                       FROM (SELECT state, count(*) AS n FROM month GROUP BY state) k),
            'lines', (SELECT coalesce(jsonb_agg(money.line_view(to_jsonb(f)) ORDER BY f.occurred_at DESC, f.id DESC), '[]')
                FROM (SELECT * FROM found ORDER BY occurred_at DESC, id DESC
                      LIMIT size OFFSET (page - 1) * size) f))));
END
$$;

-- One line with what stands behind it: the order or the quote, or the withdrawal.
CREATE FUNCTION souqak.money_line(target bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('read');
    picked record;
    behind jsonb;
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    SELECT * INTO picked FROM money.history_lines(store) l WHERE l.id = target;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    IF picked.source = 'shop' THEN
        SELECT jsonb_build_object('order', jsonb_build_object('itemsMinor', s.items_minor,
            'discountMinor', s.discount_minor, 'shippingMinor', s.shipping_minor, 'taxMinor', s.tax_minor,
            'totalMinor', s.total_minor, 'status', s.status, 'lines', souqak.order_lines_view(s.order_id, s.merchant_id)))
        INTO behind FROM souqak.shopper_order_stores s WHERE s.order_id = picked.order_id AND s.merchant_id = store;
    ELSIF picked.source = 'wholesale' THEN
        SELECT jsonb_build_object('quote', jsonb_build_object('id', q.id, 'itemsMinor', v.subtotal_halalas,
            'discountMinor', v.discount_halalas, 'shippingMinor', v.shipping_halalas,
            'totalMinor', v.total_halalas, 'status', o.status, 'lines', (
                SELECT jsonb_agg(jsonb_build_object('line', l.position, 'nameAr', l.name_ar, 'nameEn', l.name_en,
                    'quantity', l.quantity, 'unitPriceMinor', l.unit_price_halalas,
                    'amountMinor', l.total_halalas) ORDER BY l.position)
                FROM sourcing.lines l WHERE l.quote_id = q.id AND l.version = q.version)))
        INTO behind
        FROM sourcing.quotes q JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = q.version
        JOIN souqak.orders o ON o.id = q.order_id
        WHERE q.order_id = picked.order_id AND q.supplier_id = store;
    ELSE
        SELECT jsonb_build_object('withdrawal', money.withdrawal_view(w)) INTO behind
        FROM money.withdrawals w WHERE w.id = picked.withdrawal_id;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'line', money.line_view(to_jsonb(picked))
        || jsonb_build_object('simulated', true, 'currency', 'SAR') || coalesce(behind, '{}'));
END
$$;

-- The lines of a period, oldest first, for the statement file. At most 5000.
CREATE FUNCTION souqak.money_statement(from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('read');
    wanted bigint;
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    SELECT count(*) INTO wanted FROM money.events e
    WHERE e.merchant_id = store AND (e.occurred_at AT TIME ZONE 'Asia/Riyadh')::date BETWEEN from_day AND to_day;
    IF wanted > 5000 THEN
        RETURN '{"outcome": "too_long"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'lines', (
        SELECT coalesce(jsonb_agg(money.line_view(to_jsonb(l)) || jsonb_build_object('day', l.day)
            ORDER BY l.occurred_at, l.id), '[]')
        FROM money.history_lines(store) l WHERE l.day BETWEEN from_day AND to_day));
END
$$;

---------------------------------------------------------------------------------------------------
-- Where the money goes, and asking for it.

CREATE FUNCTION souqak.money_wallet() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('read');
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'wallet', jsonb_build_object(
        'simulated', true, 'currency', 'SAR', 'availableMinor', money.available(store),
        'feeMinor', (SELECT c.withdrawal_fee_minor FROM money.settings c),
        'releaseDays', (SELECT c.release_days FROM money.settings c),
        'destination', money.destination_view(store),
        'withdrawals', (SELECT coalesce(jsonb_agg(money.withdrawal_view(w) ORDER BY w.requested_at DESC, w.id), '[]')
            FROM (SELECT * FROM money.withdrawals x WHERE x.merchant_id = store
                  ORDER BY x.requested_at DESC, x.id LIMIT 100) w)));
END
$$;

-- expected: the revision the person saw, 0 before the first one.
CREATE FUNCTION souqak.money_destination(expected bigint, new_label text, new_bank text, new_last_four text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('withdraw');
    actual bigint;
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    IF NOT souqak.password_confirmed('payout') THEN
        RETURN '{"outcome": "password"}';
    END IF;
    PERFORM money.lock_wallet(store);
    SELECT d.revision INTO actual FROM money.destinations d WHERE d.merchant_id = store;
    actual := coalesce(actual, 0);
    IF actual IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', actual::text);
    END IF;
    INSERT INTO money.destinations AS d (merchant_id, label, bank_name, last_four)
    VALUES (store, new_label, new_bank, new_last_four)
    ON CONFLICT (merchant_id) DO UPDATE SET label = excluded.label, bank_name = excluded.bank_name,
        last_four = excluded.last_four, revision = d.revision + 1;
    INSERT INTO money.destination_history (merchant_id, actor, label, bank_name, last_four)
    VALUES (store, souqak.request_user(), new_label, new_bank, new_last_four);
    RETURN jsonb_build_object('outcome', 'ok', 'destination', money.destination_view(store));
END
$$;

CREATE FUNCTION money.check_amount(store text, amount bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    fee bigint;
    left_over bigint := money.available(store);
    refusal text;
BEGIN
    SELECT c.withdrawal_fee_minor INTO fee FROM money.settings c;
    refusal := CASE WHEN amount IS NULL OR amount <= fee THEN 'too_small'
        WHEN amount > left_over THEN 'too_much' END;
    RETURN jsonb_build_object('outcome', coalesce(refusal, 'ok'), 'preview', jsonb_build_object(
        'simulated', true, 'currency', 'SAR', 'amountMinor', amount, 'feeMinor', fee,
        'receiveMinor', greatest(amount - fee, 0), 'availableMinor', left_over,
        'destination', money.destination_view(store)));
END
$$;

CREATE FUNCTION souqak.money_preview(amount bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('withdraw');
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN money.check_amount(store, amount);
END
$$;

-- SIMULATED: no bank is told. The same key with the same amount answers the request already made.
CREATE FUNCTION souqak.money_withdraw(attempt uuid, amount bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := money.acting_store('withdraw');
    made money.withdrawals%ROWTYPE;
    place money.destinations%ROWTYPE;
    checked jsonb;
    fee bigint;
BEGIN
    IF store IS NULL THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    IF NOT souqak.password_confirmed('payout') THEN
        RETURN '{"outcome": "password"}';
    END IF;
    IF attempt IS NULL THEN
        RETURN '{"outcome": "invalid"}';
    END IF;
    -- The lock comes before the sum: whoever waited here reads what the other one took.
    PERFORM money.lock_wallet(store);
    SELECT * INTO made FROM money.withdrawals w WHERE w.merchant_id = store AND w.request_key = attempt;
    IF FOUND THEN
        IF made.amount_minor IS DISTINCT FROM amount THEN
            RETURN '{"outcome": "conflict"}';
        END IF;
        RETURN jsonb_build_object('outcome', 'ok',
            'withdrawal', money.withdrawal_view(made) || '{"simulated": true}');
    END IF;
    SELECT * INTO place FROM money.destinations d WHERE d.merchant_id = store;
    IF NOT FOUND THEN
        RETURN '{"outcome": "no_destination"}';
    END IF;
    checked := money.check_amount(store, amount);
    IF checked->>'outcome' <> 'ok' THEN
        RETURN checked - 'preview';
    END IF;
    fee := (checked->'preview'->>'feeMinor')::bigint;
    INSERT INTO money.withdrawals (merchant_id, request_key, amount_minor, fee_minor, label, bank_name,
        last_four, requested_by)
    VALUES (store, attempt, amount, fee, place.label, place.bank_name, place.last_four, souqak.request_user())
    RETURNING * INTO made;
    PERFORM money.post('withdrawal:' || made.id, 'withdrawal', store, NULL, NULL, made.id, amount, NULL,
        made.requested_at, NULL, -amount, 0, fee, amount - fee);
    RETURN jsonb_build_object('outcome', 'ok',
        'withdrawal', money.withdrawal_view(made) || '{"simulated": true}');
END
$$;

---------------------------------------------------------------------------------------------------
-- Souqak's staff.

CREATE FUNCTION souqak.money_requests(wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'requests', jsonb_build_object(
        'simulated', true, 'page', page, 'size', size,
        'total', (SELECT count(*) FROM money.withdrawals w WHERE wanted IS NULL OR w.state = wanted),
        'withdrawals', (SELECT coalesce(jsonb_agg(money.withdrawal_view(w)
                || jsonb_build_object('merchantId', w.merchant_id) ORDER BY w.requested_at, w.id), '[]')
            FROM (SELECT * FROM money.withdrawals x WHERE wanted IS NULL OR x.state = wanted
                  ORDER BY x.requested_at, x.id LIMIT size OFFSET (page - 1) * size) w)));
END
$$;

-- becomes: 'paid' or 'cancelled'. A cancelled request gives the whole amount back to the store.
CREATE FUNCTION souqak.money_close(target uuid, expected bigint, becomes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    request money.withdrawals%ROWTYPE;
BEGIN
    IF NOT souqak.staff_allowed('staff.money.manage') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    IF becomes IS NULL OR becomes NOT IN ('paid', 'cancelled') THEN
        RETURN '{"outcome": "invalid"}';
    END IF;
    SELECT * INTO request FROM money.withdrawals w WHERE w.id = target FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome": "missing"}';
    END IF;
    IF request.state = becomes THEN
        RETURN jsonb_build_object('outcome', 'ok',
            'withdrawal', money.withdrawal_view(request) || '{"simulated": true}');
    END IF;
    IF request.state <> 'in_transfer' OR request.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', request.revision::text);
    END IF;
    UPDATE money.withdrawals w SET state = becomes, closed_by = souqak.request_user(),
        closed_at = clock_timestamp(), revision = w.revision + 1
    WHERE w.id = target RETURNING * INTO request;
    IF becomes = 'cancelled' THEN
        PERFORM money.post('withdrawal_cancelled:' || request.id, 'withdrawal_cancelled', request.merchant_id,
            NULL, NULL, request.id, request.amount_minor, NULL, request.closed_at, NULL,
            request.amount_minor, 0, -request.fee_minor, request.fee_minor - request.amount_minor);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'withdrawal', money.withdrawal_view(request) || '{"simulated": true}');
END
$$;

CREATE FUNCTION money.late_payment_view(l souqak.late_payments) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('orderId', l.order_id, 'orderStatus', l.order_status, 'method', l.method,
        'amountMinor', l.amount_minor, 'currency', l.currency, 'receivedAt', l.received_at, 'state', l.state,
        'returnedAt', l.returned_at, 'revision', l.revision::text)
$$;

-- Payments that came after their order was over. They are in no store's money and in no entry.
CREATE FUNCTION souqak.money_late_payments(wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'latePayments', jsonb_build_object(
        'simulated', true, 'page', page, 'size', size,
        'total', (SELECT count(*) FROM souqak.late_payments l WHERE wanted IS NULL OR l.state = wanted),
        'payments', (SELECT coalesce(jsonb_agg(money.late_payment_view(l) ORDER BY l.received_at, l.order_id), '[]')
            FROM (SELECT * FROM souqak.late_payments x WHERE wanted IS NULL OR x.state = wanted
                  ORDER BY x.received_at, x.order_id LIMIT size OFFSET (page - 1) * size) l)));
END
$$;

-- SIMULATED: staff say that the money went back. No bank is asked.
CREATE FUNCTION souqak.money_return_late(target text, expected bigint) RETURNS jsonb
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

-- Ledger against orders: every difference by name. An empty list means they agree.
CREATE FUNCTION money.differences() RETURNS TABLE (problem text, order_id text, merchant_id text)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH sold AS (
        SELECT s.order_id, s.merchant_id, s.total_minor AS paid, s.status = 'cancelled' AS cancelled
        FROM souqak.shopper_order_stores s WHERE s.status <> 'unpaid'
        UNION ALL
        SELECT q.order_id, q.supplier_id, v.total_halalas, o.status = 'cancelled'
        FROM sourcing.quotes q
        JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = q.version
        JOIN souqak.orders o ON o.id = q.order_id
        WHERE q.state = 'accepted'
    ), booked AS (
        SELECT e.order_id, e.merchant_id,
            sum(e.gross_minor) FILTER (WHERE e.kind = 'sale') AS sale,
            coalesce(sum(e.gross_minor) FILTER (WHERE e.kind = 'refund'), 0) AS refunded
        FROM money.events e WHERE e.order_id IS NOT NULL GROUP BY 1, 2
    )
    SELECT CASE
            WHEN b.order_id IS NULL THEN 'sale_missing'
            WHEN s.order_id IS NULL THEN 'sale_without_order'
            WHEN b.sale IS DISTINCT FROM s.paid THEN 'sale_amount'
            WHEN b.refunded > s.paid THEN 'refunded_more_than_paid'
            ELSE 'cancelled_not_refunded' END,
        coalesce(s.order_id, b.order_id), coalesce(s.merchant_id, b.merchant_id)
    FROM sold s FULL JOIN booked b USING (order_id, merchant_id)
    WHERE (b.order_id IS NULL AND s.paid > 0) OR s.order_id IS NULL OR (b.order_id IS NOT NULL
        AND (b.sale IS DISTINCT FROM s.paid OR b.refunded > s.paid OR (s.cancelled AND b.refunded <> s.paid)))
    UNION ALL
    SELECT 'entries_not_zero', e.order_id, e.merchant_id FROM money.events e
    LEFT JOIN money.entries n ON n.event_id = e.id
    GROUP BY e.id HAVING count(n.event_id) < 2 OR sum(n.amount_minor) <> 0
    UNION ALL
    SELECT 'withdrawal_not_booked', w.id::text, w.merchant_id FROM money.withdrawals w
    WHERE NOT EXISTS (SELECT FROM money.events e WHERE e.key = 'withdrawal:' || w.id
                        AND e.gross_minor = w.amount_minor AND e.merchant_id = w.merchant_id)
       OR (w.state = 'cancelled') <> EXISTS (SELECT FROM money.events e WHERE e.key = 'withdrawal_cancelled:' || w.id)
$$;

CREATE FUNCTION souqak.money_differences() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.staff_allowed('staff.money.read') THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'check', (
        SELECT jsonb_build_object('simulated', true, 'total', count(*), 'differences',
            coalesce(jsonb_agg(jsonb_build_object('problem', d.problem, 'orderId', d.order_id,
                'merchantId', d.merchant_id)) FILTER (WHERE d.place <= 200), '[]'))
        FROM (SELECT *, row_number() OVER (ORDER BY problem, order_id, merchant_id) AS place
              FROM money.differences()) d));
END
$$;

---------------------------------------------------------------------------------------------------
-- Plans and invoices. An investor's plan uses the same tables.

CREATE TABLE money.plans (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    store_kind text NOT NULL CHECK (store_kind IN ('vendor', 'supplier', 'factory', 'investor')),
    position integer NOT NULL,
    name_ar text NOT NULL,
    name_en text NOT NULL,
    features_ar text[] NOT NULL,
    features_en text[] NOT NULL,
    monthly_minor bigint NOT NULL DEFAULT 0 CHECK (monthly_minor BETWEEN 0 AND 9007199254740991),
    yearly_minor bigint NOT NULL DEFAULT 0 CHECK (yearly_minor BETWEEN 0 AND 9007199254740991),
    recommended boolean NOT NULL DEFAULT false,
    -- A plan that is no longer offered stays for those who have it.
    offered boolean NOT NULL DEFAULT true
);
INSERT INTO money.plans (id, store_kind, position, name_ar, name_en, features_ar, features_en, recommended)
SELECT kind || '-' || level.code, kind, level.position, level.ar, level.en, level.words_ar, level.words_en,
    level.code = 'plus'
FROM unnest(ARRAY['vendor', 'supplier', 'factory', 'investor']) AS kind,
    (VALUES ('basic', 1, 'الأساسية', 'Basic', ARRAY['لوحة التحكم'], ARRAY['Dashboard']),
            ('plus', 2, 'المتقدمة', 'Plus', ARRAY['لوحة التحكم', 'التقارير'], ARRAY['Dashboard', 'Reports'])
    ) AS level(code, position, ar, en, words_ar, words_en);

CREATE TABLE money.subscriptions (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    plan_id text NOT NULL REFERENCES money.plans,
    period text NOT NULL CHECK (period IN ('month', 'year')),
    -- Periods are counted from this day, so that the 31st does not slide to the 28th for ever.
    anchor date NOT NULL,
    count integer NOT NULL DEFAULT 0,
    period_start date NOT NULL,
    -- The first day of the next period.
    period_end date NOT NULL,
    -- What starts at period_end, when the person chose something else.
    next_plan_id text REFERENCES money.plans,
    next_period text CHECK (next_period IN ('month', 'year')),
    stops boolean NOT NULL DEFAULT false,
    ended boolean NOT NULL DEFAULT false,
    last_key uuid,
    revision bigint NOT NULL DEFAULT 1
);
CREATE TABLE money.subscription_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    merchant_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    plan_id text NOT NULL,
    period text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- One row. A number is taken in the transaction of its invoice, so a failed one leaves no gap.
CREATE TABLE money.invoice_numbers (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    last bigint NOT NULL
);
INSERT INTO money.invoice_numbers (last) VALUES (0);

CREATE TABLE money.invoices (
    number bigint PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES souqak.stores,
    plan_id text NOT NULL,
    plan_name_ar text NOT NULL,
    plan_name_en text NOT NULL,
    period text NOT NULL,
    period_start date NOT NULL,
    period_end date NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    -- SIMULATED: nothing is charged.
    method text NOT NULL DEFAULT 'simulated' CHECK (method = 'simulated'),
    issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (merchant_id, period_start)
);
CREATE TRIGGER never_change BEFORE UPDATE OR DELETE ON money.invoices
    FOR EACH ROW EXECUTE FUNCTION money.never_change();
CREATE TRIGGER never_empty BEFORE TRUNCATE ON money.invoices
    FOR EACH STATEMENT EXECUTE FUNCTION money.never_change();

CREATE FUNCTION money.issue_invoice(s money.subscriptions) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    taken bigint;
BEGIN
    IF EXISTS (SELECT FROM money.invoices i WHERE i.merchant_id = s.merchant_id AND i.period_start = s.period_start) THEN
        RETURN;
    END IF;
    UPDATE money.invoice_numbers n SET last = n.last + 1 RETURNING n.last INTO taken;
    INSERT INTO money.invoices (number, merchant_id, plan_id, plan_name_ar, plan_name_en, period,
        period_start, period_end, amount_minor)
    SELECT taken, s.merchant_id, p.id, p.name_ar, p.name_en, s.period, s.period_start, s.period_end,
        CASE s.period WHEN 'month' THEN p.monthly_minor ELSE p.yearly_minor END
    FROM money.plans p WHERE p.id = s.plan_id;
END
$$;

-- Brings one store's plan up to today: every period that has begun gets its invoice. Reading does it,
-- and a timer may (money.renew_all), so nothing depends on one.
CREATE FUNCTION money.renew(store text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s money.subscriptions%ROWTYPE;
    today date := (now() AT TIME ZONE 'Asia/Riyadh')::date;
    step interval;
BEGIN
    SELECT * INTO s FROM money.subscriptions x
    WHERE x.merchant_id = store AND NOT x.ended AND x.period_end <= today FOR UPDATE;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    WHILE s.period_end <= today LOOP
        IF s.stops THEN
            s.ended := true;
            EXIT;
        END IF;
        IF s.next_plan_id IS NOT NULL THEN
            s.plan_id := s.next_plan_id;
            s.period := s.next_period;
            s.anchor := s.period_end;
            s.count := 0;
            s.next_plan_id := NULL;
            s.next_period := NULL;
        ELSE
            s.count := s.count + 1;
        END IF;
        step := CASE s.period WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END;
        s.period_start := (s.anchor + step * s.count)::date;
        s.period_end := (s.anchor + step * (s.count + 1))::date;
        PERFORM money.issue_invoice(s);
    END LOOP;
    UPDATE money.subscriptions x SET plan_id = s.plan_id, period = s.period, anchor = s.anchor, count = s.count,
        period_start = s.period_start, period_end = s.period_end, next_plan_id = s.next_plan_id,
        next_period = s.next_period, ended = s.ended, revision = x.revision + 1
    WHERE x.merchant_id = store;
END
$$;

CREATE FUNCTION money.renew_all(batch integer) RETURNS integer
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text;
    done integer := 0;
BEGIN
    FOR store IN SELECT x.merchant_id FROM money.subscriptions x
        WHERE NOT x.ended AND x.period_end <= (now() AT TIME ZONE 'Asia/Riyadh')::date
        ORDER BY x.merchant_id LIMIT batch LOOP
        PERFORM money.renew(store);
        done := done + 1;
    END LOOP;
    RETURN done;
END
$$;

CREATE FUNCTION money.plan_page(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN jsonb_build_object('simulated', true, 'currency', 'SAR', 'billingMethod', 'simulated',
        'revision', coalesce((SELECT s.revision::text FROM money.subscriptions s WHERE s.merchant_id = store), '0'),
        'current', (SELECT jsonb_build_object('planId', s.plan_id, 'period', s.period,
                'startsOn', s.period_start, 'renewsOn', CASE WHEN NOT s.stops THEN s.period_end END,
                'endsOn', CASE WHEN s.stops THEN s.period_end END,
                'priceMinor', CASE s.period WHEN 'month' THEN p.monthly_minor ELSE p.yearly_minor END,
                'nextPlanId', s.next_plan_id, 'nextPeriod', s.next_period)
            FROM money.subscriptions s JOIN money.plans p ON p.id = s.plan_id
            WHERE s.merchant_id = store AND NOT s.ended),
        'plans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nameAr', p.name_ar, 'nameEn', p.name_en,
                'featuresAr', p.features_ar, 'featuresEn', p.features_en, 'monthlyMinor', p.monthly_minor,
                'yearlyMinor', p.yearly_minor, 'recommended', p.recommended) ORDER BY p.position, p.id), '[]')
            FROM money.plans p JOIN souqak.stores st ON st.kind = p.store_kind
            WHERE st.id = store AND p.offered),
        'invoices', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'number', 'SIM-' || lpad(i.number::text, greatest(6, length(i.number::text)), '0'),
                'planId', i.plan_id, 'planNameAr', i.plan_name_ar, 'planNameEn', i.plan_name_en,
                'period', i.period, 'from', i.period_start, 'to', i.period_end - 1,
                'amountMinor', i.amount_minor, 'method', i.method, 'issuedAt', souqak.order_time(i.issued_at))
                ORDER BY i.number DESC), '[]')
            FROM (SELECT * FROM money.invoices x WHERE x.merchant_id = store ORDER BY x.number DESC LIMIT 100) i));
END
$$;

CREATE FUNCTION souqak.money_plan() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT coalesce(souqak.allowed(store, 'business.plan.manage'), false) THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    PERFORM money.renew(store);
    RETURN jsonb_build_object('outcome', 'ok', 'plan', money.plan_page(store));
END
$$;

-- action: 'choose' or 'stop'. A first choice starts today. A change and a stop take effect when the
-- paid period ends. Choosing the current plan again takes back a change or a stop.
CREATE FUNCTION souqak.money_change_plan(
    action text, expected bigint, attempt uuid, wanted_plan text, wanted_period text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    today date := (now() AT TIME ZONE 'Asia/Riyadh')::date;
    s money.subscriptions%ROWTYPE;
    had boolean;
BEGIN
    IF NOT coalesce(souqak.allowed(store, 'business.plan.manage'), false) THEN
        RETURN '{"outcome": "denied"}';
    END IF;
    IF attempt IS NULL OR action IS NULL OR action NOT IN ('choose', 'stop') THEN
        RETURN '{"outcome": "invalid"}';
    END IF;
    -- Also serialises the very first choice, when there is no row to lock.
    PERFORM money.lock_wallet(store);
    PERFORM money.renew(store);
    SELECT * INTO s FROM money.subscriptions x WHERE x.merchant_id = store FOR UPDATE;
    had := FOUND;
    IF had AND s.last_key = attempt THEN
        RETURN jsonb_build_object('outcome', 'ok', 'plan', money.plan_page(store));
    END IF;
    IF coalesce(s.revision, 0) IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(s.revision, 0)::text);
    END IF;

    IF action = 'stop' THEN
        IF NOT had OR s.ended THEN
            RETURN '{"outcome": "missing"}';
        END IF;
        UPDATE money.subscriptions x SET stops = true, next_plan_id = NULL, next_period = NULL,
            last_key = attempt, revision = x.revision + 1 WHERE x.merchant_id = store;
        wanted_plan := s.plan_id;
        wanted_period := s.period;
    ELSE
        IF wanted_period IS NULL OR wanted_period NOT IN ('month', 'year') OR NOT EXISTS (
            SELECT FROM money.plans p JOIN souqak.stores st ON st.kind = p.store_kind
            WHERE st.id = store AND p.id = wanted_plan
              AND (p.offered OR (had AND NOT s.ended AND p.id = s.plan_id))) THEN
            RETURN '{"outcome": "unknown_plan"}';
        END IF;
        IF had AND NOT s.ended THEN
            UPDATE money.subscriptions x SET stops = false,
                next_plan_id = CASE WHEN (wanted_plan, wanted_period) <> (s.plan_id, s.period) THEN wanted_plan END,
                next_period = CASE WHEN (wanted_plan, wanted_period) <> (s.plan_id, s.period) THEN wanted_period END,
                last_key = attempt, revision = x.revision + 1
            WHERE x.merchant_id = store;
        ELSE
            INSERT INTO money.subscriptions AS x (merchant_id, plan_id, period, anchor, period_start, period_end, last_key)
            VALUES (store, wanted_plan, wanted_period, today, today,
                (today + CASE wanted_period WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END)::date, attempt)
            ON CONFLICT (merchant_id) DO UPDATE SET plan_id = excluded.plan_id, period = excluded.period,
                anchor = excluded.anchor, count = 0, period_start = excluded.period_start,
                period_end = excluded.period_end, next_plan_id = NULL, next_period = NULL, stops = false,
                ended = false, last_key = excluded.last_key, revision = x.revision + 1
            RETURNING * INTO s;
            PERFORM money.issue_invoice(s);
        END IF;
    END IF;
    INSERT INTO money.subscription_history (merchant_id, actor, action, plan_id, period)
    VALUES (store, souqak.request_user(), action, wanted_plan, wanted_period);
    RETURN jsonb_build_object('outcome', 'ok', 'plan', money.plan_page(store));
END
$$;

---------------------------------------------------------------------------------------------------
-- Sales from before this file.
SELECT money.record_sale('shop', s.order_id, s.merchant_id, s.total_minor, s.items_minor - s.discount_minor, o.paid_at)
FROM souqak.shopper_order_stores s JOIN souqak.shopper_orders o ON o.id = s.order_id
WHERE s.status <> 'unpaid';
SELECT souqak.refund_part(s.order_id, s.merchant_id, NULL, 'cancel:' || s.order_id || ':' || s.merchant_id)
FROM souqak.shopper_order_stores s WHERE s.status = 'cancelled';
SELECT money.record_wholesale_sale(q) FROM sourcing.quotes q WHERE q.state = 'accepted';
INSERT INTO money.wholesale_received (order_id)
SELECT q.order_id FROM sourcing.quotes q JOIN souqak.orders o ON o.id = q.order_id
WHERE q.state = 'accepted' AND o.status = 'completed';
-- The balance of these entries is checked now: a table with checks still to come cannot be altered below.
SET CONSTRAINTS ALL IMMEDIATE;

---------------------------------------------------------------------------------------------------
ALTER TABLE money.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.fee_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.wholesale_received ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.destination_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.subscription_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.invoice_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE money.invoices ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions of schema souqak are the only way in.
REVOKE ALL ON ALL TABLES IN SCHEMA money FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA money FROM PUBLIC;

REVOKE ALL ON FUNCTION souqak.refund_part(text,text,bigint,text,text), souqak.hold_part_money(text,text,text),
    souqak.release_part_money(text), souqak.money_overview(date,date),
    souqak.money_history(text,text,date,integer,integer), souqak.money_line(bigint), souqak.money_statement(date,date),
    souqak.money_wallet(), souqak.money_destination(bigint,text,text,text), souqak.money_preview(bigint),
    souqak.money_withdraw(uuid,bigint), souqak.money_requests(text,integer,integer),
    souqak.money_close(uuid,bigint,text), souqak.money_differences(), souqak.money_plan(),
    souqak.money_late_payments(text,integer,integer), souqak.money_return_late(text,bigint),
    souqak.money_change_plan(text,bigint,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.money_overview(date,date),
    souqak.money_history(text,text,date,integer,integer), souqak.money_line(bigint), souqak.money_statement(date,date),
    souqak.money_wallet(), souqak.money_destination(bigint,text,text,text), souqak.money_preview(bigint),
    souqak.money_withdraw(uuid,bigint), souqak.money_requests(text,integer,integer),
    souqak.money_close(uuid,bigint,text), souqak.money_differences(), souqak.money_plan(),
    souqak.money_late_payments(text,integer,integer), souqak.money_return_late(text,bigint),
    souqak.money_change_plan(text,bigint,uuid,text,text) TO sq_app;

COMMIT;
