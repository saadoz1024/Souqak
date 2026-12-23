-- Cancel by the buyer, returns, the store's decision, simulated refund and restock. Apply after orders,
-- shared files, notices, fulfilment, money, reports (and investors), under the same owner.
--
-- WHAT MOVES BY ITSELF, and is therefore not repeated here:
--     a part becomes 'cancelled'   stock goes back (orders), the money goes back (money), both sides are
--                                  told (notices), the history line writes itself (orders)
--
-- STATES OF A RETURN
--     asked     the buyer asked. The buyer may take it back: withdrawn.
--     approved  the store said yes, the goods are on their way. Or refused, with a reason.
--     received  the store wrote down how many pieces are good and how many damaged, and closes at once:
--     closed    good pieces are in stock again and their price is refunded (SIMULATED).
-- While a return is asked or approved, the money of that part cannot be withdrawn.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('shopper.order.cancel', 'shopper'),
    ('shopper.return.request', 'shopper'),
    ('vendor.return.read', 'business'),
    ('vendor.return.decide', 'business'),
    ('vendor.return.receive', 'business');

---------------------------------------------------------------------------------------------------
-- Settings. Starting values, not the owner's decisions yet.

CREATE TABLE souqak.return_settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    -- Days after the buyer received the part.
    days integer NOT NULL DEFAULT 7 CHECK (days BETWEEN 0 AND 365),
    -- Delivery goes back only when this is on, and then with the last piece of the part.
    refund_delivery boolean NOT NULL DEFAULT false
);
INSERT INTO souqak.return_settings DEFAULT VALUES;

---------------------------------------------------------------------------------------------------
-- Tables. No policy and no grant: the functions below are the only way in.

CREATE TABLE souqak.returns (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^ret-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
    order_id text NOT NULL,
    merchant_id text NOT NULL,
    account_id text NOT NULL REFERENCES souqak.identities,
    request_key uuid NOT NULL,
    request_digest text NOT NULL,
    status text NOT NULL DEFAULT 'asked'
        CHECK (status IN ('asked', 'approved', 'refused', 'received', 'closed', 'withdrawn')),
    reason text NOT NULL CHECK (reason IN ('damaged', 'wrong_item', 'not_as_described', 'not_needed', 'other')),
    words text CHECK (length(words) <= 1000),
    refusal_reason text CHECK (btrim(refusal_reason) <> '' AND length(refusal_reason) <= 500),
    -- What went back to the buyer. 0 until the return is closed.
    refund_minor bigint NOT NULL DEFAULT 0 CHECK (refund_minor >= 0),
    asked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    decided_at timestamptz,
    received_at timestamptz,
    revision bigint NOT NULL DEFAULT 1,
    UNIQUE (account_id, request_key),
    FOREIGN KEY (order_id, merchant_id) REFERENCES souqak.shopper_order_stores
);
CREATE INDEX returns_by_part ON souqak.returns (order_id, merchant_id);
CREATE INDEX returns_by_store ON souqak.returns (merchant_id, asked_at DESC, id);

CREATE TABLE souqak.return_lines (
    return_id text NOT NULL REFERENCES souqak.returns ON DELETE CASCADE,
    line integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity >= 1),
    -- Written when the pieces are back. Fewer than asked: the rest never arrived and is not refunded.
    good integer CHECK (good >= 0),
    damaged integer CHECK (damaged >= 0),
    CHECK ((good IS NULL) = (damaged IS NULL) AND good + damaged <= quantity),
    PRIMARY KEY (return_id, line)
);

CREATE TABLE souqak.return_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    return_id text NOT NULL REFERENCES souqak.returns ON DELETE CASCADE,
    action text NOT NULL,
    actor text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX return_history_by_return ON souqak.return_history (return_id, id);

ALTER TABLE souqak.return_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.return_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.return_settings, souqak.returns, souqak.return_lines, souqak.return_history
    FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

CREATE FUNCTION souqak.record_return_step() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.return_history (return_id, action, actor)
    VALUES (NEW.id, NEW.status, coalesce(souqak.request_user(), session_user::text));
    RETURN NULL;
END
$$;
CREATE TRIGGER record_return_asked AFTER INSERT ON souqak.returns
    FOR EACH ROW EXECUTE FUNCTION souqak.record_return_step();
