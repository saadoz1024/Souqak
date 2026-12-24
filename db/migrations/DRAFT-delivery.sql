-- DRAFT: the lead gives this file its number and its place in db/pilot/migrations.json.
--
-- The notices of a delivery company: each event once, and a parcel that never moves back. Apply after
-- fulfilment, under the same owner. The signature is checked before, in lib/server/delivery.ts.
--
-- "delivered" is the company's word about ONE PARCEL. It does not complete the order: only the buyer's
-- "order received" does, because that starts the days for a return and releases the store's money.
BEGIN;

ALTER TABLE souqak.parcels ADD COLUMN delivered_at timestamptz,
    ADD CONSTRAINT delivered_after_shipped CHECK (delivered_at >= shipped_at),
    ADD CONSTRAINT delivered_needs_shipped CHECK (delivered_at IS NULL OR shipped_at IS NOT NULL);

-- Every event that counted. No reference to the parcel: a declined order deletes its waiting parcels, and a
-- repeated notice must still get its first answer. No personal data.
CREATE TABLE souqak.delivery_events (
    company text NOT NULL CHECK (company COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(company) <= 64),
    event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 200),
    number text NOT NULL,
    state text NOT NULL CHECK (length(state) BETWEEN 1 AND 64),
    happened_at timestamptz NOT NULL,
    moved boolean NOT NULL,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (company, event_id)
);

-- No policy and no grant: the function below is the only way in.
ALTER TABLE souqak.delivery_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.delivery_events FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- word: the state as lib/server/delivery.ts names it. step: the step it stands for (label_created,
-- handed_over or delivered), or NULL when it moves nothing.
-- Answers ok with moved, missing (no such parcel of this company; nothing is kept, so a later try can still
-- count), reused (the event id came before with other content), invalid or denied.
CREATE FUNCTION souqak.apply_delivery_notice(carrier text, event text, parcel_number text, word text, step text,
    happened timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    parcel souqak.parcels%ROWTYPE;
    prior souqak.delivery_events%ROWTYPE;
    moment timestamptz;
    leaves boolean;
    arrives boolean;
    complete boolean;
BEGIN
    -- A company is no person. A signed-in person never gets here, whatever a route does wrong.
    IF coalesce(current_setting('souqak.person_id', true), '') <> '' THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF (carrier <> '' AND event <> '' AND parcel_number <> '' AND word <> '' AND isfinite(happened)
        AND (step IS NULL OR step IN ('label_created', 'handed_over', 'delivered'))) IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', jsonb_build_object('notice', 'invalid'));
    END IF;

    -- The share first and then the parcel, as souqak.fulfil does, so the two never wait for each other.
    -- SIM- numbers belong to the test company alone.
    SELECT * INTO parcel FROM souqak.parcels p
    WHERE p.number = parcel_number AND starts_with(p.number, 'SIM-') = (carrier = 'test');
    IF FOUND THEN
        PERFORM FROM souqak.shopper_order_stores s
        WHERE s.order_id = parcel.order_id AND s.merchant_id = parcel.merchant_id FOR UPDATE;
        PERFORM FROM souqak.wholesale_orders w
        WHERE w.order_id = parcel.order_id AND w.supplier_id = parcel.merchant_id FOR UPDATE;
        -- Read again: another step may have moved or deleted it while this one waited.
        SELECT * INTO parcel FROM souqak.parcels p WHERE p.id = parcel.id FOR UPDATE;
    END IF;

    SELECT * INTO prior FROM souqak.delivery_events e WHERE e.company = carrier AND e.event_id = event;
    IF FOUND THEN
        IF (prior.number, prior.state, prior.happened_at) IS DISTINCT FROM (parcel_number, word, happened) THEN
            RETURN jsonb_build_object('outcome', 'reused');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'moved', prior.moved);
    END IF;
    IF parcel.id IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;

    -- Notices can come in any order. A later step brings the earlier ones with it, an earlier one is only kept.
    leaves := coalesce(step IN ('handed_over', 'delivered'), false) AND parcel.shipped_at IS NULL;
    arrives := coalesce(step = 'delivered', false) AND parcel.delivered_at IS NULL;
    -- The company's clock can be wrong: never before the parcel was made, and never in the future.
    moment := least(clock_timestamp(), greatest(happened, parcel.made_at));
    IF leaves OR arrives THEN
        UPDATE souqak.parcels p SET shipped_at = coalesce(p.shipped_at, moment),
            delivered_at = CASE WHEN arrives THEN greatest(moment, p.shipped_at) END
        WHERE p.id = parcel.id;
    END IF;
    IF leaves THEN
        -- As in souqak.fulfil: shipped once every piece is in a parcel that left. The revision moves in any
        -- case, so that whoever has the order open sees that there was a change.
        complete := NOT EXISTS (SELECT FROM souqak.unpacked_lines(parcel.order_id, parcel.merchant_id))
            AND NOT EXISTS (SELECT FROM souqak.parcels p WHERE p.order_id = parcel.order_id
                AND p.merchant_id = parcel.merchant_id AND p.shipped_at IS NULL);
        UPDATE souqak.shopper_order_stores s
        SET status = CASE WHEN complete AND s.status = 'accepted' THEN 'shipped' ELSE s.status END
        WHERE s.order_id = parcel.order_id AND s.merchant_id = parcel.merchant_id;
        UPDATE souqak.wholesale_orders w
        SET status = CASE WHEN complete AND w.status = 'accepted' THEN 'shipped' ELSE w.status END
        WHERE w.order_id = parcel.order_id AND w.supplier_id = parcel.merchant_id;
    END IF;
    INSERT INTO souqak.delivery_events (company, event_id, number, state, happened_at, moved)
    VALUES (carrier, event, parcel_number, word, happened, leaves OR arrives);
    RETURN jsonb_build_object('outcome', 'ok', 'moved', leaves OR arrives);
END
$$;

-- From the fulfilment migration. Only deliveredAt is new.
CREATE OR REPLACE FUNCTION souqak.parcels_view(target text, store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
            'number', p.number, 'madeAt', souqak.order_time(p.made_at), 'shippedAt', souqak.order_time(p.shipped_at),
            'deliveredAt', souqak.order_time(p.delivered_at),
            'lines', (SELECT jsonb_agg(jsonb_build_object('line', l.line, 'quantity', l.quantity) ORDER BY l.line)
                      FROM souqak.parcel_lines l WHERE l.parcel_id = p.id)) ORDER BY p.made_at, p.number), '[]')
        FROM souqak.parcels p WHERE p.order_id = target AND p.merchant_id = store);
END
$$;

-- sq_app is the group of the server's limited login (SOUQAK_DATABASE_URL). No other role needs this.
REVOKE ALL ON FUNCTION souqak.apply_delivery_notice(text,text,text,text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.apply_delivery_notice(text,text,text,text,text,timestamptz) TO sq_app;

COMMIT;
