-- Messages: conversations between two sides about one subject.
-- Apply after the accounts, permissions, products, shared files, notifications and manufacturing,
-- under the same migration owner.
--
-- One side asks: a person, or a business. The other side answers: always a business. Nobody else
-- finds the conversation. Every call checks again who may read, so a person who loses access
-- stops seeing it at once.
--
-- HOW ANOTHER PIECE JOINS ITS RECORDS (an order, a quote, a request): one function in its own
-- later migration. Nothing here has to change.
--   CREATE FUNCTION messaging.<kind>_subject(ref text, person text, business text)
--       RETURNS messaging.subject ...;
--   REVOKE ALL ON FUNCTION messaging.<kind>_subject(text, text, text) FROM PUBLIC;
-- ref is the id of the record as the screens know it. Exactly one of person and business is given:
-- the side that wants to talk. If it has a part in the record, return both sides and the contact:
--   'open'    this side may start a conversation, and both may go on
--   'reply'   both may go on with a conversation that exists
--   'closed'  both may only read
-- Otherwise return nothing. It is asked again at every message, so a changed record counts at once.
BEGIN;

INSERT INTO souqak.permissions (name, kind) VALUES
    ('business.message.read', 'business'), ('business.message.send', 'business'),
    ('shopper.message.read', 'shopper'), ('shopper.message.send', 'shopper');

CREATE SCHEMA messaging;
REVOKE ALL ON SCHEMA messaging FROM PUBLIC;
GRANT USAGE ON SCHEMA messaging TO sq_member, sq_shopper;

CREATE TYPE messaging.subject AS (
    asker_person text, asker_business text, answerer text, contact text, title_ar text, title_en text
);

CREATE TABLE messaging.conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_kind text NOT NULL CHECK (subject_kind COLLATE "C" ~ '^[a-z]{1,30}$'),
    subject_id text NOT NULL CHECK (length(subject_id) <= 128
        AND subject_id COLLATE "C" ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$'),
    -- As they were at the first message: the record may change its name or go.
    title_ar text,
    title_en text,
    asker_person text REFERENCES souqak.identities,
    asker_business text REFERENCES souqak.stores,
    answerer text NOT NULL REFERENCES souqak.stores,
    last_number integer NOT NULL DEFAULT 0,
    -- How many of them the asking side wrote. With it, unread messages are counted without reading
    -- the messages: a list of thousands of conversations stays quick.
    asked integer NOT NULL DEFAULT 0,
    -- What the list searches besides the name of the other side: title and last message, plain.
    search text NOT NULL DEFAULT '',
    last_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK (num_nonnulls(asker_person, asker_business) = 1),
    CHECK (asker_business <> answerer),
    UNIQUE NULLS NOT DISTINCT (subject_kind, subject_id, answerer, asker_person, asker_business)
);
CREATE INDEX conversations_by_person ON messaging.conversations (asker_person);
CREATE INDEX conversations_by_asker ON messaging.conversations (asker_business);
CREATE INDEX conversations_by_answerer ON messaging.conversations (answerer);

-- Never changed or deleted, so this is also the history: who, when, what.
CREATE TABLE messaging.messages (
    conversation_id uuid NOT NULL REFERENCES messaging.conversations,
    -- 1, 2, 3 without a gap, given while the conversation is locked. A page that asks for
    -- everything after the last number it has can therefore never miss a message.
    number integer NOT NULL CHECK (number > 0),
    by_asker boolean NOT NULL,
    -- How many messages of the asking side there are up to and including this one.
    asked integer NOT NULL,
    sender text NOT NULL REFERENCES souqak.identities,
    -- Chosen by the page for one message, so that a double click sends it once.
    request_key uuid NOT NULL,
    body text NOT NULL CHECK (length(body) <= 4000),
    files text[] NOT NULL DEFAULT '{}' CHECK (cardinality(files) <= 10),
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (conversation_id, number),
    UNIQUE (conversation_id, sender, request_key),
    CHECK (body ~ '[^[:space:]]' OR cardinality(files) > 0)
);

