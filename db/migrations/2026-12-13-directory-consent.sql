-- Apply after dashboard activity as the same migration owner. Fictional data only.
BEGIN;
CREATE SCHEMA directory;
REVOKE ALL ON SCHEMA directory FROM PUBLIC;

CREATE TABLE directory.entitlements (
    user_id text NOT NULL,
    merchant_id text NOT NULL,
    action text CHECK (action IN ('vendor.suppliers.read','supplier.factories.read')),
    PRIMARY KEY (user_id,merchant_id,action),
    FOREIGN KEY (user_id,merchant_id) REFERENCES souqak.memberships
);

-- Freeze the public projection independently of any private store information.
CREATE FUNCTION directory.label(v jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF (jsonb_typeof(v->'ar') = 'string' AND jsonb_typeof(v->'en') = 'string'
        AND v->>'ar' ~ '[^[:space:]]' AND v->>'en' ~ '[^[:space:]]') IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid directory label';
    END IF;
    RETURN jsonb_build_object('ar',v->'ar','en',v->'en');
END
$$;

CREATE FUNCTION directory.labels(v jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(directory.label(value) ORDER BY n),'[]'::jsonb)
    FROM jsonb_array_elements(v) WITH ORDINALITY AS entries(value,n)
$$;

CREATE FUNCTION directory.project(kind text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    result jsonb;
    field text;
BEGIN
    IF (jsonb_typeof(p->'id') = 'string' AND p->>'id' COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
        AND jsonb_typeof(p->'products') = 'array') IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid directory profile';
    END IF;
    result := jsonb_build_object('id',p->'id','name',directory.label(p->'name'),
        'city',directory.label(p->'city'),'products',directory.labels(p->'products'));
    IF kind = 'supplier' THEN
        IF (jsonb_typeof(p->'rating') = 'number' AND (p->>'rating')::numeric BETWEEN 0 AND 5)
            IS NOT TRUE THEN RAISE EXCEPTION 'Invalid rating'; END IF;
        result := result || jsonb_build_object('category',directory.label(p->'category'),'rating',p->'rating');
    ELSE
        IF jsonb_typeof(p->'capabilities') IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Invalid capabilities';
        END IF;
        result := result || jsonb_build_object('capabilities',directory.labels(p->'capabilities'));
    END IF;
    FOREACH field IN ARRAY (CASE WHEN kind='supplier' THEN ARRAY['minimumHalalas']
        ELSE ARRAY['leadDays','minimumUnits'] END) LOOP
        IF (jsonb_typeof(p->field) = 'number' AND (p->>field)::numeric BETWEEN 0 AND 9007199254740991
            AND trunc((p->>field)::numeric) = (p->>field)::numeric) IS NOT TRUE THEN
            RAISE EXCEPTION 'Invalid directory quantity';
        END IF;
        result := result || jsonb_build_object(field,p->field);
    END LOOP;
    RETURN result;
END
$$;

CREATE TABLE directory.profiles (
    merchant_id text REFERENCES souqak.stores,
    kind text CHECK (kind IN ('supplier','factory')),
    profile jsonb NOT NULL,
    active boolean NOT NULL DEFAULT false,
    listed boolean NOT NULL DEFAULT false,
    item jsonb GENERATED ALWAYS AS (directory.project(kind,profile)) STORED,
    PRIMARY KEY (merchant_id,kind)
);
CREATE UNIQUE INDEX public_profile_id ON directory.profiles(kind,(item->>'id'));
ALTER TABLE directory.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE directory.entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA directory FROM PUBLIC;

-- Only this owner function reads the protected rows. An allowed empty list
-- differs from denial (NULL). Include row versions for the server's recheck.
CREATE FUNCTION directory.snapshot(account text, business text, requested text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'authority',jsonb_build_array(e.xmin,h.xmin,i.xmin,m.xmin,s.xmin),
        'entries',coalesce((
            SELECT jsonb_agg(jsonb_build_object('item',p.item,'version',p.xmin,'store',target.xmin)
                             ORDER BY (p.item->>'id') COLLATE "C")
            FROM directory.profiles p JOIN souqak.stores target ON target.id=p.merchant_id
            WHERE p.active AND p.listed AND target.active
              AND p.kind=CASE requested WHEN 'vendor.suppliers.read' THEN 'supplier'
                                        WHEN 'supplier.factories.read' THEN 'factory' END
        ),'[]'::jsonb))
    FROM directory.entitlements e
    JOIN dashboard.entitlements h USING (user_id,merchant_id)
    JOIN souqak.memberships m USING (user_id,merchant_id)
    JOIN souqak.identities i USING (user_id)
    JOIN souqak.stores s ON s.id=e.merchant_id
    WHERE e.user_id=account AND e.merchant_id=business AND e.action=requested
      AND h.tab='home' AND h.area=CASE requested WHEN 'vendor.suppliers.read' THEN 'vendor'
                                                WHEN 'supplier.factories.read' THEN 'supplier' END
      AND dashboard.reader(business,h.area,'home')=account
      AND current_setting('transaction_read_only')='on'
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA directory FROM PUBLIC;
COMMIT;
