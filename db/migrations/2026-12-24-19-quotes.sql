-- Quotes between a vendor and a supplier. Apply after the permissions and product management
-- migrations, under the same migration owner.
--
-- A quote is a series of versions. Version 0 is what the vendor asked for, versions 1, 2, ... are
-- the supplier's offers. A version without sent_at is the private draft of the side that writes
-- it. A sent version never changes, so both sides always read the same numbers. Accepting the
-- latest offer makes one supplier order.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('vendor.quote.read', 'business'),
    ('vendor.quote.request', 'business'),
    ('vendor.quote.accept', 'business'),
    ('vendor.quote.decline', 'business'),
    ('supplier.quote.read', 'business'),
    ('supplier.quote.write', 'business'),
    ('supplier.quote.send', 'business'),
    ('supplier.quote.decline', 'business');

CREATE SCHEMA sourcing;
REVOKE ALL ON SCHEMA sourcing FROM PUBLIC;
GRANT USAGE ON SCHEMA sourcing TO sq_member;

CREATE SEQUENCE sourcing.quote_numbers;

CREATE TABLE sourcing.quotes (
    id text PRIMARY KEY CHECK (id COLLATE "C" ~ '^q-[0-9]{4}-[0-9]{5,}$'),
    vendor_id text NOT NULL REFERENCES souqak.stores,
    supplier_id text NOT NULL REFERENCES souqak.stores,
    started_by text NOT NULL CHECK (started_by IN ('vendor', 'supplier')),
    -- 'expired' is worked out when reading, see sourcing.status.
    state text NOT NULL DEFAULT 'draft'
        CHECK (state IN ('draft', 'requested', 'offered', 'accepted', 'declined')),
    -- The latest offer that was sent, 0 until the first one.
    version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
    -- One counter per side, raised only by changes that side can see. A shared counter would tell
    -- the vendor that the supplier is preparing something.
    vendor_revision bigint NOT NULL DEFAULT 0,
    supplier_revision bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    closed_at timestamptz,
    closed_by text CHECK (closed_by IN ('vendor', 'supplier')),
    order_id text UNIQUE,
    FOREIGN KEY (supplier_id, order_id) REFERENCES souqak.orders (merchant_id, id),
    CHECK (vendor_id <> supplier_id),
    CHECK (version > 0 OR state NOT IN ('offered', 'accepted')),
    CHECK ((order_id IS NOT NULL) = (state = 'accepted')),
    CHECK (num_nonnulls(closed_at, closed_by)
        = CASE WHEN state IN ('accepted', 'declined') THEN 2 ELSE 0 END)
);
CREATE INDEX quotes_by_vendor ON sourcing.quotes (vendor_id, created_at);
CREATE INDEX quotes_by_supplier ON sourcing.quotes (supplier_id, created_at);

CREATE TABLE sourcing.versions (
    quote_id text REFERENCES sourcing.quotes ON DELETE CASCADE,
    version integer CHECK (version >= 0),
    sent_at timestamptz,
    notes text NOT NULL CHECK (length(notes) <= 2000),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    -- What the vendor wishes. Version 0 only.
    wanted_by date,
    delivery_address text CHECK (length(delivery_address) <= 500),
    -- What the supplier offers. The offer ends when this day ends in Riyadh.
    valid_until date,
    delivery_days_min integer CHECK (delivery_days_min BETWEEN 0 AND 365),
    delivery_days_max integer CHECK (delivery_days_max BETWEEN 1 AND 365),
    subtotal_halalas bigint CHECK (subtotal_halalas BETWEEN 0 AND 9007199254740991),
    discount_halalas bigint CHECK (discount_halalas BETWEEN 0 AND subtotal_halalas),
    shipping_halalas bigint CHECK (shipping_halalas BETWEEN 0 AND 9007199254740991),
    total_halalas bigint CHECK (total_halalas BETWEEN 0 AND 9007199254740991),
    PRIMARY KEY (quote_id, version),
    CHECK (delivery_days_min <= delivery_days_max),
    CHECK (total_halalas = subtotal_halalas - discount_halalas + shipping_halalas),
    CHECK (CASE WHEN version = 0 THEN delivery_address IS NOT NULL
            AND num_nonnulls(valid_until, delivery_days_min, delivery_days_max,
                subtotal_halalas, discount_halalas, shipping_halalas, total_halalas) = 0
        ELSE num_nonnulls(wanted_by, delivery_address) = 0
            AND (sent_at IS NULL OR num_nulls(valid_until, delivery_days_min, delivery_days_max,
                subtotal_halalas, discount_halalas, shipping_halalas, total_halalas) = 0) END)
);
-- One draft at a time. The vendor's draft is gone, or sent, before the supplier can write one.
CREATE UNIQUE INDEX one_draft ON sourcing.versions (quote_id) WHERE sent_at IS NULL;

CREATE TABLE sourcing.lines (
    quote_id text,
    version integer,
    position integer CHECK (position BETWEEN 1 AND 100),
    -- No foreign key, and names of its own: a version stays readable after its product is gone.
    product_id text NOT NULL,
    -- A size or colour (souqak.product_combinations.id). Null for a product without options.
    option_id text,
    name_ar text NOT NULL,
    name_en text NOT NULL,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
    -- In version 0 this is the price on the supplier's page that day, so only a guide.
    unit_price_halalas bigint CHECK (unit_price_halalas BETWEEN 0 AND 9007199254740991),
    total_halalas bigint CHECK (total_halalas BETWEEN 0 AND 9007199254740991),
    -- The option's words at that time, like the names above. Last, so that the columns keep their order.
    label_ar text,
    label_en text,
    PRIMARY KEY (quote_id, version, position),
    FOREIGN KEY (quote_id, version) REFERENCES sourcing.versions ON DELETE CASCADE,
    UNIQUE NULLS NOT DISTINCT (quote_id, version, product_id, option_id),
    CHECK (total_halalas = quantity::numeric * unit_price_halalas)
);

