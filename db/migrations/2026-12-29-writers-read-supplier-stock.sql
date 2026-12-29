BEGIN;

-- The owner decided on 29 December 2026: who holds supplier.stock.write in a supplier's store may also read its stock.
-- The right to read follows from the membership itself and is written down nowhere. So it needs no rows for the people who
-- hold supplier.stock.write today, and it ends with that right. A row in inventory.entitlements still gives what it gave,
-- and stays when supplier.stock.write goes. Vendors read by their rows only. Nothing here lets anybody adjust stock.

-- As before, but for 'inventory.read' the right to change a supplier's stock takes the place of a row. All other conditions
-- count for both: the person, the active membership and store, the chosen store, and the version in the team record.
CREATE OR REPLACE FUNCTION inventory.authorized(account_id text, owner_id text, version_id text, required text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM souqak.identities i
        JOIN pg_catalog.pg_roles r ON r.rolname = session_user
        JOIN souqak.memberships m USING (user_id)
        JOIN souqak.stores s ON s.id = m.merchant_id
        JOIN team_private.state t USING (merchant_id)
        WHERE i.user_id = souqak.request_user() AND i.user_id = account_id
          AND NOT r.rolsuper AND NOT r.rolbypassrls
          AND NOT pg_has_role(session_user, current_user, 'MEMBER')
          AND m.merchant_id = owner_id AND m.active AND s.active
          AND owner_id = current_setting('souqak.merchant_id', true)
          AND (
              EXISTS (
                  SELECT FROM inventory.entitlements e
                  WHERE e.user_id = m.user_id AND e.merchant_id = m.merchant_id
                    AND e.capability = required AND e.membership_version = version_id)
              -- An empty version is none. The rows refuse it by themselves.
              OR (required = 'inventory.read' AND version_id <> '' AND s.kind = 'supplier'
                  AND 'supplier.stock.write' = ANY (m.permissions))
          )
          AND (
              SELECT count(*) = 1 AND bool_and((member->1->>'membershipVersion') = version_id)
              FROM jsonb_array_elements(t.payload->'members') AS members(member)
              WHERE member->>0 = account_id
          )
    )
$$;

-- Whether the person who asks may read this store's stock numbers now. For functions that are not given a membership version:
-- it is the one in the team record, the only one that inventory.authorized accepts.
CREATE FUNCTION inventory.reads_stock(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM team_private.state t, jsonb_array_elements(t.payload->'members') AS members(member)
        WHERE t.merchant_id = store AND member->>0 = (SELECT souqak.request_user())
          AND inventory.authorized(member->>0, store, member->1->>'membershipVersion', 'inventory.read'))
$$;
REVOKE ALL ON FUNCTION inventory.reads_stock(text) FROM PUBLIC;

-- The next two only ask inventory.reads_stock where they looked for a row themselves. The rest of each is unchanged.
CREATE OR REPLACE FUNCTION souqak.reads_supplier_stock(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        AND souqak.catalog_allowed(store, 'read')
        AND inventory.reads_stock(store)
$$;

CREATE OR REPLACE FUNCTION souqak.list_products(words text, in_category text, in_status text, in_stock text,
    page_number integer, page_size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    most integer := least(page_size, 100);
    sees_stock boolean;
BEGIN
    IF NOT souqak.catalog_allowed(store, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- Stock numbers keep the right they have on the stock screen. Without it they stay null.
    sees_stock := inventory.reads_stock(store);
    IF in_stock IS NOT NULL AND NOT sees_stock THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN (
        WITH mine AS (
            SELECT p.id, p.number, p.category, p.name_ar, p.name_en, p.published, p.waiting,
                p.archived_at IS NOT NULL AS archived,
                CASE WHEN sees_stock THEN s.on_hand END AS stock
            FROM souqak.products p LEFT JOIN souqak.product_stock s ON s.product_id = p.id
            WHERE p.merchant_id = store
        ), found AS (
            SELECT m.id, m.number, m.stock FROM mine m
            WHERE CASE in_status
                    WHEN 'published' THEN m.published
                    WHEN 'waiting' THEN m.waiting
                    WHEN 'draft' THEN NOT m.published AND NOT m.waiting AND NOT m.archived
                    WHEN 'archived' THEN m.archived
                    ELSE in_status IS NULL AND NOT m.archived END
              AND CASE in_stock
                    WHEN 'in' THEN m.stock > 0
                    WHEN 'out' THEN m.stock = 0
                    ELSE in_stock IS NULL END
              AND (in_category IS NULL OR m.category = in_category)
              AND (plain = '' OR position(plain IN souqak.plain_text(m.name_ar)) > 0
                              OR position(plain IN souqak.plain_text(m.name_en)) > 0)
        )
        SELECT jsonb_build_object('outcome', 'ok',
            'store', (
                SELECT jsonb_build_object('id', s.id, 'active', s.active,
                    'name', jsonb_build_object('ar', n.name_ar, 'en', n.name_en))
                FROM souqak.stores s, souqak.order_store_name(s.id) n WHERE s.id = store),
            'items', (
                SELECT coalesce(jsonb_agg(souqak.product_view(p) - 'descriptionAr' - 'descriptionEn'
                    || jsonb_build_object('stock', f.stock) ORDER BY f.number DESC), '[]')
                FROM (SELECT * FROM found ORDER BY number DESC
                      LIMIT most OFFSET (page_number - 1)::bigint * most) f
                JOIN souqak.products p ON p.id = f.id),
            'total', (SELECT count(*) FROM found),
            'counts', (
                SELECT jsonb_build_object(
                    'all', count(*) FILTER (WHERE NOT m.archived),
                    'published', count(*) FILTER (WHERE m.published),
                    'waiting', count(*) FILTER (WHERE m.waiting),
                    'draft', count(*) FILTER (WHERE NOT m.published AND NOT m.waiting AND NOT m.archived),
                    'archived', count(*) FILTER (WHERE m.archived),
                    'outOfStock', CASE WHEN sees_stock
                        THEN count(*) FILTER (WHERE m.stock = 0 AND NOT m.archived) END)
                FROM mine m),
            'categories', (
                SELECT coalesce(jsonb_agg(DISTINCT m.category ORDER BY m.category), '[]')
                FROM mine m WHERE NOT m.archived)));
END
$$;

COMMIT;
