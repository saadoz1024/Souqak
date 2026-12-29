BEGIN;

-- Head decided on 29 December 2026: who names a factory in a manufacturing draft needs the right to see the factories at that
-- very moment. It counts for a new draft with factories, and for an edit that adds one which the draft did not name before.
-- No right is new and nobody gets or loses one. Everything else of a draft stays under the rights it had.

-- Whether the person of this transaction may see the factories of the directory for this store. The same conditions as
-- directory.snapshot. Both rows stay locked until the end of the transaction, so a withdrawal and the write have a definite
-- order: a withdrawal that is ahead is waited for and counts, and one that comes later waits for the write.
-- The membership and the store are locked before this, by manufacturing.may_change. Who withdraws more than one of them in a
-- transaction takes the same order: the membership, then directory.entitlements, then dashboard.entitlements. Another order
-- is safe as well, but one of the two can be stopped as a deadlock and has to be repeated.
CREATE FUNCTION manufacturing.may_name_factories(owner_id text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM directory.entitlements e
    WHERE e.user_id = souqak.request_user() AND e.merchant_id = owner_id AND e.action = 'supplier.factories.read'
    FOR SHARE;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    PERFORM 1 FROM dashboard.entitlements h
    WHERE h.user_id = souqak.request_user() AND h.merchant_id = owner_id AND h.area = 'supplier' AND h.tab = 'home'
    FOR SHARE;
    RETURN FOUND AND coalesce(dashboard.reader(owner_id, 'supplier', 'home') = souqak.request_user(), false);
END
$$;

-- The function as it was reviewed does the work. The one around it only refuses before.
ALTER FUNCTION manufacturing.change_request(text,uuid,uuid,text,bigint,jsonb) RENAME TO change_request_without_directory;

CREATE FUNCTION manufacturing.change_request(
    owner_id text, key_id uuid, target_id uuid, step text, expected bigint, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    named text[] := '{}';
    saved manufacturing.requests%ROWTYPE;
    used manufacturing.keys%ROWTYPE;
BEGIN
    IF step IN ('create', 'edit') AND jsonb_array_length(coalesce(nullif(fields->'factories', 'null'), '[]')) > 0 THEN
        IF NOT manufacturing.may_change(owner_id, 'supplier.manufacturing.write') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        -- A click that was already done binds nothing new: it gets its answer again.
        used := manufacturing.earlier(owner_id, key_id);
        IF used.key IS NULL THEN
            IF step = 'edit' THEN
                -- Locked first and looked at afterwards, so that nothing changes before the function below looks at it.
                SELECT * INTO saved FROM manufacturing.requests r
                WHERE r.id = target_id AND r.merchant_id = owner_id FOR UPDATE;
                -- Null when this edit cannot be written anyway: the function below says missing, stale or status, as before.
                named := CASE WHEN saved.status = 'draft' AND saved.revision = expected THEN saved.factories END;
            END IF;
            IF named IS NOT NULL
              AND EXISTS (SELECT FROM jsonb_array_elements_text(fields->'factories') AS f(id) WHERE NOT f.id = ANY(named)) THEN
                IF NOT manufacturing.may_name_factories(owner_id) THEN
                    RETURN jsonb_build_object('outcome', 'denied');
                END IF;
            END IF;
        END IF;
    END IF;
    RETURN manufacturing.change_request_without_directory(owner_id, key_id, target_id, step, expected, fields);
END
$$;

REVOKE ALL ON FUNCTION manufacturing.may_name_factories(text), manufacturing.change_request(text,uuid,uuid,text,bigint,jsonb),
    manufacturing.change_request_without_directory(text,uuid,uuid,text,bigint,jsonb) FROM PUBLIC, sq_app;
GRANT EXECUTE ON FUNCTION manufacturing.change_request(text,uuid,uuid,text,bigint,jsonb) TO sq_app;

COMMIT;
