-- What the background worker and the payments connection may do. Apply after orders, options in orders
-- and files, under the same migration owner.
--
-- Two roles beside sq_app, each reached through one login of its own (lib/server/worker-db.ts).
-- db/roles.sql makes them, and db/pilot/app-roles.sql for the local pilot. Neither may ever be a member
-- of sq_app, nor sq_app of them. They see no table, only the functions granted to them.
--   sq_worker    scans files, cleans the storage, frees unpaid orders, and later sends the outbox
--   sq_payments  says that a payment or a refund happened. Guests, shoppers and the website share
--                sq_app, so nothing that says "paid" or "refunded" may be granted to sq_app or sq_worker
--
-- A later piece grants its own functions in its own migration, and never a table. sq_payments gets
-- nothing here: souqak.refund_part stays internal, because it only writes our ledger, and the functions
-- that speak for the payment company come with the payments piece.
BEGIN;

GRANT USAGE ON SCHEMA souqak TO sq_worker, sq_payments;

-- The virus scanner. The files migration called this role sq_scanner. It is sq_worker now.
GRANT EXECUTE ON FUNCTION souqak.next_file_scans(integer), souqak.set_scan_result(uuid,text) TO sq_worker;

-- These three stay with sq_app as well, because a request of the website calls them: the checkout frees
-- stock before it counts (checkout-submission.ts), and an upload cleans up behind itself (files.ts).
-- They do only what is due anyway, so a guest who calls them gains nothing.
GRANT EXECUTE ON FUNCTION souqak.next_file_cleaning(integer), souqak.file_cleaned(uuid),
    souqak.expire_unpaid_orders(integer) TO sq_worker;

COMMIT;
