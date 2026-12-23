-- Souqak's approval before a product is published: what staff may do. The switch, the waiting state
-- and the rules for the vendor are in 2026-12-24-10-product-management.sql. Apply after that file.
-- The staff screens and routes belong to the piece with the applications.
BEGIN;

-- Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('staff.listing.review', 'staff'),
    ('staff.listing.manage', 'staff');

-- The lock gives a withdrawn right and the action a definite order.
CREATE FUNCTION souqak.may_review_listings(permission text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.staff s WHERE s.user_id = souqak.request_user() FOR SHARE;
    RETURN souqak.staff_allowed(permission);
END
$$;

-- Nobody decides about a store they belong to.
CREATE FUNCTION souqak.works_for(store_id text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN EXISTS (SELECT FROM souqak.memberships m
        WHERE m.user_id = souqak.request_user() AND m.merchant_id = store_id AND m.active);
END
$$;

-- What waits, the longest waiting first, with everything the vendor wrote. `after_id` is the last
-- product of the page before, which may have been decided since. When it is gone, the list starts again.
CREATE FUNCTION souqak.waiting_listings(after_id text, most integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    after_at timestamptz;
BEGIN
    IF NOT souqak.staff_allowed('staff.listing.review') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT p.sent_at INTO after_at FROM souqak.products p WHERE p.id = after_id;
    RETURN jsonb_build_object('outcome', 'ok', 'isOn', souqak.listing_review_on(), 'products', (
        SELECT coalesce(jsonb_agg(souqak.product_view(p) || jsonb_build_object('storeId', p.merchant_id,
            'sentAt', to_char(p.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'own', souqak.works_for(p.merchant_id)) ORDER BY p.sent_at, p.id), '[]')
        FROM (SELECT * FROM souqak.products x
              WHERE x.waiting AND (after_at IS NULL OR (x.sent_at, x.id) > (after_at, after_id))
              ORDER BY x.sent_at, x.id LIMIT least(greatest(most, 1), 100)) w
        JOIN souqak.products p ON p.id = w.id));
END
$$;

-- `expected` is the version the staff member was reading. A refusal without a reason is refused by the
-- history of the product, which holds the reason.
CREATE FUNCTION souqak.decide_listing(target_id text, expected bigint, approve boolean, reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.products%ROWTYPE;
    words text := CASE WHEN NOT approve THEN btrim(reason) END;
BEGIN
    IF NOT souqak.may_review_listings('staff.listing.review') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF approve IS NULL THEN
        RAISE EXCEPTION 'A decision is yes or no' USING ERRCODE = '22004';
    END IF;
    SELECT * INTO saved FROM souqak.products p WHERE p.id = target_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    END IF;
    IF souqak.works_for(saved.merchant_id) THEN
        RETURN '{"outcome":"own"}';
    END IF;
    IF saved.revision IS DISTINCT FROM expected THEN
        -- A double click: this person already decided exactly this, and nothing came after it.
        IF saved.revision IS DISTINCT FROM expected + 1 OR NOT EXISTS (
            SELECT FROM souqak.product_history h
            WHERE h.merchant_id = saved.merchant_id AND h.product_id = saved.id AND h.revision = saved.revision
              AND h.actor = souqak.request_user() AND h.action = CASE WHEN approve THEN 'approve' ELSE 'refuse' END
              AND h.changes #>> '{refusal,to}' IS NOT DISTINCT FROM words) THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;
    ELSIF NOT saved.waiting THEN
        RETURN '{"outcome":"closed"}';
    ELSE
        UPDATE souqak.products p SET waiting = false, published = approve,
            decided_by = souqak.request_user(), refusal = words
        WHERE p.id = saved.id RETURNING * INTO saved;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'product', souqak.product_view(saved));
END
$$;

-- What is published stays published, and what waits keeps waiting: with the switch off again, its
-- vendor can publish it without a decision. Whoever may use this can publish for a store of their own.
CREATE FUNCTION souqak.set_listing_review(is_on boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.may_review_listings('staff.listing.manage') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- One change at a time, so that a double click leaves one line.
    LOCK TABLE souqak.listing_review_switch IN SHARE ROW EXCLUSIVE MODE;
    IF is_on IS DISTINCT FROM souqak.listing_review_on() THEN
        INSERT INTO souqak.listing_review_switch (is_on, actor) VALUES (is_on, souqak.request_user());
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'isOn', souqak.listing_review_on());
END
$$;

REVOKE ALL ON FUNCTION souqak.may_review_listings(text), souqak.works_for(text), souqak.waiting_listings(text,integer),
    souqak.decide_listing(text,bigint,boolean,text), souqak.set_listing_review(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.waiting_listings(text,integer), souqak.decide_listing(text,bigint,boolean,text),
    souqak.set_listing_review(boolean) TO sq_member;

COMMIT;
