-- The basket, the holds and the order name the combination. The functions replaced below are the ones
-- of the orders and people-lists migrations with option_id added: compare them when those change.
-- Apply after the product options migration, under the same owner.
BEGIN;

-- One line for each combination. NULL is one value here, so a product without options has one line.
ALTER TABLE souqak.shopper_items ADD COLUMN option_id text,
    DROP CONSTRAINT shopper_items_pkey,
    ADD CONSTRAINT shopper_items_line UNIQUE NULLS NOT DISTINCT (account_id, slug, option_id);

ALTER TABLE inventory.basket_stock_holds ADD COLUMN option_id text;
DROP INDEX inventory.basket_stock_held_product, inventory.basket_stock_held_slug;
CREATE UNIQUE INDEX basket_stock_held_product ON inventory.basket_stock_holds (account_id, product_id, option_id)
    NULLS NOT DISTINCT WHERE NOT released;
CREATE UNIQUE INDEX basket_stock_held_slug ON inventory.basket_stock_holds (account_id, slug, option_id)
    NULLS NOT DISTINCT WHERE NOT released;

-- A quantity is taken only of something that can be named: a live combination of this product, or the
-- product itself when it has no options. Lines that were there before stay and can always be removed.
CREATE FUNCTION souqak.require_option_in_basket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW.quantity IS NULL OR (TG_OP = 'UPDATE' AND NEW.quantity IS NOT DISTINCT FROM OLD.quantity) THEN
        RETURN NEW;
    END IF;
    IF NEW.option_id IS NULL AND souqak.has_options(NEW.product_id) THEN
        RAISE EXCEPTION 'This product is sold in options: name one' USING ERRCODE = 'SQ010';
    END IF;
    IF NEW.option_id IS NOT NULL AND NOT EXISTS (SELECT FROM souqak.product_combinations c
        WHERE c.id = NEW.option_id AND c.product_id = NEW.product_id AND c.retired_at IS NULL) THEN
        RAISE EXCEPTION 'This option is not on sale' USING ERRCODE = 'SQ011';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER require_option_in_basket BEFORE INSERT OR UPDATE ON souqak.shopper_items
    FOR EACH ROW EXECUTE FUNCTION souqak.require_option_in_basket();