-- The least a vendor may ask for. No row means 1. A row is never removed, only set to 1, so that its
-- revision can tell the second of two editors that theirs is old.
CREATE TABLE sourcing.minimums (
    product_id text PRIMARY KEY REFERENCES souqak.products ON DELETE CASCADE,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000000),
    revision bigint NOT NULL DEFAULT 1
);
CREATE TABLE sourcing.minimum_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- No foreign key: the history outlives a deleted product.
    product_id text NOT NULL,
    actor text NOT NULL,
    quantity integer NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE sourcing.history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- No foreign key: the history outlives a deleted draft.
    quote_id text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    side text NOT NULL CHECK (side IN ('vendor', 'supplier')),
    store_id text NOT NULL,
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('draft', 'send', 'accept', 'decline', 'delete')),
    version integer NOT NULL,
    -- One click, one change. The fingerprint tells a repeated click from another use of its key.
    click_key uuid NOT NULL,
    fingerprint bytea NOT NULL,
    UNIQUE (store_id, click_key)
);
CREATE INDEX history_by_quote ON sourcing.history (quote_id, id);

ALTER TABLE sourcing.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sourcing.versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sourcing.lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE sourcing.minimums ENABLE ROW LEVEL SECURITY;
ALTER TABLE sourcing.history ENABLE ROW LEVEL SECURITY;
ALTER TABLE sourcing.minimum_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA sourcing FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- Not even the schema owner can change or delete what was sent.
CREATE FUNCTION sourcing.keep_sent_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP <> 'INSERT' AND OLD.sent_at IS NOT NULL THEN
        RAISE EXCEPTION 'A sent quote version cannot change' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    -- The lines are saved before the version is sent, so their sum can be checked here.
    IF NEW.sent_at IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM sourcing.lines l
        WHERE l.quote_id = NEW.quote_id AND l.version = NEW.version
        HAVING count(*) > 0 AND (NEW.version = 0
            OR count(l.total_halalas) = count(*) AND sum(l.total_halalas) = NEW.subtotal_halalas)
    ) THEN
        RAISE EXCEPTION 'A quote version is sent only with lines that add up' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_sent BEFORE INSERT OR UPDATE OR DELETE ON sourcing.versions
    FOR EACH ROW EXECUTE FUNCTION sourcing.keep_sent_version();

CREATE FUNCTION sourcing.keep_sent_lines() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF EXISTS (
        SELECT FROM sourcing.versions v WHERE v.sent_at IS NOT NULL
            AND (v.quote_id, v.version) IN ((OLD.quote_id, OLD.version), (NEW.quote_id, NEW.version))
    ) THEN
        RAISE EXCEPTION 'A sent quote version cannot change' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER keep_sent BEFORE INSERT OR UPDATE OR DELETE ON sourcing.lines
    FOR EACH ROW EXECUTE FUNCTION sourcing.keep_sent_lines();

-- The dashboard's record hides its rows even from its owner, who may add supplier orders only.
CREATE POLICY supplier_order_from_quote ON dashboard.activity FOR INSERT TO CURRENT_USER
    WITH CHECK (area = 'supplier' AND tab = 'orders');

-- The one place that says which supplier product a vendor may see: published, not archived, in an
-- open supplier store that the directory shows. Never a reader for the public: a supplier sells to
-- traders only, and every reader for guests and shoppers joins souqak.open_shops.
CREATE VIEW sourcing.shown_products AS
    SELECT p.*, d.item->>'id' AS supplier
    FROM souqak.products p
    JOIN souqak.stores s ON s.id = p.merchant_id AND s.active AND s.kind = 'supplier'
    JOIN directory.profiles d ON d.merchant_id = s.id AND d.kind = 'supplier' AND d.active AND d.listed
    WHERE p.published AND p.archived_at IS NULL;
REVOKE ALL ON sourcing.shown_products FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- The vendor's favourite products (piece 9) read this view. Its columns stay.
CREATE OR REPLACE VIEW souqak.trader_products AS
    SELECT p.id, p.name_ar, p.name_en, p.price_halalas, p.supplier FROM sourcing.shown_products p;

-- Everything below runs as the migration owner. Only the functions granted at the end can be
-- called by the app. They take the person and the store from the request, never from an argument.

-- What a list calls for every row is plpgsql: PostgreSQL plans an SQL function on every call.
CREATE FUNCTION sourcing.today() RETURNS date
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (statement_timestamp() AT TIME ZONE 'Asia/Riyadh')::date;
END
$$;

CREATE FUNCTION sourcing.utc(moment timestamptz) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
END
$$;

-- The store the person acts for, when they hold every right named. Otherwise null.
-- Membership and store stay locked, so a withdrawal and this change have a definite order.
CREATE FUNCTION sourcing.acting_store(needed text[]) RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    PERFORM 1 FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = store AND s.active
    FOR SHARE OF m, s;
    IF NOT FOUND OR (
        SELECT bool_and(souqak.allowed(store, n.name)) FROM unnest(needed) AS n(name)
    ) IS NOT TRUE THEN
        RETURN NULL;
    END IF;
    RETURN store;
END
$$;

-- The store behind a public directory ID. Vendors never see the store ID itself.
CREATE FUNCTION sourcing.listed_supplier(public_id text) RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.merchant_id FROM directory.profiles p JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE p.kind = 'supplier' AND p.item->>'id' = public_id AND p.active AND p.listed AND s.active
      AND s.kind = 'supplier'
$$;

-- A supplier may offer only to stores that asked for a quote before.
CREATE FUNCTION sourcing.traders_of(supplier text) RETURNS SETOF text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT DISTINCT q.vendor_id FROM sourcing.quotes q
    JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = 0 AND v.sent_at IS NOT NULL
    JOIN souqak.stores s ON s.id = q.vendor_id AND s.active
    WHERE q.supplier_id = supplier
$$;