-- What one person has read, marked and is typing, on their side of a conversation.
CREATE TABLE messaging.readers (
    conversation_id uuid NOT NULL REFERENCES messaging.conversations,
    by_asker boolean NOT NULL,
    person text NOT NULL REFERENCES souqak.identities,
    read_number integer NOT NULL DEFAULT 0,
    -- `asked` of the message at read_number.
    read_asked integer NOT NULL DEFAULT 0,
    favorite boolean NOT NULL DEFAULT false,
    typing_at timestamptz,
    PRIMARY KEY (conversation_id, by_asker, person)
);

-- When a person last asked for messages, for themselves (business is null) or for a business.
CREATE TABLE messaging.presence (
    person text NOT NULL REFERENCES souqak.identities,
    business text REFERENCES souqak.stores,
    seen_at timestamptz NOT NULL,
    UNIQUE NULLS NOT DISTINCT (person, business)
);
CREATE INDEX presence_by_business ON messaging.presence (business, seen_at);

ALTER TABLE messaging.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messaging.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE messaging.readers ENABLE ROW LEVEL SECURITY;
ALTER TABLE messaging.presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA messaging FROM PUBLIC, sq_guest, sq_member, sq_publish, sq_shopper;

-- A conversation as one person finds it. asking: this side asked, otherwise it answers.
CREATE TYPE messaging.entry AS (
    c messaging.conversations, asking boolean, unread integer, favorite boolean
);

-- ---------------------------------------------------------------- Who may

-- The business this request works for. Null: the person acts for themselves.
CREATE FUNCTION messaging.business() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT nullif(current_setting('souqak.merchant_id', true), '')
$$;

