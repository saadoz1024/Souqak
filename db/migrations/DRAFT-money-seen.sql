-- Two pages of one store that both show the old balance take its money once, not twice. Whoever asks says which withdrawal
-- was the newest one on the page. When the store has asked for money since, the answer is 'stale' and nothing is taken.
-- DRAFT: it gets its number when it is joined, after 2027-01-04-owner-takes-money.sql.
BEGIN;

DO $$
DECLARE
    one record;
    -- As it is stored today: 2027-01-04-owner-takes-money.sql changed it after 2026-12-25-money.sql.
    today text := pg_get_functiondef('souqak.money_withdraw(uuid,bigint)'::regprocedure);
BEGIN
    FOR one IN SELECT * FROM (VALUES
        ('(attempt uuid, amount bigint)', '(attempt uuid, amount bigint, seen uuid)'),
        -- After the lock, so that whoever waited reads what the other one took. After the same key was looked for, so that
        -- a request that is sent again still gets its first answer. The order is the one of souqak.money_wallet.
        ('SELECT * INTO place FROM money.destinations d', 'IF (SELECT w.id FROM money.withdrawals w WHERE w.merchant_id = store
            ORDER BY w.requested_at DESC, w.id LIMIT 1) IS DISTINCT FROM seen THEN
        RETURN ''{"outcome": "stale"}'';
    END IF;
    SELECT * INTO place FROM money.destinations d')) AS f(was, becomes)
    LOOP
        IF (length(today) - length(replace(today, one.was, ''))) / length(one.was) <> 1 THEN
            RAISE EXCEPTION 'Unexpected text in souqak.money_withdraw: %', one.was;
        END IF;
        today := replace(today, one.was, one.becomes);
    END LOOP;
    EXECUTE today;
END
$$;

-- Nobody asks any more without saying what the page showed.
DROP FUNCTION souqak.money_withdraw(uuid,bigint);
REVOKE ALL ON FUNCTION souqak.money_withdraw(uuid,bigint,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION souqak.money_withdraw(uuid,bigint,uuid) TO sq_app;

COMMIT;