-- What one side learns about the other: a name, a city and an ID. Never a contact.
-- No store name is saved yet, so a vendor appears under the label on its products.
CREATE FUNCTION sourcing.trader_view(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object('id', store, 'name', jsonb_build_object('ar', n.name, 'en', n.name),
            'city', NULL)
        FROM (SELECT coalesce((SELECT s.label FROM souqak.stores s WHERE s.id = store),
            (SELECT p.store_label FROM souqak.products p WHERE p.merchant_id = store ORDER BY p.id LIMIT 1),
            store)) AS n(name)
    );
END
$$;

CREATE FUNCTION sourcing.supplier_view(store text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (
        SELECT jsonb_build_object('id', p.item->'id', 'name', p.item->'name', 'city', p.item->'city')
        FROM directory.profiles p WHERE p.merchant_id = store AND p.kind = 'supplier'
    );
END
$$;

CREATE FUNCTION sourcing.partner_view(q sourcing.quotes, viewer text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN CASE viewer WHEN 'vendor' THEN sourcing.supplier_view(q.supplier_id)
        ELSE sourcing.trader_view(q.vendor_id) END;
END
$$;

CREATE FUNCTION sourcing.name_matches(partner jsonb, search text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN strpos(lower(concat_ws(' ', partner->'name'->>'ar', partner->'name'->>'en')), lower(search)) > 0;
END
$$;

CREATE FUNCTION sourcing.status(q sourcing.quotes) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN CASE WHEN q.state = 'offered' AND EXISTS (
        SELECT FROM sourcing.versions v
        WHERE v.quote_id = q.id AND v.version = q.version AND v.valid_until < sourcing.today()
    ) THEN 'expired' ELSE q.state END;
END
$$;

CREATE FUNCTION sourcing.version_view(v sourcing.versions) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'version', v.version, 'sentAt', sourcing.utc(v.sent_at), 'notes', v.notes, 'currency', v.currency,
        'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'productId', l.product_id, 'optionId', l.option_id,
                'nameAr', l.name_ar, 'nameEn', l.name_en, 'quantity', l.quantity,
                'unitPriceMinor', l.unit_price_halalas, 'totalMinor', l.total_halalas)
                || CASE WHEN l.option_id IS NULL THEN '{}'
                    ELSE jsonb_build_object('optionAr', l.label_ar, 'optionEn', l.label_en) END
                ORDER BY l.position), '[]')
            FROM sourcing.lines l WHERE l.quote_id = v.quote_id AND l.version = v.version),
        -- The supplier's files of this version. The request has none.
        'files', CASE WHEN v.version = 0 THEN '[]' ELSE souqak.files_of(
            (SELECT q.supplier_id FROM sourcing.quotes q WHERE q.id = v.quote_id),
            'quote-attachment', format('%s-v%s', v.quote_id, v.version)) END
    ) || CASE v.version
        WHEN 0 THEN jsonb_build_object('wantedBy', v.wanted_by, 'deliveryAddress', v.delivery_address)
        ELSE jsonb_build_object('validUntil', v.valid_until,
            'deliveryDaysMin', v.delivery_days_min, 'deliveryDaysMax', v.delivery_days_max,
            'subtotalMinor', v.subtotal_halalas, 'discountMinor', v.discount_halalas,
            'shippingMinor', v.shipping_halalas, 'totalMinor', v.total_halalas) END
$$;

-- One quote as one side may see it. A draft shows only to the side that writes it, and a person's
-- account ID only to their own store.
CREATE FUNCTION sourcing.quote_view(q sourcing.quotes, viewer text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object(
        'id', q.id, 'number', upper(q.id), 'status', sourcing.status(q),
        'revision', (CASE viewer WHEN 'vendor' THEN q.vendor_revision ELSE q.supplier_revision END)::text,
        'startedBy', q.started_by, 'partner', sourcing.partner_view(q, viewer),
        'createdAt', sourcing.utc(q.created_at),
        'closedAt', sourcing.utc(q.closed_at), 'closedBy', q.closed_by, 'orderId', q.order_id,
        'request', (SELECT sourcing.version_view(v) FROM sourcing.versions v
            WHERE v.quote_id = q.id AND v.version = 0 AND v.sent_at IS NOT NULL),
        'offers', (SELECT coalesce(jsonb_agg(sourcing.version_view(v) ORDER BY v.version DESC), '[]')
            FROM sourcing.versions v
            WHERE v.quote_id = q.id AND v.version > 0 AND v.sent_at IS NOT NULL),
        'draft', (SELECT sourcing.version_view(v) FROM sourcing.versions v
            WHERE v.quote_id = q.id AND v.sent_at IS NULL AND q.closed_at IS NULL
              AND CASE viewer WHEN 'vendor' THEN v.version = 0 ELSE v.version > 0 END),
        'history', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'at', sourcing.utc(h.at), 'side', h.side, 'action', h.action, 'version', h.version,
                'actor', CASE WHEN h.side = viewer THEN h.actor END) ORDER BY h.id DESC), '[]')
            FROM sourcing.history h
            WHERE h.quote_id = q.id AND h.action IN ('send', 'accept', 'decline')))
$$;

