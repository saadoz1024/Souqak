BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('staff.dispute.escalate', 'staff');

CREATE FUNCTION service_private.looked_since_assignment(c service_private.cases, person text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT FROM service_private.history h
        WHERE h.about = 'case' AND h.about_id = c.id AND h.action = 'look' AND h.actor = person
          AND h.revision >= coalesce((
              SELECT max(a.revision) FROM service_private.history a
              WHERE a.about = 'case' AND a.about_id = c.id
                AND a.action IN ('take', 'assign', 'reopen', 'escalate')
          ), 0))
$$;

CREATE OR REPLACE FUNCTION souqak.case_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c service_private.cases%ROWTYPE;
    person text := souqak.request_user();
BEGIN
    IF store_id IS NOT NULL THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN step = 'add' AND souqak.shopper_allowed('shopper.file.own');
    END IF;
    SELECT * INTO c FROM service_private.cases x WHERE x.id = parent;
    IF NOT FOUND OR person IS NULL OR step <> 'read' THEN
        RETURN false;
    END IF;
    RETURN c.customer = person AND souqak.shopper_allowed('shopper.' || c.kind || '.own')
        OR souqak.allowed(c.store_id, 'business.' || c.kind || '.read')
        OR c.assignee = person AND souqak.staff_allowed(service_private.case_right(c.kind))
           AND NOT service_private.takes_part(c, person)
           AND service_private.looked_since_assignment(c, person);
END
$$;

CREATE OR REPLACE FUNCTION service_private.lines_of(record text, record_id text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('actor', h.actor, 'action', h.action,
        'revision', h.revision::text, 'at', service_private.utc(h.at))
        || CASE WHEN h.about = 'case' AND h.action = 'escalate' THEN h.note::jsonb
            ELSE jsonb_build_object('note', h.note) END ORDER BY h.id DESC), '[]')
    FROM (SELECT * FROM service_private.history x WHERE x.about = record AND x.about_id = record_id
              AND x.action NOT IN ('save', 'look')
          UNION ALL
          (SELECT * FROM service_private.history x WHERE x.about = record AND x.about_id = record_id
              AND x.action IN ('save', 'look') ORDER BY x.id DESC LIMIT 100)) h
$$;

CREATE FUNCTION service_private.escalate_return_dispute(target_id text, expected bigint,
    target_person text, entered text, evidence jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    saved service_private.cases%ROWTYPE;
    line text;
    found_files integer;
BEGIN
    IF NOT service_private.staff_may('staff.dispute.escalate') OR NOT souqak.staff_allowed('staff.dispute.decide') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF entered IS NULL OR entered !~ '[^[:space:]]' THEN
        RETURN '{"outcome":"invalid","fields":{"words":"required"}}';
    ELSIF length(entered) > 2000 THEN
        RETURN '{"outcome":"invalid","fields":{"words":"too_long"}}';
    END IF;
    IF jsonb_typeof(evidence) IS DISTINCT FROM 'array' THEN
        RETURN '{"outcome":"invalid","fields":{"files":"invalid"}}';
    ELSIF jsonb_array_length(evidence) NOT BETWEEN 1 AND 5 THEN
        RETURN '{"outcome":"invalid","fields":{"files":"invalid"}}';
    END IF;

    SELECT * INTO saved FROM service_private.cases c
    WHERE c.id = target_id AND c.kind = 'dispute' AND c.topic = 'returns' FOR UPDATE;
    IF NOT FOUND THEN
        RETURN '{"outcome":"missing"}';
    ELSIF service_private.takes_part(saved, person) THEN
        RETURN '{"outcome":"own"}';
    END IF;
    line := jsonb_build_object('note', entered, 'assignee', target_person, 'files', evidence)::text;
    -- A retry from the staff member who made this exact handoff can confirm it after losing access.
    IF (saved.revision = expected + 1 AND service_private.repeated('case', saved.id, 'escalate', expected, line)) IS NOT TRUE THEN
        IF saved.assignee IS DISTINCT FROM person OR NOT service_private.looked_since_assignment(saved, person) THEN
            RETURN '{"outcome":"denied"}';
        ELSIF saved.revision IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
        END IF;

        PERFORM 1 FROM souqak.staff s WHERE s.user_id = target_person AND s.active
            AND 'staff.dispute.decide' = ANY (s.permissions) FOR SHARE;
        IF NOT FOUND OR target_person = person OR service_private.takes_part(saved, target_person) THEN
            RETURN '{"outcome":"invalid","fields":{"personId":"invalid"}}';
        END IF;

        -- Existing, scanned attachments of this dispute only. Lock the rows through the handoff.
        SELECT count(*) INTO found_files FROM (
            SELECT f.id FROM souqak.files f
            WHERE f.purpose = 'case-attachment' AND f.parent_id = saved.id AND f.scan = 'clean'
              AND evidence ? f.id
            FOR SHARE
        ) attached;
        IF found_files <> jsonb_array_length(evidence) THEN
            RETURN '{"outcome":"invalid","fields":{"files":"invalid"}}';
        END IF;

        UPDATE service_private.cases c SET revision = c.revision + 1, assignee = target_person,
            outcome = NULL, waiting_since = coalesce(c.waiting_since, clock_timestamp())
        WHERE c.id = saved.id RETURNING * INTO saved;
        PERFORM service_private.add_line('case', saved.id, 'escalate', saved.revision, line);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'case', jsonb_build_object('id', saved.id,
        'revision', saved.revision::text, 'outcome', saved.outcome, 'assignee', saved.assignee));
END
$$;

REVOKE ALL ON FUNCTION service_private.looked_since_assignment(service_private.cases,text),
    service_private.escalate_return_dispute(text,bigint,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.escalate_return_dispute(text,bigint,text,text,jsonb) TO sq_app;

COMMIT;
