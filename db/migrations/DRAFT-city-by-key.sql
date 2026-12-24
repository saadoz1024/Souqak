-- DRAFT: gets its date and its place in db/pilot/migrations.json from the lead.
-- One city is one place, however it is written, and a store may switch its shipping off or ask one price for
-- every place. Apply after the store settings, the orders with their basket (fulfilment) and the store opening,
-- under the same migration owner. The app before this file keeps working: every new column has a default.
BEGIN;

-- ---------------------------------------------------------------- One city, many spellings

-- "الرياض", "Riyadh" and "ar-riyadh" give the same key. A town that is not in the list is compared as before:
-- by its text without marks, capitals and extra spaces. The list is that of lib/cities.ts, and
-- tests/cities.test.ts fails when the two differ.
-- An index remembers the answers of this function. A later file that changes the list must also run
-- REINDEX INDEX souqak.store_zones_one_per_place.
CREATE FUNCTION souqak.city_key(city text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce('{
        "الرياض": "riyadh", "رياض": "riyadh", "ar riyadh": "riyadh", "al riyadh": "riyadh",
        "riyad": "riyadh",
        "جده": "jeddah", "jiddah": "jeddah", "jedda": "jeddah", "jidda": "jeddah",
        "مكه المكرمه": "makkah", "مكه": "makkah", "mecca": "makkah", "makka": "makkah",
        "makkah al mukarramah": "makkah",
        "المدينه المنوره": "madinah", "المدينه": "madinah", "medina": "madinah", "madina": "madinah",
        "al madinah": "madinah", "al madinah al munawwarah": "madinah",
        "الدمام": "dammam", "دمام": "dammam", "ad dammam": "dammam", "al dammam": "dammam",
        "الخبر": "khobar", "al khobar": "khobar", "alkhobar": "khobar", "khubar": "khobar",
        "al khubar": "khobar",
        "الظهران": "dhahran", "al dhahran": "dhahran", "az zahran": "dhahran",
        "الاحساء (الهفوف)": "ahsa", "al ahsa (hofuf)": "ahsa", "الاحساء": "ahsa", "al ahsa": "ahsa",
        "al hasa": "ahsa", "الهفوف": "ahsa", "hofuf": "ahsa", "al hofuf": "ahsa", "al hufuf": "ahsa",
        "الطايف": "taif", "at taif": "taif", "al taif": "taif",
        "بريده": "buraydah", "buraidah": "buraydah", "buraida": "buraydah", "buraydh": "buraydah",
        "تبوك": "tabuk", "tabouk": "tabuk", "tabook": "tabuk",
        "خميس مشيط": "khamis mushait", "khamis mushayt": "khamis mushait",
        "khamees mushait": "khamis mushait",
        "ابها": "abha",
        "حايل": "hail", "hayel": "hail",
        "الجبيل": "jubail", "al jubail": "jubail", "al jubayl": "jubail", "jubayl": "jubail",
        "ينبع": "yanbu", "ينبع البحر": "yanbu", "yanbu al bahr": "yanbu",
        "نجران": "najran",
        "جازان": "jazan", "جيزان": "jazan", "jizan": "jazan", "gizan": "jazan",
        "الخرج": "kharj", "al kharj": "kharj", "alkharj": "kharj",
        "القطيف": "qatif", "al qatif": "qatif", "al qateef": "qatif", "qateef": "qatif",
        "حفر الباطن": "hafar al batin", "hafr al batin": "hafar al batin",
        "hafar al baten": "hafar al batin", "hafr al baten": "hafar al batin",
        "عنيزه": "unayzah", "unaizah": "unayzah", "unaiza": "unayzah", "onaizah": "unayzah",
        "onaiza": "unayzah",
        "عرعر": "arar",
        "سكاكا": "sakaka", "sakakah": "sakaka",
        "الباحه": "bahah", "al bahah": "bahah", "al baha": "bahah", "baha": "bahah",
        "بيشه": "bisha", "bishah": "bisha",
        "القريات": "qurayyat", "al qurayyat": "qurayyat", "qurayat": "qurayyat", "gurayat": "qurayyat",
        "al gurayat": "qurayyat",
        "راس تنوره": "ras tanura", "ras tanurah": "ras tanura", "ras tannurah": "ras tanura",
        "سيهات": "saihat", "sayhat": "saihat",
        "بقيق": "abqaiq", "buqayq": "abqaiq", "buqaiq": "abqaiq",
        "الخفجي": "khafji", "al khafji": "khafji",
        "الدرعيه": "diriyah", "ad diriyah": "diriyah", "al diriyah": "diriyah",
        "المجمعه": "majmaah", "al majmaah": "majmaah",
        "الزلفي": "zulfi", "al zulfi": "zulfi", "az zulfi": "zulfi",
        "الدوادمي": "dawadmi", "al dawadmi": "dawadmi", "ad dawadmi": "dawadmi",
        "شقراء": "shaqra", "شقرا": "shaqra",
        "عفيف": "afif",
        "وادي الدواسر": "wadi ad dawasir", "wadi al dawasir": "wadi ad dawasir",
        "wadi dawasir": "wadi ad dawasir",
        "الرس": "rass", "ar rass": "rass", "al rass": "rass",
        "رابغ": "rabigh",
        "القنفذه": "qunfudhah", "al qunfudhah": "qunfudhah", "al qunfudah": "qunfudhah",
        "العلا": "ula", "alula": "ula", "al ula": "ula",
        "املج": "umluj",
        "الوجه": "wajh", "al wajh": "wajh",
        "ضباء": "duba", "ضبا": "duba", "dhuba": "duba",
        "تيماء": "tayma", "تيما": "tayma", "taima": "tayma",
        "دومه الجندل": "dumat al jandal", "domat al jandal": "dumat al jandal",
        "طريف": "turaif", "turayf": "turaif",
        "رفحاء": "rafha", "رفحا": "rafha",
        "صبيا": "sabya", "sabia": "sabya",
        "صامطه": "samtah", "samta": "samtah",
        "محايل عسير": "muhayil", "muhayil aseer": "muhayil", "محايل": "muhayil", "mahayel": "muhayil",
        "mahayel aseer": "muhayil",
        "النماص": "namas", "al namas": "namas", "an namas": "namas",
        "شروره": "sharurah", "sharura": "sharurah"
    }'::jsonb ->> typed.folded, typed.folded)
    FROM (SELECT souqak.search_text(translate(translate(city, '''’‘`', ''), '-‐‑–', '    ')) AS folded) typed
$$;

-- Two prices for one city would let chance decide. A store that has the same city under two spellings must say
-- itself which price holds: nothing is deleted or joined here.
DO $$
DECLARE
    doubled bigint;
BEGIN
    SELECT count(*) INTO doubled FROM (SELECT 1 FROM souqak.store_zones z
        GROUP BY z.merchant_id, z.country, souqak.city_key(coalesce(z.city, '')) HAVING count(*) > 1) d;
    IF doubled > 0 THEN
        RAISE EXCEPTION '% shipping zones are in one store twice, under two spellings of one city', doubled
            USING HINT = 'Ask each store which price holds and delete the other zone, then run this file again.';
    END IF;
END
$$;
DROP INDEX souqak.store_zones_one_per_place;
CREATE UNIQUE INDEX store_zones_one_per_place
    ON souqak.store_zones (merchant_id, country, souqak.city_key(coalesce(city, '')));

-- ---------------------------------------------------------------- Shipping on or off, and one price for all

ALTER TABLE souqak.store_shipping
    -- Off: the store sends nothing. Every order is sent, so nobody can order from it until it is on again.
    ADD COLUMN enabled boolean NOT NULL DEFAULT true,
    -- zone: each zone has its price. flat: one price in every active zone. The zones say where in both cases.
    ADD COLUMN pricing text NOT NULL DEFAULT 'zone' CHECK (pricing IN ('zone', 'flat')),
    ADD COLUMN flat_minor bigint CHECK (flat_minor BETWEEN 0 AND 9007199254740991),
    ADD CONSTRAINT store_shipping_flat_price CHECK (pricing <> 'flat' OR flat_minor IS NOT NULL);

-- Three functions learn it. The rest of each stays exactly as it was reviewed.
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

SELECT service_private.teach('souqak.setting_rule(text)',
    '''days_from'', ''days_to'', ''confirm_first'', ''notify_customer''',
    '''days_from'', ''days_to'', ''confirm_first'', ''notify_customer'',
                ''enabled'', ''pricing'', ''flat_minor''');

SELECT service_private.teach('souqak.shipping_options(text,text,text,bigint,bigint)',
    'souqak.search_text(z.city) = souqak.search_text(to_city)', 'souqak.city_key(z.city) = souqak.city_key(to_city)');
-- A company with its own price keeps it. The store's one price stands where the price of the zone stood.
SELECT service_private.teach('souqak.shipping_options(text,text,text,bigint,bigint)',
    'ELSE zone.price_minor END,', 'WHEN g.pricing = ''flat'' THEN g.flat_minor
            ELSE zone.price_minor END,');
SELECT service_private.teach('souqak.shipping_options(text,text,text,bigint,bigint)',
    'WHERE g.max_grams IS NULL OR grams <= g.max_grams',
    'WHERE g.enabled IS NOT FALSE AND (g.max_grams IS NULL OR grams <= g.max_grams)');

-- A store can send something when shipping is on and one of its areas is in Saudi Arabia.
SELECT service_private.teach('service_private.shipping_ready(text)', 'z.active AND z.country = ''SA'')',
    'z.active AND z.country = ''SA'')
        AND NOT EXISTS (SELECT FROM souqak.store_shipping s WHERE s.merchant_id = store AND NOT s.enabled)');

DROP FUNCTION service_private.teach(regprocedure, text, text);

-- From the store settings migration: the city by its key, shipping switched off, one price for all.
-- The function with the basket (fulfilment) asks this one first, so it needs no change.
CREATE OR REPLACE FUNCTION souqak.delivery_quote(store text, service text, address jsonb)
RETURNS TABLE (price_minor bigint, expected_on date)
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    base record;
    general souqak.store_shipping;
    zone_price bigint;
BEGIN
    SELECT * INTO base FROM souqak.delivery_quote_without_settings(store, service, address);
    IF NOT FOUND THEN RETURN; END IF;
    -- A store without a line here never changed its shipping: it is on.
    SELECT s.* INTO general FROM souqak.store_shipping s WHERE s.merchant_id = store;
    IF NOT general.enabled THEN RETURN; END IF;
    price_minor := base.price_minor;
    expected_on := base.expected_on;
    IF EXISTS (SELECT FROM souqak.store_zones z WHERE z.merchant_id = store AND z.active) AND address IS NOT NULL THEN
        SELECT z.price_minor INTO zone_price FROM souqak.store_zones z
        WHERE z.merchant_id = store AND z.active AND z.country = address->>'country'
          AND (z.city IS NULL OR souqak.city_key(z.city) = souqak.city_key(address->>'city'))
        ORDER BY z.city NULLS LAST LIMIT 1;
        IF NOT FOUND THEN RETURN; END IF;
        IF service = 'standard' THEN price_minor := zone_price; END IF;
    END IF;
    IF service = 'standard' THEN
        IF general.pricing = 'flat' THEN price_minor := general.flat_minor; END IF;
        IF general.days_to IS NOT NULL THEN
            expected_on := (now() AT TIME ZONE 'Asia/Riyadh')::date + general.days_to::integer;
        END IF;
    END IF;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION souqak.city_key(text) FROM PUBLIC;
COMMIT;