-- What the server cannot know: the supplier's products, the minimum order and today's date.
-- A draft may wait with the last two.
CREATE FUNCTION sourcing.problems(viewer text, step text, supplier text, content jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_object_agg(f.field, f.code), '{}') FROM (
        SELECT format('lines.%s.productId', l.n - 1), 'not_found'
        FROM jsonb_array_elements(content->'lines') WITH ORDINALITY AS l(line, n)
        WHERE NOT EXISTS (
            SELECT FROM souqak.products p
            WHERE p.id = l.line->>'productId' AND p.merchant_id = supplier
              AND p.archived_at IS NULL AND (viewer = 'supplier' OR p.published))
        UNION ALL
        -- A product with options is asked for by option. Only said about a product that this side may see.
        SELECT format('lines.%s.optionId', l.n - 1),
            CASE WHEN l.line->>'optionId' IS NULL THEN 'required' ELSE 'not_found' END
        FROM jsonb_array_elements(content->'lines') WITH ORDINALITY AS l(line, n)
        JOIN souqak.products p ON p.id = l.line->>'productId' AND p.merchant_id = supplier
            AND p.archived_at IS NULL AND (viewer = 'supplier' OR p.published)
        WHERE CASE WHEN l.line->>'optionId' IS NULL THEN souqak.has_options(p.id)
            ELSE NOT EXISTS (SELECT FROM souqak.product_combinations c
                WHERE c.id = l.line->>'optionId' AND c.product_id = p.id AND c.retired_at IS NULL) END
        UNION ALL
        -- The minimum counts for the product: its options add up.
        SELECT format('lines.%s.quantity', l.n - 1), 'below_minimum'
        FROM jsonb_array_elements(content->'lines') WITH ORDINALITY AS l(line, n)
        JOIN sourcing.minimums m ON m.product_id = l.line->>'productId'
        WHERE viewer = 'vendor' AND step = 'send' AND m.quantity > (
            SELECT sum((o.line->>'quantity')::integer) FROM jsonb_array_elements(content->'lines') AS o(line)
            WHERE o.line->>'productId' = l.line->>'productId')
        UNION ALL
        SELECT d.field, 'in_past' FROM (VALUES ('wantedBy'), ('validUntil')) AS d(field)
        WHERE step = 'send' AND (content->>d.field)::date < sourcing.today()
    ) AS f(field, code)
$$;

-- Who may see and change the files of one version, for piece 7. The record is 'q-2026-00015-v2'.
-- The files of a version that was sent never change. The vendor sees those of sent versions only.
CREATE FUNCTION sourcing.quote_files(owner_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    quote sourcing.quotes%ROWTYPE;
    wanted integer;
BEGIN
    IF step = 'public' OR NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = owner_id AND s.kind = 'supplier'
        AND (s.active OR step = 'read')) THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN step = 'add' AND souqak.allowed(owner_id, 'supplier.quote.write');
    ELSIF parent !~ '^q-[0-9]{4}-[0-9]{5,}-v[1-9][0-9]{0,5}$' THEN
        RETURN false;
    END IF;
    wanted := split_part(parent, '-v', 2)::integer;
    IF step = 'read' THEN
        SELECT * INTO quote FROM sourcing.quotes q WHERE q.id = split_part(parent, '-v', 1);
    ELSE
        -- Sending locks the quote FOR UPDATE, so a file cannot slip into a version that is going out.
        SELECT * INTO quote FROM sourcing.quotes q WHERE q.id = split_part(parent, '-v', 1) FOR SHARE;
    END IF;
    IF NOT FOUND OR quote.supplier_id <> owner_id THEN
        RETURN false;
    END IF;
    IF step = 'read' THEN
        -- Each right is asked for its own store, and allowed() knows which one this request acts for.
        RETURN wanted <= quote.version + 1 AND (quote.state <> 'draft' OR quote.started_by = 'supplier')
                AND souqak.allowed(owner_id, 'supplier.quote.read')
            OR wanted <= quote.version AND souqak.allowed(quote.vendor_id, 'vendor.quote.read')
                AND EXISTS (SELECT FROM sourcing.versions v
                    WHERE v.quote_id = quote.id AND v.version = wanted AND v.sent_at IS NOT NULL);
    END IF;
    RETURN step IN ('add', 'change') AND wanted = quote.version + 1 AND quote.closed_at IS NULL
        AND (quote.state <> 'draft' OR quote.started_by = 'supplier')
        AND souqak.allowed(owner_id, 'supplier.quote.write');
END
$$;

UPDATE souqak.file_purposes SET gate = 'sourcing.quote_files',
    read_permissions = '{supplier.quote.read,vendor.quote.read}', write_permissions = '{supplier.quote.write}'
    WHERE name = 'quote-attachment';

-- A vendor may see the pictures of a supplier product that it may see. Piece 7 opens them.
CREATE FUNCTION sourcing.trader_sees(owner_id text, product text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
BEGIN
    RETURN EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'vendor' AND s.active)
        AND souqak.allowed(store, 'vendor.quote.request')
        AND EXISTS (SELECT FROM sourcing.shown_products p WHERE p.id = product AND p.merchant_id = owner_id);
END
$$;

-- Piece 7's gate with one change: the last line of 'read'. Public stays for open shops only.
CREATE OR REPLACE FUNCTION souqak.product_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    product souqak.products%ROWTYPE;
BEGIN
    IF step = 'public' THEN
        RETURN EXISTS (SELECT FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
            WHERE p.id = parent AND p.merchant_id = store_id AND p.published);
    ELSIF step = 'read' THEN
        RETURN souqak.catalog_allowed(store_id, 'read') OR sourcing.trader_sees(store_id, parent);
    ELSIF NOT souqak.catalog_allowed(store_id, 'write')
        -- As for the products themselves: a closed store changes nothing.
        OR NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store_id AND s.active) THEN
        RETURN false;
    ELSIF parent IS NULL THEN
        RETURN true;
    END IF;
    -- The lock keeps the product from being published or archived in the middle. pictures_changed()
    -- may write to it afterwards: with FOR SHARE two uploads at once would wait for each other.
    SELECT * INTO product FROM souqak.products p
    WHERE p.id = parent AND p.merchant_id = store_id FOR NO KEY UPDATE;
    -- Changing what shoppers already see, or what waits for Souqak's approval, is publishing too.
    RETURN FOUND AND product.archived_at IS NULL
        AND (NOT (product.published OR product.waiting) OR souqak.catalog_allowed(store_id, 'publish'));
END
$$;
-- The server asks for one of these names before it opens a picture.
UPDATE souqak.file_purposes SET read_permissions = read_permissions || '{vendor.quote.request}'::text[]
    WHERE name = 'product-picture';

-- Replaces the side's draft. The trigger refuses this for a version that was sent.
CREATE FUNCTION sourcing.save_draft(target text, new_version integer, supplier text, content jsonb)
RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    record_id text := format('%s-v%s', target, new_version);
    refusal text;
