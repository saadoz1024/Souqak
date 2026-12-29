-- Keep the timestamp-only overload for older applications during rollout.
-- A conversation UUID breaks ties when two last messages have the same timestamp.
BEGIN;

CREATE FUNCTION messaging.list_conversations(show text, find text, before_place bigint, before_id uuid, size integer) RETURNS jsonb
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
        WHERE (before_place IS NULL OR (messaging.place(e), (e.c).id) <
            (before_place, coalesce(before_id, '00000000-0000-0000-0000-000000000000'::uuid)))
          AND CASE show WHEN 'unread' THEN e.unread > 0 WHEN 'favorite' THEN e.favorite ELSE true END
          AND (wanted IS NULL OR strpos((e.c).search, wanted) > 0
              OR CASE WHEN e.asking THEN messaging.named(NULL, (e.c).answerer, wanted)
                  ELSE messaging.named((e.c).asker_person, (e.c).asker_business, wanted) END)
        ORDER BY (e.c).last_at DESC, (e.c).id DESC LIMIT size + 1);
    RETURN jsonb_build_object('outcome', 'ok',
        'conversations', (SELECT coalesce(jsonb_agg(messaging.conversation_view(e) ORDER BY (e.c).last_at DESC, (e.c).id DESC), '[]')
            FROM unnest(page[1:size]) e),
        'next', CASE WHEN cardinality(page) > size THEN concat(messaging.place(page[size]), ':', ((page[size]).c).id) END,
        'counts', (SELECT jsonb_build_object('all', count(*), 'unread', count(*) FILTER (WHERE e.unread > 0),
                'favorite', count(*) FILTER (WHERE e.favorite), 'messages', coalesce(sum(e.unread), 0))
            FROM messaging.inbox(me, acting_for) e));
END
$$;
REVOKE ALL ON FUNCTION messaging.list_conversations(text, text, bigint, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION messaging.list_conversations(text, text, bigint, uuid, integer) TO sq_app;

COMMIT;
