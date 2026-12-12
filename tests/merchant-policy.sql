-- E5/A3 local query reference. Requires the running Souqak PostgreSQL 17 container
-- and local socket access. From the repository root in PowerShell:
-- $ErrorActionPreference = 'Stop'
-- $docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
-- Get-Content -Raw -LiteralPath .\tests\merchant-policy.sql |
--     & $docker --context desktop-linux exec -i souqak-local-database-1 psql -X -w -h /var/run/postgresql -U souqak_local -d souqak_dev -v ON_ERROR_STOP=1 -f -
-- if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
BEGIN;

CREATE TEMP TABLE stores (id text PRIMARY KEY, active boolean NOT NULL);
CREATE TEMP TABLE products (
    id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES pg_temp.stores,
    title text NOT NULL,
    published boolean NOT NULL
);

INSERT INTO pg_temp.stores VALUES
    ('merchant-a', true), ('merchant-b', true), ('merchant-c', false);
INSERT INTO pg_temp.products VALUES
    ('p1', 'merchant-a', 'Blue cup', true),
    ('p2', 'merchant-a', 'Blue bowl', false),
    ('p3', 'merchant-b', 'Red cup', true),
    ('p4', 'merchant-b', 'Blue lamp', false),
    ('p5', 'merchant-c', 'Blue chair', true),
    ('p6', 'merchant-c', 'Blue rug', false);

CREATE TEMP VIEW storefront AS
SELECT p.id, p.title
FROM pg_temp.products p
JOIN pg_temp.stores s ON s.id = p.merchant_id
WHERE p.published AND s.active;

DO $browse$
BEGIN
    IF (SELECT count(*) FROM pg_temp.storefront) <> 2
       OR ARRAY(SELECT id FROM pg_temp.storefront ORDER BY id) <> ARRAY['p1', 'p3'] THEN
        RAISE EXCEPTION 'Guest browse must return only p1 and p3';
    END IF;
    IF ARRAY(SELECT id FROM pg_temp.storefront WHERE title ILIKE '%blue%') <> ARRAY['p1'] THEN
        RAISE EXCEPTION 'Guest search exposed a draft or inactive store';
    END IF;
END
$browse$;

CREATE TEMP TABLE memberships (
    user_id text,
    merchant_id text REFERENCES pg_temp.stores,
    active boolean NOT NULL,
    permissions text[] NOT NULL,
    PRIMARY KEY (user_id, merchant_id)
);
INSERT INTO pg_temp.memberships VALUES
    ('user-a', 'merchant-a', true, ARRAY['vendor.catalog.read', 'vendor.catalog.publish']),
    ('user-b', 'merchant-b', true, ARRAY['vendor.catalog.read', 'vendor.catalog.publish']),
    ('reader', 'merchant-a', true, ARRAY['vendor.catalog.read']),
    ('inactive', 'merchant-a', false, ARRAY['vendor.catalog.read', 'vendor.catalog.publish']),
    ('Bad ID', 'merchant-a', true, ARRAY['vendor.catalog.read', 'vendor.catalog.publish']),
    ('near-match', 'merchant-a', true, ARRAY['vendor.catalog.read.extra', 'vendor.catalog.publish ']),
    ('supplier', 'merchant-a', true, ARRAY['supplier.order.read', 'supplier.document.read']),
    ('factory', 'merchant-a', true, ARRAY['factory.request.read', 'factory.attachment.read']),
    ('parent-reader', 'merchant-a', true, ARRAY['supplier.order.read', 'factory.request.read']),
    ('file-only', 'merchant-a', true, ARRAY['supplier.document.read', 'factory.attachment.read']),
    ('mixed', 'merchant-a', true, ARRAY['vendor.catalog.read', 'vendor.catalog.*']),
    ('publisher', 'merchant-c', true, ARRAY['vendor.catalog.publish']),
    ('reader', 'merchant-b', true, ARRAY['vendor.catalog.publish']),
    ('investor', 'merchant-a', true, ARRAY['investor.metrics.read']),
    ('unknown', 'merchant-a', true, ARRAY['investor.metrics.write', 'vendor.catalog.*']);

