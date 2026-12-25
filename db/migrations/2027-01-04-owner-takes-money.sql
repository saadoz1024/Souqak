-- Only the owner of a store takes money out of it or changes the bank account it goes to. Apply after the rights of owners.
--
-- Decided by Souqak's Head until Souqak's owner says otherwise. To open it again, a later file only needs
--
--   CREATE OR REPLACE FUNCTION team_private.owner_only() RETURNS text[] LANGUAGE sql IMMUTABLE
--   SET search_path = pg_catalog, pg_temp AS $$ SELECT '{}'::text[] $$;
--
-- While the one owner of a store is not clear (team_private.store_owners), for example because its record names several,
-- nobody withdraws and nobody changes the account until somebody settles who it is. The answer and the wallet say why.
--
-- Nobody's rights are changed here: who holds one of these from before keeps it, without any use.
BEGIN;

-- Rights that the owner cannot give to anybody. Withdrawing, its preview and the bank account all ask for this one.
CREATE FUNCTION team_private.owner_only() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT '{supplier.money.withdraw,vendor.money.withdraw}'::text[]
$$;

-- Why this person may not withdraw from a store of a vendor or supplier or change its bank account: no_right,
-- owner_only, or the reason of team_private.store_owners. Null when they may.
CREATE FUNCTION money.withdraw_closed(store text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN souqak.allowed(store, o.kind || '.money.withdraw') IS NOT TRUE THEN 'no_right'
        WHEN o.kind || '.money.withdraw' <> ALL (team_private.owner_only()) THEN NULL
        WHEN o.reason IS NOT NULL THEN o.reason
        WHEN o.account_id IS DISTINCT FROM souqak.request_user() THEN 'owner_only' END
    FROM team_private.store_owners o WHERE o.merchant_id = store
$$;

-- As before, and withdrawing also asks who the owner is. Every function of the wallet starts here.
CREATE OR REPLACE FUNCTION money.acting_store(step text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    what text;
BEGIN
    SELECT s.kind INTO what FROM souqak.stores s WHERE s.id = store;
    IF what IN ('vendor', 'supplier') AND souqak.allowed(store, what || '.money.' || step)
        AND (step <> 'withdraw' OR money.withdraw_closed(store) IS NULL) THEN
        RETURN store;
    END IF;
    RETURN NULL;
END
$$;

-- The answer to somebody whom that gate turned away: denied, or why the one owner is not clear.
CREATE FUNCTION money.withdraw_refusal() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', CASE WHEN c.reason IN ('no_right', 'owner_only') THEN 'denied'
        ELSE coalesce(c.reason, 'denied') END)
    FROM (SELECT money.withdraw_closed(current_setting('souqak.merchant_id', true)) AS reason) c
$$;

DO $$
DECLARE
    refusal constant text := 'RETURN ''{"outcome": "denied"}'';';
    bank constant text := '''destination'', money.destination_view(store),';
    one record;
    before text;
BEGIN
    FOR one IN SELECT * FROM (VALUES
        ('souqak.money_destination(bigint,text,text,text)', refusal, 'RETURN money.withdraw_refusal();'),
        ('souqak.money_preview(bigint)', refusal, 'RETURN money.withdraw_refusal();'),
        ('souqak.money_withdraw(uuid,bigint)', refusal, 'RETURN money.withdraw_refusal();'),
        ('souqak.money_wallet()', bank, bank || ' ''withdrawClosed'', money.withdraw_closed(store),')
        ) AS f(name, was, becomes)
    LOOP
        before := pg_get_functiondef(one.name::regprocedure);
        IF (length(before) - length(replace(before, one.was, ''))) / length(one.was) <> 1 THEN
            RAISE EXCEPTION 'Unexpected text in %', one.name;
        END IF;
        EXECUTE replace(before, one.was, one.becomes);
    END LOOP;
END
$$;

-- The functions of the staff page. Taking such a right away, stopping and removing stay possible.
DO $$
DECLARE
    one record;
    before text;
BEGIN
    FOR one IN SELECT * FROM (VALUES
        ('service_private.add_person(text,uuid,text,text,text,text,text,text)',
            'IF EXISTS (SELECT FROM team_private.people p WHERE p.merchant_id = owner_id AND p.email_key = given_email_key) THEN',
            'IF rights && team_private.owner_only() THEN RETURN ''{"outcome":"invalid","fields":{"role":"owner_only"}}''; END IF;
    '),
        ('service_private.change_person(text,text,text,bigint,jsonb)', 'IF step = ''remove'' THEN',
            'IF (step IN (''rights'', ''start'', ''renew'') OR next_one.role <> saved.role) AND wanted && team_private.owner_only() THEN
        RETURN ''{"outcome":"invalid","fields":{"permissions":"owner_only"}}'';
    END IF;
    '),
        -- Somebody in the store has to change such an invitation and renew it.
        ('service_private.accept_invitation(text)', 'IF saved.expires_at <= clock_timestamp() OR NOT',
            'IF saved.permissions && team_private.owner_only() THEN RETURN ''{"outcome":"expired"}''; END IF;
    '),
        ('service_private.list_team(text,text,text,text,text,integer,integer)', '''may'', jsonb_build_object(''invite'',',
            '''ownerOnly'', to_jsonb(team_private.owner_only()),
        ')) AS f(name, place, added)
    LOOP
        before := pg_get_functiondef(one.name::regprocedure);
        IF (length(before) - length(replace(before, one.place, ''))) / length(one.place) <> 1 THEN
            RAISE EXCEPTION 'Unexpected text in %', one.name;
        END IF;
        EXECUTE replace(before, one.place, one.added || one.place);
    END LOOP;
END
$$;

-- The same for the team record itself, which lib/server/team.ts writes: no member and no invitation gets one.
CREATE FUNCTION team_private.keep_owner_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM jsonb_array_elements(NEW.payload->'members') AS n(member)
            WHERE n.member->1->'owner' IS DISTINCT FROM 'true' AND n.member#>'{1,permissions}' ?| team_private.owner_only()
                -- Who holds it from before does not stand in the way of other changes.
                AND NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.payload->'members') AS o(member)
                    WHERE o.member->>0 = n.member->>0 AND o.member#>'{1,permissions}' ?| team_private.owner_only()))
        OR EXISTS (SELECT FROM jsonb_array_elements(NEW.payload->'pending') AS n(item)
            WHERE n.item#>'{1,grant,owner}' IS DISTINCT FROM 'true'
                AND n.item#>'{1,grant,permissions}' ?| team_private.owner_only()
                AND NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.payload->'pending') AS o(item) WHERE o.item = n.item)) THEN
        RAISE EXCEPTION 'Only the owner of a store holds this right' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_owner_only BEFORE UPDATE OF payload ON team_private.state
    FOR EACH ROW WHEN (NEW.revision > OLD.revision) EXECUTE FUNCTION team_private.keep_owner_only();

REVOKE ALL ON FUNCTION team_private.owner_only(), money.withdraw_closed(text), money.withdraw_refusal(),
    team_private.keep_owner_only() FROM PUBLIC;
COMMIT;
