-- A vendor opens the store themself. Souqak's approval makes a store that is not open: its owner can do
-- everything, shoppers see nothing of it (Saad, 23 December 2026). Apply after the required documents, under
-- the same migration owner.
--
-- Two facts say whether shoppers see a store, and they never change each other:
--   active    Souqak's: false stops the store, whatever the vendor does
--   is_open   the vendor's: true once they opened it. There is no way back yet
-- A store from before this file was already open to shoppers, so it counts as open. Only approval makes a store
-- that is not.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('vendor.store.open', 'business');

ALTER TABLE souqak.stores ADD COLUMN is_open boolean NOT NULL DEFAULT true;

-- Every reader for shoppers and guests goes through this view: products, search, store page, website, basket, orders.
CREATE OR REPLACE VIEW souqak.open_shops AS
    SELECT s.id FROM souqak.stores s WHERE s.active AND s.is_open AND s.kind = 'vendor';

-- Five functions learn it. The rest of each stays exactly as it was reviewed.
-- Only for this file, and gone at its end. The migration owner may not make temporary functions.
CREATE FUNCTION service_private.teach(target regprocedure, place text, new_text text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    before text := pg_get_functiondef(target);
BEGIN
    IF (length(before) - length(replace(before, place, ''))) / length(place) <> 1 THEN
        RAISE EXCEPTION 'Unexpected text in %', target;
    END IF;
    EXECUTE replace(before, place, new_text);
END
$$;

SELECT service_private.teach('service_private.create_business(service_private.applications)',
    'INSERT INTO souqak.stores (id, active, kind, label, opened_at)',
    'INSERT INTO souqak.stores (id, active, kind, label, opened_at, is_open)');
SELECT service_private.teach('service_private.create_business(service_private.applications)',
    'a.steps->''store''->>''name'', clock_timestamp());',
    'a.steps->''store''->>''name'',
        CASE WHEN a.kind <> ''vendor'' THEN clock_timestamp() END, a.kind <> ''vendor'');');

-- Investors read the stores themselves, not the view.
SELECT service_private.teach('souqak.investor_listed(text)', 's.active AND s.kind = ''vendor''',
    's.active AND s.is_open AND s.kind = ''vendor''');

-- Checkout takes only addresses in Saudi Arabia, so a store can send something when one of its areas is there.
CREATE FUNCTION service_private.shipping_ready(store text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (SELECT FROM souqak.store_zones z WHERE z.merchant_id = store AND z.active AND z.country = 'SA')
$$;
SELECT service_private.teach('service_private.setup_progress(text)', '''details'', entered ? ''store'',',
    '''details'', entered ? ''store'',
        ''shipping'', service_private.shipping_ready(owner_id),');

-- The editor says "published, but shoppers do not see it yet". Who may only write the website reads no opening,
-- so the yes or no comes with the website itself.
SELECT service_private.teach('souqak.read_site_page(text,text)', '''live'', (SELECT l.revision::text',
    '''open'', EXISTS (SELECT FROM souqak.open_shops s WHERE s.id = owner_id),
        ''live'', (SELECT l.revision::text');
SELECT service_private.teach('souqak.publish_site_page(text,text,bigint,bigint)', '''revision'', expected::text);',
    '''revision'', expected::text,
            ''open'', EXISTS (SELECT FROM souqak.open_shops s WHERE s.id = owner_id));');
SELECT service_private.teach('souqak.publish_site_page(text,text,bigint,bigint)', '''store'', first_page::text);',
    '''store'', first_page::text,
        ''open'', EXISTS (SELECT FROM souqak.open_shops s WHERE s.id = owner_id));');

DROP FUNCTION service_private.teach(regprocedure, text, text);

-- What a store still needs before it can open, in the order a page shows it.
CREATE FUNCTION service_private.opening_missing(store text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(c.name ORDER BY c.position) FILTER (WHERE NOT c.done), '[]')
    FROM (VALUES
        (1, 'application', EXISTS (SELECT FROM service_private.applications a
            WHERE a.store_id = store AND a.status = 'approved')),
        (2, 'website', EXISTS (SELECT FROM appearance_private.site_live l
            WHERE l.merchant_id = store AND l.page = 'home')),
        (3, 'product', EXISTS (SELECT FROM souqak.products p WHERE p.merchant_id = store AND p.published)),
        (4, 'shipping', service_private.shipping_ready(store)),
        -- A plan that was stopped lasts until its last day. Nothing has to run on that day for it to end here.
        (5, 'plan', EXISTS (SELECT FROM money.subscriptions x WHERE x.merchant_id = store AND NOT x.ended
            AND NOT (x.stops AND x.period_end <= (now() AT TIME ZONE 'Asia/Riyadh')::date)))
    ) AS c(position, name, done)
$$;

CREATE FUNCTION service_private.opening_view(store text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('open', s.active AND s.is_open, 'openedAt', service_private.utc(s.opened_at),
        'missing', CASE WHEN s.is_open THEN '[]' ELSE service_private.opening_missing(s.id) END)
    FROM souqak.stores s WHERE s.id = store
$$;

CREATE FUNCTION service_private.read_opening(owner_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.setup.read') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'opening', service_private.opening_view(owner_id));
END
$$;

CREATE FUNCTION service_private.open_store(owner_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    absent jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'vendor.store.open') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    -- First this lock, then the shared one of may_change_store. The other way round, two people who open the
    -- store at the same moment would each wait for the other. Products are published under a lock of the same row.
    PERFORM 1 FROM souqak.stores s WHERE s.id = owner_id FOR NO KEY UPDATE;
    -- Asked again under the lock. It is false for a store that Souqak stopped.
    IF NOT souqak.may_change_store(owner_id, 'vendor.store.open') THEN
        RETURN '{"outcome":"denied"}';
    END IF;
    IF NOT (SELECT s.is_open FROM souqak.stores s WHERE s.id = owner_id) THEN
        absent := service_private.opening_missing(owner_id);
        IF absent <> '[]' THEN
            RETURN jsonb_build_object('outcome', 'not_ready', 'missing', absent);
        END IF;
        UPDATE souqak.stores s SET is_open = true, opened_at = clock_timestamp() WHERE s.id = owner_id;
        PERFORM souqak.add_setting_line(owner_id, 'opening', owner_id, 'open', 1, '{}');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'opening', service_private.opening_view(owner_id));
END
$$;

REVOKE ALL ON FUNCTION service_private.shipping_ready(text), service_private.opening_missing(text),
    service_private.opening_view(text), service_private.read_opening(text), service_private.open_store(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION service_private.read_opening(text), service_private.open_store(text) TO sq_app;

COMMIT;
