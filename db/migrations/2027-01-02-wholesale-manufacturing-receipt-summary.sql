-- The requester sees the receipt policy and the units outstanding across the whole agreement.
BEGIN;

CREATE OR REPLACE FUNCTION manufacturing.offer_view(o manufacturing.offers, viewer text) RETURNS jsonb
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
        || CASE WHEN viewer = 'supplier' AND o.status IN ('accepted', 'production', 'completed')
            THEN (SELECT jsonb_build_object(
                'shortUnitsStayOwed', s.short_units_stay_owed,
                'remainingUnits', CASE WHEN o.status = 'completed' THEN 0 ELSE
                    o.quantity - coalesce((SELECT sum(CASE WHEN s.short_units_stay_owed
                        THEN b.accepted ELSE b.quantity END)
                        FROM manufacturing.batches b WHERE b.offer_id = o.id AND b.status = 'received'), 0) END)
                FROM manufacturing.settings s)
            ELSE '{}'::jsonb END
$$;

COMMIT;
