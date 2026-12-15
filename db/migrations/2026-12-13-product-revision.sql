BEGIN;

ALTER TABLE souqak.products
    ADD COLUMN revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0);

CREATE FUNCTION souqak.maintain_product_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.revision := 1;
    ELSE
        -- Ignore supplied counters before comparing the complete product.
        NEW.revision := OLD.revision;
        IF NEW IS DISTINCT FROM OLD THEN
            NEW.revision := OLD.revision + 1;
        END IF;
    END IF;
    RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION souqak.maintain_product_revision() FROM PUBLIC;

CREATE TRIGGER maintain_product_revision
    BEFORE INSERT OR UPDATE ON souqak.products
    FOR EACH ROW EXECUTE FUNCTION souqak.maintain_product_revision();

COMMIT;
