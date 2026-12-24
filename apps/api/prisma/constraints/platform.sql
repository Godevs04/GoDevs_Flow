-- Platform (TeamGoDevs) billing and operations, and background jobs. Idempotent; applied after rls.sql by
-- scripts/apply-rls.mjs, as the schema owner.

-- ---------------------------------------------------------------- seller settings and numbering

ALTER TABLE platform_billing_settings DROP CONSTRAINT IF EXISTS platform_billing_settings_ranges_chk;
ALTER TABLE platform_billing_settings ADD CONSTRAINT platform_billing_settings_ranges_chk CHECK (
  key = 'default' AND "gstRate" BETWEEN 0 AND 2800 AND "paymentTermsDays" BETWEEN 0 AND 60 AND "graceDays" BETWEEN 0 AND 60
  AND sac ~ '^\d{6}$' AND "invoicePrefix" ~ '^[A-Z0-9]{2,8}$'
);

ALTER TABLE platform_sequences DROP CONSTRAINT IF EXISTS platform_sequences_value_chk;
ALTER TABLE platform_sequences ADD CONSTRAINT platform_sequences_value_chk CHECK (value >= 0);

-- ---------------------------------------------------------------- billing accounts

ALTER TABLE saas_billing_accounts DROP CONSTRAINT IF EXISTS saas_billing_accounts_credit_chk;
ALTER TABLE saas_billing_accounts ADD CONSTRAINT saas_billing_accounts_credit_chk CHECK ("creditMinor" >= 0);

-- ---------------------------------------------------------------- invoices

ALTER TABLE saas_invoices DROP CONSTRAINT IF EXISTS saas_invoices_amounts_chk;
ALTER TABLE saas_invoices ADD CONSTRAINT saas_invoices_amounts_chk CHECK (
  "creditAppliedMinor" >= 0 AND "subtotalMinor" >= 0 AND "taxableMinor" >= 0
  AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "taxMinor" = "cgstMinor" + "sgstMinor" + "igstMinor"
  AND "totalMinor" >= 0 AND "totalMinor" = "taxableMinor" + "taxMinor" + "roundOffMinor"
  AND "amountPaidMinor" BETWEEN 0 AND "totalMinor"
  AND "dueDate" >= "issueDate"
  AND (status <> 'paid' OR ("paidAt" IS NOT NULL AND "amountPaidMinor" = "totalMinor"))
  AND (status <> 'void' OR "voidReason" IS NOT NULL)
);

ALTER TABLE saas_invoice_lines DROP CONSTRAINT IF EXISTS saas_invoice_lines_amounts_chk;
ALTER TABLE saas_invoice_lines ADD CONSTRAINT saas_invoice_lines_amounts_chk CHECK (
  "amountMinor" >= 0 AND "discountMinor" BETWEEN 0 AND "amountMinor" AND "taxableMinor" >= 0
  AND "taxRate" BETWEEN 0 AND 10000 AND "cgstMinor" >= 0 AND "sgstMinor" >= 0 AND "igstMinor" >= 0 AND "totalMinor" >= 0
);

ALTER TABLE saas_payments DROP CONSTRAINT IF EXISTS saas_payments_amount_chk;
ALTER TABLE saas_payments ADD CONSTRAINT saas_payments_amount_chk CHECK ("amountMinor" >= 0 AND length(reference) BETWEEN 1 AND 80);

-- An online payment belongs to an order, and counts only once Razorpay holds the money.
ALTER TABLE saas_payments DROP CONSTRAINT IF EXISTS saas_payments_online_chk;
ALTER TABLE saas_payments ADD CONSTRAINT saas_payments_online_chk CHECK (
  ("gatewayPaymentId" IS NULL) = ("onlineOrderId" IS NULL)
  AND ("gatewayPaymentId" IS NULL OR (method = 'razorpay' AND (status <> 'confirmed' OR "capturedAt" IS NOT NULL)))
  AND "refundedMinor" BETWEEN 0 AND "amountMinor" AND ("attentionDoneAt" IS NULL OR attention IS NOT NULL)
);

ALTER TABLE saas_online_orders DROP CONSTRAINT IF EXISTS saas_online_orders_values_chk;
ALTER TABLE saas_online_orders ADD CONSTRAINT saas_online_orders_values_chk CHECK (
  "amountMinor" > 0 AND currency ~ '^[A-Z]{3}$' AND checks >= 0 AND (status <> 'paid' OR "gatewayOrderId" IS NOT NULL)
);
-- Two windows get the same order, so an invoice cannot be paid through two of them.
CREATE UNIQUE INDEX IF NOT EXISTS saas_online_orders_one_open_uq ON saas_online_orders ("invoiceId") WHERE status = 'open';

ALTER TABLE saas_payment_refunds DROP CONSTRAINT IF EXISTS saas_payment_refunds_amount_chk;
ALTER TABLE saas_payment_refunds ADD CONSTRAINT saas_payment_refunds_amount_chk CHECK ("amountMinor" > 0);

