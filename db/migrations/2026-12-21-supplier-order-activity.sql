-- Apply after dashboard activity, under the same migration owner.
BEGIN;

-- Policies need EXECUTE even on branches that do not call the function. Keep
-- schema lookup private so dashboard readers can use the policy without gaining
-- a callable function or access to the merchant schema.
CREATE SCHEMA dashboard_policy;
REVOKE ALL ON SCHEMA dashboard_policy FROM PUBLIC;

CREATE FUNCTION dashboard_policy.supplier_order_allowed(owner_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT souqak.allowed(owner_id, 'supplier.order.read')
$$;
GRANT EXECUTE ON FUNCTION dashboard_policy.supplier_order_allowed(text) TO PUBLIC;

-- Independent of home and list entitlements. Leave other activity under its existing policy.
CREATE POLICY supplier_order_permission ON dashboard.activity AS RESTRICTIVE FOR SELECT
    USING (CASE WHEN area = 'supplier' AND tab = 'orders'
        THEN dashboard_policy.supplier_order_allowed(merchant_id)
        ELSE true END);

COMMIT;
