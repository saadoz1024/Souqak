-- DRAFT, never applied yet. The lead gives it its number, and only then it goes into db/pilot/migrations.json.
-- Apply after 2027-01-10-01, which makes the role sq_payments, under the same migration owner.
--
-- The shopper's account: a name for each address, a picture of the person, and the ways to pay that the
-- payment company keeps for them.
--
-- add_address, change_address and address_fields are NOT replaced here, but wrapped: the short code of the
-- National Address goes into them (T2.8), and the later of two replacements would undo the first one. Only
-- address_book is replaced.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES ('shopper.payment-method.own', 'shopper');

---------------------------------------------------------------------------------------------------
-- A name per address.

ALTER TABLE souqak.shopper_addresses
    -- "Home", "Office". For the person alone: no order keeps it and no store sees it, so it changes no version.
    ADD COLUMN label text CHECK (btrim(label) <> '' AND length(label) <= 40);

-- As in 2026-12-24-14, with the name.
CREATE OR REPLACE FUNCTION souqak.address_book(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(souqak.address_fields(a) || jsonb_build_object(
        'id', a.id, 'revision', a.revision::text, 'isDefault', a.is_default, 'label', a.label)
        ORDER BY a.is_default DESC, a.added_at DESC, a.id), '[]')
    FROM souqak.shopper_addresses a WHERE a.account_id = person
$$;

