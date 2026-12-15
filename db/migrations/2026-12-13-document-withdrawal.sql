BEGIN;

CREATE OR REPLACE FUNCTION document_private.validate_metadata() RETURNS trigger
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
    -- The immutable columns were checked above. Only a pure withdrawal
    -- may proceed without a current link, even if that link later returns.
    ELSIF NOT OLD.revoked AND NEW.revoked
        AND (NEW.expires_at, NEW.scan, NEW.complete)
            IS NOT DISTINCT FROM (OLD.expires_at, OLD.scan, OLD.complete) THEN
        RETURN NEW;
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

COMMIT;