CREATE TRIGGER record_return_step AFTER UPDATE ON souqak.returns
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.record_return_step();

---------------------------------------------------------------------------------------------------
-- Pictures of the goods, through shared files. The buyer uploads drafts and they are attached when the
-- return is asked for. Nothing changes after that. Content opens only once a scanner found it clean.

CREATE FUNCTION souqak.return_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF store_id IS NOT NULL THEN
        RETURN false;
    ELSIF step = 'add' THEN
        RETURN parent IS NULL AND souqak.shopper_allowed('shopper.return.request');
    ELSIF step = 'read' THEN
        RETURN EXISTS (SELECT FROM souqak.returns r WHERE r.id = parent
            AND ((r.account_id = souqak.request_user() AND souqak.shopper_allowed('shopper.order.read'))
                OR souqak.allowed(r.merchant_id, 'vendor.return.read')));
    END IF;
    RETURN false;
END
$$;

INSERT INTO souqak.file_purposes
    (name, owner_kind, media_types, max_bytes, max_files, max_total_bytes, max_owner_bytes, min_side,
     read_permissions, write_permissions, gate, public) VALUES
    ('return-picture', 'person', '{image/jpeg,image/png}', 10485760, 5, NULL, 209715200, NULL,
        '{vendor.return.read}', '{shopper.return.request}', 'souqak.return_files', false);

---------------------------------------------------------------------------------------------------
-- What people see. A store gets no name of the account, no phone and no address from here.

-- Pieces of one order line that are asked for. A return that was taken back frees its pieces, one that
-- was refused does not: the buyer turns to a dispute instead of asking again and again. A closed one
-- counts what really arrived.
CREATE FUNCTION souqak.asked_units(target text, store text, wanted_line integer) RETURNS integer
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(sum(coalesce(l.good + l.damaged, l.quantity)), 0)
        FROM souqak.returns r JOIN souqak.return_lines l ON l.return_id = r.id
        WHERE r.order_id = target AND r.merchant_id = store AND l.line = wanted_line AND r.status <> 'withdrawn');
END
$$;

CREATE FUNCTION souqak.return_view(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object(
            'id', r.id, 'orderId', r.order_id, 'number', '#' || upper(r.order_id), 'merchantId', r.merchant_id,
            'status', r.status, 'revision', r.revision::text, 'reason', r.reason, 'words', r.words,
            'refusalReason', r.refusal_reason, 'askedAt', souqak.order_time(r.asked_at),
            'decidedAt', souqak.order_time(r.decided_at), 'receivedAt', souqak.order_time(r.received_at),
            'currency', 'SAR', 'refundMinor', r.refund_minor,
            'lines', (SELECT jsonb_agg(jsonb_build_object('line', l.line, 'quantity', l.quantity,
                    'good', l.good, 'damaged', l.damaged, 'productId', o.product_id, 'nameAr', o.name_ar,
                    'nameEn', o.name_en, 'optionAr', o.option_ar, 'optionEn', o.option_en,
                    'bought', o.quantity) ORDER BY l.line)
                FROM souqak.return_lines l JOIN souqak.shopper_order_lines o
                    ON o.order_id = r.order_id AND o.merchant_id = r.merchant_id AND o.line = l.line
                WHERE l.return_id = r.id),
            'pictures', souqak.files_of(NULL, 'return-picture', r.id),
            'steps', (SELECT coalesce(jsonb_agg(jsonb_build_object('status', h.action,
                    'at', souqak.order_time(h.at)) ORDER BY h.id), '[]')
                FROM souqak.return_history h WHERE h.return_id = r.id),
            -- For the support piece: a refused return can become a dispute about these.
            'dispute', CASE WHEN r.status = 'refused' THEN jsonb_build_object(
                'orderId', r.order_id, 'merchantId', r.merchant_id, 'returnId', r.id) END)
        FROM souqak.returns r WHERE r.id = target);
END
$$;