BEGIN
    DELETE FROM sourcing.versions v WHERE v.quote_id = target AND v.version = new_version;
    INSERT INTO sourcing.versions (quote_id, version, notes, wanted_by, delivery_address, valid_until,
        delivery_days_min, delivery_days_max, subtotal_halalas, discount_halalas, shipping_halalas, total_halalas)
    VALUES (target, new_version, content->>'notes', (content->>'wantedBy')::date,
        content->>'deliveryAddress', (content->>'validUntil')::date,
        (content->>'deliveryDaysMin')::integer, (content->>'deliveryDaysMax')::integer,
        (content->>'subtotalMinor')::bigint, (content->>'discountMinor')::bigint,
        (content->>'shippingMinor')::bigint, (content->>'totalMinor')::bigint);
    -- LEFT JOIN: a product deleted this very moment stops the save instead of leaving the quote.
    INSERT INTO sourcing.lines (quote_id, version, position, product_id, option_id, name_ar, name_en,
        quantity, unit_price_halalas, total_halalas, label_ar, label_en)
    SELECT target, new_version, l.n, l.line->>'productId', l.line->>'optionId', p.name_ar, p.name_en,
        (l.line->>'quantity')::integer,
        -- The price of the option, or of the product. Its state is about the public shop, so it is not read.
        CASE new_version WHEN 0 THEN goods.price_halalas ELSE (l.line->>'unitPriceMinor')::bigint END,
        (l.line->>'totalMinor')::bigint, goods.label_ar, goods.label_en
    FROM jsonb_array_elements(content->'lines') WITH ORDINALITY AS l(line, n)
    LEFT JOIN souqak.products p ON p.id = l.line->>'productId' AND p.merchant_id = supplier
    LEFT JOIN LATERAL souqak.sale_line(p.id, l.line->>'optionId') goods ON true;
    -- The person's own drafts move to this version. One that is there already stays where it is.
    refusal := souqak.attach_files(supplier, 'quote-attachment', record_id, ARRAY(
        SELECT i.id FROM jsonb_array_elements_text(coalesce(content->'attachmentIds', '[]')) WITH ORDINALITY AS i(id, n)
        WHERE i.id NOT IN (SELECT f.id FROM souqak.files_at(supplier, 'quote-attachment', record_id) f)
        ORDER BY i.n));
    IF refusal IS NOT NULL THEN
        -- change_quote takes everything back and answers with this.
        RAISE EXCEPTION '%', refusal USING ERRCODE = 'SQ001';
    END IF;
END
$$;

-- The one place that turns an accepted quote into a supplier order. The order's ID comes from the
-- quote's, so a quote can never have two.
CREATE FUNCTION sourcing.create_order(q sourcing.quotes) RETURNS text
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    new_id text := 'so-' || substr(q.id, 3);
    wanted record;
    moved text;
BEGIN
    -- The goods of each option are put aside. In this order, as every buyer takes them.
    FOR wanted IN SELECT l.option_id, l.quantity FROM sourcing.lines l
        WHERE l.quote_id = q.id AND l.version = q.version AND l.option_id IS NOT NULL
        ORDER BY l.product_id COLLATE "C", l.option_id COLLATE "C"
    LOOP
        moved := souqak.move_option_stock(wanted.option_id, wanted.quantity, 'hold');
        IF moved <> 'ok' THEN
            RAISE EXCEPTION '%', moved USING ERRCODE = 'SQ002';
        END IF;
    END LOOP;
    INSERT INTO souqak.orders (id, merchant_id, status) VALUES (new_id, q.supplier_id, 'pending');
    -- The supplier's order list reads this record. Its quantity and amount are exact.
    INSERT INTO dashboard.activity (merchant_id, area, tab, id, status, occurred,
        title_ar, title_en, detail_ar, detail_en, quantity, amount_halalas, active)
    SELECT q.supplier_id, 'supplier', 'orders', new_id, 'pending', sourcing.today(),
        left(string_agg(l.name_ar || coalesce(' (' || l.label_ar || ')', ''), ' + ' ORDER BY l.position), 256),
        left(string_agg(l.name_en || coalesce(' (' || l.label_en || ')', ''), ' + ' ORDER BY l.position), 256),
        upper(q.id), upper(q.id), sum(l.quantity), v.total_halalas, true
    FROM sourcing.versions v JOIN sourcing.lines l USING (quote_id, version)
    WHERE v.quote_id = q.id AND v.version = q.version
    GROUP BY v.total_halalas;
    RETURN new_id;
END
$$;

