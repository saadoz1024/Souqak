-- A staff member whom the team record names as an owner later kept the old role in team_private.people. The staff page
-- showed them as staff and did not count them as an owner, while the wallet already said "several_owners".
-- DRAFT: it gets its number when it is joined. It copies the one version there is, from 2027-01-02-team-people.sql.
BEGIN;

CREATE OR REPLACE FUNCTION team_private.follow_record(store text, payload jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    one record;
BEGIN
    FOR one IN
        SELECT m.member->>0 AS account, coalesce((m.member->1->>'owner')::boolean, false) AS owner,
            team_private.sorted(ARRAY(SELECT jsonb_array_elements_text(m.member->1->'permissions'))) AS rights
        FROM jsonb_array_elements(payload->'members') AS m(member)
    LOOP
        -- The owner wrote their name and phone in the application. Nothing else is known about older members.
        INSERT INTO team_private.people AS p (merchant_id, account_id, name, phone, role, permissions, state, works_since)
        SELECT store, one.account, coalesce(left(a.person->>'fullName', 100), ''), left(a.person->>'phone', 20),
            CASE WHEN one.owner THEN 'owner' ELSE 'assistant' END, one.rights, 'active', clock_timestamp()
        FROM (SELECT 1) AS always LEFT JOIN LATERAL (
            SELECT x.steps->'person' AS person FROM service_private.applications x
            WHERE x.link = store AND x.person = one.account ORDER BY x.sent_at DESC NULLS LAST LIMIT 1) AS a ON true
        -- Who becomes an owner, or is none any more, gets that role too. Every other role stays as the store chose it.
        ON CONFLICT (merchant_id, account_id) DO UPDATE SET permissions = excluded.permissions, state = 'active',
            role = CASE WHEN one.owner THEN 'owner' WHEN p.role = 'owner' THEN 'assistant' ELSE p.role END,
            works_since = CASE WHEN p.state = 'active' THEN p.works_since ELSE excluded.works_since END, stopped_at = NULL,
            revision = p.revision + 1
        WHERE p.state <> 'active' OR p.permissions <> excluded.permissions OR (p.role = 'owner') <> one.owner;
    END LOOP;
    -- A person who was stopped keeps the place. One who is gone from the record without that is gone here too.
    DELETE FROM team_private.people p WHERE p.merchant_id = store AND p.state = 'active'
        AND NOT EXISTS (SELECT FROM jsonb_array_elements(payload->'members') AS m(member) WHERE m.member->>0 = p.account_id);
END
$$;
REVOKE ALL ON FUNCTION team_private.follow_record(text, jsonb) FROM PUBLIC;

-- The roles that are wrong today.
SELECT count(team_private.follow_record(t.merchant_id, t.payload)::text) FROM team_private.state t;

COMMIT;
