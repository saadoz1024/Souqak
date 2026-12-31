BEGIN;

CREATE FUNCTION manufacturing.read_offer_files(owner_id text, target_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    offer manufacturing.offers%ROWTYPE;
    request manufacturing.requests%ROWTYPE;
BEGIN
    IF NOT souqak.allowed(owner_id, 'factory.request.read') THEN
        RETURN NULL;
    END IF;
    SELECT * INTO offer FROM manufacturing.offers o WHERE o.id = target_id AND o.factory_id = owner_id;
    IF NOT FOUND THEN RETURN NULL; END IF;

    IF offer.status IN ('rejected', 'closed') OR NOT souqak.allowed(owner_id, 'factory.attachment.read') THEN
        RETURN NULL;
    END IF;
    SELECT * INTO request FROM manufacturing.requests r WHERE r.id = offer.request_id;
    IF NOT souqak.file_allowed(request.merchant_id, 'manufacturing-attachment', request.id::text, 'read') THEN
        RETURN NULL;
    END IF;

    RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'bytes', f.bytes)
        ORDER BY (f.id IS NOT DISTINCT FROM request.picture) DESC, f.position, f.id), '[]'::jsonb)
        FROM souqak.files_at(request.merchant_id, 'manufacturing-attachment', request.id::text) f);
END
$$;

REVOKE ALL ON FUNCTION manufacturing.read_offer_files(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION manufacturing.read_offer_files(text,uuid) TO sq_app;

COMMIT;
