-- DRAFT, never applied yet. The lead gives it its number at the join, and only then it goes into
-- db/pilot/migrations.json. Apply after 2026-12-24-12-shared-files.sql, under the same owner.
--
-- Asked for one file to scan, the function could take several. It looked for them in a subquery (WHERE id IN
-- (SELECT ... LIMIT most FOR UPDATE SKIP LOCKED)), and PostgreSQL may run such a subquery once for every file it
-- compares. Each time it passes by what it took before, and takes the next one. This happened with statistics from
-- the first days, when there was one file. The worker scanned one, and the others waited 10 minutes for nothing.
-- What stands in WITH and locks its rows runs once, whatever the statistics say. Who may call it stays as it is.
BEGIN;

CREATE OR REPLACE FUNCTION souqak.next_file_scans(most integer) RETURNS uuid[]
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    WITH due AS (
        SELECT f.id FROM souqak.files f WHERE f.scan = 'waiting' AND f.scan_due <= clock_timestamp()
        ORDER BY f.scan_due LIMIT most FOR UPDATE SKIP LOCKED
    ), taken AS (
        UPDATE souqak.files f SET scan_due = clock_timestamp() + interval '10 minutes'
        FROM due WHERE f.id = due.id
        RETURNING f.storage_key
    )
    SELECT coalesce(array_agg(t.storage_key), '{}') FROM taken t
$$;

COMMIT;
