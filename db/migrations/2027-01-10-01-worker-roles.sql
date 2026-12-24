-- SCRATCH, for the trial of payments, outbox and roles. The real file is being written by Backend.
--
-- The two roles of the background work. They are made BEFORE this file, as sq_app was: the owner that runs the
-- migrations may not create roles ("permission denied to create role"). db/roles.sql and db/pilot/app-roles.sql do it.
--   CREATE ROLE sq_worker NOLOGIN;     the worker: file scans, outbox, expiry
--   CREATE ROLE sq_payments NOLOGIN;   settles payments and refunds
-- Later migrations grant to them.
BEGIN;

-- Stops here, with the name of the role, and not halfway through a later file.
DO $$ BEGIN PERFORM 'sq_worker'::regrole, 'sq_payments'::regrole; END $$;

COMMIT;
