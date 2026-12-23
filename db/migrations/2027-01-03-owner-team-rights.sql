-- Owners of stores from before the staff page may see and manage their own team. Apply after the people of a store.
--
-- An owner gets every right that exists on the day the store opens, so the owners of older stores hold neither
-- vendor.team.read nor vendor.team.manage, and the page refuses them. This adds these two names and nothing else, only
-- for the one owner that the store's team record names. Nobody is guessed: the other stores stay as they are and
-- are listed, each with its reason, by
--
--   SELECT merchant_id, kind, reason FROM team_private.store_owners WHERE reason IS NOT NULL ORDER BY 1;
--
-- A second run changes nothing.
BEGIN;

-- Every store of a vendor or a supplier once: its owner, or the reason why the owner is not clear.
CREATE OR REPLACE VIEW team_private.store_owners WITH (security_barrier = true) AS
SELECT s.id AS merchant_id, s.kind, CASE WHEN w.reason IS NULL THEN o.accounts[1] END AS account_id, w.reason
FROM souqak.stores s
LEFT JOIN team_private.state t ON t.merchant_id = s.id
CROSS JOIN LATERAL (SELECT array_agg(m.member->>0) AS accounts, count(*) AS number
    FROM jsonb_array_elements(t.payload->'members') AS m(member) WHERE m.member->1->'owner' = 'true') AS o
CROSS JOIN LATERAL (SELECT CASE
    WHEN t.merchant_id IS NULL THEN 'no_record'
    WHEN o.number = 0 THEN 'no_owner'
    WHEN o.number > 1 THEN 'several_owners'
    WHEN NOT EXISTS (SELECT FROM souqak.memberships m
        WHERE m.merchant_id = s.id AND m.user_id = o.accounts[1] AND m.active) THEN 'owner_not_active' END AS reason) AS w
WHERE s.kind IN ('vendor', 'supplier');
REVOKE ALL ON team_private.store_owners FROM PUBLIC;

-- The memberships first, as in team_private.lock_team.
LOCK TABLE souqak.memberships IN SHARE ROW EXCLUSIVE MODE;
-- The record, the membership and the person are written here one by one. The triggers would write the whole
-- membership again from the record, and tell the owner about a change that nobody made.
ALTER TABLE team_private.state DISABLE TRIGGER copy_team, DISABLE TRIGGER tell_team, DISABLE TRIGGER keep_people;

DO $$
DECLARE
    added constant text[] := '{vendor.team.manage,vendor.team.read}';
    one record;
    unclear text;
BEGIN
    FOR one IN SELECT o.merchant_id, o.account_id FROM team_private.store_owners o WHERE o.reason IS NULL
            AND o.kind = 'vendor' ORDER BY 1 LOOP
        UPDATE souqak.memberships m
        SET permissions = m.permissions || ARRAY(SELECT unnest(added) EXCEPT SELECT unnest(m.permissions) ORDER BY 1)
        WHERE m.merchant_id = one.merchant_id AND m.user_id = one.account_id AND NOT added <@ m.permissions;
        -- The revision counts the events of people, so it stays.
        UPDATE team_private.state t SET payload = jsonb_set(t.payload, '{members}', (
            SELECT jsonb_agg(CASE WHEN m.member->>0 = one.account_id THEN jsonb_set(m.member, '{1,permissions}',
                (m.member#>'{1,permissions}') || to_jsonb(ARRAY(SELECT unnest(added)
                    EXCEPT SELECT jsonb_array_elements_text(m.member#>'{1,permissions}') ORDER BY 1)))
                ELSE m.member END ORDER BY m.place)
            FROM jsonb_array_elements(t.payload->'members') WITH ORDINALITY AS m(member, place)))
        WHERE t.merchant_id = one.merchant_id AND EXISTS (SELECT FROM jsonb_array_elements(t.payload->'members') AS m(member)
            WHERE m.member->>0 = one.account_id AND NOT (m.member#>'{1,permissions}') ?& added);
        UPDATE team_private.people p SET permissions = team_private.sorted(p.permissions || added), revision = p.revision + 1
        WHERE p.merchant_id = one.merchant_id AND p.account_id = one.account_id AND NOT added <@ p.permissions;
    END LOOP;
    SELECT string_agg(o.merchant_id || ' (' || o.reason || ')', ', ' ORDER BY o.merchant_id) INTO unclear
    FROM team_private.store_owners o WHERE o.reason IS NOT NULL AND o.kind = 'vendor';
    IF unclear IS NOT NULL THEN
        RAISE WARNING 'Stores without a clear owner, left as they are: %', unclear;
    END IF;
END
$$;

ALTER TABLE team_private.state ENABLE TRIGGER copy_team, ENABLE TRIGGER tell_team, ENABLE TRIGGER keep_people;
COMMIT;
