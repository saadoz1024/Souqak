-- A person can choose a plan before Souqak approves them: one more step of the application, "plan", with no
-- payment (Saad's picture, 23 December 2026: "at any time"). It is optional, can still change while the application
-- waits, and starts on the day of the approval. Apply after the opening of a store, under the same migration owner.
BEGIN;

ALTER TABLE service_private.applications DROP CONSTRAINT applications_steps_check;
ALTER TABLE service_private.applications ADD CONSTRAINT applications_steps_check
    CHECK (steps - ARRAY['person', 'activities', 'store', 'address', 'documents', 'plan'] = '{}');

-- The same shape as the plans on the plan page of a store.
CREATE FUNCTION money.plans_offered(wanted text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nameAr', p.name_ar, 'nameEn', p.name_en,
        'featuresAr', p.features_ar, 'featuresEn', p.features_en, 'monthlyMinor', p.monthly_minor,
        'yearlyMinor', p.yearly_minor, 'recommended', p.recommended) ORDER BY p.position, p.id), '[]')
    FROM money.plans p WHERE p.store_kind = wanted AND p.offered
$$;

-- The first plan of a new store, chosen by its owner before. SIMULATED like every plan: nothing is charged.
-- A plan that is no longer offered does not start: the owner chooses again, and the opening list says so.
CREATE FUNCTION money.start_plan(store text, wanted jsonb, person text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    today date := (now() AT TIME ZONE 'Asia/Riyadh')::date;
    s money.subscriptions%ROWTYPE;
BEGIN
    INSERT INTO money.subscriptions (merchant_id, plan_id, period, anchor, period_start, period_end)
    SELECT st.id, p.id, wanted->>'period', today, today,
        (today + CASE wanted->>'period' WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END)::date
    FROM souqak.stores st JOIN money.plans p ON p.store_kind = st.kind
    WHERE st.id = store AND p.id = wanted->>'planId' AND p.offered
    RETURNING * INTO s;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    PERFORM money.issue_invoice(s);
    INSERT INTO money.subscription_history (merchant_id, actor, action, plan_id, period)
    VALUES (store, person, 'choose', s.plan_id, s.period);
END
$$;

-- The version staff looked at, moved past the versions in which the person changed only the plan. Any other change
-- after it leaves the number as it is, and the decision is refused as before.
CREATE FUNCTION service_private.past_plan(application text, seen bigint) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(max(h.revision), seen) FROM service_private.history h
    WHERE h.about = 'application' AND h.about_id = application AND h.revision > seen
      AND h.action = 'save' AND h.note = 'plan'
      AND NOT EXISTS (SELECT FROM service_private.history x
          WHERE x.about = 'application' AND x.about_id = application AND x.revision > seen AND x.revision <= h.revision
            AND x.action <> 'look' AND NOT (x.action = 'save' AND x.note = 'plan'))
$$;

-- Four functions learn it. The rest of each stays exactly as it was reviewed.
-- Only for this file, and gone at its end. The migration owner may not make temporary functions.
CREATE FUNCTION service_private.teach(target regprocedure, place text, new_text text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    before text := pg_get_functiondef(target);
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in %', target;
    END IF;
    EXECUTE replace(before, place, new_text);
END
$$;

SELECT service_private.teach('service_private.application_view(service_private.applications)', '''steps'', a.steps,',
    '''steps'', a.steps, ''plansOffered'', money.plans_offered(a.kind),');

-- Staff do not judge the plan, so it may change while they decide, and their decision stays valid.
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    '(saved.status <> ''more'' OR step = ''kind'') THEN',
    '(saved.status <> ''more'' OR step = ''kind'')
        AND (saved.status <> ''submitted'' OR step <> ''plan'') THEN');
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    '-- Saving what is already there changes nothing and leaves no line.',
    'IF step = ''plan'' AND NOT EXISTS (SELECT FROM money.plans p
        WHERE p.id = entered->>''planId'' AND p.store_kind = saved.kind AND p.offered) THEN
        RETURN ''{"outcome":"invalid","fields":{"planId":"invalid"}}'';
    END IF;
    -- Saving what is already there changes nothing and leaves no line.');
SELECT service_private.teach('service_private.decide_application(text,bigint,text,text)',
    'IF saved.revision IS DISTINCT FROM expected THEN',
    'expected := service_private.past_plan(saved.id, expected);
    IF saved.revision IS DISTINCT FROM expected THEN');
-- Each kind of business has its own plans, so another kind takes the chosen one away.
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    'WHEN ''kind'' THEN a.steps ELSE a.steps || jsonb_build_object(step, entered) END',
    'WHEN ''kind'' THEN a.steps - ''plan'' ELSE a.steps || jsonb_build_object(step, entered) END,
            sent_steps = CASE WHEN a.status = ''submitted'' THEN a.sent_steps || jsonb_build_object(step, entered)
                ELSE a.sent_steps END');

SELECT service_private.teach('service_private.create_business(service_private.applications)',
    '-- The files become the store''s, after the membership: only a member''s files can move.',
    'IF a.steps ? ''plan'' THEN
        PERFORM money.start_plan(a.link, a.steps->''plan'', a.person);
    END IF;
    -- The files become the store''s, after the membership: only a member''s files can move.');

DROP FUNCTION service_private.teach(regprocedure, text, text);

REVOKE ALL ON FUNCTION money.plans_offered(text), money.start_plan(text,jsonb,text),
    service_private.past_plan(text,bigint) FROM PUBLIC;

COMMIT;
