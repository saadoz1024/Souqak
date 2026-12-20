-- Review and publish records are private to the synthetic merchant pilot.
BEGIN;

CREATE TABLE appearance_private.publish_entitlements (
    user_id text NOT NULL,
    merchant_id text NOT NULL,
    membership_version text NOT NULL CHECK (membership_version <> ''),
    PRIMARY KEY (user_id, merchant_id),
    FOREIGN KEY (user_id, merchant_id) REFERENCES souqak.memberships ON DELETE CASCADE
);

CREATE TABLE appearance_private.reviewed_drafts (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 4096),
    PRIMARY KEY (merchant_id, revision)
);

CREATE TABLE appearance_private.published_versions (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object' AND octet_length(layout::text) <= 4096),
    PRIMARY KEY (merchant_id, revision)
);

REVOKE ALL ON appearance_private.publish_entitlements, appearance_private.reviewed_drafts,
    appearance_private.published_versions FROM PUBLIC, sq_guest, sq_member, sq_publish;
ALTER TABLE appearance_private.publish_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.reviewed_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE appearance_private.published_versions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION appearance_private.publish_draft(
    account_id text, owner_id text, version_id text, expected bigint
)
RETURNS TABLE(outcome text, published_revision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.drafts%ROWTYPE;
    team jsonb;
BEGIN
    SELECT t.payload INTO team FROM souqak.identities i
    JOIN pg_catalog.pg_roles r ON r.rolname = i.principal
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    JOIN appearance_private.publish_entitlements e USING (user_id, merchant_id)
    JOIN team_private.state t USING (merchant_id)
    WHERE i.principal = session_user AND i.user_id = account_id
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
      AND m.merchant_id = owner_id AND m.active AND s.active
      AND e.membership_version = version_id
    FOR SHARE OF i, m, s, e, t;
    IF NOT FOUND OR (
        SELECT count(*) = 1 AND bool_and((member->1->>'membershipVersion') = version_id)
        FROM jsonb_array_elements(team->'members') AS members(member)
        WHERE member->>0 = account_id
    ) IS NOT TRUE THEN
        RETURN QUERY SELECT 'denied'::text, NULL::text;
        RETURN;
    END IF;

    -- Serialize publishing with edits and keep the reviewed layout locked through commit.
    SELECT d.* INTO saved FROM appearance_private.drafts d
    WHERE d.merchant_id = owner_id FOR UPDATE;
    IF NOT FOUND OR saved.revision IS DISTINCT FROM expected THEN
        RETURN QUERY SELECT 'stale'::text, NULL::text;
        RETURN;
    END IF;

    PERFORM 1 FROM appearance_private.reviewed_drafts r
    WHERE r.merchant_id = owner_id AND r.revision = expected AND r.layout = saved.layout
    FOR SHARE;
    IF NOT FOUND THEN
        RETURN QUERY SELECT 'unreviewed'::text, NULL::text;
        RETURN;
    END IF;

    INSERT INTO appearance_private.published_versions (merchant_id, revision, layout)
    VALUES (owner_id, saved.revision, saved.layout)
    ON CONFLICT (merchant_id, revision) DO NOTHING;
    RETURN QUERY SELECT 'ok'::text, saved.revision::text;
END
$$;

REVOKE ALL ON FUNCTION appearance_private.publish_draft(text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION appearance_private.publish_draft(text,text,text,bigint) TO sq_member;

COMMIT;
