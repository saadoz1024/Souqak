-- Who is told when a step of another piece is saved. Triggers, so that no other file changes.
-- Apply after the notifications, orders and applications migrations, under the same owner.
--
-- A trigger fires only when something really changed, so a double click tells once. A notice is saved
-- with the step or not at all. It never stops a step: what the step does not guarantee (that a person
-- or a store is known) is looked up first. Nothing here sends anything outside.
BEGIN;

-- The customer's order. A part is one store's share; `step` keeps two stores' notices apart.
CREATE FUNCTION souqak.tell_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.status IN ('paid', 'payment_failed') THEN
        PERFORM souqak.notify(CASE NEW.status WHEN 'paid' THEN 'shop.order.placed' ELSE 'shop.payment.failed' END,
            NEW.id, person => NEW.account_id, vals => jsonb_build_object('number', NEW.id));
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_order AFTER UPDATE ON souqak.shopper_orders
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.tell_order();

-- SIMULATED: a payment that came after its order had ended. No day and no promise how fast: the owner
-- has not decided that.
INSERT INTO souqak.notification_kinds
    (kind, topic, subject, important, email, sms, push, title_ar, title_en, text_ar, text_en)
VALUES ('shop.payment.late', 'payments', 'order', true, true, false, true,
    'وصلت الدفعة بعد انتهاء الطلب', 'Payment came after the order had ended',
    'وصلت دفعتك بعد انتهاء الطلب رقم {number}. لم يُطلب أي منتج، وسيُعاد إليك المبلغ.',
    'Your payment came after order {number} had ended. Nothing was ordered, and the money goes back to you.');

CREATE FUNCTION souqak.tell_late_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM souqak.notify('shop.payment.late', NEW.order_id, person => o.account_id,
        vals => jsonb_build_object('number', NEW.order_id))
    FROM souqak.shopper_orders o WHERE o.id = NEW.order_id;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_late_payment AFTER INSERT ON souqak.late_payments
    FOR EACH ROW EXECUTE FUNCTION souqak.tell_late_payment();

CREATE FUNCTION souqak.tell_order_part() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    buyer text;
    of_buyer text;
    of_store text;
    given jsonb := jsonb_build_object('number', NEW.order_id);
BEGIN
    SELECT o.account_id INTO buyer FROM souqak.shopper_orders o WHERE o.id = NEW.order_id;
    CASE NEW.status
        WHEN 'new' THEN of_store := 'vendor.order.new';
        WHEN 'accepted' THEN of_buyer := 'shop.order.confirmed'; of_store := 'vendor.order.confirmed';
        WHEN 'shipped' THEN of_buyer := 'shop.order.shipped'; of_store := 'vendor.order.shipped';
        WHEN 'completed' THEN of_buyer := 'shop.order.delivered'; of_store := 'vendor.order.delivered';
        -- A store that does not take a new order declines it. Everything else is a cancellation.
        WHEN 'cancelled' THEN of_store := 'vendor.order.cancelled';
            of_buyer := CASE WHEN OLD.status = 'new' AND souqak.request_user() IS DISTINCT FROM buyer
                THEN 'shop.order.declined' ELSE 'shop.order.cancelled' END;
        ELSE NULL;
    END CASE;
    IF of_buyer IS NOT NULL THEN
        PERFORM souqak.notify(of_buyer, NEW.order_id, person => buyer, vals => given, step => NEW.merchant_id);
    END IF;
    IF of_store IS NOT NULL AND EXISTS (SELECT FROM souqak.stores s WHERE s.id = NEW.merchant_id) THEN
        PERFORM souqak.notify(of_store, NEW.order_id, business => NEW.merchant_id,
            permission => 'vendor.order.read', vals => given);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_order_part AFTER UPDATE ON souqak.shopper_order_stores
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.tell_order_part();

CREATE FUNCTION souqak.tell_application() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    what text := CASE NEW.status WHEN 'submitted' THEN 'account.application.received'
        WHEN 'more' THEN 'account.application.incomplete' WHEN 'approved' THEN 'account.application.approved'
        WHEN 'refused' THEN 'account.application.declined' END;
BEGIN
    IF what IS NOT NULL THEN
        PERFORM souqak.notify(what, NEW.id, person => NEW.person, step => NEW.revision::text);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_application AFTER UPDATE ON service_private.applications
    FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION souqak.tell_application();

