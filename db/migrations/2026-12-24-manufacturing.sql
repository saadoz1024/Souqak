-- Manufacturing: a supplier asks factories, accepts one quote, that factory makes the goods in
-- batches, and the supplier confirms what arrived. Apply after the permissions and directory
-- migrations, under the same migration owner.
-- No role gets table access. Every function names its permission and takes the person from
-- souqak.request_user(). Neither side ever sees the other's store id or people, and a factory
-- never learns that others were asked.
BEGIN;

-- New names only. Nobody receives them here. The same names are in lib/membership.ts.
INSERT INTO souqak.permissions (name, kind) VALUES
    ('supplier.manufacturing.read', 'business'),
    ('supplier.manufacturing.write', 'business'),
    ('supplier.manufacturing.send', 'business'),
    ('supplier.manufacturing.accept', 'business'),
    ('supplier.manufacturing.receive', 'business'),
    ('factory.request.quote', 'business'),
    ('factory.request.reject', 'business'),
    ('factory.production.plan', 'business'),
    ('factory.production.progress', 'business'),
    ('factory.production.handover', 'business');

CREATE SCHEMA manufacturing;
REVOKE ALL ON SCHEMA manufacturing FROM PUBLIC;

-- Starting values that the owner has not decided yet (23 December 2026). Change the row, not the functions.
CREATE TABLE manufacturing.settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    -- True: damaged and missing units stay owed until the supplier ends the agreement.
    -- False: a receipt settles its whole batch.
    short_units_stay_owed boolean NOT NULL DEFAULT true,
    -- True: the supplier may also withdraw after accepting a quote, until the first step starts.
    withdraw_after_accept boolean NOT NULL DEFAULT false,
    -- Null: a quote does not expire.
    quote_valid_days integer CHECK (quote_valid_days > 0)
);
INSERT INTO manufacturing.settings DEFAULT VALUES;

-- Words that a screen shows in both languages: {"ar": "...", "en": "..."}. Null stays null.
CREATE FUNCTION manufacturing.is_label(v jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE WHEN jsonb_typeof(v) = 'object' THEN v - 'ar' - 'en' = '{}'
        AND jsonb_typeof(v->'ar') IS NOT DISTINCT FROM 'string'
        AND jsonb_typeof(v->'en') IS NOT DISTINCT FROM 'string'
        AND btrim(v->>'ar') <> '' AND length(v->>'ar') <= 120
        AND btrim(v->>'en') <> '' AND length(v->>'en') <= 120
    ELSE false END
$$;

-- What a supplier wants made. A draft may be incomplete. Once sent, the text stays as it is.
CREATE TABLE manufacturing.requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
    merchant_id text NOT NULL REFERENCES souqak.stores,
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'sent', 'accepted', 'completed', 'cancelled')),
    -- The first save makes version 1.
    revision bigint NOT NULL DEFAULT 0,
    -- Public directory ids of the factories to ask. Only the supplier may see this list.
    factories text[] NOT NULL DEFAULT '{}' CHECK (cardinality(factories) <= 10),
    category jsonb CHECK (manufacturing.is_label(category)),
    product_type jsonb CHECK (manufacturing.is_label(product_type)),
    sku text CHECK (length(sku) BETWEEN 1 AND 64),
    -- Which attached file is the main picture. The files themselves are piece 7's, at this request.
    picture text CHECK (length(picture) BETWEEN 1 AND 80),
    quantity integer CHECK (quantity BETWEEN 1 AND 10000000),
    color jsonb CHECK (manufacturing.is_label(color)),
    sizes text CHECK (length(sizes) BETWEEN 1 AND 120),
    print jsonb CHECK (manufacturing.is_label(print)),
    fabric jsonb CHECK (manufacturing.is_label(fabric)),
    notes text CHECK (length(notes) BETWEEN 1 AND 2000),
    -- 46 to 60, 31 to 45 and 21 to 30 days. A wish only: no price or date is calculated from it.
    speed text CHECK (speed IN ('economy', 'normal', 'fast')),
    packaging text CHECK (packaging IN ('none', 'custom', 'basic')),
    requirements text CHECK (length(requirements) BETWEEN 1 AND 2000),
    wished_on date,
    -- The supplier's approved public profile at the time of sending. Null when there is none.
    requester jsonb,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    sent_at timestamptz,
    CHECK ((status = 'draft') = (sent_at IS NULL)),
    CONSTRAINT sent_is_complete CHECK (status = 'draft' OR (cardinality(factories) > 0
        AND num_nulls(category, product_type, quantity, packaging) = 0
        AND num_nonnulls(speed, wished_on) > 0))
);
CREATE INDEX requests_by_merchant ON manufacturing.requests (merchant_id, number DESC);

-- One factory's own copy of a request, with its answer.
CREATE TABLE manufacturing.offers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id uuid NOT NULL REFERENCES manufacturing.requests,
    factory_id text NOT NULL REFERENCES souqak.stores,
    -- The factory's public profile at the time of sending.
    factory jsonb NOT NULL,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'review', 'ready', 'quoted',
        'accepted', 'production', 'completed', 'rejected', 'closed')),
    revision bigint NOT NULL DEFAULT 1,
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    quantity integer CHECK (quantity BETWEEN 1 AND 10000000),
    total_minor bigint CHECK (total_minor BETWEEN 1 AND 9007199254740991),
    currency text NOT NULL DEFAULT 'SAR' CHECK (currency = 'SAR'),
    ready_on date,
    quote_notes text CHECK (length(quote_notes) BETWEEN 1 AND 2000),
    quoted_at timestamptz,
    reason text CHECK (length(reason) BETWEEN 1 AND 500),
    accepted_at timestamptz,
    finished_at timestamptz,
    UNIQUE (request_id, factory_id),
    CHECK (num_nulls(quantity, total_minor, ready_on, quoted_at) IN (0, 4)),
    CHECK (CASE WHEN status IN ('new', 'review', 'ready', 'rejected') THEN total_minor IS NULL
                WHEN status = 'closed' THEN true ELSE total_minor IS NOT NULL END),
    CHECK ((status = 'rejected') = (reason IS NOT NULL)),
    CHECK (status NOT IN ('accepted', 'production', 'completed') OR accepted_at IS NOT NULL),
    CHECK ((status = 'completed') = (finished_at IS NOT NULL))
);
-- Whatever a function does, a request never has two chosen factories.
CREATE UNIQUE INDEX one_chosen_factory ON manufacturing.offers (request_id)
    WHERE status IN ('accepted', 'production', 'completed');
CREATE INDEX offers_by_factory ON manufacturing.offers (factory_id, sent_at DESC);

-- A part of the agreed quantity that is planned, made, handed over and received as one.
CREATE TABLE manufacturing.batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL REFERENCES manufacturing.offers,
    position integer NOT NULL CHECK (position > 0),
    status text NOT NULL DEFAULT 'planned'
        CHECK (status IN ('planned', 'started', 'ready', 'handed_over', 'received', 'dropped')),
    revision bigint NOT NULL DEFAULT 1,
    quantity integer NOT NULL CHECK (quantity > 0),
    handed integer CHECK (handed BETWEEN 1 AND quantity),
    handed_at timestamptz,
    handover_notes text CHECK (length(handover_notes) BETWEEN 1 AND 2000),
    accepted integer CHECK (accepted >= 0),
    damaged integer CHECK (damaged >= 0),
    received_at timestamptz,
    receipt_notes text CHECK (length(receipt_notes) BETWEEN 1 AND 2000),
    UNIQUE (offer_id, position),
    CHECK (num_nulls(handed, handed_at) = CASE WHEN status IN ('handed_over', 'received') THEN 0 ELSE 2 END),
    CHECK (num_nulls(accepted, damaged, received_at) = CASE WHEN status = 'received' THEN 0 ELSE 3 END),
    CHECK (accepted::bigint + damaged <= handed)
);