-- Every step of both sides. A new quote has no target. Everything is checked before the first
-- write, because an answer with a refusal is still committed.
CREATE FUNCTION sourcing.change_quote(
    viewer text, step text, target text, expected bigint, click uuid, partner_id text, content jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text;
    mark bytea;
    earlier sourcing.history%ROWTYPE;
    quote sourcing.quotes%ROWTYPE;
    refusal text;
    problems jsonb;
    changed_version integer;
    n bigint;
BEGIN
    store := sourcing.acting_store(CASE viewer || ' ' || step
        WHEN 'vendor draft' THEN ARRAY['vendor.quote.request']
        WHEN 'vendor send' THEN ARRAY['vendor.quote.request']
        WHEN 'vendor delete' THEN ARRAY['vendor.quote.request']
        WHEN 'vendor accept' THEN ARRAY['vendor.quote.accept']
        WHEN 'vendor decline' THEN ARRAY['vendor.quote.decline']
        WHEN 'supplier draft' THEN ARRAY['supplier.quote.write']
        WHEN 'supplier send' THEN ARRAY['supplier.quote.write', 'supplier.quote.send']
        WHEN 'supplier delete' THEN ARRAY['supplier.quote.write']
        WHEN 'supplier decline' THEN ARRAY['supplier.quote.decline'] END);
    -- A vendor's right opens no supplier's side, and the other way round.
    IF store IS NULL OR NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = viewer) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    -- The second of two equal clicks waits here and then finds what the first one did.
    PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('/', 'sourcing', store, click), 0));
    mark := sha256(convert_to(jsonb_build_array(
        souqak.request_user(), viewer, step, target, partner_id, content)::text, 'UTF8'));
    SELECT * INTO earlier FROM sourcing.history h WHERE h.store_id = store AND h.click_key = click;
    IF FOUND THEN
        IF earlier.fingerprint <> mark THEN
            RETURN jsonb_build_object('outcome', 'key_used');
        END IF;
        SELECT * INTO quote FROM sourcing.quotes q WHERE q.id = earlier.quote_id;
        RETURN jsonb_build_object('outcome', 'ok',
            'quote', CASE WHEN FOUND THEN sourcing.quote_view(quote, viewer) END);
    END IF;

    IF target IS NULL THEN
        IF step NOT IN ('draft', 'send') THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        quote.state := 'draft';
        quote.version := 0;
        IF viewer = 'vendor' THEN
            quote.vendor_id := store;
            quote.supplier_id := nullif(sourcing.listed_supplier(partner_id), store);
        ELSE
            quote.vendor_id := (SELECT t FROM sourcing.traders_of(store) AS t WHERE t = partner_id);
            quote.supplier_id := store;
        END IF;
        IF num_nulls(quote.vendor_id, quote.supplier_id) > 0 THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'fields', jsonb_build_object(
                CASE viewer WHEN 'vendor' THEN 'supplierId' ELSE 'traderId' END, 'not_found'));
        END IF;
    ELSE
        -- The row lock makes a second editor wait, then see the new revision.
        SELECT * INTO quote FROM sourcing.quotes q
        WHERE q.id = target AND CASE viewer WHEN 'vendor' THEN q.vendor_id ELSE q.supplier_id END = store
          AND (q.state <> 'draft' OR q.started_by = viewer)
        FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        n := CASE viewer WHEN 'vendor' THEN quote.vendor_revision ELSE quote.supplier_revision END;
        IF n IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', n::text);
        END IF;
    END IF;

    refusal := CASE
        WHEN quote.state IN ('accepted', 'declined') THEN 'closed'
        WHEN step = 'accept' AND quote.version = 0 THEN 'no_offer'
        WHEN step = 'accept' AND sourcing.status(quote) = 'expired' THEN 'expired'
        WHEN step = 'decline' AND quote.state = 'draft' THEN 'draft'
        WHEN quote.state <> 'draft' AND (step = 'delete' OR viewer = 'vendor' AND step IN ('draft', 'send'))
            THEN 'sent' END;
    IF refusal IS NULL AND step IN ('send', 'accept') THEN
        PERFORM 1 FROM souqak.stores s WHERE s.active
            AND s.id = CASE viewer WHEN 'vendor' THEN quote.supplier_id ELSE quote.vendor_id END
            -- A supplier that left the directory gets no new request, not even from an old draft.
            AND (viewer = 'supplier' OR step = 'accept' OR EXISTS (SELECT FROM directory.profiles p
                WHERE p.merchant_id = s.id AND p.kind = 'supplier' AND p.active AND p.listed))
        FOR SHARE;
        IF NOT FOUND THEN refusal := 'partner_inactive'; END IF;
    END IF;
    IF refusal IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', refusal);
    END IF;
    IF step IN ('draft', 'send') THEN
        problems := sourcing.problems(viewer, step, quote.supplier_id, content);
        IF problems <> '{}' THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'fields', problems);
        END IF;
    END IF;

    -- One block, so that a file that cannot be attached takes back everything written here.
    BEGIN
    IF target IS NULL THEN
        n := nextval('sourcing.quote_numbers');
        INSERT INTO sourcing.quotes (id, vendor_id, supplier_id, started_by)
        VALUES (format('q-%s-%s', to_char(sourcing.today(), 'YYYY'),
            -- lpad cuts a number that is longer than asked for.
            lpad(n::text, greatest(5, length(n::text)), '0')), quote.vendor_id, quote.supplier_id, viewer)
        RETURNING * INTO quote;
    END IF;
    changed_version := CASE WHEN step IN ('accept', 'decline') THEN quote.version
        WHEN viewer = 'vendor' THEN 0 ELSE quote.version + 1 END;
    INSERT INTO sourcing.history (quote_id, side, store_id, actor, action, version, click_key, fingerprint)
    VALUES (quote.id, viewer, store, souqak.request_user(), step, changed_version, click, mark);

    IF step = 'delete' THEN
        -- A draft of a supplier can only be before its first offer.
        IF viewer = 'supplier' THEN
            PERFORM souqak.delete_files_of(quote.supplier_id, 'quote-attachment', quote.id || '-v1');
        END IF;
        DELETE FROM sourcing.quotes q WHERE q.id = quote.id;
        RETURN jsonb_build_object('outcome', 'ok', 'quote', NULL);
    END IF;
    IF step IN ('draft', 'send') THEN
        PERFORM sourcing.save_draft(quote.id, changed_version, quote.supplier_id, content);
    END IF;
    IF step = 'send' THEN
        UPDATE sourcing.versions v SET sent_at = clock_timestamp()
        WHERE v.quote_id = quote.id AND v.version = changed_version;
    ELSIF step = 'accept' THEN
        quote.order_id := sourcing.create_order(quote);
    END IF;
    UPDATE sourcing.quotes q SET
        state = CASE step WHEN 'send' THEN CASE viewer WHEN 'vendor' THEN 'requested' ELSE 'offered' END
            WHEN 'accept' THEN 'accepted' WHEN 'decline' THEN 'declined' ELSE q.state END,
        version = CASE step WHEN 'send' THEN changed_version ELSE q.version END,
        vendor_revision = q.vendor_revision + CASE WHEN step = 'draft' AND viewer = 'supplier' THEN 0 ELSE 1 END,
        supplier_revision = q.supplier_revision + CASE WHEN step = 'draft' AND viewer = 'vendor' THEN 0 ELSE 1 END,
        closed_at = CASE WHEN step IN ('accept', 'decline') THEN clock_timestamp() END,
        closed_by = CASE WHEN step IN ('accept', 'decline') THEN viewer END,
        order_id = quote.order_id
    WHERE q.id = quote.id RETURNING * INTO quote;
    RETURN jsonb_build_object('outcome', 'ok', 'quote', sourcing.quote_view(quote, viewer));
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'fields', jsonb_build_object('attachmentIds',
            CASE SQLERRM WHEN 'missing' THEN 'not_found' WHEN 'too_many' THEN 'too_many'
                WHEN 'full' THEN 'too_large' ELSE 'invalid' END));
    WHEN SQLSTATE 'SQ002' THEN
        RETURN jsonb_build_object('outcome', CASE SQLERRM WHEN 'short' THEN 'out_of_stock' ELSE 'option_gone' END);
    END;
