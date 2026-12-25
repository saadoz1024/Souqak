-- The address of an account that a company sign-in makes. Apply after 2027-01-10-05-openid.sql, under the same owner.
--
-- openid_sign_in saves a new account together with the notice about its link. The server saved the readable address a
-- moment later, and a mail worker that looked in between found no address and closed the mail for good (claim_outbox).
-- Now the address is saved with the account, and the app's login may only call the function that does this.
--
-- About a comment in 2027-01-10-05, whose text is pinned: removing a company ends every other session "as after a new
-- password". It does only that. A new password also gives this session a new key. Removing a company does not have to:
-- whoever came in through the company has a session of their own, and that one ends.
BEGIN;

-- p_address: the readable address of p_email, or null.
CREATE FUNCTION auth_private.openid_sign_in(p_company text, p_subject text, p_email text, p_open boolean,
    p_id text, p_salt bytea, p_hash bytea, p_session text, p_session_expires bigint,
    p_ticket text, p_ticket_expires bigint, p_next text, p_device text, p_time bigint, p_address text)
RETURNS TABLE (outcome text, person_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RETURN QUERY SELECT s.outcome, s.person_id FROM auth_private.openid_sign_in(p_company, p_subject, p_email, p_open,
        p_id, p_salt, p_hash, p_session, p_session_expires, p_ticket, p_ticket_expires, p_next, p_device, p_time) s;
    -- p_id has a profile only when the account was made just now. As in remember_email, only the account's own address.
    UPDATE souqak.shopper_profiles p SET email = p_address
    WHERE p.account_id = p_id AND souqak.owns_email(p_id, p_address);
END
$$;

-- The app's login calls only this one from now on.
REVOKE ALL ON FUNCTION auth_private.openid_sign_in(
    text, text, text, boolean, text, bytea, bytea, text, bigint, text, bigint, text, text, bigint) FROM sq_accounts;
REVOKE ALL ON FUNCTION auth_private.openid_sign_in(
    text, text, text, boolean, text, bytea, bytea, text, bigint, text, bigint, text, text, bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_private.openid_sign_in(
    text, text, text, boolean, text, bytea, bytea, text, bigint, text, bigint, text, text, bigint, text) TO sq_accounts;
COMMIT;
