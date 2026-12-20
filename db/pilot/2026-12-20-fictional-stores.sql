BEGIN;

INSERT INTO souqak.stores (id, active) VALUES ('pilot-cedar', true), ('pilot-dune', true);
INSERT INTO souqak.identities (user_id, principal) VALUES
    ('pilot-cedar-owner', 'sq_pilot_inventory_a'),
    ('pilot-dune-owner', 'sq_pilot_inventory_b');
INSERT INTO souqak.memberships (user_id, merchant_id, active, permissions) VALUES
    ('pilot-cedar-owner', 'pilot-cedar', true, ARRAY['vendor.catalog.read']),
    ('pilot-dune-owner', 'pilot-dune', true, ARRAY['vendor.catalog.read']);

INSERT INTO team_private.state (merchant_id, payload)
SELECT merchant_id, jsonb_build_object(
    'members', jsonb_build_array(jsonb_build_array(user_id, jsonb_build_object(
        'permissions', to_jsonb(permissions), 'owner', true, 'manage', true,
        'membershipVersion', merchant_id || '-v1'
    ))), 'pending', '[]'::jsonb, 'events', '[]'::jsonb
)
FROM souqak.memberships WHERE merchant_id IN ('pilot-cedar', 'pilot-dune');

INSERT INTO souqak.products (
    id, merchant_id, slug, published, name_ar, name_en, description_ar, description_en,
    category, brand, price_halalas, original_halalas, rating, store_label, cost_halalas
) VALUES
    ('pilot-cedar-cup', 'pilot-cedar', 'pilot-cedar-cup', true, 'كوب', 'Cedar cup',
     'كوب تجريبي', 'Fictional cup', 'cups', 'Cedar', 1200, 1200, 0, 'Pilot Cedar', 600),
    ('pilot-dune-cup', 'pilot-dune', 'pilot-dune-cup', true, 'كوب', 'Dune cup',
     'كوب تجريبي', 'Fictional cup', 'cups', 'Dune', 1600, 1600, 0, 'Pilot Dune', 800);

INSERT INTO inventory.entitlements (user_id, merchant_id, membership_version, capability)
SELECT user_id, merchant_id, merchant_id || '-v1', capability
FROM souqak.memberships CROSS JOIN (VALUES ('inventory.read'), ('inventory.adjust')) AS grants(capability)
WHERE merchant_id IN ('pilot-cedar', 'pilot-dune');
INSERT INTO inventory.stock (product_id, merchant_id, on_hand, revision) VALUES
    ('pilot-cedar-cup', 'pilot-cedar', 7, 1),
    ('pilot-dune-cup', 'pilot-dune', 13, 1);

GRANT USAGE ON SCHEMA team_private TO sq_pilot_team_a, sq_pilot_team_b;
GRANT SELECT, INSERT (merchant_id, payload), UPDATE (revision, payload)
    ON team_private.state TO sq_pilot_team_a, sq_pilot_team_b;
CREATE POLICY pilot_cedar_team ON team_private.state TO sq_pilot_team_a
    USING (merchant_id = 'pilot-cedar') WITH CHECK (merchant_id = 'pilot-cedar');
CREATE POLICY pilot_dune_team ON team_private.state TO sq_pilot_team_b
    USING (merchant_id = 'pilot-dune') WITH CHECK (merchant_id = 'pilot-dune');

COMMIT;