CREATE TABLE manufacturing.steps (
    batch_id uuid NOT NULL REFERENCES manufacturing.batches,
    position integer NOT NULL CHECK (position > 0),
    name jsonb NOT NULL CHECK (manufacturing.is_label(name)),
    -- The factory's own name for the machine or line it needs. The supplier never sees it.
    line text CHECK (length(line) BETWEEN 1 AND 60),
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    started_at timestamptz,
    finished_at timestamptz,
    PRIMARY KEY (batch_id, position),
    CHECK (ends_on >= starts_on),
    CHECK (finished_at IS NULL OR started_at IS NOT NULL)
);

-- The timeline. A line with an offer is shown to that factory as well, so it must never say
-- anything about another one. No foreign key to requests: the lines outlive a deleted draft.
CREATE TABLE manufacturing.events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id uuid NOT NULL,
    offer_id uuid REFERENCES manufacturing.offers,
    -- The business that acted, and its person.
    merchant_id text NOT NULL,
    side text NOT NULL CHECK (side IN ('supplier', 'factory')),
    actor text NOT NULL,
    action text NOT NULL CHECK (action IN ('create', 'edit', 'delete', 'send', 'withdraw', 'accept', 'close',
        'review', 'ready', 'quote', 'reject', 'plan', 'start', 'finish', 'handover', 'receive', 'end', 'complete')),
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX events_by_request ON manufacturing.events (request_id, id);

-- One line for each action that was done, so that a double click does it once.
CREATE TABLE manufacturing.keys (
    merchant_id text NOT NULL REFERENCES souqak.stores,
    key uuid NOT NULL,
    target_id uuid NOT NULL,
    content text NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (merchant_id, key)
);

ALTER TABLE manufacturing.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE manufacturing.keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA manufacturing FROM PUBLIC, sq_guest, sq_member, sq_publish;

-- Every change raises the version, whichever function makes it.
CREATE FUNCTION manufacturing.next_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    NEW.revision := OLD.revision + 1;
    RETURN NEW;
END
$$;
CREATE TRIGGER next_revision BEFORE UPDATE ON manufacturing.requests
    FOR EACH ROW EXECUTE FUNCTION manufacturing.next_revision();
CREATE TRIGGER next_revision BEFORE UPDATE ON manufacturing.offers
    FOR EACH ROW EXECUTE FUNCTION manufacturing.next_revision();
CREATE TRIGGER next_revision BEFORE UPDATE ON manufacturing.batches
    FOR EACH ROW EXECUTE FUNCTION manufacturing.next_revision();

-- ---------- who, when and once ----------