-- Every part of the own order: until when a return can be asked, what can still go back, and the returns.
CREATE FUNCTION souqak.order_returns_view(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object('orderId', target, 'stores', coalesce(jsonb_agg(jsonb_build_object(
            'merchantId', s.merchant_id, 'status', s.status, 'revision', s.revision::text,
            'canCancel', s.status = 'new',
            'returnUntil', souqak.order_time(s.received_at + make_interval(days => c.days)),
            'canReturn', coalesce(s.status = 'completed' AND now() <= s.received_at + make_interval(days => c.days), false),
            'lines', (SELECT jsonb_agg(jsonb_build_object('line', l.line, 'bought', l.quantity,
                    'left', greatest(l.quantity - souqak.asked_units(target, s.merchant_id, l.line), 0)) ORDER BY l.line)
                FROM souqak.shopper_order_lines l WHERE l.order_id = target AND l.merchant_id = s.merchant_id),
            'returns', (SELECT coalesce(jsonb_agg(souqak.return_view(r.id) ORDER BY r.asked_at, r.id), '[]')
                FROM souqak.returns r WHERE r.order_id = target AND r.merchant_id = s.merchant_id))
            ORDER BY s.merchant_id COLLATE "C"), '[]'))
        FROM souqak.shopper_order_stores s CROSS JOIN souqak.return_settings c
        WHERE s.order_id = target AND s.status <> 'unpaid');
END
$$;

---------------------------------------------------------------------------------------------------
-- Cancel by the buyer: free while the store has not accepted. store NULL: every part of the order that
-- still can, and the answer names the ones that stay. A second click finds them cancelled.

CREATE FUNCTION souqak.cancel_order(target text, store text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    part souqak.shopper_order_stores%ROWTYPE;
    gone jsonb := '[]';
    kept jsonb := '[]';
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.cancel') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.shopper_orders o
                   WHERE o.id = target AND o.account_id = souqak.request_user()) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF store IS NOT NULL THEN
        SELECT * INTO part FROM souqak.shopper_order_stores s
        WHERE s.order_id = target AND s.merchant_id = store FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        IF part.status = 'unpaid' THEN
            RETURN jsonb_build_object('outcome', 'state');
        ELSIF part.status NOT IN ('new', 'cancelled') THEN
            RETURN jsonb_build_object('outcome', 'too_late');
        ELSIF part.status = 'new' AND part.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', part.revision::text);
        END IF;
    END IF;
    -- Always in this order, so that two requests cannot wait for each other.
    FOR part IN
        SELECT * FROM souqak.shopper_order_stores s
        WHERE s.order_id = target AND (cancel_order.store IS NULL OR s.merchant_id = cancel_order.store)
          AND s.status <> 'unpaid'
        ORDER BY s.merchant_id COLLATE "C" FOR UPDATE
    LOOP
        IF part.status = 'new' THEN
            UPDATE souqak.shopper_order_stores s SET status = 'cancelled'
            WHERE s.order_id = target AND s.merchant_id = part.merchant_id;
        END IF;
        IF part.status IN ('new', 'cancelled') THEN
            gone := gone || to_jsonb(part.merchant_id);
        ELSE
            kept := kept || jsonb_build_object('merchantId', part.merchant_id, 'status', part.status);
        END IF;
    END LOOP;
    IF gone = '[]' THEN
        RETURN jsonb_build_object('outcome', CASE WHEN kept = '[]' THEN 'state' ELSE 'too_late' END);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', jsonb_build_object(
        'cancelled', gone, 'kept', kept, 'order', souqak.order_view(target)));
END
$$;

---------------------------------------------------------------------------------------------------
-- The buyer asks to give things back.
-- given: lines [{line, quantity}], reason, words (or null), pictures [file ids] (or null).

