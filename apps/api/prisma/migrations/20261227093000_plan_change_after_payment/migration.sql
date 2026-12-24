-- The plan an invoice is for, when the plan starts only after its payment is confirmed. New column only: on earlier invoices it stays empty.
ALTER TABLE "saas_invoices" ADD COLUMN     "planChange" JSONB;