-- Writes lock the membership and the store, so that a revocation and the write have a definite order.
CREATE FUNCTION manufacturing.may_change(owner_id text, permission text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM 1 FROM souqak.memberships m JOIN souqak.stores s ON s.id = m.merchant_id
    WHERE m.user_id = souqak.request_user() AND m.merchant_id = owner_id AND s.active
    FOR SHARE OF m, s;
    RETURN FOUND AND souqak.allowed(owner_id, permission);
END
$$;

-- Days are the business's days. Times are kept in UTC.
CREATE FUNCTION manufacturing.today() RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (now() AT TIME ZONE 'Asia/Riyadh')::date
$$;

CREATE FUNCTION manufacturing.utc(moment timestamptz) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN to_char(moment AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
END
$$;

-- The only place that writes the timeline.
CREATE FUNCTION manufacturing.note(request uuid, offer uuid, owner_id text, side text, action text, detail jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO manufacturing.events (request_id, offer_id, merchant_id, side, actor, action, detail)
    VALUES (request, offer, owner_id, side, souqak.request_user(), action, detail)
$$;

-- What this key did before. All null when it is new. A second click waits here for the first.
CREATE FUNCTION manufacturing.earlier(owner_id text, key_id uuid) RETURNS manufacturing.keys
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    used manufacturing.keys%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('manufacturing key ' || owner_id || ' ' || key_id, 0));
    SELECT * INTO used FROM manufacturing.keys k WHERE k.merchant_id = owner_id AND k.key = key_id;
    RETURN used;
END
$$;

-- ---------- what each side sees ----------

-- A factory that can be asked today, by its public id, and what we keep of its public profile.
CREATE FUNCTION manufacturing.factory(public_id text, asking text) RETURNS TABLE (merchant_id text, item jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.merchant_id, jsonb_build_object('id', p.item->'id', 'name', p.item->'name', 'city', p.item->'city',
        'leadDays', p.item->'leadDays', 'minimumUnits', p.item->'minimumUnits')
    FROM directory.profiles p JOIN souqak.stores s ON s.id = p.merchant_id
    WHERE p.kind = 'factory' AND p.item->>'id' = public_id AND p.active AND p.listed AND s.active
      AND p.merchant_id <> asking
$$;

-- Agreed units that are neither accepted nor part of a batch under way.
CREATE FUNCTION manufacturing.unplanned(target uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT o.quantity - (
        SELECT coalesce(sum(CASE WHEN NOT s.short_units_stay_owed THEN b.quantity
                                 ELSE coalesce(b.accepted, b.handed, b.quantity) END), 0)::integer
        FROM manufacturing.batches b WHERE b.offer_id = o.id AND b.status <> 'dropped')
    FROM manufacturing.offers o, manufacturing.settings s WHERE o.id = target
$$;

-- The ids of the files at a request, without the main picture, and the picture while it is still there.
CREATE FUNCTION manufacturing.file_ids(owner_id text, request uuid, picture text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT coalesce(jsonb_agg(f.id ORDER BY f.position, f.id) FILTER (WHERE f.id IS DISTINCT FROM picture), '[]')
        FROM souqak.files_at(owner_id, 'manufacturing-attachment', request::text) f);
END
$$;

CREATE FUNCTION manufacturing.picture_of(owner_id text, request uuid, picture text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN (SELECT f.id FROM souqak.files_at(owner_id, 'manufacturing-attachment', request::text) f WHERE f.id = picture);
END
$$;

CREATE FUNCTION manufacturing.specification(r manufacturing.requests, with_files boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('category', r.category, 'productType', r.product_type, 'sku', r.sku,
        'quantity', r.quantity, 'color', r.color, 'sizes', r.sizes, 'print', r.print, 'fabric', r.fabric,
        'notes', r.notes, 'speed', r.speed, 'packaging', r.packaging, 'requirements', r.requirements,
        'wishedOn', r.wished_on,
        -- Null, not an empty list, tells the screen that this person may not see the files.
        'picture', CASE WHEN with_files THEN manufacturing.picture_of(r.merchant_id, r.id, r.picture) END,
        'files', CASE WHEN with_files THEN manufacturing.file_ids(r.merchant_id, r.id, r.picture) END)
$$;

CREATE FUNCTION manufacturing.batches_view(target uuid, viewer text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'number', b.position, 'status', b.status, 'revision', b.revision::text,
        'quantity', b.quantity, 'plannedOn', w.planned_on, 'steps', w.steps,
        'handed', b.handed, 'handedAt', manufacturing.utc(b.handed_at), 'handoverNotes', b.handover_notes,
        'accepted', b.accepted, 'damaged', b.damaged, 'missing', b.handed - b.accepted - b.damaged,
        'receivedAt', manufacturing.utc(b.received_at), 'receiptNotes', b.receipt_notes) ORDER BY b.position), '[]')
    FROM manufacturing.batches b, LATERAL (
        SELECT max(s.ends_on) AS planned_on, jsonb_agg(jsonb_build_object(
            'number', s.position, 'name', s.name, 'startsOn', s.starts_on, 'endsOn', s.ends_on,
            'startedAt', manufacturing.utc(s.started_at), 'finishedAt', manufacturing.utc(s.finished_at))
            || CASE WHEN viewer = 'factory' THEN jsonb_build_object('line', s.line) ELSE '{}' END
            ORDER BY s.position) AS steps
        FROM manufacturing.steps s WHERE s.batch_id = b.id) w
    WHERE b.offer_id = target
$$;

-- The same for both sides, except the name of the factory's own lines.
CREATE FUNCTION manufacturing.offer_view(o manufacturing.offers, viewer text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', o.id, 'status', o.status, 'revision', o.revision::text,
        'factory', o.factory, 'sentAt', manufacturing.utc(o.sent_at), 'reason', o.reason,
        'quote', CASE WHEN o.total_minor IS NOT NULL THEN jsonb_build_object(
            'quantity', o.quantity, 'totalMinor', o.total_minor, 'currency', o.currency, 'readyOn', o.ready_on,
            'notes', o.quote_notes, 'at', manufacturing.utc(o.quoted_at), 'validUntil', manufacturing.utc(
                (SELECT o.quoted_at + make_interval(days => s.quote_valid_days) FROM manufacturing.settings s))) END,
        'acceptedAt', manufacturing.utc(o.accepted_at), 'finishedAt', manufacturing.utc(o.finished_at),
        'unplanned', CASE WHEN o.status IN ('accepted', 'production', 'completed') THEN manufacturing.unplanned(o.id) END,
        -- Beside the agreed quote.readyOn: the day the open batches will really be ready.
        'plannedOn', (SELECT max(s.ends_on) FROM manufacturing.batches b
            JOIN manufacturing.steps s ON s.batch_id = b.id
            WHERE b.offer_id = o.id AND b.status IN ('planned', 'started', 'ready')),
        'batches', manufacturing.batches_view(o.id, viewer))
$$;

-- Each side reads who acted for its own business, and only the business side for the other.
CREATE FUNCTION manufacturing.timeline(request uuid, offer uuid, viewer text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('offer', e.offer_id, 'side', e.side,
        'actor', CASE WHEN e.side = viewer THEN e.actor END, 'action', e.action,
        'at', manufacturing.utc(e.at), 'detail', e.detail) ORDER BY e.id DESC), '[]')
    FROM (SELECT * FROM manufacturing.events x
          WHERE x.request_id = request AND (viewer = 'supplier' OR x.offer_id = offer)
          ORDER BY x.id DESC LIMIT 200) e
$$;

-- The supplier's page: everything, for the business that owns the request.
CREATE FUNCTION manufacturing.supplier_view(r manufacturing.requests) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('id', r.id, 'number', r.number::text, 'status', r.status,
        'revision', r.revision::text, 'createdAt', manufacturing.utc(r.created_at),
        'sentAt', manufacturing.utc(r.sent_at), 'specification', manufacturing.specification(r, true),
        -- In a draft: the chosen factories, and whether each can still be asked.
        'factories', CASE WHEN r.status = 'draft' THEN (
            SELECT coalesce(jsonb_agg(coalesce(f.item, jsonb_build_object('id', c.id))
                || jsonb_build_object('available', f.item IS NOT NULL) ORDER BY c.n), '[]')
            FROM unnest(r.factories) WITH ORDINALITY AS c(id, n)
            LEFT JOIN LATERAL manufacturing.factory(c.id, r.merchant_id) f ON true) END,
        'offers', (SELECT coalesce(jsonb_agg(manufacturing.offer_view(o, 'supplier')
                ORDER BY array_position(r.factories, o.factory->>'id')), '[]')
            FROM manufacturing.offers o WHERE o.request_id = r.id),
        'timeline', manufacturing.timeline(r.id, NULL, 'supplier'))
$$;

-- The factory's page: only its own copy. Nothing here may be counted or taken from other offers.
CREATE FUNCTION manufacturing.factory_view(o manufacturing.offers) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT manufacturing.offer_view(o, 'factory') || jsonb_build_object('number', r.number::text,
        'trader', r.requester, 'specification', manufacturing.specification(r,
            o.status NOT IN ('rejected', 'closed') AND souqak.allowed(o.factory_id, 'factory.attachment.read')),
        'timeline', manufacturing.timeline(r.id, o.id, 'factory'))
    FROM manufacturing.requests r WHERE r.id = o.request_id
$$;

-- After a write, somebody who may act but not read gets no more than the state of the record.
CREATE FUNCTION manufacturing.supplier_answer(owner_id text, target uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok', 'request', (
        SELECT CASE WHEN souqak.allowed(owner_id, 'supplier.manufacturing.read') THEN manufacturing.supplier_view(r)
            ELSE jsonb_build_object('id', r.id, 'number', r.number::text, 'status', r.status,
                                    'revision', r.revision::text) END
        FROM manufacturing.requests r WHERE r.id = target AND r.merchant_id = owner_id))
$$;

CREATE FUNCTION manufacturing.factory_answer(owner_id text, target uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT jsonb_build_object('outcome', 'ok', 'request', (
        SELECT CASE WHEN souqak.allowed(owner_id, 'factory.request.read') THEN manufacturing.factory_view(o)
            ELSE jsonb_build_object('id', o.id, 'number', r.number::text, 'status', o.status,
                                    'revision', o.revision::text) END
        FROM manufacturing.offers o JOIN manufacturing.requests r ON r.id = o.request_id
        WHERE o.id = target AND o.factory_id = owner_id))
$$;

-- ---------- the supplier's actions ----------

-- Closes every other open copy. The factory reads "closed", without a reason or another name.
CREATE FUNCTION manufacturing.close_offers(target uuid, chosen uuid, owner_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH closed AS (
        UPDATE manufacturing.offers o SET status = 'closed'
        WHERE o.request_id = target AND o.id IS DISTINCT FROM chosen
          AND o.status IN ('new', 'review', 'ready', 'quoted', 'accepted')
        RETURNING o.id)
    SELECT manufacturing.note(target, c.id, owner_id, 'supplier', 'close', '{}') FROM closed c
$$;

-- fields: the whole draft for create and edit; offer for accept; batch, accepted, damaged and notes
-- for receive. expected is the version the person saw: of the offer for accept and end, of the
-- batch for receive, otherwise of the request.
-- Every check comes before the first write, because a refusal is a normal answer and commits.
CREATE FUNCTION manufacturing.change_request(
    owner_id text, key_id uuid, target_id uuid, step text, expected bigint, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    required text;
    content text;
    used manufacturing.keys%ROWTYPE;
    saved manufacturing.requests%ROWTYPE;
    offer manufacturing.offers%ROWTYPE;
    batch manufacturing.batches%ROWTYPE;
    seen bigint;
    wrong jsonb;
    finished text;
    given record;
    added text[] := '{}';
    refusal text;
BEGIN
    required := CASE step
        WHEN 'create' THEN 'supplier.manufacturing.write'
        WHEN 'edit' THEN 'supplier.manufacturing.write'
        WHEN 'delete' THEN 'supplier.manufacturing.write'
        WHEN 'send' THEN 'supplier.manufacturing.send'
        WHEN 'withdraw' THEN 'supplier.manufacturing.send'
        WHEN 'accept' THEN 'supplier.manufacturing.accept'
        WHEN 'receive' THEN 'supplier.manufacturing.receive'
        WHEN 'end' THEN 'supplier.manufacturing.receive' END;
    IF required IS NULL OR NOT manufacturing.may_change(owner_id, required) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    content := encode(sha256(convert_to(jsonb_build_array(step, target_id, fields)::text, 'UTF8')), 'hex');
    used := manufacturing.earlier(owner_id, key_id);
    IF used.key IS NOT NULL THEN
        IF used.content <> content THEN
            RETURN jsonb_build_object('outcome', 'reused');
        END IF;
        RETURN manufacturing.supplier_answer(owner_id, used.target_id);
    END IF;

    IF step = 'create' THEN
        -- Files are attached before the first write, so the id is chosen here.
        saved.id := gen_random_uuid();
    ELSE
        -- Both sides lock the request first and the offer second. The other order can deadlock.
        SELECT * INTO saved FROM manufacturing.requests r
        WHERE r.id = target_id AND r.merchant_id = owner_id FOR UPDATE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
        seen := saved.revision;
        IF step = 'accept' THEN
            SELECT * INTO offer FROM manufacturing.offers o
            WHERE o.id = (fields->>'offer')::uuid AND o.request_id = target_id FOR UPDATE;
            seen := offer.revision;
        ELSIF step IN ('receive', 'end') THEN
            SELECT * INTO offer FROM manufacturing.offers o WHERE o.request_id = target_id
              AND o.status IN ('accepted', 'production', 'completed') FOR UPDATE;
            IF NOT FOUND THEN
                RETURN jsonb_build_object('outcome', 'status', 'status', saved.status);
            END IF;
            seen := offer.revision;
            IF step = 'receive' THEN
                SELECT * INTO batch FROM manufacturing.batches b
                WHERE b.id = (fields->>'batch')::uuid AND b.offer_id = offer.id;
                seen := batch.revision;
            END IF;
        END IF;
        IF seen IS NULL THEN
            RETURN jsonb_build_object('outcome', 'missing');
        ELSIF seen IS DISTINCT FROM expected THEN
            RETURN jsonb_build_object('outcome', 'stale', 'revision', seen::text);
        ELSIF step IN ('edit', 'delete', 'send') AND saved.status <> 'draft' THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', saved.status);
        END IF;
    END IF;

    IF step IN ('create', 'edit') THEN
        -- The files named that are not at the request yet. Each must be a draft of this person's own.
        wrong := '{}';
        FOR given IN
            SELECT fields->>'picture' AS id, 'picture' AS field WHERE fields->>'picture' IS NOT NULL
            UNION ALL
            SELECT f.id, 'files.' || (f.n - 1) FROM jsonb_array_elements_text(coalesce(fields->'files', '[]'))
                WITH ORDINALITY AS f(id, n)
        LOOP
            IF EXISTS (SELECT FROM souqak.files x WHERE x.id = given.id AND x.merchant_id = owner_id
                    AND x.purpose = 'manufacturing-attachment' AND x.parent_id = saved.id::text) THEN
                CONTINUE;
            ELSIF NOT EXISTS (SELECT FROM souqak.files x WHERE x.id = given.id AND x.merchant_id = owner_id
                    AND x.purpose = 'manufacturing-attachment' AND x.parent_id IS NULL
                    AND x.uploaded_by = souqak.request_user() AND x.scan <> 'refused') THEN
                wrong := wrong || jsonb_build_object(given.field, 'unavailable');
            ELSIF NOT given.id = ANY(added) THEN
                added := added || given.id;
            END IF;
        END LOOP;
        IF wrong <> '{}' THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', wrong);
        END IF;
        refusal := souqak.attach_files(owner_id, 'manufacturing-attachment', saved.id::text, added);
        IF refusal IS NOT NULL THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('files',
                CASE WHEN refusal IN ('too_many', 'full') THEN 'too_many' ELSE 'unavailable' END));
        END IF;
        IF step = 'create' THEN
            -- A new draft starts empty and is then filled like any other edit.
            INSERT INTO manufacturing.requests (id, merchant_id) VALUES (saved.id, owner_id);
        END IF;
        UPDATE manufacturing.requests r SET
            factories = coalesce(f.factories, '{}'), category = f.category, product_type = f."productType",
            sku = f.sku, picture = f.picture, quantity = f.quantity,
            color = f.color, sizes = f.sizes, print = f.print, fabric = f.fabric, notes = f.notes,
            speed = f.speed, packaging = f.packaging, requirements = f.requirements, wished_on = f."wishedOn"
        FROM jsonb_to_record(fields) AS f(factories text[], category jsonb, "productType" jsonb, sku text,
            picture text, quantity integer, color jsonb, sizes text, print jsonb, fabric jsonb,
            notes text, speed text, packaging text, requirements text, "wishedOn" date)
        WHERE r.id = saved.id;
        PERFORM manufacturing.note(saved.id, NULL, owner_id, 'supplier', step, '{}');

    ELSIF step = 'delete' THEN
        PERFORM souqak.delete_files_of(owner_id, 'manufacturing-attachment', target_id::text);
        DELETE FROM manufacturing.requests r WHERE r.id = target_id;
        PERFORM manufacturing.note(target_id, NULL, owner_id, 'supplier', step, '{}');

    ELSIF step = 'send' THEN
        SELECT coalesce(jsonb_object_agg(f.name, f.problem), '{}') INTO wrong FROM (VALUES
            ('factories', CASE WHEN cardinality(saved.factories) = 0 THEN 'required' END),
            ('category', CASE WHEN saved.category IS NULL THEN 'required' END),
            ('productType', CASE WHEN saved.product_type IS NULL THEN 'required' END),
            ('quantity', CASE WHEN saved.quantity IS NULL THEN 'required' END),
            ('packaging', CASE WHEN saved.packaging IS NULL THEN 'required' END),
            ('speed', CASE WHEN saved.speed IS NULL AND saved.wished_on IS NULL THEN 'required' END),
            ('wishedOn', CASE WHEN saved.wished_on < manufacturing.today() THEN 'past' END)
        ) AS f(name, problem) WHERE f.problem IS NOT NULL;
        -- Locked, so that no factory closes between this check and its copy. All of them or none.
        PERFORM 1 FROM directory.profiles p JOIN souqak.stores s ON s.id = p.merchant_id
        WHERE p.kind = 'factory' AND p.item->>'id' = ANY(saved.factories) ORDER BY s.id FOR SHARE OF p, s;
        SELECT wrong || coalesce(jsonb_object_agg('factories.' || (c.n - 1), 'unavailable'), '{}') INTO wrong
        FROM unnest(saved.factories) WITH ORDINALITY AS c(id, n)
        WHERE NOT EXISTS (SELECT FROM manufacturing.factory(c.id, owner_id));
        IF wrong <> '{}' THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', wrong);
        END IF;
        UPDATE manufacturing.requests r SET status = 'sent', sent_at = clock_timestamp(), requester = (
            SELECT jsonb_build_object('id', p.item->'id', 'name', p.item->'name', 'city', p.item->'city',
                'category', p.item->'category', 'rating', p.item->'rating')
            FROM directory.profiles p WHERE p.merchant_id = owner_id AND p.kind = 'supplier' AND p.active AND p.listed)
        WHERE r.id = target_id;
        INSERT INTO manufacturing.offers (request_id, factory_id, factory)
        SELECT target_id, f.merchant_id, f.item
        FROM unnest(saved.factories) AS c(id), manufacturing.factory(c.id, owner_id) f;
        PERFORM manufacturing.note(target_id, o.id, owner_id, 'supplier', step, '{}')
        FROM manufacturing.offers o WHERE o.request_id = target_id;

    ELSIF step = 'withdraw' THEN
        -- An accepted offer turns to production with its first step, so "accepted" means nothing has started.
        IF saved.status <> 'sent' AND NOT (saved.status = 'accepted'
            AND coalesce((SELECT s.withdraw_after_accept FROM manufacturing.settings s), false)
            AND EXISTS (SELECT FROM manufacturing.offers o WHERE o.request_id = target_id AND o.status = 'accepted'))
        THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', saved.status);
        END IF;
        UPDATE manufacturing.requests r SET status = 'cancelled' WHERE r.id = target_id;
        PERFORM manufacturing.note(target_id, NULL, owner_id, 'supplier', step, '{}');
        PERFORM manufacturing.close_offers(target_id, NULL, owner_id);

    ELSIF step = 'accept' THEN
        IF saved.status <> 'sent' OR offer.status <> 'quoted' THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', offer.status);
        END IF;
        IF EXISTS (SELECT FROM manufacturing.settings s
                   WHERE now() > offer.quoted_at + make_interval(days => s.quote_valid_days)) THEN
            RETURN jsonb_build_object('outcome', 'expired');
        END IF;
        -- A closed business could not act on the agreement.
        PERFORM 1 FROM souqak.stores s WHERE s.id = offer.factory_id AND s.active FOR SHARE;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('offer', 'unavailable'));
        END IF;
        UPDATE manufacturing.offers o SET status = 'accepted', accepted_at = clock_timestamp() WHERE o.id = offer.id;
        UPDATE manufacturing.requests r SET status = 'accepted' WHERE r.id = target_id;
        PERFORM manufacturing.note(target_id, offer.id, owner_id, 'supplier', step, jsonb_build_object(
            'quantity', offer.quantity, 'totalMinor', offer.total_minor, 'currency', offer.currency,
            'readyOn', offer.ready_on));
        PERFORM manufacturing.close_offers(target_id, offer.id, owner_id);

    ELSIF step = 'receive' THEN
        IF batch.status <> 'handed_over' THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', batch.status);
        END IF;
        IF ((fields->>'accepted')::bigint + (fields->>'damaged')::bigint <= batch.handed) IS NOT TRUE THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('accepted', 'too_high'));
        END IF;
        UPDATE manufacturing.batches b SET status = 'received', accepted = (fields->>'accepted')::integer,
            damaged = (fields->>'damaged')::integer, received_at = clock_timestamp(), receipt_notes = fields->>'notes'
        WHERE b.id = batch.id RETURNING * INTO batch;
        PERFORM manufacturing.note(target_id, offer.id, owner_id, 'supplier', step, jsonb_build_object(
            'batch', batch.position, 'accepted', batch.accepted, 'damaged', batch.damaged,
            'missing', batch.handed - batch.accepted - batch.damaged));
        IF manufacturing.unplanned(offer.id) = 0 AND NOT EXISTS (SELECT FROM manufacturing.batches b
            WHERE b.offer_id = offer.id AND b.status NOT IN ('received', 'dropped')) THEN
            finished := 'complete';
        END IF;

    ELSIF step = 'end' THEN
        IF offer.status = 'completed' THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', offer.status);
        END IF;
        IF EXISTS (SELECT FROM manufacturing.batches b
                   WHERE b.offer_id = offer.id AND b.status IN ('started', 'ready', 'handed_over')) THEN
            RETURN jsonb_build_object('outcome', 'under_way');
        END IF;
        -- Before the first receipt this would be a cancellation, which is a separate decision.
        IF NOT EXISTS (SELECT FROM manufacturing.batches b
                       WHERE b.offer_id = offer.id AND b.status = 'received') THEN
            RETURN jsonb_build_object('outcome', 'nothing_received');
        END IF;
        finished := 'end';
    END IF;

    IF step IN ('withdraw', 'end') THEN
        UPDATE manufacturing.batches b SET status = 'dropped' FROM manufacturing.offers o
        WHERE o.id = b.offer_id AND o.request_id = target_id AND b.status = 'planned';
    END IF;
    IF finished IS NOT NULL THEN
        UPDATE manufacturing.offers o SET status = 'completed', finished_at = clock_timestamp() WHERE o.id = offer.id;
        UPDATE manufacturing.requests r SET status = 'completed' WHERE r.id = target_id;
        PERFORM manufacturing.note(target_id, offer.id, owner_id, 'supplier', finished, jsonb_build_object(
            'agreed', offer.quantity, 'accepted', (SELECT coalesce(sum(b.accepted), 0)
                FROM manufacturing.batches b WHERE b.offer_id = offer.id)));
    END IF;

    INSERT INTO manufacturing.keys (merchant_id, key, target_id, content)
    VALUES (owner_id, key_id, saved.id, content);
    RETURN manufacturing.supplier_answer(owner_id, saved.id);
END
$$;

-- ---------- the factory's actions ----------

-- The first day, from the wished one, on which the line is free for the whole length of a step.
-- A step that is late keeps its line until today.
CREATE FUNCTION manufacturing.line_free_on(owner_id text, wanted text, first_day date, last_day date, own uuid)
RETURNS date LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    day date := first_day;
    today date := manufacturing.today();
    busy_until date;
BEGIN
    LOOP
        SELECT max(greatest(s.ends_on, today)) INTO busy_until
        FROM manufacturing.steps s
        JOIN manufacturing.batches b ON b.id = s.batch_id
        JOIN manufacturing.offers o ON o.id = b.offer_id
        WHERE o.factory_id = owner_id AND b.id IS DISTINCT FROM own AND b.status IN ('planned', 'started')
          AND s.finished_at IS NULL AND lower(s.line) = lower(wanted)
          AND s.starts_on <= day + (last_day - first_day) AND greatest(s.ends_on, today) >= day;
        IF busy_until IS NULL THEN
            RETURN day;
        END IF;
        day := busy_until + 1;
    END LOOP;
END
$$;

-- Plans a new batch, or replaces the part of a planned one that has not started. Steps that have
-- started stay. Null when saved, otherwise the refusal.
CREATE FUNCTION manufacturing.plan_batch(
    owner_id text, offer manufacturing.offers, batch manufacturing.batches, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    wanted integer := (fields->>'quantity')::integer;
    earliest date := manufacturing.today();
    kept integer := 0;
    target uuid := batch.id;
    place integer := batch.position;
    planned record;
    free_on date;
    wrong jsonb := '{}';
BEGIN
    IF offer.status NOT IN ('accepted', 'production') THEN
        RETURN jsonb_build_object('outcome', 'status', 'status', offer.status);
    END IF;
    IF batch.id IS NOT NULL THEN
        IF batch.status NOT IN ('planned', 'started') THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', batch.status);
        END IF;
        SELECT count(*), greatest(earliest, max(s.ends_on) FILTER (WHERE s.finished_at IS NULL)) INTO kept, earliest
        FROM manufacturing.steps s WHERE s.batch_id = batch.id AND s.started_at IS NOT NULL;
        IF kept > 0 AND wanted IS DISTINCT FROM batch.quantity THEN
            wrong := wrong || jsonb_build_object('quantity', 'started');
        END IF;
    END IF;
    IF (wanted <= manufacturing.unplanned(offer.id) + coalesce(batch.quantity, 0)) IS NOT TRUE THEN
        wrong := wrong || jsonb_build_object('quantity', 'too_high');
    END IF;
    -- The steps follow each other, so none can start before the one in front of it ends.
    FOR planned IN SELECT f.n, f."startsOn" AS starts_on, f."endsOn" AS ends_on
        FROM ROWS FROM (jsonb_to_recordset(fields->'steps') AS ("startsOn" date, "endsOn" date))
            WITH ORDINALITY AS f("startsOn", "endsOn", n) ORDER BY f.n
    LOOP
        IF planned.starts_on < earliest THEN
            wrong := wrong || jsonb_build_object('steps.' || (planned.n - 1) || '.startsOn',
                CASE WHEN planned.starts_on < manufacturing.today() THEN 'past' ELSE 'order' END);
        END IF;
        earliest := greatest(earliest, planned.ends_on);
    END LOOP;
    IF wrong <> '{}' THEN
        RETURN jsonb_build_object('outcome', 'invalid', 'errors', wrong);
    END IF;

    -- One planner of this factory at a time, so that two requests cannot book the same line.
    PERFORM pg_advisory_xact_lock(hashtextextended('manufacturing line ' || owner_id, 0));
    FOR planned IN SELECT f.n, f.line, f."startsOn" AS starts_on, f."endsOn" AS ends_on
        FROM ROWS FROM (jsonb_to_recordset(fields->'steps') AS (line text, "startsOn" date, "endsOn" date))
            WITH ORDINALITY AS f(line, "startsOn", "endsOn", n) WHERE f.line IS NOT NULL ORDER BY f.n
    LOOP
        free_on := manufacturing.line_free_on(owner_id, planned.line, planned.starts_on, planned.ends_on, batch.id);
        IF free_on <> planned.starts_on THEN
            RETURN jsonb_build_object('outcome', 'busy', 'field', 'steps.' || (planned.n - 1) || '.line',
                'line', planned.line, 'freeOn', free_on);
        END IF;
    END LOOP;

    IF batch.id IS NULL THEN
        INSERT INTO manufacturing.batches (offer_id, position, quantity)
        SELECT offer.id, coalesce(max(b.position), 0) + 1, wanted
        FROM manufacturing.batches b WHERE b.offer_id = offer.id RETURNING id, position INTO target, place;
    ELSE
        UPDATE manufacturing.batches b SET quantity = wanted WHERE b.id = batch.id;
        DELETE FROM manufacturing.steps s WHERE s.batch_id = batch.id AND s.started_at IS NULL;
    END IF;
    INSERT INTO manufacturing.steps (batch_id, position, name, line, starts_on, ends_on)
    SELECT target, kept + f.n, f.name, f.line, f."startsOn", f."endsOn"
    FROM ROWS FROM (jsonb_to_recordset(fields->'steps') AS (name jsonb, line text, "startsOn" date, "endsOn" date))
        WITH ORDINALITY AS f(name, line, "startsOn", "endsOn", n);
    -- Raises the offer's version, so that a second planner looks at this plan first.
    UPDATE manufacturing.offers o SET status = o.status WHERE o.id = offer.id;
    PERFORM manufacturing.note(offer.request_id, offer.id, owner_id, 'factory', 'plan', jsonb_build_object(
        'batch', place, 'quantity', wanted, 'agreedOn', offer.ready_on, 'plannedOn', earliest));
    RETURN NULL;
END
$$;

-- fields: quantity, totalMinor, currency, readyOn and notes for quote; reason for reject; quantity, steps and
-- perhaps batch for plan; batch and step for start and finish; batch, quantity and notes for
-- handover. expected is the version of the batch when one is named, otherwise of the offer.
-- Every check comes before the first write, because a refusal is a normal answer and commits.
CREATE FUNCTION manufacturing.change_offer(
    owner_id text, key_id uuid, target_id uuid, step text, expected bigint, fields jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    required text;
    content text;
    used manufacturing.keys%ROWTYPE;
    offer manufacturing.offers%ROWTYPE;
    batch manufacturing.batches%ROWTYPE;
    work manufacturing.steps%ROWTYPE;
    refusal jsonb;
BEGIN
    required := CASE step
        WHEN 'review' THEN 'factory.request.quote'
        WHEN 'ready' THEN 'factory.request.quote'
        WHEN 'quote' THEN 'factory.request.quote'
        WHEN 'reject' THEN 'factory.request.reject'
        WHEN 'plan' THEN 'factory.production.plan'
        WHEN 'start' THEN 'factory.production.progress'
        WHEN 'finish' THEN 'factory.production.progress'
        WHEN 'handover' THEN 'factory.production.handover' END;
    IF required IS NULL OR NOT manufacturing.may_change(owner_id, required) THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;

    content := encode(sha256(convert_to(jsonb_build_array(step, target_id, fields)::text, 'UTF8')), 'hex');
    used := manufacturing.earlier(owner_id, key_id);
    IF used.key IS NOT NULL THEN
        IF used.content <> content THEN
            RETURN jsonb_build_object('outcome', 'reused');
        END IF;
        RETURN manufacturing.factory_answer(owner_id, used.target_id);
    END IF;

    -- Both sides lock the request first and the offer second. The other order can deadlock.
    PERFORM 1 FROM manufacturing.requests r WHERE r.id = (
        SELECT o.request_id FROM manufacturing.offers o WHERE o.id = target_id AND o.factory_id = owner_id) FOR UPDATE;
    SELECT * INTO offer FROM manufacturing.offers o WHERE o.id = target_id AND o.factory_id = owner_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('outcome', 'missing');
    END IF;
    IF fields->>'batch' IS NOT NULL OR step IN ('start', 'finish', 'handover') THEN
        SELECT * INTO batch FROM manufacturing.batches b
        WHERE b.id = (fields->>'batch')::uuid AND b.offer_id = target_id;
        IF NOT FOUND THEN
            RETURN jsonb_build_object('outcome', 'missing');
        END IF;
    END IF;
    IF coalesce(batch.revision, offer.revision) IS DISTINCT FROM expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(batch.revision, offer.revision)::text);
    END IF;

    IF step IN ('review', 'ready', 'quote', 'reject') THEN
        IF offer.status NOT IN ('new', 'review', 'ready', 'quoted')
            OR (step IN ('review', 'ready') AND offer.status IN ('ready', 'quoted'))
            OR (step = 'review' AND offer.status = 'review') THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', offer.status);
        END IF;
    END IF;

    IF step IN ('review', 'ready') THEN
        UPDATE manufacturing.offers o SET status = step WHERE o.id = target_id;
        PERFORM manufacturing.note(offer.request_id, target_id, owner_id, 'factory', step, '{}');

    ELSIF step = 'quote' THEN
        IF ((fields->>'readyOn')::date >= manufacturing.today()) IS NOT TRUE THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('readyOn', 'past'));
        END IF;
        UPDATE manufacturing.offers o SET status = 'quoted', quantity = (fields->>'quantity')::integer,
            total_minor = (fields->>'totalMinor')::bigint, currency = fields->>'currency',
            ready_on = (fields->>'readyOn')::date, quote_notes = fields->>'notes', quoted_at = clock_timestamp()
        WHERE o.id = target_id;
        PERFORM manufacturing.note(offer.request_id, target_id, owner_id, 'factory', step, fields - 'notes');

    ELSIF step = 'reject' THEN
        -- An open quote ends with it. The timeline still has what was offered.
        UPDATE manufacturing.offers o SET status = 'rejected', reason = fields->>'reason', quantity = NULL,
            total_minor = NULL, ready_on = NULL, quote_notes = NULL, quoted_at = NULL
        WHERE o.id = target_id;
        PERFORM manufacturing.note(offer.request_id, target_id, owner_id, 'factory', step, jsonb_build_object(
            'reason', fields->>'reason', 'quoteWithdrawn', offer.status = 'quoted'));

    ELSIF step = 'plan' THEN
        refusal := manufacturing.plan_batch(owner_id, offer, batch, fields);
        IF refusal IS NOT NULL THEN
            RETURN refusal;
        END IF;

    ELSIF step IN ('start', 'finish') THEN
        IF batch.status NOT IN ('planned', 'started') THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', batch.status);
        END IF;
        -- Only the first unfinished step can move: it starts once, then it finishes once.
        SELECT * INTO work FROM manufacturing.steps s
        WHERE s.batch_id = batch.id AND s.finished_at IS NULL ORDER BY s.position LIMIT 1;
        IF work.position IS DISTINCT FROM (fields->>'step')::integer
            OR (work.started_at IS NULL) <> (step = 'start') THEN
            RETURN jsonb_build_object('outcome', 'order', 'step', work.position);
        END IF;
        UPDATE manufacturing.steps s SET
            started_at = coalesce(s.started_at, clock_timestamp()),
            finished_at = CASE WHEN step = 'finish' THEN clock_timestamp() END
        WHERE s.batch_id = batch.id AND s.position = work.position;
        UPDATE manufacturing.batches b SET status = CASE WHEN EXISTS (SELECT FROM manufacturing.steps s
            WHERE s.batch_id = b.id AND s.finished_at IS NULL) THEN 'started' ELSE 'ready' END
        WHERE b.id = batch.id;
        IF offer.status = 'accepted' THEN
            UPDATE manufacturing.offers o SET status = 'production' WHERE o.id = target_id;
        END IF;
        PERFORM manufacturing.note(offer.request_id, target_id, owner_id, 'factory', step, jsonb_build_object(
            'batch', batch.position, 'step', work.position, 'name', work.name));

    ELSIF step = 'handover' THEN
        IF batch.status <> 'ready' THEN
            RETURN jsonb_build_object('outcome', 'status', 'status', batch.status);
        END IF;
        IF ((fields->>'quantity')::integer <= batch.quantity) IS NOT TRUE THEN
            RETURN jsonb_build_object('outcome', 'invalid', 'errors', jsonb_build_object('quantity', 'too_high'));
        END IF;
        UPDATE manufacturing.batches b SET status = 'handed_over', handed = (fields->>'quantity')::integer,
            handed_at = clock_timestamp(), handover_notes = fields->>'notes'
        WHERE b.id = batch.id;
        PERFORM manufacturing.note(offer.request_id, target_id, owner_id, 'factory', step, jsonb_build_object(
            'batch', batch.position, 'quantity', (fields->>'quantity')::integer, 'planned', batch.quantity));
    END IF;

    INSERT INTO manufacturing.keys (merchant_id, key, target_id, content)
    VALUES (owner_id, key_id, target_id, content);
    RETURN manufacturing.factory_answer(owner_id, target_id);
END
$$;

-- ---------- reading ----------

CREATE FUNCTION manufacturing.read_request(owner_id text, target_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    found jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'supplier.manufacturing.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT manufacturing.supplier_view(r) INTO found FROM manufacturing.requests r
    WHERE r.id = target_id AND r.merchant_id = owner_id;
    RETURN CASE WHEN found IS NULL THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'request', found) END;
END
$$;

CREATE FUNCTION manufacturing.read_offer(owner_id text, target_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    found jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'factory.request.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT manufacturing.factory_view(o) INTO found FROM manufacturing.offers o
    WHERE o.id = target_id AND o.factory_id = owner_id;
    RETURN CASE WHEN found IS NULL THEN jsonb_build_object('outcome', 'missing')
        ELSE jsonb_build_object('outcome', 'ok', 'request', found) END;
END
$$;

-- filters: status, q, month (YYYY-MM, business days) and page. The counts ignore the filters.
CREATE FUNCTION manufacturing.list_requests(owner_id text, filters jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    page_size constant integer := 20;
    page integer := coalesce((filters->>'page')::integer, 1);
    words text := lower(filters->>'q');
    answer jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'supplier.manufacturing.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    WITH mine AS (
        SELECT * FROM manufacturing.requests r WHERE r.merchant_id = owner_id
    ), found AS (
        SELECT * FROM mine m
        WHERE (filters->>'status' IS NULL OR m.status = filters->>'status')
          AND (filters->>'month' IS NULL OR filters->>'month' =
               to_char(coalesce(m.sent_at, m.created_at) AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM'))
          AND (words IS NULL OR strpos(lower(concat_ws(' ', m.number, m.sku,
               m.product_type->>'ar', m.product_type->>'en')), words) > 0)
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'pageSize', page_size,
        'total', (SELECT count(*) FROM found),
        'counts', (SELECT jsonb_build_object(
            'draft', count(*) FILTER (WHERE m.status = 'draft'), 'sent', count(*) FILTER (WHERE m.status = 'sent'),
            'accepted', count(*) FILTER (WHERE m.status = 'accepted'),
            'completed', count(*) FILTER (WHERE m.status = 'completed'),
            'cancelled', count(*) FILTER (WHERE m.status = 'cancelled')) FROM mine m),
        'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'number', p.number::text,
                'status', p.status, 'revision', p.revision::text, 'category', p.category,
                'productType', p.product_type, 'sku', p.sku,
                'picture', manufacturing.picture_of(owner_id, p.id, p.picture), 'quantity', p.quantity,
                'createdAt', manufacturing.utc(p.created_at), 'sentAt', manufacturing.utc(p.sent_at),
                'asked', cardinality(p.factories), 'quotes', o.quotes, 'factory', o.chosen)
                ORDER BY p.number DESC), '[]')
            FROM (SELECT * FROM found f ORDER BY f.number DESC LIMIT page_size OFFSET (page - 1) * page_size) p,
            LATERAL (SELECT count(*) FILTER (WHERE x.status = 'quoted') AS quotes,
                    (jsonb_agg(x.factory) FILTER (WHERE x.status IN ('accepted', 'production', 'completed')))->0 AS chosen
                FROM manufacturing.offers x WHERE x.request_id = p.id) o))
    INTO answer;
    RETURN answer;
END
$$;

-- As above, with sku. status is a group or one exact status.
CREATE FUNCTION manufacturing.list_offers(owner_id text, filters jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    page_size constant integer := 20;
    page integer := coalesce((filters->>'page')::integer, 1);
    words text := lower(filters->>'q');
    files_too boolean;
    answer jsonb;
BEGIN
    IF NOT souqak.allowed(owner_id, 'factory.request.read') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    files_too := souqak.allowed(owner_id, 'factory.attachment.read');
    WITH mine AS (
        SELECT o.id, o.status, CASE WHEN o.status IN ('new', 'completed') THEN o.status
                WHEN o.status IN ('rejected', 'closed') THEN 'cancelled' ELSE 'progress' END AS part, o.revision, o.sent_at, o.accepted_at,
            o.finished_at, o.total_minor, o.currency, o.factory->'minimumUnits' AS minimum, r.number, r.requester,
            r.id AS request_id, r.merchant_id AS owner,
            r.product_type, r.sku, r.picture, r.sizes, r.color, coalesce(o.quantity, r.quantity) AS quantity
        FROM manufacturing.offers o JOIN manufacturing.requests r ON r.id = o.request_id
        WHERE o.factory_id = owner_id
    ), found AS (
        SELECT * FROM mine m
        WHERE (filters->>'status' IS NULL OR filters->>'status' IN (m.status, m.part))
          AND (filters->>'sku' IS NULL OR m.sku = filters->>'sku')
          AND (filters->>'month' IS NULL OR filters->>'month' =
               to_char(m.sent_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM'))
          AND (words IS NULL OR strpos(lower(concat_ws(' ', m.number, m.sku,
               m.requester->'name'->>'ar', m.requester->'name'->>'en')), words) > 0)
    )
    SELECT jsonb_build_object('outcome', 'ok', 'page', page, 'pageSize', page_size,
        'total', (SELECT count(*) FROM found),
        'counts', (SELECT jsonb_build_object(
            'new', count(*) FILTER (WHERE m.status = 'new'), 'review', count(*) FILTER (WHERE m.status = 'review'),
            'ready', count(*) FILTER (WHERE m.status = 'ready'), 'progress', count(*) FILTER (WHERE m.part = 'progress'),
            'completed', count(*) FILTER (WHERE m.status = 'completed'),
            'cancelled', count(*) FILTER (WHERE m.part = 'cancelled')) FROM mine m),
        -- From the accepted quote to the last receipt. Null until something is completed.
        'averageDays', (SELECT round(avg(extract(epoch FROM m.finished_at - m.accepted_at)) / 86400)
            FROM mine m WHERE m.status = 'completed'),
        'skus', (SELECT coalesce(jsonb_agg(DISTINCT m.sku), '[]') FROM mine m WHERE m.sku IS NOT NULL),
        'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'number', p.number::text,
                'status', p.status, 'group', p.part, 'revision', p.revision::text, 'trader', p.requester,
                'productType', p.product_type, 'sku', p.sku, 'sizes', p.sizes, 'color', p.color,
                'picture', CASE WHEN files_too AND p.part <> 'cancelled'
                    THEN manufacturing.picture_of(p.owner, p.request_id, p.picture) END,
                'quantity', p.quantity, 'minimumUnits', p.minimum, 'totalMinor', p.total_minor,
                'currency', p.currency, 'sentAt', manufacturing.utc(p.sent_at)) ORDER BY p.sent_at DESC, p.id), '[]')
            FROM (SELECT * FROM found f ORDER BY f.sent_at DESC, f.id
                  LIMIT page_size OFFSET (page - 1) * page_size) p))
    INTO answer;
    RETURN answer;
