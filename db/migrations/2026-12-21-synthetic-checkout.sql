-- Apply after the stock reservation migration, under the same migration owner.
BEGIN;

ALTER TABLE inventory.basket_stock_entitlements
    DROP CONSTRAINT basket_stock_entitlements_capability_check,
    ADD CONSTRAINT basket_stock_entitlements_capability_check
        CHECK (capability IN ('shopper.stock.reserve', 'shopper.stock.release', 'shopper.checkout.submit'));

CREATE TABLE inventory.checkout_orders (
    account_id text REFERENCES souqak.identities,
    merchant_id text REFERENCES souqak.basket_merchant_identities,
    request_key uuid,
    basket_revision bigint NOT NULL CHECK (basket_revision >= 0),
    lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) > 0),
    PRIMARY KEY (account_id, merchant_id, request_key),
    UNIQUE (account_id, merchant_id, basket_revision)
);
REVOKE ALL ON inventory.checkout_orders FROM PUBLIC, sq_shopper, sq_guest, sq_member, sq_publish;
ALTER TABLE inventory.checkout_orders ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION souqak.submit_basket_checkout(account text, merchant text, expected bigint, attempt uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actual bigint;
    prior bigint;
    item record;
    lines jsonb := '[]'::jsonb;
BEGIN
    IF NOT inventory.lock_basket_stock_permission(account, merchant, 'shopper.checkout.submit') THEN
        RETURN 'denied';
    END IF;
    IF attempt IS NULL OR (expected >= 0) IS NOT TRUE THEN
        RETURN 'invalid';
    END IF;

    -- The same lock serializes basket edits, new holds and concurrent submissions.
    SELECT b.revision INTO actual FROM souqak.shopper_baskets b
    WHERE b.account_id = account FOR NO KEY UPDATE;

    SELECT o.basket_revision INTO prior FROM inventory.checkout_orders o
    WHERE o.account_id = account AND o.merchant_id = merchant AND o.request_key = attempt;
    IF FOUND THEN
        RETURN CASE WHEN prior = expected THEN 'submitted' ELSE 'conflict' END;
    END IF;
    IF actual IS DISTINCT FROM expected THEN
        RETURN 'stale';
    END IF;
    IF EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.account_id = account AND o.merchant_id = merchant AND o.basket_revision = expected
    ) THEN
        RETURN 'conflict';
    END IF;

    FOR item IN
        SELECT i.slug, i.product_id, i.quantity
        FROM souqak.shopper_items i
        WHERE i.account_id = account AND i.merchant_id = merchant AND i.quantity IS NOT NULL
        ORDER BY i.product_id, i.slug
        FOR SHARE
    LOOP
        PERFORM 1 FROM inventory.basket_stock_holds h
        WHERE h.account_id = account AND h.merchant_id = merchant AND h.product_id = item.product_id
          AND h.slug = item.slug AND h.quantity = item.quantity AND h.basket_revision = expected
          AND NOT h.released
        FOR UPDATE;
        IF NOT FOUND THEN
            RETURN 'unavailable';
        END IF;

        PERFORM 1 FROM souqak.products p JOIN souqak.stores s ON s.id = p.merchant_id
        WHERE p.id = item.product_id AND p.merchant_id = merchant AND p.slug = item.slug
          AND p.published AND s.active FOR SHARE OF p, s;
        IF NOT FOUND THEN
            RETURN 'unavailable';
        END IF;
        lines := lines || jsonb_build_array(jsonb_build_object(
            'productId', item.product_id, 'slug', item.slug, 'quantity', item.quantity));
    END LOOP;
    IF lines = '[]'::jsonb THEN
        RETURN 'unavailable';
    END IF;

    -- Visit stock in product order so different shoppers finalize in the same order.
    FOR item IN
        SELECT x."productId" AS product_id, x.slug, x.quantity
        FROM jsonb_to_recordset(lines) AS x("productId" text, slug text, quantity integer)
        ORDER BY x."productId", x.slug
    LOOP
        UPDATE inventory.stock st
        SET on_hand = st.on_hand - item.quantity, held = st.held - item.quantity,
            hold_count = st.hold_count - 1, revision = st.revision + 1
        WHERE st.product_id = item.product_id AND st.merchant_id = merchant;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Checkout stock is unavailable';
        END IF;

        UPDATE inventory.basket_stock_holds h SET released = true
        WHERE h.account_id = account AND h.merchant_id = merchant AND h.product_id = item.product_id
          AND h.slug = item.slug AND NOT h.released;
    END LOOP;

    INSERT INTO inventory.checkout_orders (account_id, merchant_id, request_key, basket_revision, lines)
    VALUES (account, merchant, attempt, expected, lines);
    RETURN 'submitted';