CREATE FUNCTION souqak.request_return(target text, store text, attempt uuid, given jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    digest text := encode(sha256(convert_to(jsonb_build_array(target, store, given)::text, 'UTF8')), 'hex');
    part souqak.shopper_order_stores%ROWTYPE;
    prior souqak.returns%ROWTYPE;
    new_id text := 'ret-' || gen_random_uuid();
    refusal text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.return.request') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF attempt IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('key', 'required'));
    END IF;
    -- One request for a part at a time, so that pieces are counted right and a double click makes one.
    SELECT s.* INTO part FROM souqak.shopper_order_stores s JOIN souqak.shopper_orders o ON o.id = s.order_id
    WHERE s.order_id = target AND s.merchant_id = store AND o.account_id = person FOR UPDATE OF s;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    SELECT * INTO prior FROM souqak.returns r WHERE r.account_id = person AND r.request_key = attempt;
    IF FOUND THEN
        IF prior.request_digest <> digest THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(prior.id));
    END IF;
    IF part.status <> 'completed' THEN
        RETURN jsonb_build_object('outcome', 'state');
    END IF;
    IF now() > part.received_at + make_interval(days => (SELECT c.days FROM souqak.return_settings c)) THEN
        RETURN jsonb_build_object('outcome', 'too_late');
    END IF;
    IF jsonb_typeof(given->'lines') IS DISTINCT FROM 'array' OR given->'lines' = '[]' OR EXISTS (
        SELECT FROM jsonb_to_recordset(given->'lines') AS w(line integer, quantity integer)
        LEFT JOIN souqak.shopper_order_lines l
            ON l.order_id = target AND l.merchant_id = store AND l.line = w.line
        GROUP BY w.line
        HAVING count(*) > 1 OR count(l.line) = 0
            OR (min(w.quantity) BETWEEN 1 AND max(l.quantity) - souqak.asked_units(target, store, w.line)) IS NOT TRUE
    ) THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('lines', 'invalid'));
    END IF;

    -- Everything in this block is saved together or not at all.
    BEGIN
        INSERT INTO souqak.returns (id, order_id, merchant_id, account_id, request_key, request_digest, reason, words)
        VALUES (new_id, target, store, person, attempt, digest, given->>'reason', given->>'words');
        INSERT INTO souqak.return_lines (return_id, line, quantity)
        SELECT new_id, w.line, w.quantity FROM jsonb_to_recordset(given->'lines') AS w(line integer, quantity integer);
        refusal := souqak.attach_files(NULL, 'return-picture', new_id,
            ARRAY(SELECT jsonb_array_elements_text(coalesce(nullif(given->'pictures', 'null'), '[]'))));
        IF refusal IS NOT NULL THEN
            RAISE EXCEPTION 'A picture cannot be used' USING ERRCODE = 'SQ001';
        END IF;
        PERFORM souqak.hold_part_money(target, store, 'return:' || new_id);
        PERFORM souqak.notify('vendor.return.new', new_id, business => store,
            permission => 'vendor.return.read', vals => jsonb_build_object('number', target));
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('pictures', refusal));
    END;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(new_id));
END
$$;

-- The buyer takes it back, only while the store has not answered.
CREATE FUNCTION souqak.withdraw_return(target text, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    held souqak.returns%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.return.request') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO held FROM souqak.returns r
    WHERE r.id = target AND r.account_id = souqak.request_user() FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF held.status <> 'withdrawn' THEN
        IF held.status <> 'asked' THEN
            RETURN jsonb_build_object('outcome', 'state');
        ELSIF held.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', held.revision::text);
        END IF;
        UPDATE souqak.returns r SET status = 'withdrawn', revision = r.revision + 1 WHERE r.id = target;
        PERFORM souqak.release_part_money('return:' || target);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
END
$$;

CREATE FUNCTION souqak.read_order_returns(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.shopper_orders o
                   WHERE o.id = target AND o.account_id = souqak.request_user()) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.order_returns_view(target));
END
$$;

-- One own return, for the page that a notice opens.
CREATE FUNCTION souqak.read_return(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.order.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.returns r WHERE r.id = target AND r.account_id = souqak.request_user()) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
END
$$;

---------------------------------------------------------------------------------------------------
-- The store, for its own returns only. Another store's return and one that never existed read alike.

CREATE FUNCTION souqak.list_store_returns(wanted text, page integer, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.return.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH found AS MATERIALIZED (
            SELECT r.id, r.status, r.asked_at FROM souqak.returns r WHERE r.merchant_id = store
        ), chosen AS (
            SELECT * FROM found f WHERE wanted IS NULL OR f.status = wanted
        )
        SELECT jsonb_build_object('outcome', 'ok', 'result', jsonb_build_object(
            'page', page, 'size', size, 'total', (SELECT count(*) FROM chosen),
            'counts', (SELECT coalesce(jsonb_object_agg(c.status, c.n), '{}')
                       FROM (SELECT f.status, count(*) AS n FROM found f GROUP BY f.status) c),
            'returns', (SELECT coalesce(jsonb_agg(souqak.return_view(p.id) ORDER BY p.asked_at DESC, p.id), '[]')
                FROM (SELECT * FROM chosen ORDER BY asked_at DESC, id
                      LIMIT least(size, 50) OFFSET (page - 1) * least(size, 50)) p))));
