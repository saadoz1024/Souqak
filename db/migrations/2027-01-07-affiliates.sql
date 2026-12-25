-- The commission that a vendor offers to marketers. Apply after the services, under the same migration owner.
--
-- Only the percentage is kept. Who is a marketer, which order counts as theirs, who pays the commission and when are
-- open questions of Souqak's owner, so nothing here counts an order, owes money or pays it. The server keeps all of it
-- closed too (SOUQAK_AFFILIATES).
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.affiliate.read', 'business'), ('vendor.affiliate.write', 'business');

-- No row: the vendor has not chosen a percentage yet.
CREATE TABLE souqak.affiliate_rates (
    merchant_id text PRIMARY KEY REFERENCES souqak.stores,
    rate integer NOT NULL CHECK (rate BETWEEN 5 AND 30),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0)
);
ALTER TABLE souqak.affiliate_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON souqak.affiliate_rates FROM PUBLIC;

-- `code` is the link under which shoppers find the store now, or null before the store has published its page.
CREATE FUNCTION souqak.affiliate_view(owner_id text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('rate', r.rate, 'revision', coalesce(r.revision, 0)::text,
        'code', (SELECT v.handle FROM appearance_private.live_versions v WHERE v.merchant_id = owner_id))
    FROM (SELECT) one LEFT JOIN souqak.affiliate_rates r ON r.merchant_id = owner_id
$$;

CREATE FUNCTION service_private.read_affiliates(owner_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.affiliate.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'program', souqak.affiliate_view(owner_id));
END
$$;

-- `expected` is 0 for the first percentage.
CREATE FUNCTION service_private.save_affiliate_rate(owner_id text, wanted integer, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved souqak.affiliate_rates%ROWTYPE;
    seen bigint;
BEGIN
    -- This also locks the settings of the store, so two people save one after the other.
    IF NOT souqak.may_change_store(owner_id, 'vendor.affiliate.write') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    SELECT * INTO saved FROM souqak.affiliate_rates r WHERE r.merchant_id = owner_id;
    seen := coalesce(saved.revision, 0);
    -- A second click finds its own percentage and changes nothing.
    IF saved.rate IS DISTINCT FROM wanted THEN
        IF seen IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', seen::text);
        END IF;
        INSERT INTO souqak.affiliate_rates AS r (merchant_id, rate) VALUES (owner_id, wanted)
        ON CONFLICT (merchant_id) DO UPDATE SET rate = excluded.rate, revision = r.revision + 1;
        PERFORM souqak.add_setting_line(owner_id, 'affiliates', owner_id, 'rate', seen + 1,
            jsonb_build_object('from', saved.rate, 'to', wanted));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'program', souqak.affiliate_view(owner_id));
END
$$;

REVOKE ALL ON FUNCTION souqak.affiliate_view(text), service_private.read_affiliates(text),
    service_private.save_affiliate_rate(text, integer, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.read_affiliates(text),
    service_private.save_affiliate_rate(text, integer, bigint) TO sq_app;

COMMIT;
