-- Apply after shopper basket and inventory, under the same migration owner.
BEGIN;

-- Keep raw stock private. Only the bound shopper's persisted quantities can
-- participate in the comparison, and only for the exact visible listing.
CREATE FUNCTION souqak.shopper_basket_availability()
RETURNS TABLE(slug text, availability text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, CASE
        WHEN st.on_hand IS NULL THEN 'unknown'
        WHEN st.on_hand = 0 THEN 'out-of-stock'
        WHEN st.on_hand < i.quantity THEN 'insufficient'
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

REVOKE ALL ON FUNCTION souqak.shopper_basket_availability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_basket_availability() TO sq_shopper;

COMMIT;