END
$$;

CREATE FUNCTION souqak.read_store_return(target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    IF NOT souqak.allowed(store, 'vendor.return.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.returns r WHERE r.id = target AND r.merchant_id = store) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
END
$$;

-- Yes, or no with a reason, on the revision that the person saw.
CREATE FUNCTION souqak.decide_return(target text, expected bigint, approve boolean, why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    held souqak.returns%ROWTYPE;
    becomes text := CASE WHEN approve THEN 'approved' ELSE 'refused' END;
BEGIN
    IF NOT souqak.allowed(store, 'vendor.return.decide') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO held FROM souqak.returns r WHERE r.id = target AND r.merchant_id = store FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF NOT approve AND (btrim(why) <> '' AND length(why) <= 500) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('reason', 'required'));
    END IF;
    -- A second click finds it done.
    IF held.status <> becomes OR held.refusal_reason IS DISTINCT FROM (CASE WHEN approve THEN NULL ELSE btrim(why) END) THEN
        IF held.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', held.revision::text);
        ELSIF held.status <> 'asked' THEN
            RETURN jsonb_build_object('outcome', 'state');
        END IF;
        UPDATE souqak.returns r SET status = becomes, revision = r.revision + 1, decided_at = clock_timestamp(),
            refusal_reason = CASE WHEN approve THEN NULL ELSE btrim(why) END
        WHERE r.id = target;
        IF NOT approve THEN
            PERFORM souqak.release_part_money('return:' || target);
        END IF;
        PERFORM souqak.notify(CASE WHEN approve THEN 'shop.return.approved' ELSE 'shop.return.declined' END,
            target, person => held.account_id, vals => jsonb_build_object('number', held.order_id));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
END
$$;

-- What goes back for the pieces that arrived now. The price that was paid: each line after its share of
-- the coupon, with the tax on it. It is worked out on everything returned so far, less what went back
-- before, so that several returns together give exactly the paid amount and never more.
CREATE FUNCTION souqak.return_refund(target text) RETURNS bigint
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    asked souqak.returns%ROWTYPE;
    part souqak.shopper_order_stores%ROWTYPE;
    goods bigint;
    delivery bigint;
    weight numeric;
    bought bigint;
    back_weight numeric;
    back_pieces bigint;
    before bigint;
BEGIN
    SELECT * INTO asked FROM souqak.returns r WHERE r.id = target;
    SELECT * INTO part FROM souqak.shopper_order_stores s
    WHERE s.order_id = asked.order_id AND s.merchant_id = asked.merchant_id;
    -- The tax on delivery stays with delivery.
    delivery := part.shipping_minor + CASE WHEN part.items_minor - part.discount_minor + part.shipping_minor = 0 THEN 0
        ELSE part.tax_minor - round(part.tax_minor::numeric * (part.items_minor - part.discount_minor)
            / (part.items_minor - part.discount_minor + part.shipping_minor)) END;
    goods := part.total_minor - delivery;

    SELECT coalesce(sum(o.unit_price_minor * o.quantity - o.discount_minor), 0), sum(o.quantity),
        coalesce(sum((o.unit_price_minor * o.quantity - o.discount_minor)::numeric * b.pieces / o.quantity), 0),
        coalesce(sum(b.pieces), 0)
    INTO weight, bought, back_weight, back_pieces
    FROM souqak.shopper_order_lines o
    CROSS JOIN LATERAL (
        SELECT coalesce(sum(l.good + l.damaged), 0) AS pieces FROM souqak.returns r
        JOIN souqak.return_lines l ON l.return_id = r.id
        WHERE r.order_id = o.order_id AND r.merchant_id = o.merchant_id AND l.line = o.line
          AND (r.status = 'closed' OR r.id = target)
    ) b
    WHERE o.order_id = asked.order_id AND o.merchant_id = asked.merchant_id;

    SELECT coalesce(sum(r.refund_minor), 0) INTO before FROM souqak.returns r
    WHERE r.order_id = asked.order_id AND r.merchant_id = asked.merchant_id AND r.status = 'closed' AND r.id <> target;

    RETURN greatest(0,
        CASE WHEN weight = 0 THEN 0 ELSE round(goods * back_weight / weight)::bigint END
        + CASE WHEN back_pieces = bought AND (SELECT c.refund_delivery FROM souqak.return_settings c)
               THEN delivery ELSE 0 END
        - before);
END
$$;

-- The pieces are back. arrived: [{line, good, damaged}], every line of the return once.
-- Good pieces go into stock, damaged ones never. The money goes back in the same step.
CREATE FUNCTION souqak.receive_return(target text, expected bigint, arrived jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    held souqak.returns%ROWTYPE;
    item record;
    amount bigint;
    refunded jsonb;
BEGIN
    IF NOT souqak.allowed(store, 'vendor.return.receive') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The part first, as when a return is asked for: return_refund counts what the other returns of this
    -- part gave back, so two of them must not be received at the same moment.
    PERFORM 1 FROM souqak.shopper_order_stores s
    WHERE (s.order_id, s.merchant_id) = (SELECT r.order_id, r.merchant_id FROM souqak.returns r
        WHERE r.id = target AND r.merchant_id = store) FOR UPDATE;
    SELECT * INTO held FROM souqak.returns r WHERE r.id = target AND r.merchant_id = store FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF jsonb_typeof(arrived) IS DISTINCT FROM 'array' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('lines', 'invalid'));
    END IF;
    -- A second click with the same counts finds it done.
    IF held.status = 'closed'
       AND (SELECT jsonb_agg(jsonb_build_array(l.line, l.good, l.damaged) ORDER BY l.line)
            FROM souqak.return_lines l WHERE l.return_id = target)
       = (SELECT jsonb_agg(jsonb_build_array(w.line, w.good, w.damaged) ORDER BY w.line)
          FROM jsonb_to_recordset(arrived) AS w(line integer, good integer, damaged integer)) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
    END IF;
    IF held.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', held.revision::text);
    ELSIF held.status <> 'approved' THEN
        RETURN jsonb_build_object('outcome', 'state');
    END IF;
    IF (
        SELECT count(*) <> count(DISTINCT w.line)
            OR count(*) <> (SELECT count(*) FROM souqak.return_lines l WHERE l.return_id = target)
            OR bool_or((w.good >= 0 AND w.damaged >= 0 AND w.good::bigint + w.damaged <= l.quantity) IS NOT TRUE)
        FROM jsonb_to_recordset(arrived) AS w(line integer, good integer, damaged integer)
        LEFT JOIN souqak.return_lines l ON l.return_id = target AND l.line = w.line
    ) IS NOT FALSE THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('lines', 'invalid'));
    END IF;

    UPDATE souqak.return_lines l SET good = w.good, damaged = w.damaged
    FROM jsonb_to_recordset(arrived) AS w(line integer, good integer, damaged integer)
    WHERE l.return_id = target AND l.line = w.line;
    UPDATE souqak.returns r SET status = 'received', revision = r.revision + 1, received_at = clock_timestamp()
    WHERE r.id = target;

    -- Stock rows in product order, as everywhere.
    FOR item IN
        SELECT o.product_id, o.option_id, l.good FROM souqak.return_lines l
        JOIN souqak.shopper_order_lines o
            ON o.order_id = held.order_id AND o.merchant_id = held.merchant_id AND o.line = l.line
        WHERE l.return_id = target AND l.good > 0 ORDER BY o.product_id, o.option_id
    LOOP
        IF item.option_id IS NOT NULL THEN
            -- A combination that was deleted since has no count to return to.
            PERFORM souqak.move_option_stock(item.option_id, item.good, 'return');
        ELSE
            UPDATE inventory.stock st SET on_hand = st.on_hand + item.good, revision = st.revision + 1
            WHERE st.product_id = item.product_id AND st.merchant_id = held.merchant_id;
        END IF;
    END LOOP;

    amount := souqak.return_refund(target);
    IF amount > 0 THEN
        refunded := souqak.refund_part(held.order_id, held.merchant_id, amount, 'return:' || target, 'return');
        -- Somebody else gave money back for this part, such as a decision in a dispute: only the rest goes.
        IF refunded->>'outcome' = 'too_much' THEN
            amount := (refunded->>'leftMinor')::bigint;
            IF amount > 0 THEN
                refunded := souqak.refund_part(held.order_id, held.merchant_id, amount, 'return:' || target, 'return');
            END IF;
        END IF;
        IF amount > 0 AND refunded->>'outcome' <> 'ok' THEN
            RAISE EXCEPTION 'The refund was refused: %', refunded->>'outcome';
        END IF;
    END IF;

    UPDATE souqak.returns r SET status = 'closed', refund_minor = amount WHERE r.id = target;
    PERFORM souqak.release_part_money('return:' || target);
    IF amount > 0 THEN
        PERFORM souqak.notify('shop.refund.sent', held.order_id, person => held.account_id,
            vals => jsonb_build_object('number', held.order_id,
                'amount', jsonb_build_object('minor', amount, 'currency', 'SAR')), step => target);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'result', souqak.return_view(target));
