-- A save over a colleague's draft can keep that draft. Apply after the store pictures, under the same migration
-- owner. The function names what happens (save, keep, template, restore) in place of a yes or no, so that the
-- history says which one it was. The rest of it stays exactly as it was reviewed.
BEGIN;

DROP FUNCTION souqak.save_site_page(text,text,bigint,jsonb,text,boolean);

-- Saves the whole page as the new draft. action: 'save' is the plain one. With 'template', 'restore' and 'keep'
-- the draft that was there stays among the versions. 'keep' is a save over the draft of a colleague.
-- expected 0: there is no draft yet.
CREATE FUNCTION souqak.save_site_page(
    owner_id text, page_name text, expected bigint, wanted jsonb, from_template text, action text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    saved appearance_private.site_drafts%ROWTYPE;
    refused text;
    picture text;
BEGIN
    IF action IS NULL OR action NOT IN ('save', 'keep', 'template', 'restore') THEN
        RAISE EXCEPTION 'Unknown way to save a page' USING ERRCODE = '22023';
    END IF;
    IF NOT souqak.may_site(owner_id, 'edit') THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    SELECT * INTO saved FROM appearance_private.site_drafts d
    WHERE d.merchant_id = owner_id AND d.page = page_name FOR UPDATE;
    -- A repeated click finds its own work already saved.
    IF saved.data = wanted AND expected IN (saved.revision, saved.revision - 1) THEN
        RETURN jsonb_build_object('outcome', 'ok', 'revision', saved.revision::text);
    END IF;
    IF coalesce(saved.revision, 0) <> expected THEN
        RETURN jsonb_build_object('outcome', 'stale', 'revision', coalesce(saved.revision, 0)::text);
    END IF;

    -- A product may still be hidden, but never belong to somebody else.
    SELECT min(n.id) INTO refused FROM unnest(appearance_private.site_ids(wanted, 'product')) n(id)
    WHERE NOT EXISTS (SELECT FROM souqak.products p WHERE p.id = n.id AND p.merchant_id = owner_id);
    IF refused IS NOT NULL THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', 'product.' || refused);
    END IF;
    -- In a block of its own: when one picture is refused, none is attached.
    BEGIN
        FOREACH picture IN ARRAY appearance_private.site_ids(wanted, 'file') LOOP
            IF NOT souqak.take_picture(owner_id, picture) THEN
                refused := 'file.' || picture;
                RAISE EXCEPTION USING ERRCODE = 'SQ001';
            END IF;
        END LOOP;
    EXCEPTION WHEN SQLSTATE 'SQ001' THEN
        RETURN jsonb_build_object('outcome', 'wrong', 'field', refused);
    END;

    IF action <> 'save' AND saved.revision IS NOT NULL THEN
        INSERT INTO appearance_private.site_versions (merchant_id, page, revision, data, template, published, made_at, made_by)
        VALUES (owner_id, page_name, saved.revision, saved.data, saved.template, false, saved.saved_at, saved.saved_by)
        ON CONFLICT DO NOTHING;
        -- Choosing templates all day must not fill the database. Published versions always stay.
        DELETE FROM appearance_private.site_versions v WHERE v.merchant_id = owner_id AND v.page = page_name
            AND NOT v.published AND v.revision NOT IN (
                SELECT x.revision FROM appearance_private.site_versions x
                WHERE x.merchant_id = owner_id AND x.page = page_name AND NOT x.published
                ORDER BY x.revision DESC LIMIT 20);
    END IF;
    INSERT INTO appearance_private.site_drafts (merchant_id, page, revision, data, template, saved_by)
    VALUES (owner_id, page_name, 1, wanted, from_template, souqak.request_user())
    ON CONFLICT (merchant_id, page) DO UPDATE SET revision = saved.revision + 1, data = wanted,
        template = CASE WHEN action IN ('template', 'restore') THEN from_template ELSE saved.template END,
        saved_at = clock_timestamp(), saved_by = EXCLUDED.saved_by;
    -- An editor saves every few seconds, so a plain save leaves no line. The draft knows who and when.
    IF action <> 'save' THEN
        PERFORM souqak.add_setting_line(owner_id, 'site', page_name, action, expected + 1,
            jsonb_strip_nulls(jsonb_build_object('template', from_template)));
    END IF;
    RETURN jsonb_build_object('outcome', 'ok', 'revision', (expected + 1)::text);
END
$$;

REVOKE ALL ON FUNCTION souqak.save_site_page(text,text,bigint,jsonb,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.save_site_page(text,text,bigint,jsonb,text,text) TO sq_app;

COMMIT;
