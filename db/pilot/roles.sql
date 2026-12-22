CREATE ROLE sq_pilot_owner NOLOGIN;
CREATE ROLE sq_guest NOLOGIN;
CREATE ROLE sq_member NOLOGIN;
CREATE ROLE sq_publish NOLOGIN;
CREATE ROLE sq_shopper NOLOGIN;
CREATE ROLE sq_accounts NOLOGIN;
CREATE ROLE sq_app NOLOGIN;
CREATE ROLE sq_pilot_inventory_a NOLOGIN IN ROLE sq_member;
CREATE ROLE sq_pilot_inventory_b NOLOGIN IN ROLE sq_member;
CREATE ROLE sq_pilot_team_a NOLOGIN;
CREATE ROLE sq_pilot_team_b NOLOGIN;

GRANT sq_publish TO sq_pilot_owner WITH INHERIT FALSE, SET TRUE;
-- The website's one login belongs to sq_app only. See 2026-12-22-app-connection.sql.
GRANT sq_guest, sq_member, sq_shopper, sq_accounts TO sq_app WITH INHERIT TRUE, SET FALSE;
REVOKE ALL ON DATABASE souqak_merchant_pilot FROM PUBLIC;
GRANT CONNECT ON DATABASE souqak_merchant_pilot TO sq_app;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CREATE ON DATABASE souqak_merchant_pilot TO sq_pilot_owner;