END
$$;

---------------------------------------------------------------------------------------------------
-- For reports: pieces that came back, of the sales of those Riyadh days.

CREATE OR REPLACE FUNCTION souqak.returned_units(product text, store text, from_day date, to_day date)
RETURNS integer
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(sum(l.good + l.damaged), 0)::integer
        FROM souqak.returns r
        JOIN souqak.return_lines l ON l.return_id = r.id
        JOIN souqak.shopper_order_lines o
            ON o.order_id = r.order_id AND o.merchant_id = r.merchant_id AND o.line = l.line
        JOIN souqak.shopper_order_stores s ON s.order_id = r.order_id AND s.merchant_id = r.merchant_id
        WHERE o.product_id = product AND r.merchant_id = store AND r.status = 'closed'
          AND s.placed_at >= souqak.riyadh_start(from_day) AND s.placed_at < souqak.riyadh_start(to_day + 1));
END
$$;

-- For investors: of the pieces sold in the weeks that start on those days, the percent that came back.
-- NULL when nothing was sold: there is nothing to compare with.
CREATE OR REPLACE FUNCTION souqak.investor_return_percent(store text, weeks date[])
RETURNS numeric
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT round(100.0 * sum(coalesce(b.pieces, 0)) / nullif(sum(l.quantity), 0), 1)
        FROM unnest(weeks) w(first)
        JOIN souqak.shopper_order_stores s ON s.placed_at >= souqak.riyadh_start(w.first)
            AND s.placed_at < souqak.riyadh_start(w.first + 7)
        JOIN souqak.shopper_order_lines l ON l.order_id = s.order_id AND l.merchant_id = s.merchant_id
        LEFT JOIN LATERAL (
            SELECT sum(x.good + x.damaged) AS pieces FROM souqak.returns r
            JOIN souqak.return_lines x ON x.return_id = r.id
            WHERE r.order_id = l.order_id AND r.merchant_id = l.merchant_id AND x.line = l.line
              AND r.status = 'closed') b ON true
        WHERE s.merchant_id = store AND s.status NOT IN ('unpaid', 'cancelled'));
END
$$;

---------------------------------------------------------------------------------------------------
-- Who may call what.

REVOKE ALL ON FUNCTION souqak.record_return_step(), souqak.return_files(text,text,text),
    souqak.asked_units(text,text,integer), souqak.return_view(text), souqak.order_returns_view(text),
    souqak.cancel_order(text,text,bigint), souqak.request_return(text,text,uuid,jsonb),
    souqak.withdraw_return(text,bigint), souqak.read_order_returns(text),
    souqak.list_store_returns(text,integer,integer), souqak.read_store_return(text),
    souqak.decide_return(text,bigint,boolean,text), souqak.return_refund(text),
    souqak.receive_return(text,bigint,jsonb), souqak.read_return(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.cancel_order(text,text,bigint), souqak.request_return(text,text,uuid,jsonb),
    souqak.withdraw_return(text,bigint), souqak.read_order_returns(text), souqak.read_return(text) TO sq_app;
GRANT EXECUTE ON FUNCTION souqak.list_store_returns(text,integer,integer), souqak.read_store_return(text),
    souqak.decide_return(text,bigint,boolean,text), souqak.receive_return(text,bigint,jsonb) TO sq_app;

COMMIT;
