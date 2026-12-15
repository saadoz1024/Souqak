BEGIN;
-- Retain only the ID after pruning. Serialize the backfill with registrations.
LOCK TABLE document_private.metadata IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE document_private.spent (document_id text PRIMARY KEY);
REVOKE ALL ON document_private.spent FROM PUBLIC, sq_guest, sq_member, sq_publish;
INSERT INTO document_private.spent SELECT document_id FROM document_private.metadata;
ALTER TABLE document_private.spent ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION document_private.claim_id() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO document_private.spent VALUES (NEW.document_id);
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION document_private.claim_id() FROM PUBLIC;
CREATE TRIGGER claim_id AFTER INSERT ON document_private.metadata
    FOR EACH ROW EXECUTE FUNCTION document_private.claim_id();
COMMIT;
