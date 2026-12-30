BEGIN;

-- VEN-016. Which of these product numbers are products of the store, for the choice in the vendor's list, and whether the
-- list shows each one with this search, status and period. It only reads. As in find_products, both rights of the vendor
-- home are asked in the same moment as the read. A number of another store and an unknown one are both left out, so the
-- answer tells nothing about either.
-- `shown` follows the rules of find_products. tests/ven-016-product-choice.mjs compares the two.
-- `version` is the person's membership in this store. The team gives it a new one with every change of a right.
CREATE FUNCTION souqak.chosen_products(numbers bigint[], words text, in_status text, from_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    store text := current_setting('souqak.merchant_id', true);
    plain text := coalesce(souqak.plain_text(words), '');
    first_made timestamptz := from_day::timestamp AT TIME ZONE 'Asia/Riyadh';
BEGIN
    IF NOT souqak.catalog_allowed(store, 'read')
       OR souqak.allowed(store, 'vendor.order.read') IS NOT TRUE THEN
        RETURN jsonb_build_object('outcome', 'denied');
    END IF;
    RETURN jsonb_build_object('outcome', 'ok',
        'version', souqak.my_team_place(store)->'membershipVersion',
        'items', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'shown',
                (plain = '' OR position(plain IN souqak.plain_text(p.name_ar)) > 0
                            OR position(plain IN souqak.plain_text(p.name_en)) > 0)
                AND CASE WHEN p.archived_at IS NOT NULL THEN in_status IS NOT DISTINCT FROM 'archived'
                         WHEN in_status IS NULL THEN true
                         WHEN p.published THEN in_status = 'published'
                         WHEN p.waiting THEN in_status = 'waiting' ELSE in_status = 'draft' END
                AND (first_made IS NULL OR coalesce((SELECT max(h.at) FROM souqak.product_history h
                    WHERE h.merchant_id = store AND h.product_id = p.id AND h.action = 'create') >= first_made, false)))
                ORDER BY p.number), '[]')
            FROM souqak.products p
            WHERE p.merchant_id = store AND p.number = ANY (numbers[1:100])));
END
$$;

REVOKE ALL ON FUNCTION souqak.chosen_products(bigint[],text,text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.chosen_products(bigint[],text,text,date) TO sq_app;

COMMIT;
