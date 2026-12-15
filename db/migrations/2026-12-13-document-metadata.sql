BEGIN;

-- Keep the legacy ID-only surface intact. No application ACLs in this rehearsal.
CREATE SCHEMA document_private;
REVOKE ALL ON SCHEMA document_private FROM PUBLIC;

CREATE TABLE document_private.metadata (
    document_id text PRIMARY KEY REFERENCES souqak.documents,
    merchant_id text NOT NULL,
    order_id text,
    request_id text,
    CHECK (num_nonnulls(order_id, request_id) = 1),
    media_type text NOT NULL CHECK (media_type IN ('application/pdf','image/jpeg','image/png')),
    bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 5242880),
    expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
    retain_until timestamptz NOT NULL CHECK (isfinite(retain_until) AND retain_until >= expires_at),
    scan text NOT NULL DEFAULT 'pending' CHECK (scan IN ('pending','failed','clean')),
    complete boolean NOT NULL DEFAULT false,
    revoked boolean NOT NULL DEFAULT false
);
ALTER TABLE document_private.metadata ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON document_private.metadata FROM PUBLIC, sq_guest, sq_member, sq_publish;

CREATE FUNCTION document_private.validate_metadata() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.expires_at <= statement_timestamp() OR NEW.scan <> 'pending' OR NEW.complete THEN
            RAISE EXCEPTION 'Invalid initial state' USING ERRCODE = '23514';
        END IF;
    ELSIF ROW(NEW.document_id, NEW.merchant_id, NEW.order_id, NEW.request_id,
              NEW.media_type, NEW.bytes, NEW.retain_until)
          IS DISTINCT FROM
          ROW(OLD.document_id, OLD.merchant_id, OLD.order_id, OLD.request_id,
              OLD.media_type, OLD.bytes, OLD.retain_until)
        OR NEW.expires_at > OLD.expires_at OR (OLD.revoked AND NOT NEW.revoked)
        OR ((NEW.scan, NEW.complete) IS DISTINCT FROM (OLD.scan, OLD.complete)
            AND (OLD.revoked OR OLD.scan = 'failed' OR OLD.complete
                 OR NEW.expires_at <= statement_timestamp()))
        OR (OLD.scan = 'clean' AND NEW.scan <> 'clean')
        OR (NEW.complete AND NEW.scan <> 'clean') THEN
        RAISE EXCEPTION 'Invalid transition' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
        SELECT FROM souqak.documents d WHERE d.id = NEW.document_id
          AND d.merchant_id = NEW.merchant_id
          AND d.order_id IS NOT DISTINCT FROM NEW.order_id
          AND d.request_id IS NOT DISTINCT FROM NEW.request_id
    ) THEN
        RAISE EXCEPTION 'Invalid document link' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION document_private.validate_metadata() FROM PUBLIC;
CREATE TRIGGER validate_metadata BEFORE INSERT OR UPDATE ON document_private.metadata
    FOR EACH ROW EXECUTE FUNCTION document_private.validate_metadata();

-- Only emit IDs whose original binding still matches. The policy separately
-- requires visibility under the caller's existing document and parent grants.
CREATE VIEW document_private.bound_ids WITH (security_barrier = true) AS
SELECT d.id FROM souqak.documents d JOIN document_private.metadata m
    ON d.id = m.document_id AND d.merchant_id = m.merchant_id
   AND d.order_id IS NOT DISTINCT FROM m.order_id
   AND d.request_id IS NOT DISTINCT FROM m.request_id
WHERE (d.order_id IS NOT NULL AND souqak.allowed(d.merchant_id, 'supplier.order.read')
                              AND souqak.allowed(d.merchant_id, 'supplier.document.read'))
   OR (d.request_id IS NOT NULL AND souqak.allowed(d.merchant_id, 'factory.request.read')
                                AND souqak.allowed(d.merchant_id, 'factory.attachment.read'));

CREATE POLICY ready_documents ON document_private.metadata FOR SELECT TO sq_member
    USING (complete AND scan = 'clean' AND NOT revoked
       AND statement_timestamp() < expires_at AND statement_timestamp() < retain_until
       AND document_id IN (SELECT id FROM souqak.documents)
       AND document_id IN (SELECT id FROM document_private.bound_ids));

COMMIT;
