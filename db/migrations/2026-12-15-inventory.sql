-- Apply after merchant boundaries and team-state, under the same migration owner.
BEGIN;

CREATE SCHEMA inventory;
REVOKE ALL ON SCHEMA inventory FROM PUBLIC;

CREATE TABLE inventory.entitlements (
    user_id text NOT NULL,
    merchant_id text NOT NULL,
    membership_version text NOT NULL CHECK (membership_version <> ''),
    capability text NOT NULL CHECK (capability IN ('inventory.read', 'inventory.adjust')),
    PRIMARY KEY (user_id, merchant_id, capability),
    FOREIGN KEY (user_id, merchant_id) REFERENCES souqak.memberships ON DELETE CASCADE
);

-- Bind stock to the stored product and leave the slug free to change or be reused.
ALTER TABLE souqak.products ADD CONSTRAINT inventory_product_owner_key UNIQUE (id, merchant_id);
CREATE TABLE inventory.stock (
    product_id text NOT NULL,
    merchant_id text NOT NULL,
    on_hand bigint NOT NULL CHECK (on_hand BETWEEN 0 AND 9007199254740991),
    revision bigint NOT NULL CHECK (revision > 0),
    PRIMARY KEY (product_id, merchant_id),
    FOREIGN KEY (product_id, merchant_id)
        REFERENCES souqak.products (id, merchant_id) ON DELETE CASCADE
);
REVOKE ALL ON ALL TABLES IN SCHEMA inventory FROM PUBLIC, sq_guest, sq_member, sq_publish;
ALTER TABLE inventory.entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.stock ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION inventory.authorized(account_id text, owner_id text, version_id text, required text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM souqak.identities i
        JOIN pg_catalog.pg_roles r ON r.rolname = i.principal
        JOIN souqak.memberships m USING (user_id)
        JOIN souqak.stores s ON s.id = m.merchant_id
        JOIN inventory.entitlements e USING (user_id, merchant_id)
        JOIN team_private.state t USING (merchant_id)
        WHERE i.principal = session_user AND i.user_id = account_id
          AND NOT r.rolsuper AND NOT r.rolbypassrls
          AND NOT pg_has_role(session_user, current_user, 'MEMBER')
          AND m.merchant_id = owner_id AND m.active AND s.active
          AND owner_id = current_setting('souqak.merchant_id', true)
          AND e.capability = required AND e.membership_version = version_id
          AND (
              SELECT count(*) = 1 AND bool_and((member->1->>'membershipVersion') = version_id)
              FROM jsonb_array_elements(t.payload->'members') AS members(member)
              WHERE member->>0 = account_id
          )
    )
$$;

CREATE FUNCTION inventory.read_stock(account_id text, owner_id text, version_id text, target_id text)
RETURNS TABLE(on_hand text, revision text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT st.on_hand::text, coalesce(st.revision, 0)::text
    FROM souqak.products p
    LEFT JOIN inventory.stock st ON st.product_id = p.id AND st.merchant_id = p.merchant_id
    WHERE p.id = target_id AND p.merchant_id = owner_id AND p.published
      AND inventory.authorized(account_id, owner_id, version_id, 'inventory.read')
$$;

CREATE FUNCTION inventory.adjust_stock(
    account_id text, owner_id text, version_id text, target_id text, expected text, requested_count jsonb
)
RETURNS TABLE(outcome text, revision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    quantity numeric;
    next_revision bigint;
BEGIN
    IF NOT inventory.authorized(account_id, owner_id, version_id, 'inventory.adjust') THEN
        RETURN QUERY SELECT 'denied'::text, NULL::text;
        RETURN;
    END IF;

    -- Keep revocation, store state and product publication ordered with the write.
    PERFORM 1 FROM souqak.identities i
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    JOIN inventory.entitlements e USING (user_id, merchant_id)
    JOIN team_private.state t USING (merchant_id)
    WHERE i.principal = session_user AND i.user_id = account_id AND m.merchant_id = owner_id
      AND m.active AND s.active AND e.capability = 'inventory.adjust' AND e.membership_version = version_id
    FOR SHARE OF i, m, s, e, t;
    IF NOT FOUND OR NOT inventory.authorized(account_id, owner_id, version_id, 'inventory.adjust') THEN
        RETURN QUERY SELECT 'denied'::text, NULL::text;
        RETURN;
    END IF;

    IF jsonb_typeof(requested_count) IS DISTINCT FROM 'number'
       OR (expected COLLATE "C" ~ '^(0|[1-9][0-9]{0,18})$') IS NOT TRUE
       OR (length(expected) = 19 AND expected COLLATE "C" > '9223372036854775807') THEN
        RAISE EXCEPTION 'Invalid inventory adjustment' USING ERRCODE = '22023';
    END IF;
    quantity := (requested_count #>> '{}')::numeric;
    IF quantity <> trunc(quantity) OR quantity NOT BETWEEN 0 AND 9007199254740991 THEN
        RAISE EXCEPTION 'Invalid inventory adjustment' USING ERRCODE = '22023';
    END IF;

    PERFORM 1 FROM souqak.products p
    WHERE p.id = target_id AND p.merchant_id = owner_id AND p.published FOR SHARE;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'unavailable'::text, NULL::text;
        RETURN;
    END IF;

    IF expected = '0' THEN
        INSERT INTO inventory.stock AS st (product_id, merchant_id, on_hand, revision)
        VALUES (target_id, owner_id, quantity::bigint, 1)
        ON CONFLICT (product_id, merchant_id) DO NOTHING
        RETURNING st.revision INTO next_revision;
    ELSE
        UPDATE inventory.stock AS st
        SET on_hand = quantity::bigint, revision = st.revision + 1
        WHERE st.product_id = target_id AND st.merchant_id = owner_id AND st.revision = expected::bigint
        RETURNING st.revision INTO next_revision;
    END IF;
    RETURN QUERY SELECT CASE WHEN next_revision IS NULL THEN 'stale' ELSE 'ok' END, next_revision::text;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA inventory FROM PUBLIC;
-- The existing member role can call the narrow gates. The migration assigns no entitlements.
GRANT USAGE ON SCHEMA inventory TO sq_member;
GRANT EXECUTE ON FUNCTION inventory.authorized(text,text,text,text),
    inventory.read_stock(text,text,text,text),
    inventory.adjust_stock(text,text,text,text,text,jsonb) TO sq_member;

COMMIT;