CREATE FUNCTION messaging.may(action text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN messaging.business() IS NULL THEN souqak.shopper_allowed('shopper.message.' || action)
        ELSE souqak.allowed(messaging.business(), 'business.message.' || action) END
$$;

-- The lock gives a withdrawn permission and a message a definite order.
CREATE FUNCTION messaging.may_send() RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF messaging.business() IS NOT NULL THEN
        PERFORM FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
        WHERE m.user_id = souqak.request_user() AND m.merchant_id = messaging.business() AND s.active
        FOR SHARE OF m;
        IF NOT FOUND THEN RETURN false; END IF;
    END IF;
    RETURN messaging.may('send');
END
$$;

-- The one rule for the two sides. True: this side asked. False: it answers. Null: no part in it.
-- Someone who works for a business does not see their private conversations there.
CREATE FUNCTION messaging.asks(c messaging.conversations, me text, business text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN (business IS NULL AND c.asker_person = me) OR c.asker_business = business THEN true
                WHEN c.answerer = business THEN false END
$$;

-- What the other side wrote after the last message this person has read.
CREATE FUNCTION messaging.unread(last_number integer, asked integer, read_number integer, read_asked integer,
    asking boolean) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN asking THEN (last_number - asked) - (coalesce(read_number, 0) - coalesce(read_asked, 0))
        ELSE asked - coalesce(read_asked, 0) END
$$;

-- Everything the person finds, with their own unread count. Without a fixed search_path, so that
-- the planner can open it up and use the indexes. Every name in it has its schema.
CREATE FUNCTION messaging.inbox(me text, business text) RETURNS SETOF messaging.entry
LANGUAGE sql STABLE AS $$
    SELECT t, side.asking,
        messaging.unread(t.last_number, t.asked, r.read_number, r.read_asked, side.asking),
        coalesce(r.favorite, false)
    FROM messaging.conversations t
    CROSS JOIN LATERAL (SELECT messaging.asks(t, me, business) AS asking) side
    LEFT JOIN messaging.readers r
        ON r.conversation_id = t.id AND r.by_asker = side.asking AND r.person = me
    WHERE (t.asker_person = me OR t.asker_business = business OR t.answerer = business)
      AND side.asking IS NOT NULL
$$;

-- ---------------------------------------------------------------- Subjects

-- A shopper's question about a product.
CREATE FUNCTION messaging.product_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT person, NULL::text, p.merchant_id,
        CASE WHEN p.published THEN 'open' ELSE 'reply' END,
        p.name_ar, p.name_en
    FROM souqak.products p JOIN souqak.open_shops s ON s.id = p.merchant_id
    WHERE p.slug = ref AND person IS NOT NULL
$$;

-- A shopper writes to a store that sells something now.
CREATE FUNCTION messaging.store_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT person, NULL::text, s.id,
        CASE WHEN EXISTS (SELECT FROM souqak.products p WHERE p.merchant_id = s.id AND p.published) THEN 'open'
             ELSE 'reply' END,
        NULL::text, NULL::text
    FROM souqak.open_shops s
    WHERE s.id = ref AND person IS NOT NULL
$$;

-- A business writes to a supplier or factory in the directory. One that takes back its consent
-- to be listed can no longer be reached this way, also not in a conversation that exists.
CREATE FUNCTION messaging.directory_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT NULL::text, business, d.merchant_id,
        CASE WHEN d.active AND d.listed AND s.active THEN 'open' ELSE 'closed' END,
        NULL::text, NULL::text
    FROM directory.profiles d JOIN souqak.stores s ON s.id = d.merchant_id
    WHERE d.item->>'id' = ref AND business IS NOT NULL
$$;

-- A supplier and one factory about its copy of a manufacturing request. ref is the id of that copy,
-- so a factory never learns that others were asked. The factory starts only when the supplier showed
-- its public profile with the request: otherwise its name would become known here.
CREATE FUNCTION messaging.manufacturing_subject(ref text, person text, business text) RETURNS messaging.subject
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT NULL::text, r.merchant_id, o.factory_id,
        CASE WHEN o.status IN ('rejected', 'closed') OR NOT (s.active AND f.active) THEN 'closed'
             WHEN business = r.merchant_id OR r.requester IS NOT NULL THEN 'open' ELSE 'reply' END,
        'طلب تصنيع ' || r.number, 'Manufacturing request ' || r.number
    FROM manufacturing.offers o JOIN manufacturing.requests r ON r.id = o.request_id
    JOIN souqak.stores s ON s.id = r.merchant_id JOIN souqak.stores f ON f.id = o.factory_id
    WHERE o.id::text = ref AND business IN (r.merchant_id, o.factory_id)
$$;

-- Two businesses about a quote. The vendor is always the asking side, so both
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

CREATE FUNCTION messaging.subject_of(kind text, ref text, person text, business text) RETURNS messaging.subject
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    source regprocedure;
    answer messaging.subject;
BEGIN
    -- The kind comes from the request. With letters only it can name a function of this form or none.
    IF kind COLLATE "C" ~ '^[a-z]{1,30}$' THEN
        source := to_regprocedure('messaging.' || kind || '_subject(text,text,text)');
    END IF;
    IF source IS NOT NULL THEN
        EXECUTE format('SELECT * FROM %s($1,$2,$3)', source::regproc) INTO answer USING ref, person, business;
    END IF;
    RETURN answer;
END
$$;

-- The subject for the side that asks now. Empty when it has no part in it, or both parts.
CREATE FUNCTION messaging.my_subject(kind text, ref text) RETURNS messaging.subject
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    business text := messaging.business();
    me text := CASE WHEN business IS NULL THEN souqak.request_user() END;
    s messaging.subject := messaging.subject_of(kind, ref, me, business);
BEGIN
    IF num_nonnulls(s.asker_person, s.asker_business) = 1 AND s.asker_business IS DISTINCT FROM s.answerer
        AND (s.asker_person = me OR business IN (s.asker_business, s.answerer)) THEN
        RETURN s;
    END IF;
    RETURN NULL;
END
$$;

-- May this conversation go on, as its record is now? A record that belongs to somebody else by
-- now, or is gone, closes it.
CREATE FUNCTION messaging.is_open(c messaging.conversations) RETURNS boolean
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s messaging.subject := messaging.subject_of(c.subject_kind, c.subject_id, c.asker_person, c.asker_business);
BEGIN
    RETURN (s.asker_person, s.asker_business, s.answerer)
            IS NOT DISTINCT FROM (c.asker_person, c.asker_business, c.answerer)
        AND coalesce(s.contact IN ('open', 'reply'), false);
END
$$;

-- ---------------------------------------------------------------- Files of a message
-- A file belongs to the person who sends it. Until then only they see it.

CREATE FUNCTION messaging.file_record(conversation uuid, message_number integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT conversation::text || '-' || message_number
$$;

-- The gate for the files piece. A sent file opens for whoever may read its message, and nobody
-- changes it any more.
CREATE FUNCTION messaging.message_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF parent IS NULL THEN
        RETURN step = 'add' AND messaging.may('send');
    END IF;
    -- The record can come from a request, so its form is checked before it is read as an id.
    RETURN step = 'read' AND parent COLLATE "C" ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}-[0-9]{1,9}$'
        AND messaging.may('read') AND EXISTS (
            SELECT FROM messaging.conversations t WHERE t.id = left(parent, 36)::uuid
              AND messaging.asks(t, souqak.request_user(), messaging.business()) IS NOT NULL);
END
$$;

UPDATE souqak.file_purposes SET gate = 'messaging.message_files',
    read_permissions = '{business.message.read,shopper.message.read}',
    write_permissions = '{business.message.send,shopper.message.send}'
WHERE name = 'message-attachment';

-- ---------------------------------------------------------------- What the pages show

-- Letters without marks and without the different forms of one letter, as people type them.
CREATE FUNCTION messaging.plain(value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT btrim(regexp_replace(translate(regexp_replace(lower(normalize(value, NFKD)),
        '[\u0300-\u036f\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06ed]', '', 'g'),
        'ٱىة', 'ايه'), '\s+', ' ', 'g'))
$$;

CREATE FUNCTION messaging.iso(value timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT to_char(value AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

CREATE FUNCTION messaging.label(ar text, en text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN num_nonnulls(ar, en) > 0 THEN jsonb_build_object('ar', ar, 'en', en) END
$$;

-- What the other side is called, or null. Never an email or a phone number. A person has no name
-- here until the owner decides whether a store may see it. A store goes by the name on its orders.
CREATE FUNCTION messaging.name_of(person text, business text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN coalesce(
        (SELECT d.item->'name' FROM directory.profiles d
         WHERE d.merchant_id = business AND d.active AND d.listed ORDER BY d.kind LIMIT 1),
        -- Its id is no name.
        (SELECT messaging.label(n.name_ar, n.name_en) FROM souqak.order_store_name(business) n
         WHERE business IS NOT NULL AND (n.name_ar, n.name_en) IS DISTINCT FROM (business, business)));
END
$$;

-- Does the name of this side hold the searched words?
CREATE FUNCTION messaging.named(person text, business text, wanted text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    name jsonb := messaging.name_of(person, business);
BEGIN
    RETURN name IS NOT NULL AND strpos(messaging.plain(concat_ws(' ', name->>'ar', name->>'en')), wanted) > 0;
END
$$;

CREATE FUNCTION messaging.message_view(m messaging.messages, asking boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    files jsonb := '[]';
BEGIN
    IF cardinality(m.files) > 0 THEN
        files := souqak.files_of(NULL, 'message-attachment', messaging.file_record(m.conversation_id, m.number));
    END IF;
    RETURN jsonb_build_object('number', m.number, 'text', m.body, 'files', files, 'at', messaging.iso(m.sent_at),
        'direction', CASE WHEN m.by_asker = asking THEN 'outgoing' ELSE 'incoming' END);
END
$$;

CREATE FUNCTION messaging.other_side(s messaging.subject, asking boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN asking
        THEN jsonb_build_object('kind', 'business', 'name', messaging.name_of(NULL, s.answerer))
        ELSE jsonb_build_object('kind', CASE WHEN s.asker_person IS NULL THEN 'business' ELSE 'person' END,
            'name', messaging.name_of(s.asker_person, s.asker_business)) END
$$;

CREATE FUNCTION messaging.conversation_view(e messaging.entry) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', (e.c).id,
        'subject', jsonb_build_object('kind', (e.c).subject_kind, 'id', (e.c).subject_id,
            'title', messaging.label((e.c).title_ar, (e.c).title_en)),
        'counterparty', messaging.other_side(ROW((e.c).asker_person, (e.c).asker_business, (e.c).answerer,
            NULL, NULL, NULL)::messaging.subject, e.asking),
        'unread', e.unread, 'favorite', e.favorite,
        'last', (SELECT jsonb_build_object('text', left(regexp_replace(m.body, '\s+', ' ', 'g'), 100),
                'files', cardinality(m.files), 'at', messaging.iso(m.sent_at),
                'direction', CASE WHEN m.by_asker = e.asking THEN 'outgoing' ELSE 'incoming' END)
            FROM messaging.messages m WHERE m.conversation_id = (e.c).id AND m.number = (e.c).last_number))
$$;

-- Marks the end of a page of the list: the time of the last message, in microseconds.
CREATE FUNCTION messaging.place(e messaging.entry) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (extract(epoch FROM (e.c).last_at) * 1000000)::bigint
$$;

-- Pages ask every few seconds. One line in 15 seconds is enough to know who is here.
CREATE FUNCTION messaging.note_presence() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := souqak.request_user();
    acting_for text := messaging.business();
BEGIN
    IF NOT EXISTS (SELECT FROM messaging.presence p WHERE p.person = me
        AND p.business IS NOT DISTINCT FROM acting_for AND p.seen_at > clock_timestamp() - interval '15 seconds') THEN
        INSERT INTO messaging.presence VALUES (me, acting_for, clock_timestamp())
        ON CONFLICT (person, business) DO UPDATE SET seen_at = excluded.seen_at;
    END IF;
END
$$;

-- ---------------------------------------------------------------- Writing

-- Saves one message. The caller holds the row of the conversation and has checked the side.
CREATE FUNCTION messaging.write(c messaging.conversations, key uuid, words text, file_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := souqak.request_user();
    asking boolean := messaging.asks(c, me, messaging.business());
    saved messaging.messages%ROWTYPE;
    refusal text;
BEGIN
    -- The same key is the same message: a double click, or a second try after a lost answer.
    -- It comes before every other question, because the message is already there.
    SELECT * INTO saved FROM messaging.messages m
    WHERE m.conversation_id = c.id AND m.sender = me AND m.request_key = key;
    IF FOUND THEN
        IF (saved.by_asker, saved.body, saved.files) IS DISTINCT FROM (asking, words, file_ids) THEN
            RETURN jsonb_build_object('outcome', 'conflict');
        END IF;
        RETURN jsonb_build_object('outcome', 'ok', 'repeated', true, 'conversation', c.id,
            'message', messaging.message_view(saved, asking));
    END IF;
    IF NOT messaging.is_open(c) THEN
        RETURN jsonb_build_object('outcome', 'closed');
    END IF;
    IF cardinality(file_ids) > 0 THEN
        refusal := souqak.attach_files(NULL, 'message-attachment', messaging.file_record(c.id, c.last_number + 1), file_ids);
        IF refusal IS NOT NULL THEN
            RETURN jsonb_build_object('outcome', 'files', 'reason', refusal);
        END IF;
    END IF;
    INSERT INTO messaging.messages (conversation_id, number, by_asker, asked, sender, request_key, body, files)
    VALUES (c.id, c.last_number + 1, asking, c.asked + asking::integer, me, key, words, file_ids)
    RETURNING * INTO saved;
    UPDATE messaging.conversations t SET last_number = saved.number, asked = saved.asked, last_at = saved.sent_at,
        search = messaging.plain(concat_ws(' ', t.title_ar, t.title_en,
            left(regexp_replace(words, '\s+', ' ', 'g'), 100)))
    WHERE t.id = c.id;
    UPDATE messaging.readers r SET typing_at = NULL
    WHERE r.conversation_id = c.id AND r.by_asker = asking AND r.person = me AND r.typing_at IS NOT NULL;
    RETURN jsonb_build_object('outcome', 'ok', 'repeated', false, 'conversation', c.id,
        'message', messaging.message_view(saved, asking));
END
$$;

-- ---------------------------------------------------------------- Telling the other side
-- A trigger, as in the notices of the other steps: saved with the message or not at all. A business
-- hears of it through the members who may read its messages.
CREATE FUNCTION messaging.tell_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c messaging.conversations%ROWTYPE;
    business text;
BEGIN
    SELECT * INTO c FROM messaging.conversations t WHERE t.id = NEW.conversation_id;
    business := CASE WHEN NEW.by_asker THEN c.answerer ELSE c.asker_business END;
    IF business IS NULL THEN
        PERFORM souqak.notify('shop.message.new', c.id::text, person => c.asker_person, step => NEW.number::text);
    ELSE
        PERFORM souqak.notify((SELECT s.kind FROM souqak.stores s WHERE s.id = business) || '.message.new',
            c.id::text, business => business, permission => 'business.message.read', step => NEW.number::text);
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell_message AFTER INSERT ON messaging.messages
    FOR EACH ROW EXECUTE FUNCTION messaging.tell_message();

-- ---------------------------------------------------------------- For the app

-- What a page needs when a button opens a chat: the other side, and the conversation if there is one.
CREATE FUNCTION messaging.look_up(kind text, ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s messaging.subject;
    existing uuid;
BEGIN
    IF messaging.may('read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    s := messaging.my_subject(kind, ref);
    SELECT t.id INTO existing FROM messaging.conversations t
    WHERE t.subject_kind = kind AND t.subject_id = ref AND t.answerer = s.answerer
      AND (t.asker_person, t.asker_business) IS NOT DISTINCT FROM (s.asker_person, s.asker_business);
    -- Without a conversation, a subject that is not open looks like one that does not exist.
    IF existing IS NULL AND s.contact IS DISTINCT FROM 'open' THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'conversation', existing,
        'subject', jsonb_build_object('kind', kind, 'id', ref, 'title', messaging.label(s.title_ar, s.title_en)),
        'counterparty', messaging.other_side(s, s.answerer IS DISTINCT FROM messaging.business()),
        'canSend', s.contact IN ('open', 'reply') AND messaging.may('send'));
END
$$;

-- The first message. A conversation about this subject that exists already takes it.
CREATE FUNCTION messaging.start_conversation(kind text, ref text, key uuid, words text, file_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    s messaging.subject;
    c messaging.conversations%ROWTYPE;
    answer jsonb;
BEGIN
    IF messaging.may_send() IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    s := messaging.my_subject(kind, ref);
    IF s.contact = 'open' THEN
        INSERT INTO messaging.conversations
            (subject_kind, subject_id, title_ar, title_en, asker_person, asker_business, answerer)
        VALUES (kind, ref, s.title_ar, s.title_en, s.asker_person, s.asker_business, s.answerer)
        ON CONFLICT DO NOTHING;
    END IF;
    SELECT * INTO c FROM messaging.conversations t
    WHERE t.subject_kind = kind AND t.subject_id = ref AND t.answerer = s.answerer
      AND (t.asker_person, t.asker_business) IS NOT DISTINCT FROM (s.asker_person, s.asker_business)
    FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    answer := messaging.write(c, key, words, file_ids);
    -- Nothing was said, so nothing was started.
    IF answer->>'outcome' <> 'ok' THEN
        DELETE FROM messaging.conversations t WHERE t.id = c.id AND t.last_number = 0;
    END IF;
    RETURN answer;
END
$$;

CREATE FUNCTION messaging.send_message(conversation uuid, key uuid, words text, file_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    c messaging.conversations%ROWTYPE;
BEGIN
    IF messaging.may_send() IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    -- One message at a time in each conversation: the lock gives the numbers their order.
    SELECT * INTO c FROM messaging.conversations t
    WHERE t.id = conversation AND messaging.asks(t, souqak.request_user(), messaging.business()) IS NOT NULL
    FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    RETURN messaging.write(c, key, words, file_ids);
END
$$;

-- show: 'all', 'unread' or 'favorite'. find looks in what the list shows: name, title, last message.
CREATE FUNCTION messaging.list_conversations(show text, find text, before_place bigint, size integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted text := nullif(messaging.plain(find), '');
    me text := souqak.request_user();
    acting_for text := messaging.business();
    page messaging.entry[];
BEGIN
    IF messaging.may('read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM messaging.note_presence();
    -- Only the conversations of the page are turned into what the screen shows.
    page := ARRAY(
        SELECT e FROM messaging.inbox(me, acting_for) e
        WHERE (before_place IS NULL OR messaging.place(e) < before_place)
          AND CASE show WHEN 'unread' THEN e.unread > 0 WHEN 'favorite' THEN e.favorite ELSE true END
          AND (wanted IS NULL OR strpos((e.c).search, wanted) > 0
              OR CASE WHEN e.asking THEN messaging.named(NULL, (e.c).answerer, wanted)
                  ELSE messaging.named((e.c).asker_person, (e.c).asker_business, wanted) END)
        ORDER BY (e.c).last_at DESC LIMIT size + 1);
    RETURN jsonb_build_object('outcome', 'ok',
        'conversations', (SELECT coalesce(jsonb_agg(messaging.conversation_view(e) ORDER BY (e.c).last_at DESC), '[]')
            FROM unnest(page[1:size]) e),
        'next', CASE WHEN cardinality(page) > size THEN messaging.place(page[size])::text END,
        'counts', (SELECT jsonb_build_object('all', count(*), 'unread', count(*) FILTER (WHERE e.unread > 0),
                'favorite', count(*) FILTER (WHERE e.favorite), 'messages', coalesce(sum(e.unread), 0))
            FROM messaging.inbox(me, acting_for) e));
END
$$;

-- The newest page, the page before a number, or everything after the last number the page has.
CREATE FUNCTION messaging.read_conversation(
    conversation uuid, before_number integer, after_number integer, find text, size integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted text := nullif(messaging.plain(find), '');
    e messaging.entry;
    page messaging.messages[];
BEGIN
    IF messaging.may('read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT t, side.asking,
        messaging.unread(t.last_number, t.asked, r.read_number, r.read_asked, side.asking),
        coalesce(r.favorite, false)
    INTO e FROM messaging.conversations t
    CROSS JOIN LATERAL (SELECT messaging.asks(t, souqak.request_user(), messaging.business()) AS asking) side
    LEFT JOIN messaging.readers r
        ON r.conversation_id = t.id AND r.by_asker = side.asking AND r.person = souqak.request_user()
    WHERE t.id = conversation AND side.asking IS NOT NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    PERFORM messaging.note_presence();
    IF after_number IS NULL THEN
        page := ARRAY(SELECT m FROM messaging.messages m
            WHERE m.conversation_id = conversation AND (before_number IS NULL OR m.number < before_number)
              AND (wanted IS NULL OR strpos(messaging.plain(m.body), wanted) > 0)
            ORDER BY m.number DESC LIMIT size + 1);
    ELSE
        page := ARRAY(SELECT m FROM messaging.messages m
            WHERE m.conversation_id = conversation AND m.number > after_number
              AND (wanted IS NULL OR strpos(messaging.plain(m.body), wanted) > 0)
            ORDER BY m.number LIMIT size + 1);
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'conversation', messaging.conversation_view(e),
        'messages', (SELECT coalesce(jsonb_agg(messaging.message_view(m, e.asking) ORDER BY m.number), '[]')
            FROM unnest(page[1:size]) m),
        'more', cardinality(page) > size,
        'canSend', messaging.is_open(e.c) AND messaging.may('send'),
        'online', EXISTS (SELECT FROM messaging.presence p
            WHERE p.seen_at > clock_timestamp() - interval '45 seconds'
              AND CASE WHEN e.asking THEN p.business = (e.c).answerer
                       WHEN (e.c).asker_person IS NULL THEN p.business = (e.c).asker_business
                       ELSE p.person = (e.c).asker_person AND p.business IS NULL END),
        'typing', EXISTS (SELECT FROM messaging.readers r
            WHERE r.conversation_id = conversation AND r.by_asker <> e.asking
              AND r.typing_at > clock_timestamp() - interval '6 seconds'));
END
$$;

-- What is null stays as it is. Reading never goes back, so an old tab cannot make messages unread.
CREATE FUNCTION messaging.mark_conversation(conversation uuid, read_to integer, favored boolean, typing boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    me text := souqak.request_user();
    c messaging.conversations%ROWTYPE;
    reached integer;
    reached_asked integer;
BEGIN
    IF messaging.may('read') IS NOT TRUE OR (typing AND messaging.may('send') IS NOT TRUE) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO c FROM messaging.conversations t
    WHERE t.id = conversation AND messaging.asks(t, me, messaging.business()) IS NOT NULL;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    reached := greatest(least(coalesce(read_to, 0), c.last_number), 0);
    SELECT m.asked INTO reached_asked FROM messaging.messages m
    WHERE m.conversation_id = c.id AND m.number = reached;
    INSERT INTO messaging.readers AS r
        (conversation_id, by_asker, person, read_number, read_asked, favorite, typing_at)
    VALUES (c.id, messaging.asks(c, me, messaging.business()), me, reached, coalesce(reached_asked, 0),
        coalesce(favored, false), CASE WHEN typing THEN clock_timestamp() END)
    ON CONFLICT (conversation_id, by_asker, person) DO UPDATE SET
        read_number = greatest(r.read_number, excluded.read_number),
        read_asked = greatest(r.read_asked, excluded.read_asked),
        favorite = coalesce(favored, r.favorite),
        typing_at = CASE WHEN typing IS NULL THEN r.typing_at ELSE excluded.typing_at END;
    RETURN jsonb_build_object('outcome', 'ok');
END
$$;

-- For the number in the side menu, which every page asks for.
CREATE FUNCTION messaging.count_unread() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    -- In variables, so that they are asked once and not for every conversation.
    me text := souqak.request_user();
    acting_for text := messaging.business();
BEGIN
    IF messaging.may('read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    PERFORM messaging.note_presence();
    RETURN (SELECT jsonb_build_object('outcome', 'ok', 'conversations', count(*) FILTER (WHERE e.unread > 0),
            'messages', coalesce(sum(e.unread), 0))
        FROM messaging.inbox(me, acting_for) e);
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA messaging FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
    messaging.look_up(text, text),
    messaging.start_conversation(text, text, uuid, text, text[]),
    messaging.send_message(uuid, uuid, text, text[]),
    messaging.list_conversations(text, text, bigint, integer),
    messaging.read_conversation(uuid, integer, integer, text, integer),
    messaging.mark_conversation(uuid, integer, boolean, boolean),
    messaging.count_unread()
TO sq_member, sq_shopper;

COMMIT;
