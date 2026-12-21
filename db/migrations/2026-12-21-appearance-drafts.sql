-- Apply after merchant boundaries and team-state, under the same migration owner.
BEGIN;

CREATE SCHEMA appearance_private;
REVOKE ALL ON SCHEMA appearance_private FROM PUBLIC;

CREATE TABLE appearance_private.entitlements (
    user_id text NOT NULL,
    merchant_id text NOT NULL,
    membership_version text NOT NULL CHECK (membership_version <> ''),
    capability text NOT NULL CHECK (capability IN ('appearance.read', 'appearance.save')),
    PRIMARY KEY (user_id, merchant_id, capability),
    FOREIGN KEY (user_id, merchant_id) REFERENCES souqak.memberships ON DELETE CASCADE
);

CREATE TABLE appearance_private.drafts (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 4096)
);

REVOKE ALL ON ALL TABLES IN SCHEMA appearance_private FROM PUBLIC, sq_guest, sq_member, sq_publish;
ALTER TABLE appearance_private.entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.drafts ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION appearance_private.access_draft(
    account_id text, owner_id text, version_id text, expected bigint, requested_layout jsonb
)
RETURNS TABLE(outcome text, revision text, layout jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.drafts%ROWTYPE;
    team jsonb;
BEGIN
    -- Keep the live team, membership, and entitlement ordered with the draft access.
    SELECT t.payload INTO team FROM souqak.identities i
    JOIN pg_catalog.pg_roles r ON r.rolname = i.principal
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    JOIN appearance_private.entitlements e USING (user_id, merchant_id)
    JOIN team_private.state t USING (merchant_id)
    WHERE i.principal = session_user AND i.user_id = account_id
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
      AND m.merchant_id = owner_id AND m.active AND s.active
      AND e.membership_version = version_id
      AND e.capability = CASE WHEN requested_layout IS NULL THEN 'appearance.read' ELSE 'appearance.save' END
    FOR SHARE OF i, m, s, e, t;
    IF NOT FOUND OR (
        SELECT count(*) = 1 AND bool_and((member->1->>'membershipVersion') = version_id)
        FROM jsonb_array_elements(team->'members') AS members(member)
        WHERE member->>0 = account_id
    ) IS NOT TRUE THEN
        RETURN QUERY SELECT 'denied'::text, NULL::text, NULL::jsonb;
        RETURN;
    END IF;

    IF requested_layout IS NULL THEN
        SELECT d.* INTO saved FROM appearance_private.drafts d WHERE d.merchant_id = owner_id;
    ELSIF expected = 0 THEN
        INSERT INTO appearance_private.drafts AS d (merchant_id, revision, layout)
        VALUES (owner_id, 1, requested_layout)
        ON CONFLICT (merchant_id) DO NOTHING RETURNING d.* INTO saved;
    ELSE
        UPDATE appearance_private.drafts AS d
        SET revision = d.revision + 1, layout = requested_layout
        WHERE d.merchant_id = owner_id AND d.revision = expected AND d.revision < 9007199254740991
        RETURNING d.* INTO saved;
    END IF;

    IF requested_layout IS NOT NULL AND saved.revision IS NULL THEN
        RETURN QUERY SELECT 'stale'::text, NULL::text, NULL::jsonb;
    ELSE
        RETURN QUERY SELECT 'ok'::text, coalesce(saved.revision, 0)::text, saved.layout;
    END IF;
END
$$;

REVOKE ALL ON FUNCTION appearance_private.access_draft(text,text,text,bigint,jsonb) FROM PUBLIC;
GRANT USAGE ON SCHEMA appearance_private TO sq_member;
GRANT EXECUTE ON FUNCTION appearance_private.access_draft(text,text,text,bigint,jsonb) TO sq_member;

COMMIT;