-- The one word for a line of the basket and of the order, from the answer of sale_line. Words only: the
-- number in stock is the store's business. choose: the product got options after it was put in the basket.
CREATE FUNCTION souqak.line_word(state text, available bigint, quantity integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN $1 IS NULL OR $1 = 'gone' THEN 'unavailable'
                WHEN $1 = 'choose' THEN 'choose'
                WHEN $2 IS NULL THEN 'unknown'
                WHEN $2 < 1 THEN 'out-of-stock'
                WHEN $2 < $3 THEN 'insufficient'
                ELSE 'sufficient' END
$$;
REVOKE ALL ON FUNCTION souqak.line_word(text,bigint,integer) FROM PUBLIC;

-- The signed-in shopper's lines that name a combination, with its own price and words. availability is
-- NULL for a line without a quantity. The prices are NULL when the combination is no longer on sale.
CREATE FUNCTION souqak.shopper_basket_option_lines()
RETURNS TABLE(slug text, option_id text, availability text, price_halalas bigint, original_halalas bigint,
    label_ar text, label_en text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, i.option_id,
        CASE WHEN i.quantity IS NOT NULL THEN souqak.line_word(goods.state, goods.available, i.quantity) END,
        CASE WHEN goods.state <> 'gone' THEN goods.price_halalas END,
        CASE WHEN goods.state <> 'gone' THEN greatest(goods.original_halalas, goods.price_halalas) END,
        goods.label_ar, goods.label_en
    FROM souqak.shopper_items i
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    CROSS JOIN LATERAL souqak.sale_line(i.product_id, i.option_id) goods
    WHERE i.account_id = souqak.shopper_id() AND i.option_id IS NOT NULL
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

-- Lines with an option are answered by shopper_basket_option_lines.
CREATE OR REPLACE FUNCTION souqak.shopper_basket_availability()
RETURNS TABLE(slug text, availability text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT i.slug, souqak.line_word(goods.state, goods.available, i.quantity)
    FROM souqak.shopper_items i
    JOIN souqak.shopper_catalog c USING (slug, product_id, merchant_id)
    JOIN pg_catalog.pg_roles r ON r.rolname = session_user
    CROSS JOIN LATERAL souqak.sale_line(i.product_id, NULL) goods
    WHERE i.account_id = souqak.shopper_id() AND i.quantity IS NOT NULL AND i.option_id IS NULL
      AND pg_has_role(session_user, 'sq_shopper', 'USAGE')
      AND NOT r.rolsuper AND NOT r.rolbypassrls
      AND NOT pg_has_role(session_user, current_user, 'MEMBER')
$$;

-- The older gate calls this without the last argument: it holds the product itself.
DROP FUNCTION inventory.hold_stock(text,text,text,text,bigint,integer,uuid);
CREATE FUNCTION inventory.hold_stock(
    account text, merchant text, product text, listing text, expected bigint, units integer, attempt uuid, choice text DEFAULT NULL
)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    actual bigint;
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF attempt IS NULL OR (expected >= 0 AND units BETWEEN 1 AND 99) IS NOT TRUE
       OR (product COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE
       OR (listing COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') IS NOT TRUE THEN
        RETURN 'invalid';
    END IF;

    -- Basket writes take this row first. Serialize new requests per account
    -- and compare the winning persisted revision after taking the lock.
    SELECT b.revision INTO actual FROM souqak.shopper_baskets b
    WHERE b.account_id = account FOR NO KEY UPDATE;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt FOR SHARE;
    IF FOUND THEN
        IF (prior.merchant_id, prior.product_id, prior.slug, prior.basket_revision, prior.quantity,
            prior.option_id)
           IS DISTINCT FROM (merchant, product, listing, expected, units, choice) THEN
            RETURN 'conflict';
        END IF;
        RETURN CASE WHEN prior.released THEN 'released' ELSE 'reserved' END;
    END IF;

    IF actual IS DISTINCT FROM expected THEN
        RETURN 'stale';
    END IF;
    -- Checkout takes the same basket lock before accepting the order. Check
    -- after replay and revision validation so existing outcomes stay stable.
    IF EXISTS (
        SELECT FROM inventory.checkout_orders o
        WHERE o.account_id = account AND o.merchant_id = merchant AND o.basket_revision = expected
    ) THEN
        RETURN 'conflict';
    END IF;

    PERFORM 1 FROM souqak.shopper_items i
    WHERE i.account_id = account AND i.slug = listing AND i.product_id = product
      AND i.merchant_id = merchant AND i.quantity = units AND i.option_id IS NOT DISTINCT FROM choice FOR SHARE;
    IF NOT FOUND THEN
        RETURN 'stale';
    END IF;

    PERFORM 1 FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
    WHERE p.id = product AND p.merchant_id = merchant AND p.slug = listing
      AND p.published FOR SHARE OF p, s;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;

    IF EXISTS (
        SELECT FROM inventory.basket_stock_holds h
        WHERE h.account_id = account AND NOT h.released AND (h.slug = listing OR h.product_id = product)
          AND h.option_id IS NOT DISTINCT FROM choice
    ) THEN
        RETURN 'conflict';
    END IF;

    IF choice IS NULL THEN
        -- Spend one revision now and keep another for this hold's release.
        UPDATE inventory.stock st
        SET held = st.held + units, hold_count = st.hold_count + 1, revision = st.revision + 1
        WHERE st.product_id = product AND st.merchant_id = merchant AND st.on_hand - st.held >= units
          AND 9223372036854775807 - st.revision - st.hold_count >= 2;
        IF NOT FOUND THEN
            RETURN 'unavailable';
        END IF;
    ELSIF (SELECT l.state FROM souqak.sale_line(product, choice) l) <> 'ok'
        OR souqak.move_option_stock(choice, units, 'hold') <> 'ok' THEN
        RETURN 'unavailable';
    END IF;

    INSERT INTO inventory.basket_stock_holds
        (account_id, request_key, product_id, merchant_id, slug, basket_revision, quantity, option_id)
    VALUES (account, attempt, product, merchant, listing, expected, units, choice);
    RETURN 'reserved';
END
$$;

CREATE OR REPLACE FUNCTION inventory.release_stock(account text, merchant text, attempt uuid)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    prior inventory.basket_stock_holds%ROWTYPE;
BEGIN
    IF attempt IS NULL THEN
        RETURN 'invalid';
    END IF;

    SELECT * INTO prior FROM inventory.basket_stock_holds h
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'unavailable';
    END IF;
    IF prior.released THEN
        RETURN 'released';
    END IF;

    -- A hard-deleted product can have no stock row. Keep the retired hold,
    -- and never restore its count to a listing that inherited the slug.
    IF prior.option_id IS NOT NULL THEN
        -- 'gone': the product was deleted, and its combinations with it.
        PERFORM souqak.move_option_stock(prior.option_id, prior.quantity, 'release');
    ELSE
        UPDATE inventory.stock st
        SET held = st.held - prior.quantity, hold_count = st.hold_count - 1, revision = st.revision + 1
        WHERE st.product_id = prior.product_id AND st.merchant_id = prior.merchant_id;
    END IF;
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt;
    RETURN 'released';
END
$$;

CREATE OR REPLACE FUNCTION inventory.spend_stock(account text, merchant text, attempt uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    sold inventory.basket_stock_holds%ROWTYPE;
BEGIN
    UPDATE inventory.basket_stock_holds h SET released = true
    WHERE h.account_id = account AND h.request_key = attempt AND h.merchant_id = merchant AND NOT h.released
    RETURNING * INTO sold;
    IF FOUND AND sold.option_id IS NOT NULL THEN
        IF souqak.move_option_stock(sold.option_id, sold.quantity, 'sell') <> 'ok' THEN
            RAISE EXCEPTION 'The held stock is gone';
        END IF;
        RETURN;
    END IF;
    IF FOUND THEN
        UPDATE inventory.stock st
        SET on_hand = st.on_hand - sold.quantity, held = st.held - sold.quantity,
            hold_count = st.hold_count - 1, revision = st.revision + 1
        WHERE st.product_id = sold.product_id AND st.merchant_id = sold.merchant_id;
    END IF;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The held stock is gone';
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION souqak.restock_cancelled_part() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    FOR item IN
        SELECT * FROM souqak.shopper_order_lines l
        WHERE l.order_id = NEW.order_id AND l.merchant_id = NEW.merchant_id ORDER BY l.product_id, l.option_id
    LOOP
        IF item.option_id IS NOT NULL THEN
            -- A combination that was deleted since has no count to return to.
            PERFORM souqak.move_option_stock(item.option_id, item.quantity, 'return');
        ELSE
            UPDATE inventory.stock st SET on_hand = st.on_hand + item.quantity, revision = st.revision + 1
            WHERE st.product_id = item.product_id AND st.merchant_id = item.merchant_id;
        END IF;
    END LOOP;
    RETURN NULL;
END
$$;

-- choice->'lines' names the ticked lines as {slug, optionId}, with optionId null for a product without
-- options. Left out: the whole basket. A product is never enough to choose one of its options.
CREATE FUNCTION souqak.is_ticked(choice jsonb, slug text, option_id text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN choice->'lines' IS NULL
        OR choice->'lines' @> jsonb_build_array(jsonb_build_object('slug', slug, 'optionId', option_id));
END
$$;

CREATE OR REPLACE FUNCTION souqak.checkout_quote(person text, new_id text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    lines jsonb;
    for_sale boolean;
    coupon jsonb;
    stores jsonb;
    quote jsonb;
BEGIN
    SELECT jsonb_agg(jsonb_build_object(
            'line', l.line, 'merchantId', l.merchant_id, 'productId', l.product_id, 'slug', l.slug,
            'optionId', l.option_id, 'optionAr', l.label_ar, 'optionEn', l.label_en,
            'nameAr', l.name_ar, 'nameEn', l.name_en, 'quantity', l.quantity,
            'unitPriceMinor', l.price, 'originalPriceMinor', l.original,
            'amountMinor', l.price * l.quantity, 'discountMinor', 0,
            'availability', l.availability) ORDER BY l.merchant_id COLLATE "C", l.line),
        bool_and(l.availability = 'sufficient')
    INTO lines, for_sale
    FROM (
        SELECT row_number() OVER (PARTITION BY i.merchant_id ORDER BY i.slug COLLATE "C", i.option_id COLLATE "C") AS line,
            i.merchant_id, i.product_id, i.slug, i.quantity, p.name_ar, p.name_en,
            i.option_id, goods.label_ar, goods.label_en, goods.price_halalas AS price,
            greatest(goods.original_halalas, goods.price_halalas) AS original,
            souqak.line_word(goods.state, goods.available, i.quantity) AS availability
        FROM souqak.shopper_items i
        LEFT JOIN (souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id)
            ON p.id = i.product_id AND p.merchant_id = i.merchant_id AND p.slug = i.slug AND p.published
        -- The price and the number in stock of exactly what was chosen. No row for a product not on sale.
        LEFT JOIN LATERAL souqak.sale_line(p.id, i.option_id) goods ON p.id IS NOT NULL
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
    ) l;
    IF lines IS NULL THEN
        RETURN NULL;
    END IF;

    IF choice->>'coupon' IS NOT NULL THEN
        coupon := '{"outcome": "unavailable"}';
        IF for_sale AND to_regprocedure('souqak.use_coupon(text,text,jsonb)') IS NOT NULL THEN
            -- For the coupon a line is its place in this list, because it needs one number for all stores.
            coupon := souqak.use_coupon(new_id, choice->>'coupon', (
                SELECT jsonb_agg(jsonb_build_object('line', l.place::text, 'productId', l.item->>'productId',
                    'amountMinor', l.item->'amountMinor') ORDER BY l.place)
                FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(item, place)));
        END IF;
        IF coupon->>'outcome' = 'ok' THEN
            SELECT jsonb_agg(l.item || jsonb_build_object('discountMinor', coalesce(d->'discountMinor', '0'))
                ORDER BY l.place)
            INTO lines
            FROM jsonb_array_elements(lines) WITH ORDINALITY AS l(item, place)
            LEFT JOIN jsonb_array_elements(coupon->'lines') d ON d->>'line' = l.place::text;
        END IF;
    END IF;

    -- A price or a charge that is missing makes the sum null, never zero.
    SELECT jsonb_agg(jsonb_build_object(
        'merchantId', t.merchant_id, 'nameAr', n.name_ar, 'nameEn', n.name_en,
        'couponId', c->>'id', 'couponCode', c->>'code',
        'itemsMinor', t.items, 'savingsMinor', t.savings, 'discountMinor', t.discount,
        'shippingMinor', d.price_minor, 'taxMinor', x.tax,
        'totalMinor', t.items - t.discount + d.price_minor + x.tax,
        'expectedOn', d.expected_on) ORDER BY t.merchant_id COLLATE "C")
    INTO stores
    FROM (
        SELECT l->>'merchantId' AS merchant_id,
            CASE WHEN count(*) = count(l->>'amountMinor') THEN sum((l->>'amountMinor')::bigint) END AS items,
            sum(((l->>'originalPriceMinor')::bigint - (l->>'unitPriceMinor')::bigint)
                * (l->>'quantity')::integer) AS savings,
            sum((l->>'discountMinor')::bigint) AS discount
        FROM jsonb_array_elements(lines) l GROUP BY 1
    ) t
    CROSS JOIN souqak.order_settings setting
    LEFT JOIN LATERAL souqak.delivery_quote(t.merchant_id, choice->>'delivery', choice->'shipTo') d ON true
    CROSS JOIN LATERAL (
        SELECT round((t.items - t.discount + d.price_minor) * setting.tax_basis_points / 10000) AS tax) x
    CROSS JOIN LATERAL souqak.order_store_name(t.merchant_id) n
    LEFT JOIN jsonb_array_elements(coupon->'coupons') c ON c->>'merchantId' = t.merchant_id;

    SELECT jsonb_build_object('currency', 'SAR', 'delivery', choice->'delivery',
            'coupon', coupon - 'lines', 'stores', stores, 'lines', lines)
        || jsonb_object_agg(amount.key, amount.total)
    INTO quote
    FROM (
        SELECT a.key, CASE WHEN count(*) = count(a.value #>> '{}') THEN sum((a.value #>> '{}')::numeric) END AS total
        FROM jsonb_array_elements(stores) s, jsonb_each(s) a WHERE a.key LIKE '%Minor' GROUP BY a.key
    ) amount;
    RETURN quote || jsonb_build_object('review', CASE
        WHEN for_sale AND quote->>'totalMinor' IS NOT NULL AND coalesce(coupon->>'outcome', 'ok') = 'ok'
        THEN encode(sha256(convert_to(quote::text, 'UTF8')), 'hex') END);
END
$$;

CREATE OR REPLACE FUNCTION souqak.finish_order(target text, result text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    ended souqak.shopper_orders%ROWTYPE;
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    UPDATE souqak.shopper_orders o
    SET status = result, paid_at = CASE WHEN result = 'paid' THEN clock_timestamp() END
    WHERE o.id = target RETURNING * INTO ended;
    UPDATE souqak.shopper_order_payments p
    SET status = CASE result WHEN 'paid' THEN 'succeeded' WHEN 'payment_failed' THEN 'failed' ELSE result END,
        ended_at = clock_timestamp()
    WHERE p.order_id = target;

    FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = target ORDER BY l.product_id, l.option_id LOOP
        IF result = 'paid' THEN
            PERFORM inventory.spend_stock(ended.account_id, item.merchant_id, item.hold_key);
        ELSIF inventory.release_stock(ended.account_id, item.merchant_id, item.hold_key) <> 'released' THEN
            RAISE EXCEPTION 'The held stock is gone';
        END IF;
    END LOOP;

    IF result <> 'paid' THEN
        IF ended.coupon_code IS NOT NULL THEN
            PERFORM souqak.release_coupon(target);
        END IF;
        RETURN;
    END IF;

    UPDATE souqak.shopper_order_stores s SET status = 'new' WHERE s.order_id = target;
    -- Only what was bought leaves the basket. Things added meanwhile and saved things stay.
    DELETE FROM souqak.shopper_items i USING souqak.shopper_order_lines l
    WHERE l.order_id = target AND i.account_id = ended.account_id AND i.slug = l.slug
      AND i.option_id IS NOT DISTINCT FROM l.option_id
      AND i.product_id = l.product_id AND i.quantity <= l.quantity AND NOT i.saved;
    UPDATE souqak.shopper_items i SET quantity = CASE WHEN i.quantity > l.quantity THEN i.quantity - l.quantity END
    FROM souqak.shopper_order_lines l
    WHERE l.order_id = target AND i.account_id = ended.account_id AND i.slug = l.slug
      AND i.option_id IS NOT DISTINCT FROM l.option_id
      AND i.product_id = l.product_id AND i.quantity IS NOT NULL;
    UPDATE souqak.shopper_baskets b SET revision = b.revision + 1 WHERE b.account_id = ended.account_id;
END
$$;

CREATE OR REPLACE FUNCTION souqak.expire_unpaid_orders(batch integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    overdue text[];
    target text;
BEGIN
    -- An order that somebody is paying at this moment is skipped, not waited for.
    SELECT coalesce(array_agg(late.id), '{}') INTO overdue FROM (
        SELECT o.id FROM souqak.shopper_orders o
        WHERE o.status = 'awaiting_payment' AND o.held_until <= now()
        ORDER BY o.held_until LIMIT least(greatest(batch, 0), 100) FOR UPDATE SKIP LOCKED) late;
    -- All stock rows first, in product order, because the orders themselves come in time order.
    PERFORM 1 FROM inventory.stock st
    WHERE st.product_id IN (SELECT l.product_id FROM souqak.shopper_order_lines l WHERE l.order_id = ANY(overdue))
    ORDER BY st.product_id FOR NO KEY UPDATE;
    PERFORM 1 FROM souqak.product_combinations c
    WHERE c.id IN (SELECT l.option_id FROM souqak.shopper_order_lines l WHERE l.order_id = ANY(overdue))
    ORDER BY c.product_id, c.id FOR NO KEY UPDATE;
    FOREACH target IN ARRAY overdue LOOP
        PERFORM souqak.finish_order(target, 'expired');
    END LOOP;
    RETURN cardinality(overdue);
END
$$;

CREATE OR REPLACE FUNCTION souqak.place_order(attempt uuid, seen text, choice jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    digest text := encode(sha256(convert_to(jsonb_build_array(seen, choice)::text, 'UTF8')), 'hex');
    addresses jsonb;
    basket bigint;
    prior souqak.shopper_orders%ROWTYPE;
    new_id text;
    quote jsonb;
    answer jsonb;
    item souqak.shopper_order_lines%ROWTYPE;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.checkout.submit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    IF attempt IS NULL OR seen IS NULL THEN
        RETURN jsonb_build_object('outcome', 'invalid');
    END IF;

    -- Basket changes, orders and payments of one person all take this row first.
    SELECT b.revision INTO basket FROM souqak.shopper_baskets b
    WHERE b.account_id = person FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'empty');
    END IF;

    SELECT * INTO prior FROM souqak.shopper_orders o
    WHERE o.account_id = person AND o.request_key = attempt;
    IF FOUND THEN
        IF prior.request_digest <> digest THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(prior.id));
    END IF;

    SELECT * INTO prior FROM souqak.shopper_orders o
    WHERE o.account_id = person AND o.status = 'awaiting_payment' FOR UPDATE;
    IF FOUND AND prior.held_until > clock_timestamp() THEN
        RETURN jsonb_build_object('outcome', 'open', 'order', souqak.order_view(prior.id));
    END IF;

    -- Only now: a repeated request finds its order even after the address was changed or deleted.
    addresses := souqak.order_addresses(choice);
    IF addresses->>'outcome' <> 'ok' THEN
        RETURN addresses;
    END IF;
    choice := choice || jsonb_build_object('shipTo', addresses->'shipTo');

    -- From here on nobody can change a price, hide a product or take a piece. Products come before
    -- stock, as in the stock functions, and both in product order.
    PERFORM 1 FROM souqak.shopper_items i
    JOIN souqak.products p ON p.id = i.product_id JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
    ORDER BY p.id FOR SHARE OF p, s;
    PERFORM 1 FROM inventory.stock st
    WHERE st.product_id IN (
        SELECT i.product_id FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
        UNION SELECT l.product_id FROM souqak.shopper_order_lines l WHERE l.order_id = prior.id)
    ORDER BY st.product_id FOR NO KEY UPDATE;
    PERFORM 1 FROM souqak.product_combinations c
    WHERE c.id IN (
        SELECT i.option_id FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.quantity IS NOT NULL AND souqak.is_ticked(choice, i.slug, i.option_id)
        UNION SELECT l.option_id FROM souqak.shopper_order_lines l WHERE l.order_id = prior.id)
    ORDER BY c.product_id, c.id FOR NO KEY UPDATE;
    IF prior.id IS NOT NULL THEN
        PERFORM souqak.finish_order(prior.id, 'expired');
    END IF;

    LOOP
        new_id := souqak.new_order_id();
        EXIT WHEN NOT EXISTS (SELECT FROM souqak.shopper_orders o WHERE o.id = new_id);
    END LOOP;

    PERFORM souqak.lock_coupon_tries();
    -- Everything in this block is saved together or not at all.
    BEGIN
        quote := souqak.checkout_quote(person, new_id, choice);
        IF quote IS NULL THEN
            RETURN jsonb_build_object('outcome', 'empty');
        END IF;
        IF (quote->>'review' = seen) IS NOT TRUE THEN
            answer := jsonb_build_object('outcome', 'changed',
                'review', quote || jsonb_build_object('deliveries', souqak.checkout_deliveries(quote, choice)));
            RAISE EXCEPTION 'Not what the person saw' USING ERRCODE = 'SQ001';
        END IF;
        IF EXISTS (SELECT FROM jsonb_array_elements(quote->'stores') s
                   WHERE NOT souqak.may_order_from(person, s->>'merchantId')) THEN
            answer := jsonb_build_object('outcome', 'cannot_order');
            RAISE EXCEPTION 'A store does not take orders from this person' USING ERRCODE = 'SQ001';
        END IF;

        INSERT INTO souqak.shopper_orders (id, account_id, request_key, request_digest, basket_revision,
            held_until, delivery, address_id, ship_to, bill_to, coupon_code, items_minor, savings_minor,
            discount_minor, shipping_minor, tax_minor, total_minor)
        SELECT new_id, person, attempt, digest, basket,
            clock_timestamp() + make_interval(mins => setting.hold_minutes), q.delivery,
            (choice->'address'->>'id')::uuid, addresses->'shipTo', addresses->'billTo', quote->'coupon'->'coupons'->0->>'code', q."itemsMinor",
            q."savingsMinor", q."discountMinor", q."shippingMinor", q."taxMinor", q."totalMinor"
        FROM souqak.order_settings setting, jsonb_to_record(quote) AS q(delivery text, "itemsMinor" bigint,
            "savingsMinor" bigint, "discountMinor" bigint, "shippingMinor" bigint, "taxMinor" bigint,
            "totalMinor" bigint);

        INSERT INTO souqak.shopper_order_stores (order_id, merchant_id, store_name_ar, store_name_en,
            coupon_id, coupon_code, items_minor, savings_minor, discount_minor, shipping_minor, tax_minor,
            total_minor, expected_on, placed_at)
        SELECT new_id, s."merchantId", s."nameAr", s."nameEn", s."couponId", s."couponCode", s."itemsMinor",
            s."savingsMinor", s."discountMinor", s."shippingMinor", s."taxMinor", s."totalMinor",
            s."expectedOn", o.placed_at
        FROM souqak.shopper_orders o, jsonb_to_recordset(quote->'stores') AS s("merchantId" text,
            "nameAr" text, "nameEn" text, "couponId" text, "couponCode" text, "itemsMinor" bigint,
            "savingsMinor" bigint, "discountMinor" bigint, "shippingMinor" bigint, "taxMinor" bigint,
            "totalMinor" bigint, "expectedOn" date)
        WHERE o.id = new_id;

        INSERT INTO souqak.shopper_order_lines (order_id, line, merchant_id, product_id, slug, name_ar,
            name_en, quantity, unit_price_minor, original_price_minor, discount_minor, option_id, option_ar, option_en)
        SELECT new_id, l.line, l."merchantId", l."productId", l.slug, l."nameAr", l."nameEn", l.quantity,
            l."unitPriceMinor", l."originalPriceMinor", l."discountMinor", l."optionId", l."optionAr", l."optionEn"
        FROM jsonb_to_recordset(quote->'lines') AS l(line integer, "merchantId" text, "productId" text,
            slug text, "nameAr" text, "nameEn" text, quantity integer, "unitPriceMinor" bigint,
            "originalPriceMinor" bigint, "discountMinor" bigint, "optionId" text, "optionAr" text, "optionEn" text);

        INSERT INTO souqak.shopper_order_payments (order_id, method, amount_minor)
        VALUES (new_id, choice->>'method', (quote->>'totalMinor')::bigint);

        FOR item IN SELECT * FROM souqak.shopper_order_lines l WHERE l.order_id = new_id ORDER BY l.product_id, l.option_id LOOP
            IF inventory.hold_stock(person, item.merchant_id, item.product_id, item.slug, basket,
                item.quantity, item.hold_key, item.option_id) <> 'reserved' THEN
                -- The rows are locked and were checked, so only a hold of the older checkout is left.
                answer := jsonb_build_object('outcome', 'unavailable');
                RAISE EXCEPTION 'Stock cannot be held' USING ERRCODE = 'SQ001';
            END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        -- A changed review also says what a code gives, so it counts like looking.
        PERFORM souqak.note_coupon_try(choice->>'coupon', answer->'review'->'coupon'->>'outcome');
        RETURN answer;
    END;
    RETURN jsonb_build_object('outcome', 'ok', 'order', souqak.order_view(new_id));
END
$$;

CREATE OR REPLACE FUNCTION souqak.set_saved(listing text, wanted boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.request_user();
    found_product record;
    target text;
BEGIN
    IF NOT souqak.shopper_allowed('shopper.saved.own') OR wanted IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- The basket writes the same rows, and waits for the same lock.
    INSERT INTO souqak.shopper_baskets (account_id) VALUES (person) ON CONFLICT DO NOTHING;
    PERFORM 1 FROM souqak.shopper_baskets b WHERE b.account_id = person FOR UPDATE;

    SELECT c.product_id, c.merchant_id, c.legacy_selection INTO found_product
    FROM souqak.shopper_catalog c WHERE c.slug = listing;
    IF wanted THEN
        IF found_product.product_id IS NULL THEN
            RETURN jsonb_build_object('outcome', 'missing', 'field', 'slug');
        END IF;
        target := found_product.product_id;
    ELSE
        -- Also a product that is no longer on sale can be removed.
        target := coalesce((SELECT i.product_id FROM souqak.shopper_items i
            WHERE i.account_id = person AND i.slug = listing LIMIT 1), found_product.product_id);
        DELETE FROM souqak.shopper_items i
        WHERE i.account_id = person AND i.product_id = target AND i.quantity IS NULL;
        UPDATE souqak.shopper_items i SET saved = false
        WHERE i.account_id = person AND i.product_id = target AND i.saved;
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;

    -- By product, so that a changed address of the listing cannot save it twice.
    IF EXISTS (SELECT FROM souqak.shopper_items i
               WHERE i.account_id = person AND i.product_id = target AND i.saved) THEN
        RETURN jsonb_build_object('outcome', 'ok');
    END IF;
    IF (SELECT count(*) FROM souqak.shopper_items i WHERE i.account_id = person AND i.saved) >= 500 THEN
        RETURN jsonb_build_object('outcome', 'full');
    END IF;
    UPDATE souqak.shopper_items i SET saved = true
    WHERE i.account_id = person AND i.slug = (SELECT o.slug FROM souqak.shopper_items o
        WHERE o.account_id = person AND o.product_id = target ORDER BY o.slug = listing DESC, o.slug LIMIT 1)
      -- One row carries the mark: the one without an option when there is one.
      AND i.option_id IS NOT DISTINCT FROM (SELECT o.option_id FROM souqak.shopper_items o
          WHERE o.account_id = person AND o.product_id = target AND o.slug = i.slug
          ORDER BY o.option_id NULLS FIRST LIMIT 1);
    IF NOT FOUND THEN
        INSERT INTO souqak.shopper_items
            (account_id, slug, quantity, saved, product_id, merchant_id, legacy_selection)
        VALUES (person, listing, NULL, true, target, found_product.merchant_id, found_product.legacy_selection)
        ON CONFLICT (account_id, slug, option_id) DO NOTHING;
        -- The basket still holds another product under this address.
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'used');
        END IF;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

REVOKE ALL ON FUNCTION souqak.is_ticked(jsonb,text,text), souqak.require_option_in_basket(), souqak.shopper_basket_option_lines(),
    inventory.hold_stock(text,text,text,text,bigint,integer,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.shopper_basket_option_lines() TO sq_shopper;

COMMIT;