END
$$;

REVOKE ALL ON FUNCTION souqak.submit_basket_checkout(text,text,bigint,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.submit_basket_checkout(text,text,bigint,uuid) TO sq_shopper;

CREATE OR REPLACE FUNCTION souqak.reserve_basket_stock(
    account text, merchant text, product text, listing text, expected bigint, units integer, attempt uuid
)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actual bigint;
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF NOT inventory.lock_basket_stock_permission(account, merchant, 'shopper.stock.reserve') THEN
        RETURN 'denied';
    END IF;
    IF attempt IS NULL OR (expected >= 0 AND units BETWEEN 1 AND 99) IS NOT TRUE
       OR (product COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE
       OR (listing COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE THEN
        RETURN 'invalid';
    END IF;

    -- Basket writes take this row first. Serialize new requests per account
    -- and compare the winning persisted revision after taking the lock.
    SELECT b.revision INTO actual FROM souqak.shopper_baskets b
    WHERE b.account_id = account FOR NO KEY UPDATE;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt FOR SHARE;
    IF FOUND THEN
        IF (prior.merchant_id, prior.product_id, prior.slug, prior.basket_revision, prior.quantity)
           IS DISTINCT FROM (merchant, product, listing, expected, units) THEN
            RETURN 'conflict';
        END IF;
        RETURN CASE WHEN prior.released THEN 'released' ELSE 'reserved' END;
    END IF;

    IF actual IS DISTINCT FROM expected THEN
        RETURN 'stale';
    END IF;
    -- Checkout takes the same basket lock before accepting the order. Check
    -- after replay and revision validation so existing outcomes stay stable.
    IF EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.account_id = account AND o.merchant_id = merchant AND o.basket_revision = expected
    ) THEN
        RETURN 'conflict';
    END IF;

    PERFORM 1 FROM souqak.shopper_items i
    WHERE i.account_id = account AND i.slug = listing AND i.product_id = product
      AND i.merchant_id = merchant AND i.quantity = units FOR SHARE;
    IF NOT FOUND THEN
        RETURN 'stale';
    END IF;

    PERFORM 1 FROM souqak.products p JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE p.id = product AND p.merchant_id = merchant AND p.slug = listing
      AND p.published AND s.active FOR SHARE OF p, s;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;

    IF EXISTS (
        SELECT FROM inventory.basket_stock_holds h
        WHERE h.account_id = account AND NOT h.released AND (h.slug = listing OR h.product_id = product)
    ) THEN
        RETURN 'conflict';
    END IF;

    -- Spend one revision now and keep another for this hold's release.
    UPDATE inventory.stock st
    SET held = st.held + units, hold_count = st.hold_count + 1, revision = st.revision + 1
    WHERE st.product_id = product AND st.merchant_id = merchant AND st.on_hand - st.held >= units
      AND 9223372036854775807 - st.revision - st.hold_count >= 2;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;

    INSERT INTO inventory.basket_stock_holds
        (account_id, request_key, product_id, merchant_id, slug, basket_revision, quantity)
    VALUES (account, attempt, product, merchant, listing, expected, units);
    RETURN 'reserved';
END
$$;

COMMIT;
