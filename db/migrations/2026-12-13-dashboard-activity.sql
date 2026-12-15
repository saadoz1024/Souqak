-- Apply after merchant boundaries, under the same migration owner.
BEGIN;
CREATE SCHEMA dashboard;
REVOKE ALL ON SCHEMA dashboard FROM PUBLIC;

-- A home read and each list read are independent, unassigned capabilities.
CREATE TABLE dashboard.entitlements (
    user_id text NOT NULL,
    merchant_id text NOT NULL,
    area text NOT NULL CHECK (area IN ('vendor','supplier','investor','factory')),
    tab text NOT NULL CHECK (tab IN ('home','orders','products','notifications','quotes',
                                    'stores','opportunities','requests')),
    PRIMARY KEY (user_id, merchant_id, area, tab),
    FOREIGN KEY (user_id, merchant_id) REFERENCES souqak.memberships
);

CREATE TABLE dashboard.activity (
    merchant_id text REFERENCES souqak.stores,
    area text NOT NULL,
    tab text NOT NULL,
    id text CHECK (id COLLATE "C" ~ '^[a-z0-9][a-z0-9-]{0,127}$'),
    status text NOT NULL CHECK (status COLLATE "C" ~ '^[a-z][a-z0-9-]{0,39}$'),
    occurred date NOT NULL CHECK (occurred BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    title_ar text NOT NULL,
    title_en text NOT NULL,
    detail_ar text NOT NULL,
    detail_en text NOT NULL,
    quantity integer CHECK (quantity >= 0),
    amount_halalas bigint CHECK (amount_halalas BETWEEN 0 AND 9007199254740991),
    active boolean NOT NULL DEFAULT false,
    PRIMARY KEY (merchant_id, area, tab, id),
    CHECK (CASE area
        WHEN 'vendor' THEN tab IN ('orders','products','notifications')
        WHEN 'supplier' THEN tab IN ('quotes','orders','products','notifications')
        WHEN 'investor' THEN tab IN ('stores','opportunities','notifications')
        WHEN 'factory' THEN tab IN ('requests','quotes','products','notifications')
        ELSE false END),
    CHECK (title_ar ~ '[^[:space:]]' AND title_en ~ '[^[:space:]]'
       AND detail_ar ~ '[^[:space:]]' AND detail_en ~ '[^[:space:]]'
       AND greatest(length(title_ar),length(title_en)) <= 256
       AND greatest(length(detail_ar),length(detail_en)) <= 2000)
);
ALTER TABLE dashboard.entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE dashboard.activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE dashboard.activity FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA dashboard FROM PUBLIC;

-- Only the migration owner resolves protected membership and entitlement rows.
CREATE FUNCTION dashboard.reader(owner_id text, home_area text, list_tab text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.user_id FROM souqak.identities i
    JOIN souqak.memberships m USING (user_id)
    JOIN souqak.stores s ON s.id = m.merchant_id
    JOIN dashboard.entitlements h USING (user_id,merchant_id)
    JOIN dashboard.entitlements t USING (user_id,merchant_id,area)
    WHERE i.principal = session_user AND m.active AND s.active
      AND m.merchant_id = owner_id AND owner_id = current_setting('souqak.merchant_id',true)
      AND h.area = home_area AND h.tab = 'home' AND t.tab = list_tab
$$;
REVOKE ALL ON FUNCTION dashboard.reader(text,text,text) FROM PUBLIC;
CREATE POLICY scoped_activity ON dashboard.activity FOR SELECT
    USING (active AND dashboard.reader(merchant_id,area,tab) IS NOT NULL);
COMMIT;
