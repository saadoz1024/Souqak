-- DRAFT, never applied yet. The lead gives it its number, and only then it goes into db/pilot/migrations.json.
-- Apply after DRAFT-pictures-in-lists.sql, under the same migration owner. It may stand before or after the shopper's
-- account (DRAFT-account.sql), which replaces address_book: this file leaves address_book alone.
--
-- The short address of the Saudi National Address, such as ABCD1234. It may stay empty until the server's setting
-- SOUQAK_NATIONAL_ADDRESS_REQUIRED says otherwise. An order copies it with the rest of the address, so it stands on
-- the waybill and goes to the delivery company. Only its form is checked: nobody asks whether the place exists.
BEGIN;

ALTER TABLE souqak.shopper_addresses
    ADD COLUMN short_address text CHECK (short_address COLLATE "C" ~ '^[A-Z]{4}[0-9]{4}$');

-- Changes one place of a function and leaves the rest as it is. A place that is not there exactly once stops this file.
CREATE FUNCTION souqak.teach(target regprocedure, place text, new_text text) RETURNS void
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
REVOKE ALL ON FUNCTION souqak.teach(regprocedure,text,text) FROM PUBLIC;

SELECT souqak.teach('souqak.address_fields(souqak.shopper_addresses)', '''fullAddress'', a.full_address)',
    '''fullAddress'', a.full_address, ''shortAddress'', a.short_address)');

-- A caller that does not know the field yet leaves it out. It must not look like other words under the same key.
SELECT souqak.teach('souqak.add_address(uuid,jsonb,boolean,integer)',
    'SELECT * INTO saved FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = new_id;',
    'fields := jsonb_build_object(''shortAddress'', NULL) || fields;
    SELECT * INTO saved FROM souqak.shopper_addresses a WHERE a.account_id = person AND a.id = new_id;');
SELECT souqak.teach('souqak.add_address(uuid,jsonb,boolean,integer)', 'postal_code, phone, full_address)',
    'postal_code, phone, full_address, short_address)');
SELECT souqak.teach('souqak.add_address(uuid,jsonb,boolean,integer)', 'fields->>''fullAddress'');',
    'fields->>''fullAddress'', fields->>''shortAddress'');');

-- Left out of a change, the saved one stays. An empty one takes it away.
SELECT souqak.teach('souqak.change_address(uuid,bigint,text,jsonb,boolean)', 'IF step = ''delete'' THEN',
    'fields := jsonb_build_object(''shortAddress'', saved.short_address) || fields;
    IF step = ''delete'' THEN');
SELECT souqak.teach('souqak.change_address(uuid,bigint,text,jsonb,boolean)', 'full_address = fields->>''fullAddress''',
    'full_address = fields->>''fullAddress'', short_address = fields->>''shortAddress''');

-- An address from before the setting was switched on. The server puts its setting into the choice of the order.
SELECT souqak.teach('souqak.order_addresses(jsonb)', 'RETURN jsonb_build_object(''outcome'', ''ok'',',
    'IF choice->''shortAddressRequired'' = ''true'' AND jsonb_typeof(copies->''address'') = ''object''
        AND copies->''address''->>''shortAddress'' IS NULL THEN
        RETURN ''{"outcome":"invalid","errors":{"address.shortAddress":"required"}}'';
    END IF;
    RETURN jsonb_build_object(''outcome'', ''ok'',');

-- The waybills to print. An order from before this file has none.
SELECT souqak.teach('souqak.list_waiting_parcels(text,integer,integer)', '''country'', o.ship_to->''country'')',
    '''country'', o.ship_to->''country'', ''shortAddress'', o.ship_to->''shortAddress'')');

DROP FUNCTION souqak.teach(regprocedure, text, text);

COMMIT;
