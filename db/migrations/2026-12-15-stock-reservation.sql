-- Apply after shopper-basket-availability, under the same migration owner.
BEGIN;

-- Seller adjustments and hold changes update the same stock row. Leave one
-- revision per outstanding release as well as enough physical units for holds.
ALTER TABLE inventory.stock
    ADD COLUMN held bigint NOT NULL DEFAULT 0,
    ADD COLUMN hold_count bigint NOT NULL DEFAULT 0,
    ADD CONSTRAINT inventory_stock_covers_holds CHECK (held BETWEEN 0 AND on_hand),
    ADD CONSTRAINT inventory_stock_covers_releases
        CHECK (hold_count BETWEEN 0 AND held AND hold_count <= 9223372036854775807 - revision);

CREATE TABLE inventory.basket_stock_entitlements (
    account_id text REFERENCES souqak.identities,
    merchant_id text REFERENCES souqak.basket_merchant_identities,
    capability text CHECK (capability IN ('shopper.stock.reserve', 'shopper.stock.release')),
    PRIMARY KEY (account_id, merchant_id, capability)
);

CREATE TABLE inventory.basket_stock_holds (
    account_id text REFERENCES souqak.identities,
    request_key uuid,
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    slug text NOT NULL,
    basket_revision bigint NOT NULL,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    released boolean NOT NULL DEFAULT false,
    PRIMARY KEY (account_id, request_key),
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.basket_product_identities (product_id, merchant_id)
);
-- A rename or replacement must not make the same held product or basket slot
-- available for another hold by this shopper.
CREATE UNIQUE INDEX basket_stock_held_product
    ON inventory.basket_stock_holds (account_id, product_id) WHERE NOT released;
CREATE UNIQUE INDEX basket_stock_held_slug
    ON inventory.basket_stock_holds (account_id, slug) WHERE NOT released;

REVOKE ALL ON inventory.basket_stock_entitlements, inventory.basket_stock_holds
    FROM PUBLIC, sq_shopper, sq_guest, sq_member, sq_publish;
ALTER TABLE inventory.basket_stock_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.basket_stock_holds ENABLE ROW LEVEL SECURITY;

-- Callable only by the definer gates below. Lock the binding and entitlement
-- until commit so revocation and the stock mutation have a definite order.
CREATE FUNCTION inventory.lock_basket_stock_permission(account text, merchant text, required text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM souqak.identities i
        JOIN inventory.basket_stock_entitlements e ON e.account_id = i.user_id
        JOIN pg_catalog.pg_roles r ON r.rolname = i.principal
        WHERE i.principal = session_user AND i.user_id = account
          AND e.merchant_id = merchant AND e.capability = required
          AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
          AND NOT r.rolsuper AND NOT r.rolbypassrls
          AND NOT pg_has_role(session_user, current_user, 'MEMBER')
        FOR SHARE OF i, e
    )
$$;

CREATE FUNCTION souqak.reserve_basket_stock(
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

CREATE FUNCTION souqak.release_basket_stock(account text, merchant text, attempt uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF NOT inventory.lock_basket_stock_permission(account, merchant, 'shopper.stock.release') THEN
        RETURN 'denied';
    END IF;
    IF attempt IS NULL THEN
        RETURN 'invalid';
    END IF;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;
    IF prior.released THEN
        RETURN 'released';
    END IF;

    -- A hard-deleted product can have no stock row. Keep the retired hold,
    -- and never restore its count to a listing that inherited the slug.
    UPDATE inventory.stock st
    SET held = st.held - prior.quantity, hold_count = st.hold_count - 1, revision = st.revision + 1
    WHERE st.product_id = prior.product_id AND st.merchant_id = prior.merchant_id;
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt;
    RETURN 'released';
END
$$;

CREATE OR REPLACE FUNCTION souqak.shopper_basket_availability()
RETURNS TABLE(slug text, availability text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, CASE
        WHEN st.on_hand IS NULL THEN 'unknown'
        WHEN st.on_hand - st.held = 0 THEN 'out-of-stock'
        WHEN st.on_hand - st.held < i.quantity THEN 'insufficient'
        ELSE 'sufficient'
    END
    FROM souqak.shopper_items i
    JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    LEFT JOIN inventory.stock st USING (product_id, merchant_id)
    WHERE i.account_id = souqak.shopper_id() AND i.quantity IS NOT NULL
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

REVOKE ALL ON FUNCTION inventory.lock_basket_stock_permission(text,text,text),
    souqak.reserve_basket_stock(text,text,text,text,bigint,integer,uuid),
    souqak.release_basket_stock(text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.reserve_basket_stock(text,text,text,text,bigint,integer,uuid),
    souqak.release_basket_stock(text,text,uuid) TO sq_shopper;

COMMIT;