-- A file has no independent owner. Its parent supplies both merchant and file type.
CREATE TEMP TABLE records (
    id text PRIMARY KEY,
    merchant_id text NOT NULL REFERENCES pg_temp.stores,
    kind text NOT NULL
);
CREATE TEMP TABLE files (id text PRIMARY KEY, parent_id text NOT NULL REFERENCES pg_temp.records);
INSERT INTO pg_temp.records VALUES
    ('o1', 'merchant-a', 'order'), ('o2', 'merchant-b', 'order'), ('o3', 'merchant-a', 'order'),
    ('r1', 'merchant-a', 'request'), ('r2', 'merchant-b', 'request'), ('r3', 'merchant-a', 'request'),
    ('m1', 'merchant-a', 'metrics'), ('m2', 'merchant-b', 'metrics');
INSERT INTO pg_temp.files VALUES ('d1', 'o1'), ('d2', 'o2'), ('a1', 'r1'), ('a2', 'r2');

CREATE TEMP VIEW private_targets (id, merchant_id, action, parent_id) AS
SELECT id, merchant_id, 'vendor.catalog.read', NULL::text FROM pg_temp.products
UNION ALL
SELECT id, merchant_id, CASE kind
    WHEN 'order' THEN 'supplier.order.read'
    WHEN 'request' THEN 'factory.request.read'
    WHEN 'metrics' THEN 'investor.metrics.read'
END, NULL FROM pg_temp.records
UNION ALL
SELECT f.id, r.merchant_id, CASE r.kind
    WHEN 'order' THEN 'supplier.document.read'
    WHEN 'request' THEN 'factory.attachment.read'
END, r.id
FROM pg_temp.files f JOIN pg_temp.records r ON r.id = f.parent_id;

-- The session supplies principal and tenant. Only stored rows supply the owner.
CREATE FUNCTION pg_temp.permitted(principal text, tenant text, owner_id text, action text)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT principal COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       AND tenant COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
       AND tenant = owner_id
       AND EXISTS (
           SELECT FROM pg_temp.memberships m
           WHERE m.user_id = principal AND m.merchant_id = tenant
             AND m.active AND action = ANY(m.permissions)
             AND m.permissions <@ ARRAY[
                 'vendor.catalog.read', 'vendor.catalog.publish',
                 'supplier.order.read', 'supplier.document.read',
                 'investor.metrics.read', 'factory.request.read', 'factory.attachment.read'
             ]
             AND CASE action
                 WHEN 'supplier.document.read' THEN 'supplier.order.read' = ANY(m.permissions)
                 WHEN 'factory.attachment.read' THEN 'factory.request.read' = ANY(m.permissions)
                 ELSE true
             END
       )
$$;