END
$$;

CREATE FUNCTION sourcing.read_quote(viewer text, target text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    quote sourcing.quotes%ROWTYPE;
BEGIN
    IF NOT souqak.allowed(store, viewer || '.quote.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO quote FROM sourcing.quotes q
    WHERE q.id = target AND CASE viewer WHEN 'vendor' THEN q.vendor_id ELSE q.supplier_id END = store
      AND (q.state <> 'draft' OR q.started_by = viewer);
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'quote', sourcing.quote_view(quote, viewer));
END
$$;

-- wanted: page and size, and if asked status (a list), month (YYYY-MM in Riyadh) and search (a
-- name or number). The counts follow month and search but not status, so every tab can show one.
CREATE FUNCTION sourcing.list_quotes(viewer text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    size integer := (wanted->>'size')::integer;
    answer jsonb;
BEGIN
    IF NOT souqak.allowed(store, viewer || '.quote.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH found AS MATERIALIZED (
        SELECT q AS quote, s.status, v.sent_at, v.valid_until, v.total_halalas,
            wanted->'status' IS NULL OR wanted->'status' ? s.status AS chosen
        FROM sourcing.quotes q
        CROSS JOIN LATERAL (SELECT sourcing.status(q)) AS s(status)
        -- The latest offer, or what the vendor asked for while there is none.
        LEFT JOIN sourcing.versions v ON v.quote_id = q.id AND v.version = q.version AND v.sent_at IS NOT NULL
        WHERE (viewer = 'vendor' AND q.vendor_id = store OR viewer = 'supplier' AND q.supplier_id = store)
          AND (q.state <> 'draft' OR q.started_by = viewer)
          AND (wanted->>'month' IS NULL OR wanted->>'month'
              = to_char(coalesce(v.sent_at, q.created_at) AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM'))
          AND (wanted->>'search' IS NULL OR strpos(q.id, lower(wanted->>'search')) > 0
              OR sourcing.name_matches(sourcing.partner_view(q, viewer), wanted->>'search'))
    ), page AS (
        SELECT f.* FROM found f WHERE f.chosen ORDER BY (f.quote).created_at DESC, (f.quote).id DESC
        LIMIT size OFFSET ((wanted->>'page')::integer - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok',
        'quotes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', (p.quote).id, 'number', upper((p.quote).id), 'status', p.status,
                'startedBy', (p.quote).started_by, 'partner', sourcing.partner_view(p.quote, viewer),
                'totalMinor', p.total_halalas, 'currency', 'SAR',
                'createdAt', sourcing.utc((p.quote).created_at), 'sentAt', sourcing.utc(p.sent_at),
                'validUntil', p.valid_until)
                ORDER BY (p.quote).created_at DESC, (p.quote).id DESC), '[]') FROM page p),
        'total', (SELECT count(*) FROM found f WHERE f.chosen),
        'counts', (SELECT coalesce(jsonb_object_agg(c.status, c.n), '{}')
            FROM (SELECT f.status, count(*) AS n FROM found f GROUP BY f.status) c))
    INTO answer;
    RETURN answer;
END
$$;

-- The products a quote can hold. A vendor chooses from what a listed supplier shows, a supplier
-- from everything it has, with its stock.
CREATE FUNCTION sourcing.list_products(viewer text, public_id text, wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    size integer := (wanted->>'size')::integer;
    supplier text;
    answer jsonb;
BEGIN
    IF NOT souqak.allowed(store, CASE viewer WHEN 'vendor' THEN 'vendor.quote.request'
        WHEN 'supplier' THEN 'supplier.quote.write' END) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    supplier := CASE viewer WHEN 'vendor' THEN sourcing.listed_supplier(public_id) ELSE store END;
    IF supplier IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    WITH offered AS MATERIALIZED (
        SELECT p.id, p.slug, p.name_ar, p.name_en, p.category, p.price_halalas, p.currency, p.merchant_id,
            k.on_hand,
            -- A word, never a number: how much a supplier has is its own matter.
            CASE WHEN k.on_hand IS NULL THEN 'unknown' WHEN k.on_hand > 0 THEN 'available'
                ELSE 'out_of_stock' END AS stock
        FROM souqak.products p LEFT JOIN souqak.product_stock k ON k.product_id = p.id
        WHERE p.merchant_id = supplier AND p.archived_at IS NULL
            AND (viewer = 'supplier' OR p.id IN (SELECT t.id FROM sourcing.shown_products t))
    ), found AS MATERIALIZED (
        SELECT p.* FROM offered p
        WHERE (wanted->>'category' IS NULL OR p.category = wanted->>'category')
          AND (wanted->>'available' IS NULL OR p.stock = 'available')
          AND (wanted->>'search' IS NULL
              OR strpos(lower(p.name_ar || ' ' || p.name_en), lower(wanted->>'search')) > 0)
    ), page AS (
        SELECT f.* FROM found f ORDER BY f.name_en, f.id
        LIMIT size OFFSET ((wanted->>'page')::integer - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok',
        'products', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', p.id, 'slug', p.slug, 'nameAr', p.name_ar, 'nameEn', p.name_en,
                'category', p.category, 'unitPriceMinor', p.price_halalas, 'currency', p.currency,
                'minimum', coalesce(m.quantity, 1), 'stock', p.stock,
                -- The first picture that passed the scan. /api/files/{id}?as={store} shows it.
                'pictureId', (SELECT f.id FROM souqak.files_at(p.merchant_id, 'product-picture', p.id) f
                    WHERE f.scan = 'clean' ORDER BY f.position, f.id LIMIT 1))
                -- What a line of this product must name one of. Only products with options have the key.
                || CASE WHEN souqak.has_options(p.id) THEN jsonb_build_object('options', (
                    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'labelAr', goods.label_ar,
                            'labelEn', goods.label_en, 'unitPriceMinor', goods.price_halalas,
                            'stock', CASE WHEN goods.available > 0 THEN 'available' ELSE 'out_of_stock' END)
                        || CASE viewer WHEN 'supplier' THEN jsonb_build_object('available', goods.available) ELSE '{}' END
                        ORDER BY c.position, c.id)
                    FROM souqak.product_combinations c CROSS JOIN LATERAL souqak.sale_line(p.id, c.id) goods
                    WHERE c.product_id = p.id AND c.retired_at IS NULL)) ELSE '{}' END
                || CASE viewer WHEN 'supplier' THEN jsonb_build_object('available', p.on_hand) ELSE '{}' END
                ORDER BY p.name_en, p.id), '[]')
            FROM page p LEFT JOIN sourcing.minimums m ON m.product_id = p.id),
        'total', (SELECT count(*) FROM found),
        'categories', (SELECT coalesce(jsonb_agg(DISTINCT o.category), '[]') FROM offered o))
        || CASE viewer WHEN 'vendor' THEN jsonb_build_object('supplier', sourcing.supplier_view(supplier))
            ELSE '{}' END
    INTO answer;
    RETURN answer;
