-- Runs once, when the volume is new. Like a hosted database: the owner of our database may make roles but is
-- no superuser. The app, the worker and the payments get their own logins from tools/migrate.mjs.
\getenv owner_password SYSTEM_OWNER_PASSWORD
CREATE ROLE souqak_owner LOGIN CREATEROLE NOSUPERUSER NOCREATEDB NOREPLICATION NOBYPASSRLS PASSWORD :'owner_password';
CREATE DATABASE souqak OWNER souqak_owner;
REVOKE ALL ON DATABASE souqak FROM PUBLIC;