DO $reads$
DECLARE
    c record;
    actual text[];
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('user-a', 'merchant-a', 'vendor.catalog.read', NULL, '{p1,p2}'),
        ('user-b', 'merchant-b', 'vendor.catalog.read', NULL, '{p3,p4}'),
        ('user-a', 'merchant-b', 'vendor.catalog.read', NULL, '{}'),
        ('inactive', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('missing', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        (NULL, 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('Bad ID', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('near-match', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('supplier', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('supplier', 'merchant-a', 'supplier.order.read', NULL, '{o1,o3}'),
        ('supplier', 'merchant-a', 'supplier.document.read', 'o1', '{d1}'),
        ('supplier', 'merchant-a', 'supplier.document.read', 'o2', '{}'),
        ('supplier', 'merchant-a', 'supplier.document.read', 'o3', '{}'),
        ('supplier', 'merchant-a', 'supplier.document.read', NULL, '{}'),
        ('factory', 'merchant-a', 'factory.request.read', NULL, '{r1,r3}'),
        ('factory', 'merchant-a', 'factory.attachment.read', 'r1', '{a1}'),
        ('factory', 'merchant-a', 'factory.attachment.read', 'r2', '{}'),
        ('factory', 'merchant-a', 'factory.attachment.read', 'r3', '{}'),
        ('factory', 'merchant-a', 'supplier.document.read', 'o1', '{}'),
        ('parent-reader', 'merchant-a', 'supplier.document.read', 'o1', '{}'),
        ('parent-reader', 'merchant-a', 'factory.attachment.read', 'r1', '{}'),
        ('file-only', 'merchant-a', 'supplier.document.read', 'o1', '{}'),
        ('file-only', 'merchant-a', 'factory.attachment.read', 'r1', '{}'),
        ('mixed', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('investor', 'merchant-a', 'investor.metrics.read', NULL, '{m1}'),
        ('unknown', 'merchant-a', 'vendor.catalog.read', NULL, '{}'),
        ('unknown', 'merchant-a', 'investor.metrics.write', NULL, '{}')
    ) AS cases(principal, tenant, action, parent_id, expected)
    LOOP
        actual := ARRAY(
            SELECT t.id FROM pg_temp.private_targets t
            WHERE t.action = c.action
              AND t.parent_id IS NOT DISTINCT FROM c.parent_id
              AND pg_temp.permitted(c.principal, c.tenant, t.merchant_id, t.action)
            ORDER BY t.id
        );
        IF actual IS DISTINCT FROM c.expected::text[] THEN
            RAISE EXCEPTION 'Read case % returned %', c, actual;
        END IF;
    END LOOP;
END
$reads$;

-- Even an unexpected grant in the membership must not introduce a new write action.
DO $metrics$
BEGIN
    UPDATE pg_temp.records r SET kind = 'changed'
    WHERE r.kind = 'metrics' AND (
        pg_temp.permitted('investor', 'merchant-a', r.merchant_id, 'investor.metrics.write')
        OR pg_temp.permitted('unknown', 'merchant-a', r.merchant_id, 'investor.metrics.write')
    );
    IF FOUND THEN
        RAISE EXCEPTION 'Investor metrics must remain read-only';
    END IF;
END
$metrics$;

DO $publication$
DECLARE
    c record;
    changed integer;
BEGIN
    FOR c IN SELECT * FROM (VALUES
        ('user-a', 'merchant-a', 'vendor.catalog.publish', 'p4', 0),
        ('user-a', 'merchant-b', 'vendor.catalog.publish', 'p4', 0),
        ('reader', 'merchant-a', 'vendor.catalog.publish', 'p2', 0),
        ('reader', 'merchant-a', 'vendor.catalog.publish', 'p4', 0),
        ('publisher', 'merchant-c', 'vendor.catalog.publish', 'p6', 0),
        ('user-a', 'merchant-a', 'vendor.catalog.publish', 'p1', 0),
        ('inactive', 'merchant-a', 'vendor.catalog.publish', 'p2', 0),
        ('Bad ID', 'merchant-a', 'vendor.catalog.publish', 'p2', 0),
        (NULL, NULL, 'vendor.catalog.publish', 'p2', 0),
        ('near-match', 'merchant-a', 'vendor.catalog.publish', 'p2', 0),
        ('investor', 'merchant-a', 'vendor.catalog.publish', 'p2', 0),
        ('investor', 'merchant-a', 'investor.metrics.read', 'p2', 0),
        ('unknown', 'merchant-a', 'investor.metrics.write', 'p2', 0),
        ('user-a', 'merchant-a', 'vendor.catalog.publish', 'p2', 1)
    ) AS cases(principal, tenant, action, product_id, expected)
    LOOP
        UPDATE pg_temp.products p SET published = true
        WHERE p.id = c.product_id
          AND NOT p.published
          AND EXISTS (SELECT FROM pg_temp.stores s WHERE s.id = p.merchant_id AND s.active)
          AND c.action = 'vendor.catalog.publish'
          AND pg_temp.permitted(c.principal, c.tenant, p.merchant_id, c.action);
        GET DIAGNOSTICS changed = ROW_COUNT;
        IF changed <> c.expected THEN
            RAISE EXCEPTION 'Publish case % changed % rows', c, changed;
        END IF;
    END LOOP;

    IF ARRAY(SELECT id FROM pg_temp.storefront ORDER BY id) <> ARRAY['p1', 'p2', 'p3']
       OR ARRAY(SELECT id FROM pg_temp.storefront WHERE title ILIKE '%blue%' ORDER BY id)
          <> ARRAY['p1', 'p2'] THEN
        RAISE EXCEPTION 'Publication should add only p2 to guest browse and search';
    END IF;
END
$publication$;

ROLLBACK;

DO $cleanup$
BEGIN
    IF EXISTS (SELECT FROM pg_class WHERE relnamespace = pg_my_temp_schema())
       OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = pg_my_temp_schema()) THEN
        RAISE EXCEPTION 'Temporary objects remain after rollback';
    END IF;
END
$cleanup$;
