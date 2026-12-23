-- An application cannot be sent, and cannot be approved, while a document that Souqak asks for is missing
-- (Saad, 23 December 2026: Souqak approves the documents first). Apply after the stock of products, under the
-- same migration owner.
--
-- Which documents these are is not decided. Two settings hold the answer:
--   service_private.document_rules   how many documents each kind of business sends at least
--   service_private.document_types   the documents by name. Empty until Saad gives the list. A document can then
--                                    carry the code of its type, and each required type must be there
-- Applications that were approved before stay as they are. One that waits without a document can no longer be
-- approved: staff ask for it.
BEGIN;

CREATE TABLE service_private.document_rules (
    store_kind text PRIMARY KEY CHECK (store_kind IN ('vendor', 'supplier', 'factory', 'investor')),
    at_least smallint NOT NULL CHECK (at_least BETWEEN 0 AND 100)
);
INSERT INTO service_private.document_rules VALUES ('vendor', 1), ('supplier', 1), ('factory', 1), ('investor', 1);

CREATE TABLE service_private.document_types (
    store_kind text NOT NULL REFERENCES service_private.document_rules,
    code text NOT NULL CHECK (code COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(code) <= 80),
    position integer NOT NULL,
    name_ar text NOT NULL CHECK (btrim(name_ar) <> ''),
    name_en text NOT NULL CHECK (btrim(name_en) <> ''),
    required boolean NOT NULL,
    PRIMARY KEY (store_kind, code)
);

-- What is still missing, by field. An empty object: nothing.
CREATE FUNCTION service_private.missing_documents(wanted text, steps jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_object_agg(m.field, 'required'), '{}') FROM (
        SELECT 'documents' AS field FROM service_private.document_rules r
        WHERE r.store_kind = wanted AND coalesce(jsonb_array_length(steps->'documents'), 0) < r.at_least
        UNION ALL
        SELECT 'documents.' || t.code FROM service_private.document_types t
        WHERE t.store_kind = wanted AND t.required AND NOT EXISTS (
            SELECT FROM jsonb_array_elements(steps->'documents') d WHERE d->>'type' = t.code)) m
$$;

-- What the page shows before anything is uploaded.
CREATE FUNCTION service_private.documents_asked(wanted text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('atLeast', r.at_least, 'types', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('code', t.code, 'nameAr', t.name_ar, 'nameEn', t.name_en,
            'required', t.required) ORDER BY t.position, t.code), '[]')
        FROM service_private.document_types t WHERE t.store_kind = wanted))
    FROM service_private.document_rules r WHERE r.store_kind = wanted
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
    '''steps'', a.steps, ''documentsAsked'', service_private.documents_asked(a.kind),');

SELECT service_private.teach('service_private.send_application(text,bigint)',
    'FROM unnest(ARRAY[''person'', ''activities'', ''store'', ''address'']) AS s WHERE NOT saved.steps ? s;',
    'FROM unnest(ARRAY[''person'', ''activities'', ''store'', ''address'']) AS s WHERE NOT saved.steps ? s;
    absent := nullif(coalesce(absent, ''{}'') || service_private.missing_documents(saved.kind, saved.steps), ''{}'');');
SELECT service_private.teach('service_private.send_application(text,bigint)',
    '-- Documents may follow later: staff can ask for them, and the setup list shows them.',
    '-- The documents that Souqak asks for are among them.');

SELECT service_private.teach('service_private.decide_application(text,bigint,text,text)',
    'PERFORM service_private.create_business(saved);',
    'IF service_private.missing_documents(saved.kind, saved.steps) <> ''{}'' THEN
                RETURN jsonb_build_object(''outcome'', ''invalid'',
                    ''fields'', service_private.missing_documents(saved.kind, saved.steps));
            END IF;
            PERFORM service_private.create_business(saved);');

-- A document is its id, or {id, type} once there are types.
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)', 'jsonb_agg(d->''id'' ORDER BY n)',
    'jsonb_agg(CASE WHEN d ? ''type'' THEN jsonb_build_object(''id'', d->''id'', ''type'', d->''type'') ELSE d->''id'' END ORDER BY n)');
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    'ids := ARRAY(SELECT jsonb_array_elements_text(entered));',
    'ids := ARRAY(SELECT coalesce(e->>''id'', e #>> ''{}'') FROM jsonb_array_elements(entered) WITH ORDINALITY AS g(e, i) ORDER BY i);');
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    'refusal := service_private.keep_files(saved.id, ''application-document'', ids);',
    'refusal := CASE WHEN EXISTS (SELECT FROM jsonb_array_elements(entered) e WHERE e->>''type'' IS NOT NULL
                    AND NOT EXISTS (SELECT FROM service_private.document_types t
                        WHERE t.store_kind = saved.kind AND t.code = e->>''type'')) THEN ''invalid''
                ELSE service_private.keep_files(saved.id, ''application-document'', ids) END;');
SELECT service_private.teach('service_private.save_application(text,bigint,text,jsonb)',
    'jsonb_build_object(''id'', f.id, ''name'', f.name, ''bytes'', f.bytes) ORDER BY t.n), ''[]'')',
    'jsonb_build_object(''id'', f.id, ''name'', f.name, ''bytes'', f.bytes)
                        || coalesce((SELECT jsonb_build_object(''type'', e->''type'') FROM jsonb_array_elements(entered) e
                                     WHERE e->>''id'' = f.id AND e->>''type'' IS NOT NULL), ''{}'') ORDER BY t.n), ''[]'')');

DROP FUNCTION service_private.teach(regprocedure, text, text);

ALTER TABLE service_private.document_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_private.document_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON service_private.document_rules, service_private.document_types FROM PUBLIC;
REVOKE ALL ON FUNCTION service_private.missing_documents(text,jsonb), service_private.documents_asked(text) FROM PUBLIC;

COMMIT;