END
$$;

-- The stores a supplier may start a quote for.
CREATE FUNCTION sourcing.list_traders(wanted jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    size integer := (wanted->>'size')::integer;
    answer jsonb;
BEGIN
    IF NOT souqak.allowed(store, 'supplier.quote.write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH found AS MATERIALIZED (
        SELECT v.trader FROM sourcing.traders_of(store) AS t(id)
        CROSS JOIN LATERAL (SELECT sourcing.trader_view(t.id)) AS v(trader)
        WHERE wanted->>'search' IS NULL OR sourcing.name_matches(v.trader, wanted->>'search')
    ), page AS (
        SELECT f.trader FROM found f ORDER BY f.trader->'name'->>'ar', f.trader->>'id'
        LIMIT size OFFSET ((wanted->>'page')::integer - 1) * size
    )
    SELECT jsonb_build_object('outcome', 'ok',
        'traders', (SELECT coalesce(jsonb_agg(p.trader ORDER BY p.trader->'name'->>'ar', p.trader->>'id'), '[]')
            FROM page p),
        'total', (SELECT count(*) FROM found))
    INTO answer;
    RETURN answer;
END
$$;

-- The minimum order, saved from the supplier's product form. It is a number like the price, so
-- changing it on a product that is published or waiting needs the right to publish as well.
CREATE FUNCTION sourcing.set_minimum(product text, wanted integer, expected bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    item souqak.products%ROWTYPE;
    saved sourcing.minimums%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        OR NOT souqak.may_change_products(store, 'write') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The lock puts two first saves in a row.
    SELECT * INTO item FROM souqak.products p
    WHERE p.id = product AND p.merchant_id = store AND p.archived_at IS NULL FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF (item.published OR item.waiting) AND NOT souqak.may_change_products(store, 'publish') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM sourcing.minimums m WHERE m.product_id = product;
    IF coalesce(saved.quantity, 1) <> wanted THEN
        IF coalesce(saved.revision, 0) <> expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(saved.revision, 0)::text);
        END IF;
        INSERT INTO sourcing.minimums AS m (product_id, quantity) VALUES (product, wanted)
        ON CONFLICT (product_id) DO UPDATE SET quantity = wanted, revision = m.revision + 1
        RETURNING * INTO saved;
        INSERT INTO sourcing.minimum_history (product_id, actor, quantity)
        VALUES (product, souqak.request_user(), wanted);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'quantity', coalesce(saved.quantity, 1),
        'revision', coalesce(saved.revision, 0)::text);
END
$$;

CREATE FUNCTION sourcing.read_minimum(product text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    saved sourcing.minimums%ROWTYPE;
BEGIN
    IF NOT EXISTS (SELECT FROM souqak.stores s WHERE s.id = store AND s.kind = 'supplier')
        OR NOT souqak.catalog_allowed(store, 'read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF NOT EXISTS (SELECT FROM souqak.products p WHERE p.id = product AND p.merchant_id = store) THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    SELECT * INTO saved FROM sourcing.minimums m WHERE m.product_id = product;
    RETURN jsonb_build_object('outcome', 'ok', 'quantity', coalesce(saved.quantity, 1),
        'revision', coalesce(saved.revision, 0)::text);
END
$$;

-- Messages about a quote (2026-12-24-messages.sql). The vendor is always the asking side, so both
-- find the same conversation. A draft is one side's own, so there is nothing to talk about yet.
CREATE FUNCTION messaging.quote_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    answer messaging.subject;
BEGIN
    SELECT NULL::text, q.vendor_id, q.supplier_id,
        CASE WHEN v.active AND s.active THEN 'open' ELSE 'closed' END,
        'عرض السعر ' || upper(q.id), 'Quote ' || upper(q.id)
    INTO answer
    FROM sourcing.quotes q
    JOIN souqak.stores v ON v.id = q.vendor_id
    JOIN souqak.stores s ON s.id = q.supplier_id
    WHERE q.id = ref AND q.state <> 'draft' AND business IN (q.vendor_id, q.supplier_id);
    RETURN answer;
END
$$;
REVOKE ALL ON FUNCTION messaging.quote_subject(text, text, text) FROM PUBLIC;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sourcing FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
    sourcing.change_quote(text,text,text,bigint,uuid,text,jsonb),
    sourcing.read_quote(text,text), sourcing.list_quotes(text,jsonb),
    sourcing.list_products(text,text,jsonb), sourcing.list_traders(jsonb),
    sourcing.set_minimum(text,integer,bigint), sourcing.read_minimum(text)
TO sq_member;

COMMIT;
