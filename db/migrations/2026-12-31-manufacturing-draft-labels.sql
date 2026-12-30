BEGIN;

-- The app measures label visibility in Unicode. Check its findings against the locked draft,
-- and pass the original payload to the writer so that old click keys can still be replayed.
CREATE OR REPLACE FUNCTION manufacturing.change_request(
    owner_id text, key_id uuid, target_id uuid, step text, expected bigint, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    labels jsonb := fields->'unreadableLabels';
    named text[] := '{}';
    saved manufacturing.requests%ROWTYPE;
    used manufacturing.keys%ROWTYPE;
    wrong jsonb;
BEGIN
    fields := fields - 'unreadableLabels';
    IF step IN ('create', 'edit') AND (labels IS NOT NULL
      OR jsonb_array_length(coalesce(nullif(fields->'factories', 'null'), '[]')) > 0) THEN
        IF NOT manufacturing.may_change(owner_id, 'supplier.manufacturing.write') THEN
            RETURN jsonb_build_object('outcome', 'denied');
        END IF;
        used := manufacturing.earlier(owner_id, key_id);
        IF used.key IS NULL THEN
            IF step = 'edit' THEN
                SELECT * INTO saved FROM manufacturing.requests r
                WHERE r.id = target_id AND r.merchant_id = owner_id FOR UPDATE;
                -- The writer still decides missing, stale and status for an edit that cannot go ahead.
                named := CASE WHEN saved.status = 'draft' AND saved.revision = expected THEN saved.factories END;
            END IF;
            IF named IS NOT NULL THEN
                IF EXISTS (SELECT FROM jsonb_array_elements_text(nullif(fields->'factories', 'null')) AS f(id)
                    WHERE NOT f.id = ANY(named)) THEN
                    IF NOT manufacturing.may_name_factories(owner_id) THEN
                        RETURN jsonb_build_object('outcome', 'denied');
                    END IF;
                END IF;
                SELECT jsonb_object_agg(label.name || '.' || language.code, 'required') INTO wrong
                FROM jsonb_each(labels) AS label(name, languages)
                CROSS JOIN LATERAL jsonb_array_elements_text(label.languages) AS language(code)
                WHERE (fields->label.name) IS DISTINCT FROM CASE label.name
                    WHEN 'category' THEN saved.category WHEN 'productType' THEN saved.product_type
                    WHEN 'color' THEN saved.color WHEN 'print' THEN saved.print WHEN 'fabric' THEN saved.fabric END;
                IF wrong IS NOT NULL THEN
                    RETURN jsonb_build_object('outcome', 'invalid', 'errors', wrong);
                END IF;
            END IF;
        END IF;
    END IF;
    RETURN manufacturing.change_request_without_directory(owner_id, key_id, target_id, step, expected, fields);
END
$$;

COMMIT;
