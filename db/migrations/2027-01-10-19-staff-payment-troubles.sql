-- The payment problems on the staff money page. Apply after 2027-01-10-03-payments.sql, under the same owner.
--
-- That file gave these three to nobody until server code asks for them. lib/server/payment-troubles.ts does now.
-- Each of them asks for the person's own staff right first.
BEGIN;

GRANT EXECUTE ON FUNCTION souqak.money_payment_troubles(), souqak.money_refund_again(text),
    souqak.money_return_other_amount(text,text) TO sq_app;

COMMIT;