END
$$;

-- Piece 7 asks this before anything happens to a file of a request. The supplier adds and changes
-- files of its drafts. A factory only reads, and only while its copy of the request is open.
CREATE FUNCTION manufacturing.request_files(store_id text, parent text, step text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    target uuid;
BEGIN
    IF parent IS NULL THEN
        RETURN step = 'add' AND souqak.allowed(store_id, 'supplier.manufacturing.write');
    END IF;
    IF parent !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
        RETURN false;
    END IF;
    target := parent::uuid;
    IF step = 'read' THEN
        RETURN EXISTS (SELECT FROM manufacturing.requests r WHERE r.id = target AND r.merchant_id = store_id
                AND souqak.allowed(store_id, 'supplier.manufacturing.read'))
            OR EXISTS (SELECT FROM manufacturing.offers o JOIN manufacturing.requests r ON r.id = o.request_id
                WHERE r.id = target AND r.merchant_id = store_id AND o.status NOT IN ('rejected', 'closed')
                  AND souqak.allowed(o.factory_id, 'factory.request.read')
                  AND souqak.allowed(o.factory_id, 'factory.attachment.read'));
    END IF;
    IF step NOT IN ('add', 'change') OR NOT souqak.allowed(store_id, 'supplier.manufacturing.write') THEN
        RETURN false;
    END IF;
    PERFORM 1 FROM manufacturing.requests r
    WHERE r.id = target AND r.merchant_id = store_id AND r.status = 'draft' FOR SHARE;
    RETURN FOUND;
END
$$;

-- The gate decides. The names are the ones the server asks for before it: any one is enough.
UPDATE souqak.file_purposes SET gate = 'manufacturing.request_files',
    read_permissions = read_permissions || '{supplier.manufacturing.read,factory.attachment.read}',
    write_permissions = write_permissions || '{supplier.manufacturing.write}'
WHERE name = 'manufacturing-attachment';

-- ---------- notices ----------

-- The timeline is written once for each real step, so it says who on the other side is told. A
-- factory is told about its own copy, a supplier about its request.
CREATE FUNCTION manufacturing.tell() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    request manufacturing.requests%ROWTYPE;
    offer manufacturing.offers%ROWTYPE;
    what text;
BEGIN
    SELECT * INTO request FROM manufacturing.requests r WHERE r.id = NEW.request_id;
    SELECT * INTO offer FROM manufacturing.offers o WHERE o.id = NEW.offer_id;
    IF NEW.side = 'supplier' THEN
        what := CASE NEW.action
            WHEN 'send' THEN 'factory.request.new'
            WHEN 'accept' THEN 'factory.quote.accepted'
            -- Withdrawn, or another quote was taken. A factory that gave none hears nothing of the second.
            WHEN 'close' THEN CASE WHEN request.status = 'cancelled' THEN 'factory.request.cancelled'
                WHEN offer.total_minor IS NOT NULL THEN 'factory.quote.declined' END
            WHEN 'receive' THEN 'factory.batch.received'
            WHEN 'complete' THEN 'factory.production.finished'
            WHEN 'end' THEN 'factory.production.finished' END;
        IF what IS NOT NULL THEN
            PERFORM souqak.notify(what, offer.id::text, business => offer.factory_id,
                permission => 'factory.request.read', step => NEW.id::text,
                vals => jsonb_build_object('number', request.number::text));
        END IF;
    ELSE
        what := CASE NEW.action
            WHEN 'quote' THEN 'supplier.production.quoted'
            WHEN 'reject' THEN 'supplier.production.declined'
            WHEN 'start' THEN 'supplier.production.started'
            WHEN 'handover' THEN 'supplier.production.handed-over' END;
        IF what IS NOT NULL THEN
            -- "Started" is said once for a request, however many steps follow.
            PERFORM souqak.notify(what, request.id::text, business => request.merchant_id,
                permission => 'supplier.manufacturing.read',
                step => CASE WHEN NEW.action = 'start' THEN '' ELSE NEW.id::text END,
                vals => jsonb_build_object('number', request.number::text));
        END IF;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER tell AFTER INSERT ON manufacturing.events
    FOR EACH ROW WHEN (NEW.offer_id IS NOT NULL) EXECUTE FUNCTION manufacturing.tell();

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA manufacturing FROM PUBLIC;
GRANT USAGE ON SCHEMA manufacturing TO sq_member;
GRANT EXECUTE ON FUNCTION
    manufacturing.change_request(text,uuid,uuid,text,bigint,jsonb),
    manufacturing.change_offer(text,uuid,uuid,text,bigint,jsonb),
    manufacturing.read_request(text,uuid), manufacturing.read_offer(text,uuid),
    manufacturing.list_requests(text,jsonb), manufacturing.list_offers(text,jsonb) TO sq_member;

COMMIT;