CREATE FUNCTION souqak.add_named_address(new_id uuid, fields jsonb, make_default boolean, name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    -- The same lock as inside, taken first, so that two clicks of one key wait for each other here.
    person text := souqak.hold_shopper('shopper.address.own');
    before souqak.shopper_addresses%ROWTYPE;
    answer jsonb;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO before FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = new_id;
    IF FOUND THEN
        IF before.label IS DISTINCT FROM name THEN
            RETURN jsonb_build_object('outcome', 'used', 'revision', before.revision::text);
        END IF;
        RETURN souqak.add_address(new_id, fields, make_default);
    END IF;
    answer := souqak.add_address(new_id, fields, make_default);
    IF answer->>'outcome' IS DISTINCT FROM 'ok' OR name IS NULL THEN
        RETURN answer;
    END IF;
    UPDATE souqak.shopper_addresses a SET label = name WHERE a.account_id = person AND a.id = new_id;
    RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
END
$$;

CREATE FUNCTION souqak.edit_named_address(target uuid, expected bigint, fields jsonb, make_default boolean, name text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.address.own');
    answer jsonb;
BEGIN
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    answer := souqak.change_address(target, expected, 'edit', fields, make_default);
    IF answer->>'outcome' IS DISTINCT FROM 'ok' THEN
        RETURN answer;
    END IF;
    UPDATE souqak.shopper_addresses a SET label = name
    WHERE a.account_id = person AND a.id = target AND a.label IS DISTINCT FROM name;
    RETURN jsonb_build_object('outcome', 'ok', 'addresses', souqak.address_book(person));
END
$$;

---------------------------------------------------------------------------------------------------
-- The picture of the person, through shared files. Its one record is the account, so there is one picture.

-- No screen shows a shopper's picture to anybody else, so nobody else may open it.
CREATE FUNCTION souqak.profile_picture_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT store_id IS NULL AND souqak.shopper_allowed('shopper.profile.own')
        AND CASE WHEN parent IS NULL THEN step = 'add'
                 ELSE parent = souqak.request_user() AND step IN ('add', 'change', 'read') END
$$;

INSERT INTO souqak.file_purposes
    (name, owner_kind, media_types, max_bytes, max_files, max_total_bytes, max_owner_bytes, min_side,
     read_permissions, write_permissions, gate, public) VALUES
    ('profile-picture', 'person', '{image/jpeg,image/png}', 5242880, 1, NULL, 52428800, 200,
        '{shopper.profile.own}', '{shopper.profile.own}', 'souqak.profile_picture_files', false);

---------------------------------------------------------------------------------------------------
-- Ways to pay that the payment company keeps. Souqak keeps the company's name for the card and what the
-- person needs to tell their cards apart. NEVER a card number, a name on the card or a security code.

CREATE TABLE souqak.payment_methods (
    account_id text NOT NULL REFERENCES souqak.identities ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    is_default boolean NOT NULL,
    added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    company text NOT NULL CHECK (company COLLATE "C" ~ '^[a-z][a-z0-9-]{0,39}$'),
    -- With it only this company can charge. No answer of the app ever holds it. Digits alone could be a card number.
    token text NOT NULL CHECK (length(token) BETWEEN 1 AND 200 AND token COLLATE "C" !~ '^[0-9][0-9 -]{10,}$'),
    brand text NOT NULL CHECK (brand IN ('mada', 'visa', 'mastercard', 'amex', 'other')),
    last_four text NOT NULL CHECK (last_four COLLATE "C" ~ '^[0-9]{4}$'),
    -- The last month in which it works, such as 2028-05.
    expires text NOT NULL CHECK (expires COLLATE "C" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
    PRIMARY KEY (account_id, id),
    UNIQUE (company, token)
);
CREATE UNIQUE INDEX payment_methods_one_default ON souqak.payment_methods (account_id) WHERE is_default;
CREATE TRIGGER record_payment_method_history AFTER INSERT OR UPDATE OR DELETE ON souqak.payment_methods
    FOR EACH ROW EXECUTE FUNCTION souqak.record_shopper_history('payment-method', 'id');

-- Removed here, but the company still has it. It is asked to forget it, whoever removed it: the person, or
-- the end of the account.
CREATE TABLE souqak.payment_methods_to_forget (
    company text NOT NULL,
    token text NOT NULL,
    removed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (company, token)
);
CREATE FUNCTION souqak.forget_payment_method() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    INSERT INTO souqak.payment_methods_to_forget (company, token) VALUES (OLD.company, OLD.token)
    ON CONFLICT DO NOTHING;
    RETURN NULL;
END
$$;
CREATE TRIGGER forget_payment_method AFTER DELETE ON souqak.payment_methods
    FOR EACH ROW EXECUTE FUNCTION souqak.forget_payment_method();

-- The default first, then the newest. Without the token.
CREATE FUNCTION souqak.payment_methods_of(person text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'revision', m.revision::text, 'isDefault', m.is_default, 'company', m.company,
        'brand', m.brand, 'lastFour', m.last_four, 'expires', m.expires)
        ORDER BY m.is_default DESC, m.added_at DESC, m.id), '[]')
    FROM souqak.payment_methods m WHERE m.account_id = person
$$;

CREATE FUNCTION souqak.read_payment_methods() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN souqak.shopper_allowed('shopper.payment-method.own')
        THEN jsonb_build_object('outcome', 'ok', 'methods', souqak.payment_methods_of(souqak.request_user()))
        ELSE jsonb_build_object('outcome', 'denied') END
$$;

-- default or remove, on the version that the person saw. Answers with the whole list, because removing the
-- default makes the newest one left the default.
CREATE FUNCTION souqak.change_payment_method(target uuid, expected bigint, step text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text := souqak.hold_shopper('shopper.payment-method.own');
    saved souqak.payment_methods%ROWTYPE;
BEGIN
    IF person IS NULL OR step IS NULL OR step NOT IN ('default', 'remove') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM souqak.payment_methods m WHERE m.account_id = person AND m.id = target;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    ELSIF saved.revision IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', saved.revision::text);
    END IF;
    IF step = 'remove' THEN
        DELETE FROM souqak.payment_methods m WHERE m.account_id = person AND m.id = target;
        IF saved.is_default THEN
            UPDATE souqak.payment_methods m SET is_default = true
            WHERE m.account_id = person AND m.id = (
                SELECT n.id FROM souqak.payment_methods n WHERE n.account_id = person
                ORDER BY n.added_at DESC, n.id LIMIT 1);
        END IF;
    ELSIF NOT saved.is_default THEN
        UPDATE souqak.payment_methods m SET is_default = false WHERE m.account_id = person AND m.is_default;
        UPDATE souqak.payment_methods m SET is_default = true WHERE m.account_id = person AND m.id = target;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'methods', souqak.payment_methods_of(person));
END
$$;

-- After a payment whose shopper asked the company to keep the card. The buyer comes from the order, so a
-- token can never land in the account of somebody else. The same card again only gets its new last month.
CREATE FUNCTION souqak.keep_payment_method(
    paid_order text, from_company text, new_token text, new_brand text, new_last_four text, new_expires text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    person text;
    owner text;
BEGIN
    SELECT o.account_id INTO person FROM souqak.shopper_orders o
    JOIN souqak.shopper_order_payments p ON p.order_id = o.id
    WHERE o.id = paid_order AND p.provider = from_company AND p.status = 'succeeded';
    IF person IS NULL THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    PERFORM 1 FROM souqak.identities i WHERE i.user_id = person FOR NO KEY UPDATE;
    SELECT m.account_id INTO owner FROM souqak.payment_methods m WHERE m.company = from_company AND m.token = new_token;
    IF owner IS DISTINCT FROM person AND owner IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'conflict');
    ELSIF owner = person THEN
        UPDATE souqak.payment_methods m SET expires = new_expires, revision = m.revision + 1
        WHERE m.company = from_company AND m.token = new_token AND m.expires <> new_expires;
    ELSE
        INSERT INTO souqak.payment_methods (account_id, is_default, company, token, brand, last_four, expires)
        VALUES (person, NOT EXISTS (SELECT FROM souqak.payment_methods m WHERE m.account_id = person),
            from_company, new_token, new_brand, new_last_four, new_expires);
        -- Removed before and kept again now: the company must not forget it.
        DELETE FROM souqak.payment_methods_to_forget f WHERE f.company = from_company AND f.token = new_token;
    END IF;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- The oldest one that this company still has to forget, null when there is none. Told once it has.
CREATE FUNCTION souqak.next_method_to_forget(from_company text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT f.token FROM souqak.payment_methods_to_forget f WHERE f.company = from_company
    ORDER BY f.removed_at, f.token LIMIT 1
$$;
CREATE FUNCTION souqak.method_forgotten(from_company text, old_token text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM souqak.payment_methods_to_forget f WHERE f.company = from_company AND f.token = old_token
$$;

---------------------------------------------------------------------------------------------------
ALTER TABLE souqak.payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE souqak.payment_methods_to_forget ENABLE ROW LEVEL SECURITY;
-- No policy and no grant: the functions above are the only way in, and they run as the owner of both tables.
REVOKE ALL ON souqak.payment_methods, souqak.payment_methods_to_forget FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.address_book(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.add_named_address(uuid,jsonb,boolean,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.edit_named_address(uuid,bigint,jsonb,boolean,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.profile_picture_files(text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.forget_payment_method() FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.payment_methods_of(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.read_payment_methods() FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.change_payment_method(uuid,bigint,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.keep_payment_method(text,text,text,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.next_method_to_forget(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION souqak.method_forgotten(text,text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION souqak.add_named_address(uuid,jsonb,boolean,text),
    souqak.edit_named_address(uuid,bigint,jsonb,boolean,text), souqak.read_payment_methods(),
    souqak.change_payment_method(uuid,bigint,text) TO sq_app;
-- Shoppers and the server share sq_app. So what says "the company keeps this card" is never granted to it.
GRANT EXECUTE ON FUNCTION souqak.keep_payment_method(text,text,text,text,text,text),
    souqak.next_method_to_forget(text), souqak.method_forgotten(text,text) TO sq_payments;

COMMIT;