-- Support only: no kind speaks of a dispute. The person is the customer, or for a store's case
-- whoever opened it, while they are still a member there.
CREATE FUNCTION souqak.tell_support(target text, step text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text;
BEGIN
    SELECT coalesce(c.customer, c.opened_by) INTO person FROM service_private.cases c
    WHERE c.id = target AND c.kind = 'support' AND (c.customer IS NOT NULL OR EXISTS (
        SELECT FROM souqak.memberships m WHERE m.user_id = c.opened_by AND m.merchant_id = c.store_id AND m.active));
    IF person IS NOT NULL THEN
        PERFORM souqak.notify('account.support.replied', target, person => person, step => step);
    END IF;
END
$$;

CREATE FUNCTION souqak.tell_answer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM souqak.tell_support(NEW.case_id, NEW.id::text);
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_answer AFTER INSERT ON service_private.case_messages
    FOR EACH ROW WHEN (NEW.side = 'staff') EXECUTE FUNCTION souqak.tell_answer();

-- Closing a case writes words that both sides read, so it is an answer too.
CREATE FUNCTION souqak.tell_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM souqak.tell_support(NEW.id, 'closed:' || NEW.revision);
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_decision AFTER UPDATE ON service_private.cases
    FOR EACH ROW WHEN (OLD.outcome IS NULL AND NEW.outcome IS NOT NULL) EXECUTE FUNCTION souqak.tell_decision();

-- The team record of lib/server/team.ts. A new record tells nobody: approval writes it. The name
-- sorts after copy_team, so the memberships are already the new ones.
CREATE FUNCTION souqak.tell_team() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    change record;
    holder text;
BEGIN
    FOR change IN
        SELECT coalesce(n.member->>0, o.member->>0) AS person, o.member->1 AS held, n.member->1 AS holds
        FROM jsonb_array_elements(OLD.payload->'members') AS o(member)
        FULL JOIN jsonb_array_elements(NEW.payload->'members') AS n(member) ON n.member->>0 = o.member->>0
        WHERE o.member->1 IS DISTINCT FROM n.member->1
    LOOP
        CONTINUE WHEN NOT EXISTS (SELECT FROM souqak.identities i WHERE i.user_id = change.person);
        IF change.holds IS NULL THEN
            PERFORM souqak.notify('account.team.removed', NEW.merchant_id, person => change.person,
                step => NEW.revision::text);
        ELSIF change.held IS NOT NULL THEN
            PERFORM souqak.notify('account.team.changed', NEW.merchant_id, person => change.person,
                step => NEW.revision::text);
        -- Only a vendor has this kind. It goes to whoever may see the setup of the store: its owners.
        ELSIF EXISTS (SELECT FROM souqak.stores s WHERE s.id = NEW.merchant_id AND s.kind = 'vendor') THEN
            FOR holder IN
                SELECT m.user_id FROM souqak.memberships m
                WHERE m.merchant_id = NEW.merchant_id AND m.active AND 'vendor.setup.read' = ANY(m.permissions)
                    AND m.user_id <> change.person
                ORDER BY m.user_id
            LOOP
                PERFORM souqak.notify('vendor.team.joined', NEW.merchant_id, person => holder,
                    business => NEW.merchant_id, permission => 'vendor.setup.read', step => NEW.revision::text);
            END LOOP;
        END IF;
    END LOOP;

    -- An invitation that is new, or made again.
    FOR change IN
        SELECT n.item->>0 AS person, n.item->1->>'expires' AS until
        FROM jsonb_array_elements(NEW.payload->'pending') AS n(item)
        WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.payload->'pending') AS o(item)
            WHERE o.item = n.item)
    LOOP
        IF EXISTS (SELECT FROM souqak.identities i WHERE i.user_id = change.person) THEN
            PERFORM souqak.notify('account.team.invited', NEW.merchant_id, person => change.person,
                step => NEW.revision::text);
        END IF;
    END LOOP;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_team AFTER UPDATE OF payload ON team_private.state
    FOR EACH ROW EXECUTE FUNCTION souqak.tell_team();

REVOKE ALL ON FUNCTION souqak.tell_order(), souqak.tell_late_payment(), souqak.tell_order_part(), souqak.tell_application(),
    souqak.tell_support(text, text), souqak.tell_answer(), souqak.tell_decision(), souqak.tell_team() FROM PUBLIC;

COMMIT;