-- An issued invoice is immutable: only its settlement (status due → paid | void, amount paid, paid date,
-- void reason) may change, and a paid or void invoice never changes again. Lines are never updated or
-- deleted and invoices are never deleted by the application.
CREATE OR REPLACE FUNCTION public.gdf_saas_invoice_immutable() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."organizationId", NEW.number, NEW.reason, NEW."affectsStanding", NEW."issueDate", NEW."dueDate", NEW."periodStart",
      NEW."periodEnd", NEW."planCode", NEW."interval", NEW.seller, NEW."billTo", NEW."placeOfSupply", NEW."interState",
      NEW."creditAppliedMinor", NEW."subtotalMinor", NEW."taxableMinor", NEW."cgstMinor", NEW."sgstMinor", NEW."igstMinor",
      NEW."taxMinor", NEW."roundOffMinor", NEW."totalMinor", NEW."orderId", NEW."dedupeKey", NEW.bank, NEW."createdAt")
     IS DISTINCT FROM
     (OLD."organizationId", OLD.number, OLD.reason, OLD."affectsStanding", OLD."issueDate", OLD."dueDate", OLD."periodStart",
      OLD."periodEnd", OLD."planCode", OLD."interval", OLD.seller, OLD."billTo", OLD."placeOfSupply", OLD."interState",
      OLD."creditAppliedMinor", OLD."subtotalMinor", OLD."taxableMinor", OLD."cgstMinor", OLD."sgstMinor", OLD."igstMinor",
      OLD."taxMinor", OLD."roundOffMinor", OLD."totalMinor", OLD."orderId", OLD."dedupeKey", OLD.bank, OLD."createdAt") THEN
    RAISE EXCEPTION 'SaaS invoice % is issued and cannot be changed', OLD.number USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'due' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'SaaS invoice % is % and cannot change status', OLD.number, OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status <> 'due' AND (NEW."amountPaidMinor", NEW."voidReason") IS DISTINCT FROM (OLD."amountPaidMinor", OLD."voidReason") THEN
    RAISE EXCEPTION 'SaaS invoice % is settled and cannot be changed', OLD.number USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS saas_invoices_immutable ON saas_invoices;
CREATE TRIGGER saas_invoices_immutable BEFORE UPDATE ON saas_invoices FOR EACH ROW EXECUTE FUNCTION public.gdf_saas_invoice_immutable();

REVOKE DELETE ON TABLE public.saas_invoices, public.saas_payments, public.saas_online_orders, public.saas_payment_refunds, public.gateway_events FROM :"app_role";
REVOKE UPDATE, DELETE ON TABLE public.saas_invoice_lines FROM :"app_role";

-- ---------------------------------------------------------------- orders, grants, deployments

ALTER TABLE marketplace_orders DROP CONSTRAINT IF EXISTS marketplace_orders_state_chk;
ALTER TABLE marketplace_orders ADD CONSTRAINT marketplace_orders_state_chk CHECK (
  ("addonId" IS NULL) = (cardinality("moduleIds") >= 1 AND "requestedModuleId" IS NOT NULL) AND "addonQuantity" BETWEEN 1 AND 1000
  AND (status <> 'paid' OR "activatedAt" IS NOT NULL)
  AND (status <> 'cancelled' OR "cancelledAt" IS NOT NULL)
);

ALTER TABLE support_grants DROP CONSTRAINT IF EXISTS support_grants_window_chk;
ALTER TABLE support_grants ADD CONSTRAINT support_grants_window_chk CHECK (
  hours BETWEEN 1 AND 72 AND "expiresAt" > "startsAt" AND "expiresAt" <= "startsAt" + interval '72 hours' AND "accessCount" >= 0
);

ALTER TABLE dedicated_deployments DROP CONSTRAINT IF EXISTS dedicated_deployments_safe_chk;
ALTER TABLE dedicated_deployments ADD CONSTRAINT dedicated_deployments_safe_chk CHECK (
  url ~ '^https://[^/@:]+(:\d+)?(/.*)?$' AND "dbHostLabel" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$'
);

-- ---------------------------------------------------------------- jobs

ALTER TABLE job_runs DROP CONSTRAINT IF EXISTS job_runs_progress_chk;
ALTER TABLE job_runs ADD CONSTRAINT job_runs_progress_chk CHECK (progress BETWEEN 0 AND 100 AND attempts >= 0 AND ("fileSizeBytes" IS NULL OR "fileSizeBytes" >= 0));

ALTER TABLE hotel_night_audit_schedules DROP CONSTRAINT IF EXISTS hotel_night_audit_schedules_time_chk;
ALTER TABLE hotel_night_audit_schedules ADD CONSTRAINT hotel_night_audit_schedules_time_chk CHECK ("localTime" ~ '^([01]\d|2[0-3]):[0-5]\d$');

ALTER TABLE hotel_night_audit_runs DROP CONSTRAINT IF EXISTS hotel_night_audit_runs_values_chk;
ALTER TABLE hotel_night_audit_runs ADD CONSTRAINT hotel_night_audit_runs_values_chk CHECK (
  night ~ '^\d{4}-\d{2}-\d{2}$' AND "inHouse" >= 0 AND posted >= 0 AND runs >= 0
);
