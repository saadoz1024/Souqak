-- A person also sees invitations that have ended, marked as such, so that they can ask the store to renew one. Apply
-- after the affiliates, under the same migration owner.
--
-- Still only for the account that has confirmed the invited address, and only while the store is active. Accepting stays
-- as it was: an ended invitation answers "expired". The store's name comes from the same place as on an order, so it is
-- never empty.
BEGIN;

CREATE OR REPLACE FUNCTION service_private.own_invitations() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.shopper_allowed('shopper.invitation.own') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'invitations', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id,
            'store', jsonb_build_object('id', p.merchant_id, 'name', n.name_ar), 'role', p.role,
            'permissions', p.permissions, 'expiresAt', p.expires_at, 'expired', p.expires_at <= clock_timestamp())
            ORDER BY p.expires_at <= clock_timestamp(), p.created_at DESC, p.id), '[]')
        FROM auth_private.accounts a JOIN team_private.people p ON p.email_key = a.email_key
        CROSS JOIN LATERAL souqak.order_store_name(p.merchant_id) n
        WHERE a.id = souqak.request_user() AND team_private.is_for(p, a.id)));
END
$$;

COMMIT;
