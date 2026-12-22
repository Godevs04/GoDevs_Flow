-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('asset', 'liability', 'equity', 'income', 'expense');

-- CreateEnum
CREATE TYPE "JournalKind" AS ENUM ('auto', 'manual', 'reversal');

-- CreateEnum
CREATE TYPE "PartyType" AS ENUM ('customer', 'supplier', 'employee');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('posted', 'void');

-- CreateEnum
CREATE TYPE "YearCloseStatus" AS ENUM ('closed', 'reopened');

-- CreateEnum
CREATE TYPE "BankLineStatus" AS ENUM ('unmatched', 'matched', 'ignored');

-- CreateEnum
CREATE TYPE "DepreciationMethod" AS ENUM ('slm', 'wdv');

-- CreateEnum
CREATE TYPE "FixedAssetStatus" AS ENUM ('active', 'disposed');

-- CreateEnum
CREATE TYPE "PlotIrrigation" AS ENUM ('borewell', 'canal', 'drip', 'sprinkler', 'rainfed', 'open_well');

-- CreateEnum
CREATE TYPE "PlotTenure" AS ENUM ('owned', 'leased');

-- CreateEnum
CREATE TYPE "CropSeason" AS ENUM ('kharif', 'rabi', 'summer', 'annual', 'perennial');

-- CreateEnum
CREATE TYPE "CropCycleStatus" AS ENUM ('planned', 'growing', 'harvesting', 'closed', 'failed');

-- CreateEnum
CREATE TYPE "InputMethod" AS ENUM ('basal', 'top_dressing', 'spray', 'drip', 'seed_treatment', 'sowing', 'other');

-- CreateEnum
CREATE TYPE "EquipmentKind" AS ENUM ('tractor', 'power_tiller', 'sprayer', 'pump', 'harvester', 'boiler', 'polisher', 'vehicle', 'other');

-- CreateEnum
CREATE TYPE "EquipmentOwnership" AS ENUM ('owned', 'hired');

-- CreateEnum
CREATE TYPE "EquipmentStatus" AS ENUM ('in_use', 'idle', 'under_repair', 'disposed');

-- CreateEnum
CREATE TYPE "WorkshopFuel" AS ENUM ('petrol', 'diesel', 'cng', 'lpg', 'electric', 'hybrid');

-- CreateEnum
CREATE TYPE "WorkshopReminderChannel" AS ENUM ('call', 'sms', 'whatsapp', 'email', 'visit');

-- CreateEnum
CREATE TYPE "WorkshopReminderOutcome" AS ENUM ('booked', 'call_back', 'not_reachable', 'declined', 'serviced_elsewhere');

-- CreateEnum
CREATE TYPE "ProductKind" AS ENUM ('standard', 'service', 'raw_material', 'semi_finished', 'finished_good', 'menu_item', 'ingredient', 'medicine');

-- CreateEnum
CREATE TYPE "ProductTracking" AS ENUM ('none', 'batch', 'serial');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "DrugSchedule" AS ENUM ('OTC', 'H', 'H1', 'X', 'G');

-- CreateEnum
CREATE TYPE "FoodType" AS ENUM ('veg', 'non_veg', 'egg');

-- CreateEnum
CREATE TYPE "PackPostedStatus" AS ENUM ('posted', 'reversed');

-- CreateEnum
CREATE TYPE "MaterialRequestStatus" AS ENUM ('submitted', 'approved', 'rejected', 'partly_ordered', 'ordered', 'closed', 'cancelled');

-- CreateEnum
CREATE TYPE "MaterialFulfilmentKind" AS ENUM ('purchase_order', 'transfer');

-- CreateEnum
CREATE TYPE "ContractorType" AS ENUM ('individual_huf', 'other', 'none');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('active', 'closed');

-- CreateEnum
CREATE TYPE "ContractPaymentKind" AS ENUM ('payment', 'retention_release');

-- CreateEnum
CREATE TYPE "RaBillStatus" AS ENUM ('submitted', 'approved', 'rejected', 'reversed');

-- CreateEnum
CREATE TYPE "LabourTrade" AS ENUM ('mason', 'helper', 'carpenter', 'bar_bender', 'electrician', 'plumber', 'painter', 'welder', 'operator', 'other');

-- CreateEnum
CREATE TYPE "LabourPayMethod" AS ENUM ('cash', 'bank', 'upi', 'payable');

-- CreateEnum
CREATE TYPE "SiteWeather" AS ENUM ('sunny', 'cloudy', 'light_rain', 'heavy_rain', 'hot');

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('super_admin', 'operator', 'support');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('active', 'disabled');

-- CreateEnum
CREATE TYPE "ModuleLifecycle" AS ENUM ('draft', 'published', 'retired');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "SessionSubject" AS ENUM ('user', 'platform');

-- CreateEnum
CREATE TYPE "OrganizationStatus" AS ENUM ('active', 'suspended');

-- CreateEnum
CREATE TYPE "WarehouseType" AS ENUM ('store', 'warehouse', 'kitchen', 'transit', 'production');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('available', 'activated', 'suspended', 'deactivated');

-- CreateEnum
CREATE TYPE "EntitlementSource" AS ENUM ('plan', 'addon', 'trial', 'manual');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('trialing', 'active', 'past_due', 'suspended', 'cancelled');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('monthly', 'annual');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('user', 'platform', 'system');

-- CreateEnum
CREATE TYPE "NegativeStockPolicy" AS ENUM ('block', 'allow');

-- CreateEnum
CREATE TYPE "PriceTier" AS ENUM ('retail', 'wholesale');

-- CreateEnum
CREATE TYPE "ConfigKind" AS ENUM ('fields', 'forms', 'workflows', 'dashboard', 'navigation', 'notifications');

-- CreateEnum
CREATE TYPE "ConfigStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "ConfigAction" AS ENUM ('save', 'rollback', 'archive', 'restore');

-- CreateEnum
CREATE TYPE "WorkflowTaskKind" AS ENUM ('approval', 'task');

-- CreateEnum
CREATE TYPE "WorkflowTaskStatus" AS ENUM ('pending', 'approved', 'rejected', 'done', 'superseded');

-- CreateEnum
CREATE TYPE "WorkflowRecipientKind" AS ENUM ('role', 'user');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('in_app', 'email', 'whatsapp');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('delivered', 'queued', 'retrying', 'sent', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "DocEntityType" AS ENUM ('general', 'invoice', 'supplier', 'employee', 'product', 'customer', 'project', 'online_order', 'reimbursement');

-- CreateEnum
CREATE TYPE "CouponKind" AS ENUM ('percent', 'flat');

-- CreateEnum
CREATE TYPE "OnlineOrderStatus" AS ENUM ('new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'rto', 'returned');

-- CreateEnum
CREATE TYPE "OnlinePaymentStatus" AS ENUM ('cod_pending', 'cod_collected', 'pending', 'paid', 'refund_pending', 'refunded', 'not_applicable');

-- CreateEnum
CREATE TYPE "OnlinePaymentMethod" AS ENUM ('cod', 'online');

-- CreateEnum
CREATE TYPE "OnlineCreditNoteKind" AS ENUM ('rto', 'return');

-- CreateEnum
CREATE TYPE "EduGstMode" AS ENUM ('exempt', 'taxable');

-- CreateEnum
CREATE TYPE "EduCourseStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "EduBatchStatus" AS ENUM ('upcoming', 'running', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "EduStudentStatus" AS ENUM ('active', 'completed', 'left');

-- CreateEnum
CREATE TYPE "EduEnrolmentStatus" AS ENUM ('active', 'completed', 'dropped', 'transferred');

-- CreateEnum
CREATE TYPE "EduConcessionKind" AS ENUM ('concession', 'scholarship');

-- CreateEnum
CREATE TYPE "EduMarkStatus" AS ENUM ('present', 'absent', 'late', 'excused');

-- CreateEnum
CREATE TYPE "PatientGender" AS ENUM ('female', 'male', 'other');

-- CreateEnum
CREATE TYPE "ClinicVisitKind" AS ENUM ('appointment', 'walk_in');

-- CreateEnum
CREATE TYPE "ClinicVisitStatus" AS ENUM ('booked', 'arrived', 'in_consultation', 'completed', 'no_show', 'cancelled');

-- CreateEnum
CREATE TYPE "ConsultationStatus" AS ENUM ('draft', 'final');

-- CreateEnum
CREATE TYPE "HotelRoomStatus" AS ENUM ('vacant_clean', 'vacant_dirty', 'occupied', 'out_of_order');

-- CreateEnum
CREATE TYPE "HotelStayStatus" AS ENUM ('booked', 'checked_in', 'checked_out', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "HotelChargeKind" AS ENUM ('room', 'extra_bed', 'laundry', 'minibar', 'fnb', 'other', 'cancellation');

-- CreateEnum
CREATE TYPE "HotelIdProof" AS ENUM ('aadhaar', 'passport', 'driving_licence', 'voter_id', 'pan', 'other');

-- CreateEnum
CREATE TYPE "HotelBookingSource" AS ENUM ('walk_in', 'phone', 'website', 'ota', 'corporate', 'travel_agent');

-- CreateEnum
CREATE TYPE "HotelHousekeepingAction" AS ENUM ('status', 'assign', 'checkout', 'checkin');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('active', 'on_notice', 'exited');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('full_time', 'part_time', 'contract', 'intern');

-- CreateEnum
CREATE TYPE "HrLeaveType" AS ENUM ('casual', 'sick', 'earned', 'unpaid', 'comp_off');

-- CreateEnum
CREATE TYPE "HrAttendanceStatus" AS ENUM ('present', 'absent', 'half_day', 'leave', 'holiday', 'week_off');

-- CreateEnum
CREATE TYPE "HrLeaveStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateEnum
CREATE TYPE "PayrollRunStatus" AS ENUM ('draft', 'approved', 'paid', 'cancelled');

-- CreateEnum
CREATE TYPE "PayLineKind" AS ENUM ('earning', 'deduction', 'employer', 'reimbursement');

-- CreateEnum
CREATE TYPE "SalaryAdvanceStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "ReimbursementCategory" AS ENUM ('travel', 'local_conveyance', 'fuel', 'food', 'lodging', 'medical', 'phone_internet', 'office_supplies', 'training', 'other');

-- CreateEnum
CREATE TYPE "ReimbursementStatus" AS ENUM ('submitted', 'approved', 'rejected', 'paid', 'cancelled');

-- CreateEnum
CREATE TYPE "ReimbursementPayout" AS ENUM ('payroll', 'direct');

-- CreateEnum
CREATE TYPE "ReviewCycleStatus" AS ENUM ('draft', 'active', 'closed');

-- CreateEnum
CREATE TYPE "ReviewItemKind" AS ENUM ('goal', 'competency');

-- CreateEnum
CREATE TYPE "PerformanceReviewStatus" AS ENUM ('self_review', 'manager_review', 'hr_review', 'completed');

-- CreateEnum
CREATE TYPE "ReviewPart" AS ENUM ('self', 'manager');

-- CreateEnum
CREATE TYPE "ExitType" AS ENUM ('resignation', 'termination', 'retirement');

-- CreateEnum
CREATE TYPE "ExitStatus" AS ENUM ('notice', 'computed', 'approved', 'paid', 'cancelled');

-- CreateEnum
CREATE TYPE "SerialStatus" AS ENUM ('in_stock', 'sold', 'returned_to_supplier', 'in_transit', 'damaged', 'written_off');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('opening', 'purchase', 'purchase_return', 'sale', 'sale_return', 'adjustment', 'transfer_out', 'transfer_in', 'production_issue', 'production_receipt', 'wastage', 'count', 'service_consumption');

-- CreateEnum
CREATE TYPE "StockAdjustmentReason" AS ENUM ('damage', 'expiry', 'theft', 'wastage', 'correction', 'opening', 'count', 'other');

-- CreateEnum
CREATE TYPE "StockTransferStatus" AS ENUM ('in_transit', 'received', 'cancelled');

-- CreateEnum
CREATE TYPE "StockCountStatus" AS ENUM ('draft', 'posted');

-- CreateEnum
CREATE TYPE "StockHolderKind" AS ENUM ('online_order', 'job_card');

-- CreateEnum
CREATE TYPE "StockReservationStatus" AS ENUM ('active', 'consumed', 'released', 'expired');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('queued', 'running', 'succeeded', 'failed');

-- CreateEnum
CREATE TYPE "NightAuditTrigger" AS ENUM ('schedule', 'manual');

-- CreateEnum
CREATE TYPE "NightAuditStatus" AS ENUM ('running', 'done', 'failed');

-- CreateEnum
CREATE TYPE "FleetVehicleType" AS ENUM ('truck', 'trailer', 'container', 'lcv', 'tempo', 'van', 'pickup', 'other');

-- CreateEnum
CREATE TYPE "FleetOwnership" AS ENUM ('own', 'attached', 'hired');

-- CreateEnum
CREATE TYPE "FleetVehicleStatus" AS ENUM ('available', 'on_trip', 'maintenance', 'inactive');

-- CreateEnum
CREATE TYPE "FleetDriverStatus" AS ENUM ('available', 'on_trip', 'off_duty', 'inactive');

-- CreateEnum
CREATE TYPE "LogisticsShipmentStatus" AS ENUM ('booked', 'picked_up', 'in_transit', 'delivered', 'failed', 'returned', 'cancelled');

-- CreateEnum
CREATE TYPE "LogisticsFreightTerms" AS ENUM ('paid', 'to_pay', 'billed');

-- CreateEnum
CREATE TYPE "LogisticsTripStatus" AS ENUM ('planned', 'dispatched', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "LogisticsTripExpenseType" AS ENUM ('fuel', 'toll', 'bata', 'loading', 'repair', 'other');

-- CreateEnum
CREATE TYPE "BomStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('planned', 'released', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "SaasInvoiceReason" AS ENUM ('conversion', 'renewal', 'plan_change', 'module_purchase', 'manual');

-- CreateEnum
CREATE TYPE "SaasInvoiceStatus" AS ENUM ('due', 'paid', 'void');

-- CreateEnum
CREATE TYPE "SaasLineKind" AS ENUM ('plan', 'module', 'setup_fee', 'proration');

-- CreateEnum
CREATE TYPE "SaasPaymentMethod" AS ENUM ('bank_transfer', 'upi', 'razorpay', 'other');

-- CreateEnum
CREATE TYPE "SaasPaymentStatus" AS ENUM ('submitted', 'confirmed', 'rejected');

-- CreateEnum
CREATE TYPE "MarketplaceOrderStatus" AS ENUM ('awaiting_payment', 'payment_submitted', 'paid', 'cancelled');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('manual', 'razorpay');

-- CreateEnum
CREATE TYPE "DeploymentEnvironment" AS ENUM ('production', 'staging', 'uat');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('active', 'decommissioned');

-- CreateEnum
CREATE TYPE "DocType" AS ENUM ('sales_invoice', 'credit_note', 'receipt', 'kot', 'purchase_order', 'quotation', 'payslip', 'job_card', 'delivery_challan');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "PrinterKind" AS ENUM ('thermal_58', 'thermal_80', 'laser_a4', 'laser_a5', 'custom');

-- CreateEnum
CREATE TYPE "PrinterConnection" AS ENUM ('browser', 'escpos_connector');

-- CreateEnum
CREATE TYPE "ProjectKind" AS ENUM ('general', 'construction');

-- CreateEnum
CREATE TYPE "ProjectStatus" AS ENUM ('planning', 'active', 'on_hold', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "ProjectPersonKind" AS ENUM ('user', 'employee');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('pending', 'completed', 'billed');

-- CreateEnum
CREATE TYPE "ProjectTaskStatus" AS ENUM ('todo', 'in_progress', 'review', 'done');

-- CreateEnum
CREATE TYPE "ProjectTaskPriority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "ProjectCostKind" AS ENUM ('material', 'labour', 'subcontract', 'expense');

-- CreateEnum
CREATE TYPE "ProjectCostStatus" AS ENUM ('posted', 'void');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('draft', 'pending_approval', 'approved', 'partially_received', 'received', 'cancelled');

-- CreateEnum
CREATE TYPE "PurchaseReceiptKind" AS ENUM ('receipt', 'return');

-- CreateEnum
CREATE TYPE "PurchaseReceiptStatus" AS ENUM ('posted', 'void');

-- CreateEnum
CREATE TYPE "ReGstMode" AS ENUM ('exempt', 'taxable');

-- CreateEnum
CREATE TYPE "ReProjectKind" AS ENUM ('apartments', 'villas', 'plots', 'commercial');

-- CreateEnum
CREATE TYPE "ReProjectStatus" AS ENUM ('launched', 'under_construction', 'ready', 'closed');

-- CreateEnum
CREATE TYPE "ReUnitStatus" AS ENUM ('available', 'hold', 'blocked', 'booked', 'sold');

-- CreateEnum
CREATE TYPE "RePartnerStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "ReLeadSource" AS ENUM ('walk_in', 'website', 'phone', 'referral', 'channel_partner', 'property_portal', 'hoarding', 'social', 'other');

-- CreateEnum
CREATE TYPE "ReLeadStage" AS ENUM ('new', 'contacted', 'visit_scheduled', 'visited', 'negotiation', 'booked', 'lost');

-- CreateEnum
CREATE TYPE "ReVisitStatus" AS ENUM ('scheduled', 'done', 'no_show', 'cancelled');

-- CreateEnum
CREATE TYPE "ReBookingStatus" AS ENUM ('active', 'sold', 'cancelled');

-- CreateEnum
CREATE TYPE "ReScheduleKind" AS ENUM ('milestone', 'interest');

-- CreateEnum
CREATE TYPE "ReDocumentStatus" AS ENUM ('pending', 'received', 'verified', 'not_applicable');

-- CreateEnum
CREATE TYPE "ReCommissionParty" AS ENUM ('salesperson', 'channel_partner');

-- CreateEnum
CREATE TYPE "ReCommissionStatus" AS ENUM ('active', 'payable', 'reversed');

-- CreateEnum
CREATE TYPE "DiningTableShape" AS ENUM ('square', 'round', 'long');

-- CreateEnum
CREATE TYPE "DiningTableStatus" AS ENUM ('free', 'occupied', 'billing', 'reserved');

-- CreateEnum
CREATE TYPE "RestaurantOrderType" AS ENUM ('dine_in', 'takeaway', 'delivery');

-- CreateEnum
CREATE TYPE "RestaurantOrderStatus" AS ENUM ('open', 'billed', 'cancelled');

-- CreateEnum
CREATE TYPE "RestaurantItemStatus" AS ENUM ('new', 'sent', 'preparing', 'ready', 'served', 'cancelled');

-- CreateEnum
CREATE TYPE "TableReservationStatus" AS ENUM ('booked', 'seated', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "AlterationKind" AS ENUM ('alteration', 'stitching');

-- CreateEnum
CREATE TYPE "AlterationStatus" AS ENUM ('received', 'in_progress', 'ready', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('invoice', 'credit_note');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('paid', 'partial', 'unpaid', 'void', 'refunded', 'store_credit');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other');

-- CreateEnum
CREATE TYPE "DispatchState" AS ENUM ('pending', 'partial', 'complete', 'collected');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "CashMovementKind" AS ENUM ('in', 'out');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('draft', 'sent', 'accepted', 'declined', 'converted', 'cancelled');

-- CreateEnum
CREATE TYPE "ChallanStatus" AS ENUM ('prepared', 'dispatched', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "SalonPackageStatus" AS ENUM ('active', 'exhausted', 'cancelled');

-- CreateEnum
CREATE TYPE "SalonDiscountScope" AS ENUM ('services', 'all');

-- CreateEnum
CREATE TYPE "SalonMembershipStatus" AS ENUM ('active', 'cancelled');

-- CreateEnum
CREATE TYPE "JobPriority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "JobCardStatus" AS ENUM ('open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'delivered', 'cancelled');

-- CreateEnum
CREATE TYPE "WorkshopEstimateStatus" AS ENUM ('draft', 'sent', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "WorkshopInsuranceStatus" AS ENUM ('intimated', 'surveyed', 'approved', 'settled', 'rejected');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('booked', 'confirmed', 'arrived', 'completed', 'cancelled', 'no_show');

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "subtype" TEXT,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "kind" "JournalKind" NOT NULL DEFAULT 'auto',
    "sourceKind" TEXT,
    "sourceId" UUID,
    "sourceNumber" TEXT,
    "postingKey" TEXT,
    "memo" TEXT,
    "branchId" UUID,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "reversalOf" UUID,
    "reversedBy" UUID,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "entryId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "accountId" UUID NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "debitMinor" BIGINT NOT NULL DEFAULT 0,
    "creditMinor" BIGINT NOT NULL DEFAULT 0,
    "partyType" "PartyType",
    "partyId" UUID,
    "note" TEXT,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" UUID,
    "accountId" UUID NOT NULL,
    "payee" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "method" "PaymentMethod",
    "reference" TEXT,
    "note" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'posted',
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "books_locks" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "lockedThrough" TIMESTAMPTZ(3),
    "note" TEXT,
    "updatedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "books_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "year_closes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "label" TEXT NOT NULL,
    "start" TIMESTAMPTZ(3) NOT NULL,
    "end" TIMESTAMPTZ(3) NOT NULL,
    "status" "YearCloseStatus" NOT NULL DEFAULT 'closed',
    "netProfitMinor" BIGINT NOT NULL DEFAULT 0,
    "journalId" UUID,
    "journalNumber" TEXT,
    "reversalJournalId" UUID,
    "closedBy" UUID,
    "closedAt" TIMESTAMPTZ(3),
    "reopenedBy" UUID,
    "reopenedAt" TIMESTAMPTZ(3),
    "reopenReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "year_closes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_statement_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "accountId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "importBatch" TEXT,
    "fingerprint" TEXT NOT NULL,
    "status" "BankLineStatus" NOT NULL DEFAULT 'unmatched',
    "journalId" UUID,
    "journalNumber" TEXT,
    "matchedBy" UUID,
    "matchedAt" TIMESTAMPTZ(3),
    "importedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bank_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fixed_assets" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Furniture & equipment',
    "accountCode" TEXT NOT NULL DEFAULT '1500',
    "branchId" UUID,
    "location" TEXT,
    "serialNo" TEXT,
    "supplierId" UUID,
    "purchaseDate" TIMESTAMPTZ(3) NOT NULL,
    "inUseFrom" TIMESTAMPTZ(3) NOT NULL,
    "costMinor" BIGINT NOT NULL,
    "salvageMinor" BIGINT NOT NULL DEFAULT 0,
    "method" "DepreciationMethod" NOT NULL DEFAULT 'slm',
    "usefulLifeMonths" INTEGER,
    "wdvRateBps" INTEGER,
    "accumulatedMinor" BIGINT NOT NULL DEFAULT 0,
    "depreciatedThrough" TEXT,
    "status" "FixedAssetStatus" NOT NULL DEFAULT 'active',
    "acquisitionJournalId" UUID,
    "disposalDate" TIMESTAMPTZ(3),
    "disposalProceedsMinor" BIGINT,
    "disposalMethod" TEXT,
    "disposalGainLossMinor" BIGINT,
    "disposalJournalId" UUID,
    "disposalNote" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fixed_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "depreciation_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "month" TEXT NOT NULL,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "journalId" UUID,
    "journalNumber" TEXT,
    "postedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "depreciation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "depreciation_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "runId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "bookValueAfterMinor" BIGINT NOT NULL,

    CONSTRAINT "depreciation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plots" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "village" TEXT,
    "surveyNo" TEXT,
    "areaMilliAcres" INTEGER NOT NULL,
    "soil" TEXT,
    "irrigation" "PlotIrrigation" NOT NULL DEFAULT 'borewell',
    "tenure" "PlotTenure" NOT NULL DEFAULT 'owned',
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crop_cycles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "plotId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "crop" TEXT NOT NULL,
    "variety" TEXT,
    "season" "CropSeason" NOT NULL DEFAULT 'kharif',
    "areaMilliAcres" INTEGER NOT NULL,
    "sowingDate" TIMESTAMPTZ(3) NOT NULL,
    "expectedHarvestDate" TIMESTAMPTZ(3),
    "expectedYieldMilli" BIGINT,
    "produceProductId" UUID,
    "status" "CropCycleStatus" NOT NULL DEFAULT 'growing',
    "closedAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "crop_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "input_applications" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "cycleId" UUID NOT NULL,
    "plotId" UUID,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" "InputMethod" NOT NULL DEFAULT 'other',
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "status" "PackPostedStatus" NOT NULL DEFAULT 'posted',
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "input_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "input_application_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "applicationId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "input_application_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "harvests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "cycleId" UUID NOT NULL,
    "plotId" UUID,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qtyMilli" BIGINT NOT NULL DEFAULT 0,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "status" "PackPostedStatus" NOT NULL DEFAULT 'posted',
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "harvests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "harvest_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "harvestId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "grade" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "harvest_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crop_sales" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "cycleId" UUID,
    "invoiceId" UUID NOT NULL,
    "invoiceNumber" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "customerName" TEXT,
    "qtyMilli" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crop_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "EquipmentKind" NOT NULL DEFAULT 'other',
    "branchId" UUID,
    "ownership" "EquipmentOwnership" NOT NULL DEFAULT 'owned',
    "purchaseDate" TIMESTAMPTZ(3),
    "costMinor" BIGINT,
    "status" "EquipmentStatus" NOT NULL DEFAULT 'in_use',
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "registrationNo" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "variant" TEXT,
    "fuel" "WorkshopFuel",
    "year" INTEGER,
    "colour" TEXT,
    "vin" TEXT,
    "engineNo" TEXT,
    "odometerKm" INTEGER NOT NULL DEFAULT 0,
    "odometerAt" TIMESTAMPTZ(3),
    "customerId" UUID NOT NULL,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "branchId" UUID,
    "insurer" TEXT,
    "insuranceExpiry" TIMESTAMPTZ(3),
    "lastServiceAt" TIMESTAMPTZ(3),
    "lastJobId" UUID,
    "nextServiceDate" TIMESTAMPTZ(3),
    "nextServiceKm" INTEGER,
    "lastReminderAt" TIMESTAMPTZ(3),
    "lastReminderBy" TEXT,
    "lastReminderOutcome" "WorkshopReminderOutcome",
    "lastReminderNote" TEXT,
    "notes" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_reminder_logs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "vehicleId" UUID NOT NULL,
    "registrationNo" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "channel" "WorkshopReminderChannel" NOT NULL DEFAULT 'call',
    "outcome" "WorkshopReminderOutcome" NOT NULL,
    "note" TEXT,
    "followUpOn" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_reminder_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workshop_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "serviceIntervalMonths" INTEGER NOT NULL DEFAULT 6,
    "serviceIntervalKm" INTEGER NOT NULL DEFAULT 10000,
    "labourWarrantyMonths" INTEGER NOT NULL DEFAULT 1,
    "labourWarrantyKm" INTEGER NOT NULL DEFAULT 1000,
    "labourRateMinor" BIGINT NOT NULL DEFAULT 60000,
    "inspectionItems" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workshop_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "parentId" UUID,
    "nonReturnable" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "barcode" TEXT,
    "kind" "ProductKind" NOT NULL DEFAULT 'standard',
    "categoryId" UUID,
    "brand" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "hsn" TEXT,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "cessRate" INTEGER NOT NULL DEFAULT 0,
    "priceIncludesTax" BOOLEAN NOT NULL DEFAULT true,
    "salePriceMinor" BIGINT NOT NULL DEFAULT 0,
    "mrpMinor" BIGINT,
    "wholesalePriceMinor" BIGINT,
    "purchasePriceMinor" BIGINT NOT NULL DEFAULT 0,
    "avgCostMinor" BIGINT NOT NULL DEFAULT 0,
    "trackInventory" BOOLEAN NOT NULL DEFAULT true,
    "tracking" "ProductTracking" NOT NULL DEFAULT 'none',
    "reorderLevelMilli" BIGINT NOT NULL DEFAULT 0,
    "reorderQtyMilli" BIGINT NOT NULL DEFAULT 0,
    "isWeighed" BOOLEAN NOT NULL DEFAULT false,
    "pluCode" TEXT,
    "variantGroupId" UUID,
    "attributes" JSONB,
    "offerPriceMinor" BIGINT,
    "offerFrom" TIMESTAMPTZ(3),
    "offerTo" TIMESTAMPTZ(3),
    "warrantyMonths" INTEGER,
    "drugGenericName" TEXT,
    "drugManufacturer" TEXT,
    "drugSchedule" "DrugSchedule",
    "drugComposition" TEXT,
    "drugPackSize" TEXT,
    "menuStation" TEXT,
    "menuFoodType" "FoodType",
    "menuModifiers" JSONB,
    "description" TEXT,
    "nonReturnable" BOOLEAN NOT NULL DEFAULT false,
    "custom" JSONB,
    "status" "ProductStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_ingredients" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "recipeId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "qtyMilli" INTEGER NOT NULL,
    "wastageRate" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "projectId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "requiredBy" TIMESTAMPTZ(3),
    "status" "MaterialRequestStatus" NOT NULL DEFAULT 'submitted',
    "note" TEXT,
    "decisionNote" TEXT,
    "requestedById" UUID,
    "requestedByName" TEXT,
    "approvedById" UUID,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "material_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_request_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "requestId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "material_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_request_fulfilments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "requestId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "MaterialFulfilmentKind" NOT NULL,
    "purchaseOrderId" UUID,
    "transferId" UUID,
    "number" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_request_fulfilments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_request_fulfilment_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "fulfilmentId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "qtyMilli" INTEGER NOT NULL,

    CONSTRAINT "material_request_fulfilment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_issues" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "projectId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activity" TEXT,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "status" "PackPostedStatus" NOT NULL DEFAULT 'posted',
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_issues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_issue_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "issueId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "site_issue_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contracts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "projectId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "supplierName" TEXT,
    "supplierGstin" TEXT,
    "supplierStateCode" TEXT,
    "scope" TEXT NOT NULL,
    "valueMinor" BIGINT NOT NULL,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "retentionRate" INTEGER NOT NULL DEFAULT 0,
    "contractorType" "ContractorType" NOT NULL DEFAULT 'other',
    "status" "ContractStatus" NOT NULL DEFAULT 'active',
    "closedAt" TIMESTAMPTZ(3),
    "closedById" UUID,
    "closedByName" TEXT,
    "closedReason" TEXT,
    "tdsMinor" BIGINT NOT NULL DEFAULT 0,
    "billedMinor" BIGINT NOT NULL DEFAULT 0,
    "retentionHeldMinor" BIGINT NOT NULL DEFAULT 0,
    "retentionReleasedMinor" BIGINT NOT NULL DEFAULT 0,
    "payableMinor" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "raSeq" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_revisions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "contractId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "byId" UUID,
    "byName" TEXT,
    "fromValueMinor" BIGINT NOT NULL,
    "toValueMinor" BIGINT NOT NULL,
    "fromScope" TEXT NOT NULL,
    "toScope" TEXT NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "contract_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "contractId" UUID NOT NULL,
    "kind" "ContractPaymentKind" NOT NULL DEFAULT 'payment',
    "paymentId" UUID,
    "number" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountMinor" BIGINT NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "idempotencyKey" TEXT,
    "tdsToDateMinor" BIGINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ra_bills" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "raNo" INTEGER NOT NULL,
    "contractId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "periodFrom" TIMESTAMPTZ(3),
    "periodTo" TIMESTAMPTZ(3),
    "description" TEXT,
    "workDoneMinor" BIGINT NOT NULL,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "itc" BOOLEAN NOT NULL DEFAULT true,
    "contractorGstin" TEXT,
    "tdsSection" TEXT,
    "tdsRate" INTEGER NOT NULL DEFAULT 0,
    "tdsBaseMinor" BIGINT NOT NULL DEFAULT 0,
    "tdsMinor" BIGINT NOT NULL DEFAULT 0,
    "tdsCoveredById" UUID,
    "retentionMinor" BIGINT NOT NULL DEFAULT 0,
    "netPayableMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "RaBillStatus" NOT NULL DEFAULT 'submitted',
    "approvedById" UUID,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ra_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_sheets" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "projectId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "method" "LabourPayMethod" NOT NULL,
    "supplierId" UUID,
    "supplierName" TEXT,
    "note" TEXT,
    "status" "PackPostedStatus" NOT NULL DEFAULT 'posted',
    "reversedAt" TIMESTAMPTZ(3),
    "reversedById" UUID,
    "reversedByName" TEXT,
    "reversalReason" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "labour_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_sheet_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "sheetId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "trade" "LabourTrade" NOT NULL,
    "headcount" INTEGER NOT NULL,
    "wageMinor" BIGINT NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "labour_sheet_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_progress" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "weather" "SiteWeather" NOT NULL DEFAULT 'sunny',
    "notes" TEXT,
    "hindrances" TEXT,
    "byId" UUID,
    "byName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "daily_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_progress_activities" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reportId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "percent" INTEGER NOT NULL,
    "note" TEXT,

    CONSTRAINT "daily_progress_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "PlatformRole" NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'active',
    "lastLoginAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "module_definitions" (
    "id" UUID NOT NULL,
    "moduleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "version" TEXT,
    "dependencies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "industries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "implemented" BOOLEAN NOT NULL DEFAULT false,
    "lifecycle" "ModuleLifecycle" NOT NULL DEFAULT 'draft',
    "priceMonthlyMinor" BIGINT NOT NULL DEFAULT 0,
    "priceAnnualMinor" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "module_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceMonthlyMinor" BIGINT NOT NULL,
    "priceAnnualMinor" BIGINT NOT NULL,
    "setupFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "includedModules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "usersLimit" INTEGER,
    "branchesLimit" INTEGER,
    "warehousesLimit" INTEGER,
    "status" "PlanStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "subjectType" "SessionSubject" NOT NULL,
    "subjectId" UUID NOT NULL,
    "organizationId" UUID,
    "familyId" TEXT NOT NULL,
    "refreshHash" TEXT NOT NULL,
    "rotatedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokedReason" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_audit_logs" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "organizationId" UUID,
    "summary" TEXT,
    "changes" JSONB,
    "ip" TEXT,
    "requestId" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "legalName" TEXT,
    "gstin" TEXT,
    "pan" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "industry" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "address" JSONB,
    "status" "OrganizationStatus" NOT NULL DEFAULT 'active',
    "suspendedReason" TEXT,
    "logoUrl" TEXT,
    "ownerUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "gstin" TEXT,
    "phone" TEXT,
    "address" JSONB,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "type" "WarehouseType" NOT NULL DEFAULT 'store',
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "description" TEXT,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "roleId" UUID NOT NULL,
    "permission" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("roleId","permission")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "allBranches" BOOLEAN NOT NULL DEFAULT false,
    "status" "AccountStatus" NOT NULL DEFAULT 'active',
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastLoginAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "roleId" UUID NOT NULL,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "user_branches" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "branchId" UUID NOT NULL,

    CONSTRAINT "user_branches_pkey" PRIMARY KEY ("userId","branchId")
);

-- CreateTable
CREATE TABLE "module_entitlements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "moduleId" TEXT NOT NULL,
    "status" "EntitlementStatus" NOT NULL,
    "source" "EntitlementSource" NOT NULL,
    "activatedAt" TIMESTAMPTZ(3),
    "activatedBy" UUID,
    "deactivatedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "module_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "planId" UUID NOT NULL,
    "planCode" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "interval" "BillingInterval" NOT NULL DEFAULT 'monthly',
    "currentPeriodStart" TIMESTAMPTZ(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMPTZ(3) NOT NULL,
    "trialEndsAt" TIMESTAMPTZ(3),
    "graceEndsAt" TIMESTAMPTZ(3),
    "usersLimit" INTEGER,
    "branchesLimit" INTEGER,
    "warehousesLimit" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "actorType" "ActorType" NOT NULL,
    "actorId" UUID,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "branchId" UUID,
    "summary" TEXT,
    "changes" JSONB,
    "ip" TEXT,
    "requestId" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sequences" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sequences_pkey" PRIMARY KEY ("organizationId","key")
);

-- CreateTable
CREATE TABLE "business_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "negativeStock" "NegativeStockPolicy" NOT NULL DEFAULT 'block',
    "roundToRupee" BOOLEAN NOT NULL DEFAULT true,
    "cashierDiscountLimitRate" INTEGER NOT NULL DEFAULT 1000,
    "loyaltyPointsPer100" INTEGER NOT NULL DEFAULT 1,
    "loyaltyPointValueMinor" BIGINT NOT NULL DEFAULT 100,
    "fyStartMonth" INTEGER NOT NULL DEFAULT 4,
    "ewayBillThresholdMinor" BIGINT NOT NULL DEFAULT 5000000,
    "upiId" TEXT,
    "invoiceTerms" TEXT,
    "defaultTemplates" JSONB NOT NULL DEFAULT '{}',
    "numberRules" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "business_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "gstin" TEXT,
    "address" JSONB,
    "stateCode" TEXT,
    "group" TEXT,
    "priceTier" "PriceTier" NOT NULL DEFAULT 'retail',
    "creditLimitMinor" BIGINT NOT NULL DEFAULT 0,
    "creditDays" INTEGER NOT NULL DEFAULT 0,
    "loyaltyPoints" INTEGER NOT NULL DEFAULT 0,
    "measurements" JSONB,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "custom" JSONB,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "gstin" TEXT,
    "address" JSONB,
    "stateCode" TEXT,
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 0,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "custom" JSONB,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_configs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "kind" "ConfigKind" NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "status" "ConfigStatus" NOT NULL DEFAULT 'active',
    "updatedBy" UUID,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_config_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "kind" "ConfigKind" NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB,
    "action" "ConfigAction" NOT NULL DEFAULT 'save',
    "fromVersion" INTEGER,
    "note" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_config_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_dashboards" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "data" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_dashboards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_submissions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "formKey" TEXT NOT NULL,
    "formVersion" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "branchId" UUID,
    "submittedBy" UUID,
    "submittedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "form_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_tasks" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "kind" "WorkflowTaskKind" NOT NULL,
    "status" "WorkflowTaskStatus" NOT NULL DEFAULT 'pending',
    "workflowKey" TEXT NOT NULL,
    "workflowName" TEXT,
    "workflowVersion" INTEGER,
    "trigger" TEXT,
    "entity" TEXT NOT NULL,
    "entityId" UUID NOT NULL,
    "entityLabel" TEXT,
    "link" TEXT,
    "summary" TEXT,
    "note" TEXT,
    "payload" JSONB,
    "branchId" UUID,
    "assigneeKind" "WorkflowRecipientKind" NOT NULL,
    "assigneeId" UUID NOT NULL,
    "assigneeName" TEXT,
    "escalationAfterHours" INTEGER,
    "escalationToKind" "WorkflowRecipientKind",
    "escalationToId" UUID,
    "escalationToName" TEXT,
    "escalateAt" TIMESTAMPTZ(3),
    "escalatedAt" TIMESTAMPTZ(3),
    "requestedBy" UUID,
    "requestedByName" TEXT,
    "decidedBy" UUID,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "comment" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflow_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "workflowKey" TEXT NOT NULL,
    "workflowVersion" INTEGER,
    "trigger" TEXT,
    "entity" TEXT,
    "entityId" UUID,
    "entityLabel" TEXT,
    "matched" BOOLEAN NOT NULL DEFAULT true,
    "actions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "event" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "notificationId" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL,
    "to" TEXT,
    "detail" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "providerId" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_delivery_log" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "deliveryId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "NotificationDeliveryStatus" NOT NULL,
    "detail" TEXT,

    CONSTRAINT "notification_delivery_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_folders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'violet',
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doc_folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_documents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "title" TEXT NOT NULL,
    "folderId" UUID,
    "entityType" "DocEntityType" NOT NULL DEFAULT 'general',
    "entityId" UUID,
    "entityLabel" TEXT,
    "branchId" UUID,
    "note" TEXT,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMPTZ(3),
    "deletedBy" UUID,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stored_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_document_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "documentId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT,
    "mime" TEXT,
    "sizeBytes" INTEGER,
    "sha256" TEXT,
    "uploadedBy" UUID,
    "uploadedByName" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storefronts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "slug" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT NOT NULL,
    "tagline" TEXT,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "codEnabled" BOOLEAN NOT NULL DEFAULT true,
    "codMaxMinor" BIGINT NOT NULL DEFAULT 0,
    "onlinePayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "shippingFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "freeShippingAboveMinor" BIGINT NOT NULL DEFAULT 0,
    "supportPhone" TEXT,
    "supportEmail" TEXT,
    "returnPolicy" TEXT,
    "accent" TEXT NOT NULL DEFAULT '#7c3aed',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "storefronts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_listings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "publicId" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "online_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_listing_variants" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "listingId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT,
    "published" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "online_listing_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "kind" "CouponKind" NOT NULL,
    "rate" INTEGER NOT NULL DEFAULT 0,
    "flatMinor" BIGINT NOT NULL DEFAULT 0,
    "maxDiscountMinor" BIGINT NOT NULL DEFAULT 0,
    "minOrderMinor" BIGINT NOT NULL DEFAULT 0,
    "validFrom" TIMESTAMPTZ(3),
    "validTo" TIMESTAMPTZ(3),
    "usageLimit" INTEGER NOT NULL DEFAULT 0,
    "perCustomerLimit" INTEGER NOT NULL DEFAULT 0,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_uses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "couponId" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "coupon_uses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "publicToken" TEXT NOT NULL,
    "checkoutKey" TEXT,
    "status" "OnlineOrderStatus" NOT NULL DEFAULT 'new',
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerEmail" TEXT,
    "shipTo" JSONB NOT NULL,
    "couponId" UUID,
    "couponCode" TEXT,
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "shippingMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "paymentMethod" "OnlinePaymentMethod" NOT NULL,
    "paymentStatus" "OnlinePaymentStatus" NOT NULL,
    "payGateway" TEXT,
    "payGatewayRef" TEXT,
    "payMethod" TEXT,
    "payReference" TEXT,
    "payAmountMinor" BIGINT,
    "payAt" TIMESTAMPTZ(3),
    "payBy" TEXT,
    "payReceiptId" UUID,
    "payReceiptNumber" TEXT,
    "refundMethod" TEXT,
    "refundReference" TEXT,
    "refundAmountMinor" BIGINT,
    "refundAt" TIMESTAMPTZ(3),
    "refundBy" TEXT,
    "refundJournalId" UUID,
    "reserved" BOOLEAN NOT NULL DEFAULT false,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "courierName" TEXT,
    "courierAwb" TEXT,
    "courierTrackingUrl" TEXT,
    "cancelReason" TEXT,
    "note" TEXT,
    "placedAt" TIMESTAMPTZ(3) NOT NULL,
    "confirmedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "online_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_order_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "listingId" UUID,
    "name" TEXT NOT NULL,
    "variantLabel" TEXT,
    "sku" TEXT,
    "image" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "mrpMinor" BIGINT,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "online_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_order_credit_notes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "kind" "OnlineCreditNoteKind" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "online_order_credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_order_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "status" "OnlineOrderStatus" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "online_order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_courses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "durationMonths" INTEGER,
    "feeMinor" BIGINT NOT NULL,
    "gstMode" "EduGstMode" NOT NULL DEFAULT 'taxable',
    "gstRate" INTEGER NOT NULL DEFAULT 0,
    "gstSac" TEXT,
    "productId" UUID,
    "status" "EduCourseStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "edu_courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_course_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "courseId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "dueAfterDays" INTEGER NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "edu_course_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_batches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "courseName" TEXT,
    "startDate" TIMESTAMPTZ(3),
    "endDate" TIMESTAMPTZ(3),
    "days" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "startTime" TEXT,
    "endTime" TEXT,
    "room" TEXT,
    "facultyIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "facultyNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "capacity" INTEGER NOT NULL,
    "enrolledCount" INTEGER NOT NULL DEFAULT 0,
    "status" "EduBatchStatus" NOT NULL DEFAULT 'running',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "edu_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_students" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "admissionNo" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dob" TIMESTAMPTZ(3),
    "gender" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "school" TEXT,
    "guardianName" TEXT,
    "guardianRelation" TEXT,
    "guardianPhone" TEXT,
    "address" TEXT,
    "customerId" UUID NOT NULL,
    "status" "EduStudentStatus" NOT NULL DEFAULT 'active',
    "admittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "edu_students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_enrolments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "studentId" UUID NOT NULL,
    "studentName" TEXT,
    "admissionNo" TEXT,
    "customerId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "batchName" TEXT,
    "courseId" UUID NOT NULL,
    "courseName" TEXT,
    "status" "EduEnrolmentStatus" NOT NULL DEFAULT 'active',
    "enrolledAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "feeMinor" BIGINT NOT NULL,
    "concessionMinor" BIGINT NOT NULL DEFAULT 0,
    "netFeeMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "droppedAt" TIMESTAMPTZ(3),
    "dropReason" TEXT,
    "transferToEnrolmentId" UUID,
    "transferToBatchName" TEXT,
    "transferFromEnrolmentId" UUID,
    "transferFromBatchName" TEXT,
    "transferCarriedPaidMinor" BIGINT,
    "transferCarriedConcessionMinor" BIGINT,
    "transferAt" TIMESTAMPTZ(3),
    "transferBy" TEXT,
    "transferReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "edu_enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_instalments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "enrolmentId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "dueDate" TIMESTAMPTZ(3),
    "amountMinor" BIGINT NOT NULL,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "edu_instalments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_concessions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "enrolmentId" UUID NOT NULL,
    "kind" "EduConcessionKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,

    CONSTRAINT "edu_concessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_fee_receipts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "enrolmentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "edu_fee_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_fee_receipt_allocations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "receiptId" UUID NOT NULL,
    "instalmentId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "edu_fee_receipt_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_refunds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "enrolmentId" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "by" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "edu_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_class_sessions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "batchId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "topic" TEXT,
    "takenBy" UUID,
    "takenByName" TEXT,
    "takenAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "edu_class_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "edu_attendance_marks" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "enrolmentId" UUID NOT NULL,
    "status" "EduMarkStatus" NOT NULL,

    CONSTRAINT "edu_attendance_marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "consultationProductId" UUID,
    "consultationTaxRate" INTEGER NOT NULL DEFAULT 0,
    "consultationSac" TEXT NOT NULL DEFAULT '9993',
    "defaultSlotMinutes" INTEGER NOT NULL DEFAULT 15,
    "disclaimer" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinic_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctors" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "userId" UUID,
    "branchId" UUID NOT NULL,
    "specialty" TEXT,
    "qualification" TEXT,
    "registrationNo" TEXT,
    "consultationFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "followUpFeeMinor" BIGINT,
    "followUpDays" INTEGER NOT NULL DEFAULT 0,
    "slotMinutes" INTEGER NOT NULL DEFAULT 15,
    "colour" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doctors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_sessions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "doctorId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,

    CONSTRAINT "doctor_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "mrn" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "gender" "PatientGender",
    "dob" DATE,
    "bloodGroup" TEXT,
    "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "address" TEXT,
    "emergencyContact" TEXT,
    "branchId" UUID,
    "lastVisitAt" TIMESTAMPTZ(3),
    "visitCount" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_visits" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "patientName" TEXT NOT NULL,
    "patientMrn" TEXT NOT NULL,
    "patientPhone" TEXT,
    "patientAllergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "doctorId" UUID NOT NULL,
    "doctorName" TEXT NOT NULL,
    "kind" "ClinicVisitKind" NOT NULL,
    "day" DATE NOT NULL,
    "start" TIMESTAMPTZ(3),
    "end" TIMESTAMPTZ(3),
    "slotKey" TEXT,
    "token" INTEGER,
    "status" "ClinicVisitStatus" NOT NULL DEFAULT 'booked',
    "purpose" TEXT,
    "arrivedAt" TIMESTAMPTZ(3),
    "consultStartedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "feeMinor" BIGINT,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clinic_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_visit_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "visitId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "qtyMilli" INTEGER NOT NULL DEFAULT 1000,

    CONSTRAINT "clinic_visit_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clinic_visit_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "visitId" UUID NOT NULL,
    "status" "ClinicVisitStatus" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,

    CONSTRAINT "clinic_visit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_records" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "visitId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "doctorId" UUID NOT NULL,
    "doctorName" TEXT,
    "branchId" UUID,
    "bpSystolic" INTEGER,
    "bpDiastolic" INTEGER,
    "pulse" INTEGER,
    "respRate" INTEGER,
    "spo2" INTEGER,
    "tempDeciC" INTEGER,
    "weightGrams" INTEGER,
    "heightCm" INTEGER,
    "complaints" TEXT,
    "history" TEXT,
    "examination" TEXT,
    "diagnosis" TEXT,
    "notes" TEXT,
    "advice" TEXT,
    "followUpOn" DATE,
    "status" "ConsultationStatus" NOT NULL DEFAULT 'draft',
    "finalisedAt" TIMESTAMPTZ(3),
    "finalisedBy" TEXT,
    "createdBy" UUID,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "consultation_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_prescriptions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "recordId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID,
    "drug" TEXT NOT NULL,
    "dose" TEXT,
    "frequency" TEXT,
    "duration" TEXT,
    "instructions" TEXT,

    CONSTRAINT "consultation_prescriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_addenda" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "recordId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "text" TEXT NOT NULL,

    CONSTRAINT "consultation_addenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_room_types" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "rateMinor" BIGINT NOT NULL,
    "extraBedRateMinor" BIGINT NOT NULL DEFAULT 0,
    "maxOccupancy" INTEGER NOT NULL DEFAULT 2,
    "maxExtraBeds" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "productId" UUID NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_room_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_rooms" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "floor" TEXT NOT NULL DEFAULT 'Ground',
    "status" "HotelRoomStatus" NOT NULL DEFAULT 'vacant_clean',
    "hkAssigneeId" UUID,
    "hkAssigneeName" TEXT,
    "hkAssignedAt" TIMESTAMPTZ(3),
    "hkNote" TEXT,
    "hkSince" TIMESTAMPTZ(3),
    "currentReservationId" UUID,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_room_nights" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "night" TEXT NOT NULL,
    "reservationId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hotel_room_nights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_room_type_nights" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "roomTypeId" UUID NOT NULL,
    "night" TEXT NOT NULL,
    "held" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_room_type_nights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_reservations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "guestName" TEXT,
    "guestPhone" TEXT,
    "roomTypeId" UUID NOT NULL,
    "roomTypeName" TEXT,
    "roomId" UUID,
    "roomNumber" TEXT,
    "checkIn" TEXT NOT NULL,
    "checkOut" TEXT NOT NULL,
    "nights" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "extraBeds" INTEGER NOT NULL DEFAULT 0,
    "rateMinor" BIGINT NOT NULL,
    "extraBedRateMinor" BIGINT NOT NULL DEFAULT 0,
    "source" "HotelBookingSource" NOT NULL DEFAULT 'phone',
    "note" TEXT,
    "status" "HotelStayStatus" NOT NULL DEFAULT 'booked',
    "idProofType" "HotelIdProof",
    "idProofNumber" TEXT,
    "guestsCount" INTEGER,
    "checkedInAt" TIMESTAMPTZ(3),
    "checkedOutAt" TIMESTAMPTZ(3),
    "depositMinor" BIGINT NOT NULL DEFAULT 0,
    "depositAppliedMinor" BIGINT NOT NULL DEFAULT 0,
    "refundedMinor" BIGINT NOT NULL DEFAULT 0,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "invoiceIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_charges" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reservationId" UUID NOT NULL,
    "kind" "HotelChargeKind" NOT NULL,
    "night" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "note" TEXT,
    "refKind" TEXT,
    "refId" UUID,
    "refNumber" TEXT,
    "postedBy" TEXT,
    "voidedAt" TIMESTAMPTZ(3),
    "voidedBy" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hotel_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_deposits" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reservationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "receiptId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,

    CONSTRAINT "hotel_deposits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_refunds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reservationId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "journalId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "hotel_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_reservation_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reservationId" UUID NOT NULL,
    "status" "HotelStayStatus" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "hotel_reservation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_housekeeping_logs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "roomId" UUID NOT NULL,
    "roomNumber" TEXT,
    "from" "HotelRoomStatus",
    "to" "HotelRoomStatus",
    "action" "HotelHousekeepingAction" NOT NULL DEFAULT 'status',
    "assigneeName" TEXT,
    "note" TEXT,
    "by" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hotel_housekeeping_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_gst_slabs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "settingsId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "upToMinor" BIGINT,
    "taxRate" INTEGER NOT NULL,

    CONSTRAINT "hotel_gst_slabs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_room_inventory_nights" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "night" TEXT NOT NULL,
    "rooms" INTEGER NOT NULL,
    "outOfOrder" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hotel_room_inventory_nights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_room_inventory_types" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "inventoryId" UUID NOT NULL,
    "roomTypeId" UUID NOT NULL,
    "rooms" INTEGER NOT NULL,
    "outOfOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "hotel_room_inventory_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "gender" TEXT,
    "dob" DATE,
    "joinDate" DATE NOT NULL,
    "exitDate" DATE,
    "exitReason" TEXT,
    "department" TEXT,
    "designation" TEXT,
    "branchId" UUID,
    "userId" UUID,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'active',
    "employmentType" "EmploymentType" NOT NULL DEFAULT 'full_time',
    "monthlyCtcMinor" BIGINT NOT NULL DEFAULT 0,
    "pfApplicable" BOOLEAN NOT NULL DEFAULT true,
    "esiApplicable" BOOLEAN NOT NULL DEFAULT true,
    "ptApplicable" BOOLEAN NOT NULL DEFAULT true,
    "tdsMonthlyMinor" BIGINT NOT NULL DEFAULT 0,
    "bankAccountName" TEXT,
    "bankAccountNo" TEXT,
    "bankIfsc" TEXT,
    "pan" TEXT,
    "uan" TEXT,
    "esiNo" TEXT,
    "address" TEXT,
    "emergencyContact" TEXT,
    "weeklyOff" INTEGER[] DEFAULT ARRAY[0]::INTEGER[],
    "isCommissionEarner" BOOLEAN NOT NULL DEFAULT false,
    "commissionRate" INTEGER NOT NULL DEFAULT 0,
    "noticePeriodDays" INTEGER,
    "custom" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_leave_balances" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "leaveType" "HrLeaveType" NOT NULL,
    "balanceMilli" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "employee_leave_balances_pkey" PRIMARY KEY ("employeeId","leaveType")
);

-- CreateTable
CREATE TABLE "employee_documents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT,
    "addedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "status" "HrAttendanceStatus" NOT NULL,
    "checkIn" TEXT,
    "checkOut" TEXT,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "markedBy" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "employeeName" TEXT,
    "type" "HrLeaveType" NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "halfDay" BOOLEAN NOT NULL DEFAULT false,
    "daysMilli" INTEGER NOT NULL,
    "reason" TEXT,
    "status" "HrLeaveStatus" NOT NULL DEFAULT 'pending',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "optional" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "components" JSONB,
    "statutory" JSONB,
    "leavePolicy" JSONB,
    "daysBasis" TEXT NOT NULL DEFAULT 'calendar',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "period" TEXT NOT NULL,
    "status" "PayrollRunStatus" NOT NULL DEFAULT 'draft',
    "employeeCount" INTEGER NOT NULL DEFAULT 0,
    "grossMinor" BIGINT NOT NULL DEFAULT 0,
    "deductionsMinor" BIGINT NOT NULL DEFAULT 0,
    "netMinor" BIGINT NOT NULL DEFAULT 0,
    "employerMinor" BIGINT NOT NULL DEFAULT 0,
    "reimbursementMinor" BIGINT NOT NULL DEFAULT 0,
    "settingsVersion" INTEGER,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "paidAt" TIMESTAMPTZ(3),
    "paidVia" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "runId" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeCode" TEXT,
    "employeeName" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "pan" TEXT,
    "uan" TEXT,
    "bankAccount" TEXT,
    "daysInMonth" INTEGER NOT NULL,
    "paidDaysMilli" INTEGER NOT NULL,
    "lopDaysMilli" INTEGER NOT NULL DEFAULT 0,
    "reimbursementMinor" BIGINT NOT NULL DEFAULT 0,
    "grossMinor" BIGINT NOT NULL,
    "totalDeductionsMinor" BIGINT NOT NULL,
    "netMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslip_lines" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "payslipId" UUID NOT NULL,
    "kind" "PayLineKind" NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "payslip_lines_pkey" PRIMARY KEY ("payslipId","kind","lineNo")
);

-- CreateTable
CREATE TABLE "salary_advances" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "employeeId" UUID NOT NULL,
    "employeeName" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountMinor" BIGINT NOT NULL,
    "monthlyRecoveryMinor" BIGINT NOT NULL,
    "recoveredMinor" BIGINT NOT NULL DEFAULT 0,
    "method" TEXT,
    "status" "SalaryAdvanceStatus" NOT NULL DEFAULT 'open',
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salary_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reimbursements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeName" TEXT,
    "employeeCode" TEXT,
    "employeeUserId" UUID,
    "branchId" UUID,
    "category" "ReimbursementCategory" NOT NULL,
    "expenseDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "gstMinor" BIGINT NOT NULL DEFAULT 0,
    "vendorName" TEXT,
    "vendorGstin" TEXT,
    "claimInputCredit" BOOLEAN NOT NULL DEFAULT false,
    "status" "ReimbursementStatus" NOT NULL DEFAULT 'submitted',
    "approvedMinor" BIGINT,
    "payout" "ReimbursementPayout",
    "submittedBy" UUID,
    "submittedByName" TEXT,
    "decidedBy" UUID,
    "decidedByName" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "payrollRunId" UUID,
    "payrollPeriod" TEXT,
    "exitId" UUID,
    "paidAt" TIMESTAMPTZ(3),
    "paidVia" TEXT,
    "paymentReference" TEXT,
    "paymentKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reimbursements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_cycles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "selfDue" DATE,
    "managerDue" DATE,
    "status" "ReviewCycleStatus" NOT NULL DEFAULT 'draft',
    "createdBy" UUID,
    "launchedAt" TIMESTAMPTZ(3),
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "review_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_cycle_items" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "cycleId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "ReviewItemKind" NOT NULL,
    "description" TEXT,
    "weight" INTEGER,

    CONSTRAINT "review_cycle_items_pkey" PRIMARY KEY ("cycleId","lineNo")
);

-- CreateTable
CREATE TABLE "performance_reviews" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "cycleId" UUID NOT NULL,
    "cycleName" TEXT,
    "employeeId" UUID NOT NULL,
    "employeeName" TEXT,
    "employeeCode" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "employeeUserId" UUID,
    "reviewerUserId" UUID NOT NULL,
    "reviewerName" TEXT,
    "status" "PerformanceReviewStatus" NOT NULL DEFAULT 'self_review',
    "selfSummary" TEXT,
    "selfSubmittedAt" TIMESTAMPTZ(3),
    "selfSavedAt" TIMESTAMPTZ(3),
    "managerSummary" TEXT,
    "managerOverallRating" INTEGER,
    "managerSubmittedAt" TIMESTAMPTZ(3),
    "managerSavedAt" TIMESTAMPTZ(3),
    "finalRating" INTEGER,
    "finalComment" TEXT,
    "finalizedBy" UUID,
    "finalizedByName" TEXT,
    "finalizedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "performance_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "performance_ratings" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reviewId" UUID NOT NULL,
    "part" "ReviewPart" NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "rating" INTEGER,
    "comment" TEXT,

    CONSTRAINT "performance_ratings_pkey" PRIMARY KEY ("reviewId","part","lineNo")
);

-- CreateTable
CREATE TABLE "exit_settlements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "employeeId" UUID NOT NULL,
    "employeeCode" TEXT,
    "employeeName" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "employeeJoinDate" DATE,
    "pan" TEXT,
    "uan" TEXT,
    "bankAccount" TEXT,
    "employmentType" TEXT,
    "branchId" UUID,
    "type" "ExitType" NOT NULL,
    "reason" TEXT,
    "noticeDate" DATE NOT NULL,
    "lastWorkingDay" DATE NOT NULL,
    "noticePeriodDays" INTEGER,
    "noticeServedDays" INTEGER,
    "shortfallDays" INTEGER,
    "waiveNoticeRecovery" BOOLEAN NOT NULL DEFAULT false,
    "noticePayInLieu" BOOLEAN NOT NULL DEFAULT true,
    "status" "ExitStatus" NOT NULL DEFAULT 'notice',
    "reimbursementIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "advanceIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "leaveEncDaysMilli" INTEGER,
    "leaveEncPerDayBasisMinor" BIGINT,
    "leaveEncAmountMinor" BIGINT,
    "gratuityEligible" BOOLEAN,
    "gratuityServiceYears" INTEGER,
    "gratuityCountedYears" INTEGER,
    "gratuityBasisMinor" BIGINT,
    "gratuityAmountMinor" BIGINT,
    "gratuityCapped" BOOLEAN,
    "gratuityReason" TEXT,
    "serviceYears" INTEGER,
    "serviceMonths" INTEGER,
    "serviceDays" INTEGER,
    "grossMinor" BIGINT,
    "totalDeductionsMinor" BIGINT,
    "netMinor" BIGINT,
    "policy" JSONB,
    "computedAt" TIMESTAMPTZ(3),
    "computedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMPTZ(3),
    "paidAt" TIMESTAMPTZ(3),
    "paidVia" TEXT,
    "paymentReference" TEXT,
    "paymentKey" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exit_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exit_settlement_lines" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "exitId" UUID NOT NULL,
    "kind" "PayLineKind" NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "note" TEXT,

    CONSTRAINT "exit_settlement_lines_pkey" PRIMARY KEY ("exitId","kind","lineNo")
);

-- CreateTable
CREATE TABLE "exit_salary_periods" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "exitId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "period" TEXT NOT NULL,
    "from" DATE NOT NULL,
    "to" DATE NOT NULL,
    "daysInMonth" INTEGER NOT NULL,
    "paidDaysMilli" INTEGER NOT NULL,
    "grossMinor" BIGINT NOT NULL,

    CONSTRAINT "exit_salary_periods_pkey" PRIMARY KEY ("exitId","lineNo")
);

-- CreateTable
CREATE TABLE "settlement_policies" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "policy" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "settlement_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "batchNo" TEXT NOT NULL,
    "expiryDate" TIMESTAMPTZ(3),
    "mfgDate" TIMESTAMPTZ(3),
    "mrpMinor" BIGINT,
    "costMinor" BIGINT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "serials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "serialNo" TEXT NOT NULL,
    "status" "SerialStatus" NOT NULL DEFAULT 'in_stock',
    "warehouseId" UUID,
    "movedBy" JSONB,
    "costMinor" BIGINT,
    "purchase" JSONB,
    "sale" JSONB,
    "warrantyUntil" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "serials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_balances" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "batchId" UUID,
    "qtyMilli" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "productId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "batchId" UUID,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "type" "StockMovementType" NOT NULL,
    "qtyMilli" BIGINT NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "balanceAfterMilli" BIGINT,
    "refKind" TEXT,
    "refId" UUID,
    "refNumber" TEXT,
    "reason" TEXT,
    "userId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "reason" "StockAdjustmentReason" NOT NULL,
    "note" TEXT,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustment_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "adjustmentId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "batchId" UUID,
    "batchNo" TEXT,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "qtyMilli" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "stock_adjustment_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fromWarehouseId" UUID NOT NULL,
    "toWarehouseId" UUID NOT NULL,
    "fromBranchId" UUID NOT NULL,
    "toBranchId" UUID NOT NULL,
    "status" "StockTransferStatus" NOT NULL DEFAULT 'in_transit',
    "note" TEXT,
    "createdBy" UUID,
    "receivedBy" UUID,
    "receivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "transferId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "batchId" UUID,
    "batchNo" TEXT,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "qtyMilli" INTEGER NOT NULL,
    "unitCostMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "stock_transfer_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "status" "StockCountStatus" NOT NULL DEFAULT 'draft',
    "note" TEXT,
    "adjustmentId" UUID,
    "createdBy" UUID,
    "postedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "countId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "batchId" UUID,
    "batchNo" TEXT,
    "systemQtyMilli" BIGINT NOT NULL DEFAULT 0,
    "countedQtyMilli" BIGINT,

    CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "kind" "StockHolderKind" NOT NULL DEFAULT 'online_order',
    "label" TEXT,
    "qtyMilli" BIGINT NOT NULL,
    "status" "StockReservationStatus" NOT NULL DEFAULT 'active',
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reserved_stock" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "qtyMilli" BIGINT NOT NULL DEFAULT 0,
    "touchedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reserved_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "input" JSONB NOT NULL DEFAULT '{}',
    "startedBy" UUID NOT NULL,
    "startedByName" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "resultSummary" TEXT,
    "resultRows" INTEGER,
    "fileStorageKey" TEXT,
    "fileName" TEXT,
    "fileContentType" TEXT,
    "fileSizeBytes" INTEGER,
    "error" TEXT,
    "startedAt" TIMESTAMPTZ(3),
    "finishedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_night_audit_schedules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "localTime" TEXT NOT NULL DEFAULT '23:30',
    "updatedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_night_audit_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hotel_night_audit_runs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "night" TEXT NOT NULL,
    "trigger" "NightAuditTrigger",
    "status" "NightAuditStatus",
    "inHouse" INTEGER NOT NULL DEFAULT 0,
    "posted" INTEGER NOT NULL DEFAULT 0,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "scheduledAt" TIMESTAMPTZ(3),
    "byName" TEXT,
    "error" TEXT,
    "finishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "hotel_night_audit_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fleet_vehicles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "registrationNo" TEXT NOT NULL,
    "type" "FleetVehicleType" NOT NULL DEFAULT 'truck',
    "make" TEXT,
    "model" TEXT,
    "capacityKg" INTEGER NOT NULL DEFAULT 0,
    "ownership" "FleetOwnership" NOT NULL DEFAULT 'own',
    "ownerName" TEXT,
    "branchId" UUID,
    "odometerKm" INTEGER NOT NULL DEFAULT 0,
    "fitnessExpiry" TIMESTAMPTZ(3),
    "insuranceExpiry" TIMESTAMPTZ(3),
    "permitExpiry" TIMESTAMPTZ(3),
    "status" "FleetVehicleStatus" NOT NULL DEFAULT 'available',
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fleet_vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drivers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "licenseNo" TEXT,
    "licenseExpiry" TIMESTAMPTZ(3),
    "employeeId" UUID,
    "branchId" UUID,
    "bataPerDayMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "FleetDriverStatus" NOT NULL DEFAULT 'available',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consignorCustomerId" UUID NOT NULL,
    "consignorName" TEXT NOT NULL,
    "consignorPhone" TEXT,
    "consignorGstin" TEXT,
    "consignorAddress" TEXT,
    "consignorCity" TEXT,
    "consigneeCustomerId" UUID NOT NULL,
    "consigneeName" TEXT NOT NULL,
    "consigneePhone" TEXT,
    "consigneeGstin" TEXT,
    "consigneeAddress" TEXT,
    "consigneeCity" TEXT,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "packages" INTEGER NOT NULL DEFAULT 1,
    "packaging" TEXT,
    "description" TEXT,
    "weightGrams" INTEGER NOT NULL DEFAULT 0,
    "chargedWeightGrams" INTEGER NOT NULL DEFAULT 0,
    "declaredValueMinor" BIGINT NOT NULL DEFAULT 0,
    "invoiceRef" TEXT,
    "ewayBillNo" TEXT,
    "freightTerms" "LogisticsFreightTerms" NOT NULL,
    "billToCustomerId" UUID,
    "billToName" TEXT,
    "freightMinor" BIGINT NOT NULL,
    "otherChargesMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "LogisticsShipmentStatus" NOT NULL DEFAULT 'booked',
    "tripId" UUID,
    "tripNumber" TEXT,
    "expectedBy" TIMESTAMPTZ(3),
    "podReceiverName" TEXT,
    "podReceiverPhone" TEXT,
    "podAt" TIMESTAMPTZ(3),
    "podRemarks" TEXT,
    "podRecordedBy" TEXT,
    "podPackagesReceived" INTEGER,
    "failReason" TEXT,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "shipmentId" UUID NOT NULL,
    "status" "LogisticsShipmentStatus" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "shipment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "vehicleNo" TEXT,
    "driverId" UUID NOT NULL,
    "driverName" TEXT,
    "origin" TEXT,
    "destination" TEXT,
    "plannedStart" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "startOdometerKm" INTEGER,
    "endOdometerKm" INTEGER,
    "status" "LogisticsTripStatus" NOT NULL DEFAULT 'planned',
    "note" TEXT,
    "overrideBy" TEXT,
    "overrideAt" TIMESTAMPTZ(3),
    "overrideReason" TEXT,
    "overrideIssues" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bataDays" INTEGER,
    "bataRatePerDayMinor" BIGINT,
    "bataAmountMinor" BIGINT,
    "bataExpenseId" UUID,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "tripId" UUID NOT NULL,
    "status" "LogisticsTripStatus" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "trip_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_expenses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "tripId" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "type" "LogisticsTripExpenseType" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT,
    "key" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "logistics_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "freightTaxRate" INTEGER NOT NULL DEFAULT 500,
    "reverseCharge" BOOLEAN NOT NULL DEFAULT false,
    "invoiceNote" TEXT,
    "sac" TEXT NOT NULL DEFAULT '996511',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "logistics_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "boms" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "name" TEXT,
    "outputQtyMilli" INTEGER NOT NULL DEFAULT 1000,
    "overheadMinor" BIGINT NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "BomStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "boms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_components" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bomId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "qtyMilli" INTEGER NOT NULL,
    "scrapRate" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bom_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bom_operations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bomId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "workCentre" TEXT,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "costMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "bom_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "bomId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "productName" TEXT,
    "plannedQtyMilli" INTEGER NOT NULL,
    "producedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "rejectedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'planned',
    "startDate" TIMESTAMPTZ(3),
    "dueDate" TIMESTAMPTZ(3),
    "workCentre" TEXT,
    "materialCostMinor" BIGINT NOT NULL DEFAULT 0,
    "absorbedCostMinor" BIGINT NOT NULL DEFAULT 0,
    "conversionCostMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_materials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "workOrderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT,
    "requiredQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "issuedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "costMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "work_order_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_operations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "workOrderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "name" TEXT,
    "workCentre" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "work_order_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_qc" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "workOrderId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "passedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "rejectedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,

    CONSTRAINT "work_order_qc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_billing_settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'default',
    "legalName" TEXT NOT NULL DEFAULT 'TeamGoDevs Technologies Private Limited',
    "gstin" TEXT,
    "pan" TEXT,
    "state" TEXT NOT NULL DEFAULT 'Tamil Nadu',
    "address" JSONB,
    "email" TEXT,
    "phone" TEXT,
    "sac" TEXT NOT NULL DEFAULT '998315',
    "gstRate" INTEGER NOT NULL DEFAULT 1800,
    "invoicePrefix" TEXT NOT NULL DEFAULT 'TGD',
    "paymentTermsDays" INTEGER NOT NULL DEFAULT 7,
    "graceDays" INTEGER NOT NULL DEFAULT 7,
    "bank" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_billing_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_sequences" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "platform_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "saas_billing_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "creditMinor" BIGINT NOT NULL DEFAULT 0,
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "cancelRequestedAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "suspendedForNonPaymentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saas_billing_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saas_billing_addons" (
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "accountId" UUID NOT NULL,
    "moduleId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "since" TIMESTAMPTZ(3) NOT NULL,
    "removeAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "saas_billing_addons_pkey" PRIMARY KEY ("accountId","moduleId")
);

-- CreateTable
CREATE TABLE "saas_invoices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "reason" "SaasInvoiceReason" NOT NULL,
    "affectsStanding" BOOLEAN NOT NULL DEFAULT true,
    "status" "SaasInvoiceStatus" NOT NULL DEFAULT 'due',
    "issueDate" TIMESTAMPTZ(3) NOT NULL,
    "dueDate" TIMESTAMPTZ(3) NOT NULL,
    "periodStart" TIMESTAMPTZ(3),
    "periodEnd" TIMESTAMPTZ(3),
    "planCode" TEXT,
    "interval" "BillingInterval",
    "seller" JSONB NOT NULL,
    "billTo" JSONB NOT NULL,
    "placeOfSupply" TEXT,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "creditAppliedMinor" BIGINT NOT NULL DEFAULT 0,
    "subtotalMinor" BIGINT NOT NULL,
    "taxableMinor" BIGINT NOT NULL,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,
    "amountPaidMinor" BIGINT NOT NULL DEFAULT 0,
    "paidAt" TIMESTAMPTZ(3),
    "orderId" UUID,
    "voidReason" TEXT,
    "dedupeKey" TEXT,
    "bank" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saas_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saas_invoice_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "kind" "SaasLineKind" NOT NULL,
    "code" TEXT,
    "description" TEXT NOT NULL,
    "periodStart" TIMESTAMPTZ(3),
    "periodEnd" TIMESTAMPTZ(3),
    "sac" TEXT,
    "amountMinor" BIGINT NOT NULL,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL,
    "taxRate" INTEGER NOT NULL,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL,

    CONSTRAINT "saas_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saas_payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "method" "SaasPaymentMethod" NOT NULL,
    "reference" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "paidOn" TIMESTAMPTZ(3),
    "submittedBy" JSONB,
    "submittedAt" TIMESTAMPTZ(3),
    "status" "SaasPaymentStatus" NOT NULL,
    "confirmedBy" JSONB,
    "confirmedAt" TIMESTAMPTZ(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saas_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketplace_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "moduleIds" TEXT[],
    "requestedModuleId" TEXT NOT NULL,
    "status" "MarketplaceOrderStatus" NOT NULL DEFAULT 'awaiting_payment',
    "invoiceId" UUID,
    "requestedBy" JSONB,
    "paymentProvider" "PaymentProvider" NOT NULL DEFAULT 'manual',
    "activatedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "marketplace_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_grants" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "reason" TEXT NOT NULL,
    "hours" INTEGER NOT NULL,
    "grantedBy" JSONB,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedBy" JSONB,
    "accessCount" INTEGER NOT NULL DEFAULT 0,
    "lastAccessAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_releases" (
    "id" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "releasedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dedicated_deployments" (
    "id" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "organizationId" UUID,
    "environment" "DeploymentEnvironment" NOT NULL DEFAULT 'production',
    "url" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "appVersion" TEXT NOT NULL,
    "dbHostLabel" TEXT NOT NULL,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'active',
    "notes" TEXT,
    "lastDeployedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dedicated_deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deployment_versions" (
    "id" UUID NOT NULL,
    "deploymentId" UUID NOT NULL,
    "version" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "by" TEXT,

    CONSTRAINT "deployment_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_templates" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "docType" "DocType" NOT NULL,
    "paper" JSONB NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "branchIds" UUID[] DEFAULT ARRAY[]::UUID[],
    "status" "TemplateStatus" NOT NULL DEFAULT 'active',
    "updatedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_template_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "templateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "docType" "DocType" NOT NULL,
    "paper" JSONB,
    "settings" JSONB,
    "savedBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "printer_profiles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "kind" "PrinterKind" NOT NULL,
    "widthMm" DOUBLE PRECISION,
    "charsPerLine" INTEGER,
    "connection" "PrinterConnection" NOT NULL DEFAULT 'browser',
    "connectorUrl" TEXT,
    "branchId" UUID,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "printer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ProjectKind" NOT NULL DEFAULT 'general',
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "managerKind" "ProjectPersonKind",
    "managerId" UUID,
    "managerName" TEXT,
    "startDate" TIMESTAMPTZ(3),
    "endDate" TIMESTAMPTZ(3),
    "budgetMinor" BIGINT NOT NULL DEFAULT 0,
    "budgetLabourMinor" BIGINT NOT NULL DEFAULT 0,
    "budgetMaterialMinor" BIGINT NOT NULL DEFAULT 0,
    "budgetSubcontractMinor" BIGINT NOT NULL DEFAULT 0,
    "budgetExpenseMinor" BIGINT NOT NULL DEFAULT 0,
    "contractValueMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "ProjectStatus" NOT NULL DEFAULT 'planning',
    "description" TEXT,
    "siteWarehouseId" UUID,
    "siteName" TEXT,
    "siteAddress" TEXT,
    "siteCity" TEXT,
    "billingProductId" UUID,
    "taskSeq" INTEGER NOT NULL DEFAULT 0,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestones" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dueDate" TIMESTAMPTZ(3),
    "amountMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'pending',
    "completedAt" TIMESTAMPTZ(3),
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "billedAt" TIMESTAMPTZ(3),
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_tasks" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "milestoneId" UUID,
    "assigneeKind" "ProjectPersonKind",
    "assigneeId" UUID,
    "assigneeName" TEXT,
    "dueDate" TIMESTAMPTZ(3),
    "priority" "ProjectTaskPriority" NOT NULL DEFAULT 'normal',
    "status" "ProjectTaskStatus" NOT NULL DEFAULT 'todo',
    "rank" INTEGER NOT NULL DEFAULT 0,
    "estimateHoursMilli" INTEGER,
    "completedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheets" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "taskId" UUID,
    "taskTitle" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "personKind" "ProjectPersonKind" NOT NULL,
    "personId" UUID NOT NULL,
    "personName" TEXT NOT NULL,
    "hoursMilli" INTEGER NOT NULL,
    "costRateMinor" BIGINT NOT NULL DEFAULT 0,
    "costMinor" BIGINT NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "timesheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_costs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID,
    "cropCycleId" UUID,
    "kind" "ProjectCostKind" NOT NULL,
    "category" TEXT,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountMinor" BIGINT NOT NULL,
    "description" TEXT,
    "sourceKind" TEXT,
    "sourceId" UUID,
    "sourceNumber" TEXT,
    "expenseId" UUID,
    "equipmentId" UUID,
    "status" "ProjectCostStatus" NOT NULL DEFAULT 'posted',
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "project_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pack_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "tds194cEnabled" BOOLEAN,
    "tds194cIndividualRate" INTEGER,
    "tds194cOtherRate" INTEGER,
    "tds194cSingleThresholdMinor" BIGINT,
    "tds194cAnnualThresholdMinor" BIGINT,
    "tds194hEnabled" BOOLEAN,
    "tds194hRate" INTEGER,
    "tds194hAnnualThresholdMinor" BIGINT,
    "lateInterestAnnualRate" INTEGER,
    "lateInterestGraceDays" INTEGER,
    "attendanceEditDays" INTEGER,
    "updatedById" UUID,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pack_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expectedDate" TIMESTAMPTZ(3),
    "supplierId" UUID NOT NULL,
    "supplierName" TEXT,
    "supplierPhone" TEXT,
    "supplierGstin" TEXT,
    "supplierStateCode" TEXT,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'draft',
    "approvedBy" UUID,
    "approvedAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "hsn" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "freeQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "discountRate" INTEGER,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "cessRate" INTEGER NOT NULL DEFAULT 0,
    "priceIncludesTax" BOOLEAN NOT NULL DEFAULT false,
    "grossMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "receivedQtyMilli" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_receipts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "kind" "PurchaseReceiptKind" NOT NULL DEFAULT 'receipt',
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supplierId" UUID NOT NULL,
    "supplierName" TEXT,
    "supplierPhone" TEXT,
    "supplierGstin" TEXT,
    "supplierStateCode" TEXT,
    "supplierInvoiceNo" TEXT,
    "supplierInvoiceDate" TIMESTAMPTZ(3),
    "purchaseOrderId" UUID,
    "originalReceiptId" UUID,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,
    "dueDate" TIMESTAMPTZ(3),
    "status" "PurchaseReceiptStatus" NOT NULL DEFAULT 'posted',
    "note" TEXT,
    "idempotencyKey" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_receipt_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "receiptId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "hsn" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "freeQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "discountRate" INTEGER,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "cessRate" INTEGER NOT NULL DEFAULT 0,
    "priceIncludesTax" BOOLEAN NOT NULL DEFAULT false,
    "grossMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "batchNo" TEXT,
    "expiryDate" TIMESTAMPTZ(3),
    "mfgDate" TIMESTAMPTZ(3),
    "mrpMinor" BIGINT,
    "salePriceMinor" BIGINT,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "returnedQtyMilli" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_receipt_taxes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "receiptId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "taxRate" INTEGER NOT NULL,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_receipt_taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supplierId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" "PaymentMethod",
    "reference" TEXT,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_payment_allocations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "paymentId" UUID NOT NULL,
    "receiptId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,

    CONSTRAINT "supplier_payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_projects" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "kind" "ReProjectKind" NOT NULL DEFAULT 'apartments',
    "location" TEXT,
    "city" TEXT,
    "registrationNo" TEXT,
    "blocks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "gstMode" "ReGstMode" NOT NULL DEFAULT 'taxable',
    "gstRate" INTEGER NOT NULL DEFAULT 0,
    "gstSac" TEXT,
    "defaultBookingAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "productId" UUID,
    "status" "ReProjectStatus" NOT NULL DEFAULT 'under_construction',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "re_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_project_milestones" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "shareRate" INTEGER NOT NULL,

    CONSTRAINT "re_project_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_units" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "projectId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "block" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "type" TEXT,
    "facing" TEXT,
    "carpetSqft" INTEGER,
    "superSqft" INTEGER,
    "basePriceMinor" BIGINT NOT NULL,
    "status" "ReUnitStatus" NOT NULL DEFAULT 'available',
    "holdUntil" TIMESTAMPTZ(3),
    "holdLeadId" UUID,
    "holdName" TEXT,
    "holdBy" TEXT,
    "holdAt" TIMESTAMPTZ(3),
    "blockedReason" TEXT,
    "bookingId" UUID,
    "bookingNumber" TEXT,
    "customerName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "re_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_channel_partners" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "branchId" UUID,
    "firm" TEXT,
    "phone" TEXT,
    "registrationNo" TEXT,
    "rate" INTEGER NOT NULL DEFAULT 0,
    "status" "RePartnerStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "re_channel_partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_leads" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "projectId" UUID,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "source" "ReLeadSource" NOT NULL DEFAULT 'walk_in',
    "channelPartnerId" UUID,
    "assignedTo" UUID,
    "assignedName" TEXT,
    "requirement" TEXT,
    "budgetMinor" BIGINT,
    "stage" "ReLeadStage" NOT NULL DEFAULT 'new',
    "lostReason" TEXT,
    "nextFollowUp" TIMESTAMPTZ(3),
    "customerId" UUID,
    "bookingId" UUID,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "re_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_site_visits" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "leadId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "ReVisitStatus" NOT NULL DEFAULT 'scheduled',
    "doneAt" TIMESTAMPTZ(3),
    "withName" TEXT,
    "feedback" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "re_site_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_lead_history" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "leadId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "stage" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "re_lead_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_bookings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "projectName" TEXT,
    "unitId" UUID NOT NULL,
    "unitLabel" TEXT,
    "customerId" UUID NOT NULL,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "leadId" UUID,
    "salesPersonId" UUID,
    "salesPersonName" TEXT,
    "channelPartnerId" UUID,
    "channelPartnerName" TEXT,
    "basePriceMinor" BIGINT NOT NULL,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "agreementValueMinor" BIGINT NOT NULL,
    "bookingAmountMinor" BIGINT NOT NULL DEFAULT 0,
    "status" "ReBookingStatus" NOT NULL DEFAULT 'active',
    "live" BOOLEAN NOT NULL DEFAULT true,
    "bookedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "agreementDate" TIMESTAMPTZ(3),
    "cancelAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "cancelBy" TEXT,
    "cancelRefundMethod" TEXT,
    "notes" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "re_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_schedule_rows" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bookingId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "kind" "ReScheduleKind" NOT NULL DEFAULT 'milestone',
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "shareRate" INTEGER NOT NULL DEFAULT 0,
    "amountMinor" BIGINT NOT NULL,
    "demandInvoiceId" UUID,
    "demandNumber" TEXT,
    "demandedAt" TIMESTAMPTZ(3),
    "dueDate" TIMESTAMPTZ(3),
    "interestChargedUpTo" TIMESTAMPTZ(3),

    CONSTRAINT "re_schedule_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_interest_details" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "scheduleRowId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "demandNumber" TEXT NOT NULL,
    "from" TIMESTAMPTZ(3) NOT NULL,
    "to" TIMESTAMPTZ(3) NOT NULL,
    "days" INTEGER NOT NULL,
    "interestMinor" BIGINT NOT NULL,

    CONSTRAINT "re_interest_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_booking_documents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bookingId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "ReDocumentStatus" NOT NULL DEFAULT 'pending',
    "note" TEXT,
    "at" TIMESTAMPTZ(3),
    "by" TEXT,

    CONSTRAINT "re_booking_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_commissions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bookingId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "party" "ReCommissionParty" NOT NULL,
    "partyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "rate" INTEGER NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" "ReCommissionStatus" NOT NULL DEFAULT 'active',
    "approvedMinor" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "tdsMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "re_commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_commission_payouts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "commissionId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grossMinor" BIGINT NOT NULL,
    "tdsMinor" BIGINT NOT NULL DEFAULT 0,
    "netMinor" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "journalId" UUID,
    "by" TEXT,
    "idempotencyKey" TEXT,

    CONSTRAINT "re_commission_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "re_receipt_keys" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "bookingId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "receiptId" UUID NOT NULL,

    CONSTRAINT "re_receipt_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "floors" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "floors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dining_tables" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "floorId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 4,
    "shape" "DiningTableShape" NOT NULL DEFAULT 'square',
    "x" INTEGER NOT NULL DEFAULT 0,
    "y" INTEGER NOT NULL DEFAULT 0,
    "status" "DiningTableStatus" NOT NULL DEFAULT 'free',
    "currentOrderId" UUID,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dining_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restaurant_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "token" INTEGER,
    "branchId" UUID NOT NULL,
    "type" "RestaurantOrderType" NOT NULL,
    "tableId" UUID,
    "tableName" TEXT,
    "covers" INTEGER,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerAddress" TEXT,
    "waiterName" TEXT,
    "status" "RestaurantOrderStatus" NOT NULL DEFAULT 'open',
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "restaurant_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restaurant_order_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "modifiers" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "station" TEXT NOT NULL DEFAULT 'Kitchen',
    "foodType" TEXT,
    "status" "RestaurantItemStatus" NOT NULL DEFAULT 'new',
    "kotNo" TEXT,
    "sentAt" TIMESTAMPTZ(3),
    "readyAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "billedInvoiceId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "restaurant_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "restaurant_kots" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "orderId" UUID NOT NULL,
    "no" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "station" TEXT NOT NULL,
    "by" TEXT,

    CONSTRAINT "restaurant_kots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "table_reservations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "covers" INTEGER,
    "tableId" UUID,
    "note" TEXT,
    "status" "TableReservationStatus" NOT NULL DEFAULT 'booked',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "table_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alterations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "kind" "AlterationKind" NOT NULL DEFAULT 'alteration',
    "tailor" TEXT,
    "dueDate" TIMESTAMPTZ(3),
    "status" "AlterationStatus" NOT NULL DEFAULT 'received',
    "chargeMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceAppliedMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceRefundedMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceKeptMinor" BIGINT NOT NULL DEFAULT 0,
    "billInvoiceId" UUID,
    "billInvoiceNumber" TEXT,
    "note" TEXT,
    "cancelReason" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alterations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alteration_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "alterationId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "garment" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "measurements" JSONB,
    "chargeMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "alteration_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'invoice',
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "shiftId" UUID,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerGstin" TEXT,
    "customerAddress" TEXT,
    "customerStateCode" TEXT,
    "placeOfSupply" TEXT,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "billDiscountMinor" BIGINT NOT NULL DEFAULT 0,
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "paidMinor" BIGINT NOT NULL DEFAULT 0,
    "balanceMinor" BIGINT NOT NULL DEFAULT 0,
    "tenderedMinor" BIGINT,
    "changeMinor" BIGINT,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'paid',
    "originalInvoiceId" UUID,
    "originalNumber" TEXT,
    "sourceKind" TEXT,
    "sourceId" UUID,
    "sourceNumber" TEXT,
    "rxDoctorName" TEXT,
    "rxNo" TEXT,
    "rxPatientName" TEXT,
    "loyaltyEarned" INTEGER NOT NULL DEFAULT 0,
    "loyaltyRedeemed" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "templateId" UUID,
    "templateVersion" INTEGER,
    "costMinor" BIGINT NOT NULL DEFAULT 0,
    "custom" JSONB,
    "customWarnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" UUID,
    "createdByName" TEXT,
    "voidedAt" TIMESTAMPTZ(3),
    "voidReason" TEXT,
    "dispatchState" "DispatchState",
    "dispatchSeq" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "hsn" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "mrpMinor" BIGINT,
    "discountRate" INTEGER,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "cessRate" INTEGER NOT NULL DEFAULT 0,
    "priceIncludesTax" BOOLEAN NOT NULL DEFAULT true,
    "grossMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "costMinor" BIGINT NOT NULL DEFAULT 0,
    "serialNos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "returnedQtyMilli" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "staffId" UUID,
    "lineRef" TEXT,
    "nonReturnable" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sales_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_line_batches" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "lineId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "batchId" UUID NOT NULL,
    "batchNo" TEXT NOT NULL,
    "expiryDate" TIMESTAMPTZ(3),
    "qtyMilli" INTEGER NOT NULL,

    CONSTRAINT "sales_invoice_line_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_taxes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "taxRate" INTEGER NOT NULL,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "sales_invoice_taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "reference" TEXT,
    "creditNoteId" UUID,

    CONSTRAINT "sales_invoice_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_receipts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "branchId" UUID,
    "customerId" UUID NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" "PaymentMethod",
    "reference" TEXT,
    "note" TEXT,
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_receipt_allocations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "receiptId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_receipt_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "register_shifts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "register" TEXT NOT NULL DEFAULT 'Counter 1',
    "status" "ShiftStatus" NOT NULL DEFAULT 'open',
    "openedBy" UUID,
    "openedByName" TEXT,
    "openedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingFloatMinor" BIGINT NOT NULL DEFAULT 0,
    "closedBy" UUID,
    "closedByName" TEXT,
    "closedAt" TIMESTAMPTZ(3),
    "countedCashMinor" BIGINT,
    "expectedCashMinor" BIGINT,
    "differenceMinor" BIGINT,
    "totals" JSONB,
    "billCount" INTEGER,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "register_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "register_cash_movements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "shiftId" UUID NOT NULL,
    "kind" "CashMovementKind" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "reason" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,

    CONSTRAINT "register_cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "validUntil" TIMESTAMPTZ(3) NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerGstin" TEXT,
    "customerAddress" TEXT,
    "customerStateCode" TEXT,
    "placeOfSupply" TEXT,
    "interState" BOOLEAN NOT NULL DEFAULT false,
    "billDiscountMinor" BIGINT NOT NULL DEFAULT 0,
    "subtotalMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "taxMinor" BIGINT NOT NULL DEFAULT 0,
    "roundOffMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "terms" TEXT,
    "status" "QuotationStatus" NOT NULL DEFAULT 'draft',
    "sentAt" TIMESTAMPTZ(3),
    "decidedAt" TIMESTAMPTZ(3),
    "declineReason" TEXT,
    "convertedInvoiceId" UUID,
    "convertedInvoiceNumber" TEXT,
    "convertedAt" TIMESTAMPTZ(3),
    "copiedFromId" UUID,
    "copiedFromNumber" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "quotationId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "hsn" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "listPriceMinor" BIGINT,
    "mrpMinor" BIGINT,
    "discountRate" INTEGER,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "cessRate" INTEGER NOT NULL DEFAULT 0,
    "priceIncludesTax" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "grossMinor" BIGINT NOT NULL DEFAULT 0,
    "discountMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,
    "totalMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_taxes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "quotationId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "taxRate" INTEGER NOT NULL,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "cgstMinor" BIGINT NOT NULL DEFAULT 0,
    "sgstMinor" BIGINT NOT NULL DEFAULT 0,
    "igstMinor" BIGINT NOT NULL DEFAULT 0,
    "cessMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "quotation_taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_challans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "branchId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "invoiceNumber" TEXT,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerGstin" TEXT,
    "shipTo" TEXT,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,
    "packages" INTEGER,
    "weightKg" DOUBLE PRECISION,
    "transporter" TEXT,
    "vehicleNo" TEXT,
    "driverName" TEXT,
    "driverPhone" TEXT,
    "lrNumber" TEXT,
    "ewayBillNo" TEXT,
    "ewayExemptReason" TEXT,
    "note" TEXT,
    "status" "ChallanStatus" NOT NULL DEFAULT 'prepared',
    "dispatchedAt" TIMESTAMPTZ(3),
    "dispatchedByName" TEXT,
    "deliveredAt" TIMESTAMPTZ(3),
    "receivedBy" TEXT,
    "deliveryNote" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdBy" UUID,
    "createdByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "delivery_challans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_challan_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "challanId" UUID NOT NULL,
    "lineIndex" INTEGER NOT NULL,
    "productId" UUID,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "hsn" TEXT,
    "unit" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "valueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "delivery_challan_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_service_configs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "productId" UUID NOT NULL,
    "commissionRate" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_service_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_package_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "validityDays" INTEGER NOT NULL DEFAULT 180,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_package_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_package_plan_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "planId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "serviceId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,

    CONSTRAINT "salon_package_plan_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_packages" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "planId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "priceMinor" BIGINT NOT NULL DEFAULT 0,
    "taxableMinor" BIGINT NOT NULL DEFAULT 0,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "soldAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    "status" "SalonPackageStatus" NOT NULL DEFAULT 'active',
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_package_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "packageId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "serviceId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "sessionValueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "salon_package_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_package_redemptions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "packageId" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "serviceId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "staffId" UUID,
    "staffName" TEXT,
    "invoiceId" UUID NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "appointmentId" UUID,
    "sessionValueMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "salon_package_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_membership_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "name" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "discountRate" INTEGER NOT NULL,
    "appliesTo" "SalonDiscountScope" NOT NULL DEFAULT 'services',
    "validityDays" INTEGER NOT NULL DEFAULT 365,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_membership_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_memberships" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "planId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "branchId" UUID,
    "customerId" UUID NOT NULL,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "discountRate" INTEGER NOT NULL,
    "appliesTo" "SalonDiscountScope" NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "status" "SalonMembershipStatus" NOT NULL DEFAULT 'active',
    "createdBy" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salon_client_profiles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "customerId" UUID NOT NULL,
    "preferredStaffId" UUID,
    "preferredStaffName" TEXT,
    "hairType" TEXT,
    "skinType" TEXT,
    "preferences" TEXT,
    "sensitivities" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "salon_client_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_cards" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "assetKind" TEXT,
    "assetBrand" TEXT,
    "assetModel" TEXT,
    "assetSerialNo" TEXT,
    "assetRegistrationNo" TEXT,
    "assetNotes" TEXT,
    "complaint" TEXT,
    "diagnosis" TEXT,
    "technician" TEXT,
    "priority" "JobPriority" NOT NULL DEFAULT 'normal',
    "status" "JobCardStatus" NOT NULL DEFAULT 'open',
    "promisedAt" TIMESTAMPTZ(3),
    "slaHours" INTEGER,
    "estimateMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceAppliedMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceRefundedMinor" BIGINT NOT NULL DEFAULT 0,
    "advanceKeptMinor" BIGINT NOT NULL DEFAULT 0,
    "warranty" BOOLEAN NOT NULL DEFAULT false,
    "invoiceId" UUID,
    "invoiceNumber" TEXT,
    "cancelReason" TEXT,
    "createdBy" UUID,
    "vehicleId" UUID,
    "odometerKm" INTEGER,
    "fuelLevel" TEXT,
    "complaints" JSONB,
    "inspection" JSONB,
    "estimateStatus" "WorkshopEstimateStatus",
    "estimateRevision" INTEGER,
    "estimateSentAt" TIMESTAMPTZ(3),
    "estimateSentMinor" BIGINT,
    "estimateDecidedAt" TIMESTAMPTZ(3),
    "estimateDecidedBy" TEXT,
    "estimateVia" TEXT,
    "estimateNote" TEXT,
    "estimateApprovedMinor" BIGINT,
    "estimateRecordedBy" TEXT,
    "insuranceInsurer" TEXT,
    "insurancePolicyNo" TEXT,
    "insuranceClaimNo" TEXT,
    "insuranceSurveyor" TEXT,
    "insuranceApprovedMinor" BIGINT,
    "insuranceStatus" "WorkshopInsuranceStatus",
    "nextServiceDueDate" TIMESTAMPTZ(3),
    "nextServiceDueKm" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "job_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_card_parts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT,
    "qtyMilli" INTEGER NOT NULL,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "warrantyCovered" BOOLEAN,
    "warrantyMonths" INTEGER,
    "warrantyKm" INTEGER,
    "issuedAt" TIMESTAMPTZ(3),
    "issuedBy" TEXT,

    CONSTRAINT "job_card_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_card_labour" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID,
    "name" TEXT,
    "hoursMilli" INTEGER NOT NULL DEFAULT 1000,
    "unitPriceMinor" BIGINT NOT NULL DEFAULT 0,
    "warrantyCovered" BOOLEAN,
    "warrantyMonths" INTEGER,
    "warrantyKm" INTEGER,
    "technicianId" UUID,
    "technician" TEXT,

    CONSTRAINT "job_card_labour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_card_technicians" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "employeeId" UUID,
    "name" TEXT NOT NULL,

    CONSTRAINT "job_card_technicians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_card_estimate_log" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "amountMinor" BIGINT,
    "note" TEXT,

    CONSTRAINT "job_card_estimate_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_status_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID,
    "alterationId" UUID,
    "status" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "job_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_advances" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID,
    "alterationId" UUID,
    "key" TEXT NOT NULL,
    "receiptId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "method" "PaymentMethod",
    "reference" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,

    CONSTRAINT "job_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_advance_refunds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "jobCardId" UUID,
    "alterationId" UUID,
    "key" TEXT NOT NULL,
    "journalId" UUID,
    "amountMinor" BIGINT NOT NULL,
    "method" "PaymentMethod",
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" TEXT,
    "note" TEXT,

    CONSTRAINT "job_advance_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "staffId" UUID,
    "staffName" TEXT,
    "start" TIMESTAMPTZ(3) NOT NULL,
    "end" TIMESTAMPTZ(3) NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'booked',
    "note" TEXT,
    "invoiceId" UUID,
    "jobCardId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointment_services" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "appointmentId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "productId" UUID NOT NULL,
    "name" TEXT,
    "minutes" INTEGER NOT NULL DEFAULT 30,
    "priceMinor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "appointment_services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accounts_organizationId_id_key" ON "accounts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_organizationId_code_key" ON "accounts"("organizationId", "code");

-- CreateIndex
CREATE INDEX "journal_entries_organizationId_date_idx" ON "journal_entries"("organizationId", "date" DESC);

-- CreateIndex
CREATE INDEX "journal_entries_organizationId_sourceId_idx" ON "journal_entries"("organizationId", "sourceId");

-- CreateIndex
CREATE INDEX "journal_entries_organizationId_sourceKind_date_idx" ON "journal_entries"("organizationId", "sourceKind", "date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_organizationId_id_key" ON "journal_entries"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_organizationId_number_key" ON "journal_entries"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_organizationId_postingKey_key" ON "journal_entries"("organizationId", "postingKey");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_organizationId_reversedBy_key" ON "journal_entries"("organizationId", "reversedBy");

-- CreateIndex
CREATE INDEX "journal_lines_organizationId_entryId_idx" ON "journal_lines"("organizationId", "entryId");

-- CreateIndex
CREATE INDEX "journal_lines_organizationId_accountId_idx" ON "journal_lines"("organizationId", "accountId");

-- CreateIndex
CREATE INDEX "journal_lines_organizationId_partyId_idx" ON "journal_lines"("organizationId", "partyId");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_entryId_lineNo_key" ON "journal_lines"("entryId", "lineNo");

-- CreateIndex
CREATE INDEX "expenses_organizationId_date_idx" ON "expenses"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "expenses_organizationId_id_key" ON "expenses"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_organizationId_number_key" ON "expenses"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "books_locks_organizationId_key" ON "books_locks"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "books_locks_organizationId_id_key" ON "books_locks"("organizationId", "id");

-- CreateIndex
CREATE INDEX "year_closes_organizationId_start_idx" ON "year_closes"("organizationId", "start");

-- CreateIndex
CREATE INDEX "year_closes_organizationId_end_idx" ON "year_closes"("organizationId", "end" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "year_closes_organizationId_id_key" ON "year_closes"("organizationId", "id");

-- CreateIndex
CREATE INDEX "bank_statement_lines_organizationId_accountId_date_idx" ON "bank_statement_lines"("organizationId", "accountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_organizationId_id_key" ON "bank_statement_lines"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_organizationId_accountId_fingerprint_key" ON "bank_statement_lines"("organizationId", "accountId", "fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "bank_statement_lines_organizationId_accountId_journalId_key" ON "bank_statement_lines"("organizationId", "accountId", "journalId");

-- CreateIndex
CREATE INDEX "fixed_assets_organizationId_status_idx" ON "fixed_assets"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "fixed_assets_organizationId_id_key" ON "fixed_assets"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fixed_assets_organizationId_code_key" ON "fixed_assets"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "depreciation_runs_organizationId_id_key" ON "depreciation_runs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "depreciation_runs_organizationId_month_key" ON "depreciation_runs"("organizationId", "month");

-- CreateIndex
CREATE INDEX "depreciation_lines_organizationId_assetId_idx" ON "depreciation_lines"("organizationId", "assetId");

-- CreateIndex
CREATE UNIQUE INDEX "depreciation_lines_runId_assetId_key" ON "depreciation_lines"("runId", "assetId");

-- CreateIndex
CREATE INDEX "plots_organizationId_branchId_idx" ON "plots"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "plots_organizationId_id_key" ON "plots"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "plots_organizationId_code_key" ON "plots"("organizationId", "code");

-- CreateIndex
CREATE INDEX "crop_cycles_organizationId_plotId_sowingDate_idx" ON "crop_cycles"("organizationId", "plotId", "sowingDate" DESC);

-- CreateIndex
CREATE INDEX "crop_cycles_organizationId_branchId_sowingDate_idx" ON "crop_cycles"("organizationId", "branchId", "sowingDate" DESC);

-- CreateIndex
CREATE INDEX "crop_cycles_organizationId_status_idx" ON "crop_cycles"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "crop_cycles_organizationId_id_key" ON "crop_cycles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "crop_cycles_organizationId_number_key" ON "crop_cycles"("organizationId", "number");

-- CreateIndex
CREATE INDEX "input_applications_organizationId_cycleId_date_idx" ON "input_applications"("organizationId", "cycleId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "input_applications_organizationId_id_key" ON "input_applications"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "input_applications_organizationId_number_key" ON "input_applications"("organizationId", "number");

-- CreateIndex
CREATE INDEX "input_application_lines_organizationId_applicationId_idx" ON "input_application_lines"("organizationId", "applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "input_application_lines_applicationId_lineNo_key" ON "input_application_lines"("applicationId", "lineNo");

-- CreateIndex
CREATE INDEX "harvests_organizationId_cycleId_date_idx" ON "harvests"("organizationId", "cycleId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "harvests_organizationId_id_key" ON "harvests"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "harvests_organizationId_number_key" ON "harvests"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "harvests_organizationId_idempotencyKey_key" ON "harvests"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "harvest_lines_organizationId_harvestId_idx" ON "harvest_lines"("organizationId", "harvestId");

-- CreateIndex
CREATE INDEX "harvest_lines_organizationId_productId_idx" ON "harvest_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "harvest_lines_harvestId_lineNo_key" ON "harvest_lines"("harvestId", "lineNo");

-- CreateIndex
CREATE INDEX "crop_sales_organizationId_cycleId_date_idx" ON "crop_sales"("organizationId", "cycleId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "crop_sales_organizationId_id_key" ON "crop_sales"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "crop_sales_organizationId_invoiceId_key" ON "crop_sales"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "equipment_organizationId_branchId_idx" ON "equipment"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_organizationId_id_key" ON "equipment"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_organizationId_code_key" ON "equipment"("organizationId", "code");

-- CreateIndex
CREATE INDEX "vehicles_organizationId_customerId_idx" ON "vehicles"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "vehicles_organizationId_branchId_idx" ON "vehicles"("organizationId", "branchId");

-- CreateIndex
CREATE INDEX "vehicles_organizationId_nextServiceDate_idx" ON "vehicles"("organizationId", "nextServiceDate");

-- CreateIndex
CREATE INDEX "vehicles_organizationId_vin_idx" ON "vehicles"("organizationId", "vin");

-- CreateIndex
CREATE INDEX "vehicles_organizationId_updatedAt_idx" ON "vehicles"("organizationId", "updatedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_organizationId_id_key" ON "vehicles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_organizationId_registrationNo_key" ON "vehicles"("organizationId", "registrationNo");

-- CreateIndex
CREATE INDEX "service_reminder_logs_organizationId_vehicleId_at_idx" ON "service_reminder_logs"("organizationId", "vehicleId", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "service_reminder_logs_organizationId_id_key" ON "service_reminder_logs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_settings_organizationId_id_key" ON "workshop_settings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workshop_settings_organizationId_key" ON "workshop_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_organizationId_id_key" ON "categories"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_organizationId_name_key" ON "categories"("organizationId", "name");

-- CreateIndex
CREATE INDEX "products_organizationId_status_name_idx" ON "products"("organizationId", "status", "name");

-- CreateIndex
CREATE INDEX "products_organizationId_categoryId_idx" ON "products"("organizationId", "categoryId");

-- CreateIndex
CREATE INDEX "products_organizationId_variantGroupId_idx" ON "products"("organizationId", "variantGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "products_organizationId_id_key" ON "products"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "products_organizationId_sku_key" ON "products"("organizationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "products_organizationId_barcode_key" ON "products"("organizationId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "products_organizationId_pluCode_key" ON "products"("organizationId", "pluCode");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_organizationId_id_key" ON "recipes"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_organizationId_productId_key" ON "recipes"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "recipe_ingredients_organizationId_recipeId_idx" ON "recipe_ingredients"("organizationId", "recipeId");

-- CreateIndex
CREATE INDEX "recipe_ingredients_organizationId_productId_idx" ON "recipe_ingredients"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_ingredients_recipeId_lineNo_key" ON "recipe_ingredients"("recipeId", "lineNo");

-- CreateIndex
CREATE INDEX "material_requests_organizationId_projectId_status_idx" ON "material_requests"("organizationId", "projectId", "status");

-- CreateIndex
CREATE INDEX "material_requests_organizationId_createdAt_idx" ON "material_requests"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "material_requests_organizationId_id_key" ON "material_requests"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "material_requests_organizationId_number_key" ON "material_requests"("organizationId", "number");

-- CreateIndex
CREATE INDEX "material_request_lines_organizationId_requestId_idx" ON "material_request_lines"("organizationId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "material_request_lines_requestId_lineNo_key" ON "material_request_lines"("requestId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "material_request_lines_requestId_productId_key" ON "material_request_lines"("requestId", "productId");

-- CreateIndex
CREATE INDEX "material_request_fulfilments_organizationId_requestId_idx" ON "material_request_fulfilments"("organizationId", "requestId");

-- CreateIndex
CREATE INDEX "material_request_fulfilments_organizationId_purchaseOrderId_idx" ON "material_request_fulfilments"("organizationId", "purchaseOrderId");

-- CreateIndex
CREATE INDEX "material_request_fulfilments_organizationId_transferId_idx" ON "material_request_fulfilments"("organizationId", "transferId");

-- CreateIndex
CREATE UNIQUE INDEX "material_request_fulfilments_organizationId_id_key" ON "material_request_fulfilments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "material_request_fulfilments_requestId_seq_key" ON "material_request_fulfilments"("requestId", "seq");

-- CreateIndex
CREATE INDEX "material_request_fulfilment_lines_organizationId_fulfilment_idx" ON "material_request_fulfilment_lines"("organizationId", "fulfilmentId");

-- CreateIndex
CREATE UNIQUE INDEX "material_request_fulfilment_lines_fulfilmentId_lineNo_key" ON "material_request_fulfilment_lines"("fulfilmentId", "lineNo");

-- CreateIndex
CREATE INDEX "site_issues_organizationId_projectId_date_idx" ON "site_issues"("organizationId", "projectId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "site_issues_organizationId_id_key" ON "site_issues"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "site_issues_organizationId_number_key" ON "site_issues"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "site_issues_organizationId_idempotencyKey_key" ON "site_issues"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "site_issue_lines_organizationId_issueId_idx" ON "site_issue_lines"("organizationId", "issueId");

-- CreateIndex
CREATE UNIQUE INDEX "site_issue_lines_issueId_lineNo_key" ON "site_issue_lines"("issueId", "lineNo");

-- CreateIndex
CREATE INDEX "contracts_organizationId_projectId_idx" ON "contracts"("organizationId", "projectId");

-- CreateIndex
CREATE INDEX "contracts_organizationId_supplierId_idx" ON "contracts"("organizationId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_organizationId_id_key" ON "contracts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "contracts_organizationId_number_key" ON "contracts"("organizationId", "number");

-- CreateIndex
CREATE INDEX "contract_revisions_organizationId_contractId_at_idx" ON "contract_revisions"("organizationId", "contractId", "at");

-- CreateIndex
CREATE INDEX "contract_payments_organizationId_contractId_date_idx" ON "contract_payments"("organizationId", "contractId", "date");

-- CreateIndex
CREATE INDEX "contract_payments_organizationId_paymentId_idx" ON "contract_payments"("organizationId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "contract_payments_contractId_idempotencyKey_key" ON "contract_payments"("contractId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "ra_bills_organizationId_projectId_status_idx" ON "ra_bills"("organizationId", "projectId", "status");

-- CreateIndex
CREATE INDEX "ra_bills_organizationId_supplierId_status_date_idx" ON "ra_bills"("organizationId", "supplierId", "status", "date");

-- CreateIndex
CREATE INDEX "ra_bills_organizationId_tdsCoveredById_idx" ON "ra_bills"("organizationId", "tdsCoveredById");

-- CreateIndex
CREATE UNIQUE INDEX "ra_bills_organizationId_id_key" ON "ra_bills"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ra_bills_organizationId_number_key" ON "ra_bills"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ra_bills_contractId_raNo_key" ON "ra_bills"("contractId", "raNo");

-- CreateIndex
CREATE UNIQUE INDEX "ra_bills_organizationId_idempotencyKey_key" ON "ra_bills"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "labour_sheets_organizationId_projectId_date_idx" ON "labour_sheets"("organizationId", "projectId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "labour_sheets_organizationId_id_key" ON "labour_sheets"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "labour_sheets_organizationId_number_key" ON "labour_sheets"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "labour_sheets_organizationId_idempotencyKey_key" ON "labour_sheets"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "labour_sheet_lines_organizationId_sheetId_idx" ON "labour_sheet_lines"("organizationId", "sheetId");

-- CreateIndex
CREATE UNIQUE INDEX "labour_sheet_lines_sheetId_lineNo_key" ON "labour_sheet_lines"("sheetId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "labour_sheet_lines_sheetId_trade_key" ON "labour_sheet_lines"("sheetId", "trade");

-- CreateIndex
CREATE INDEX "daily_progress_organizationId_date_idx" ON "daily_progress"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "daily_progress_organizationId_id_key" ON "daily_progress"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "daily_progress_organizationId_projectId_date_key" ON "daily_progress"("organizationId", "projectId", "date");

-- CreateIndex
CREATE INDEX "daily_progress_activities_organizationId_reportId_idx" ON "daily_progress_activities"("organizationId", "reportId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_progress_activities_reportId_lineNo_key" ON "daily_progress_activities"("reportId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "platform_users_email_key" ON "platform_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "module_definitions_moduleId_key" ON "module_definitions"("moduleId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refreshHash_key" ON "sessions"("refreshHash");

-- CreateIndex
CREATE INDEX "sessions_subjectId_idx" ON "sessions"("subjectId");

-- CreateIndex
CREATE INDEX "sessions_familyId_idx" ON "sessions"("familyId");

-- CreateIndex
CREATE INDEX "sessions_expiresAt_idx" ON "sessions"("expiresAt");

-- CreateIndex
CREATE INDEX "platform_audit_logs_action_idx" ON "platform_audit_logs"("action");

-- CreateIndex
CREATE INDEX "platform_audit_logs_organizationId_idx" ON "platform_audit_logs"("organizationId");

-- CreateIndex
CREATE INDEX "platform_audit_logs_at_idx" ON "platform_audit_logs"("at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "organizations_status_idx" ON "organizations"("status");

-- CreateIndex
CREATE UNIQUE INDEX "branches_organizationId_id_key" ON "branches"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "branches_organizationId_code_key" ON "branches"("organizationId", "code");

-- CreateIndex
CREATE INDEX "warehouses_organizationId_branchId_idx" ON "warehouses"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_organizationId_id_key" ON "warehouses"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_organizationId_code_key" ON "warehouses"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_organizationId_id_key" ON "roles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "roles_organizationId_key_key" ON "roles"("organizationId", "key");

-- CreateIndex
CREATE INDEX "role_permissions_organizationId_roleId_idx" ON "role_permissions"("organizationId", "roleId");

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_organizationId_id_key" ON "users"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "users_organizationId_email_key" ON "users"("organizationId", "email");

-- CreateIndex
CREATE INDEX "user_roles_organizationId_roleId_idx" ON "user_roles"("organizationId", "roleId");

-- CreateIndex
CREATE INDEX "user_branches_organizationId_branchId_idx" ON "user_branches"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "module_entitlements_organizationId_id_key" ON "module_entitlements"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "module_entitlements_organizationId_moduleId_key" ON "module_entitlements"("organizationId", "moduleId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_organizationId_key" ON "subscriptions"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_organizationId_id_key" ON "subscriptions"("organizationId", "id");

-- CreateIndex
CREATE INDEX "audit_logs_organizationId_at_idx" ON "audit_logs"("organizationId", "at" DESC);

-- CreateIndex
CREATE INDEX "audit_logs_organizationId_action_at_idx" ON "audit_logs"("organizationId", "action", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "business_settings_organizationId_key" ON "business_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "business_settings_organizationId_id_key" ON "business_settings"("organizationId", "id");

-- CreateIndex
CREATE INDEX "customers_organizationId_name_idx" ON "customers"("organizationId", "name");

-- CreateIndex
CREATE INDEX "customers_organizationId_balanceMinor_idx" ON "customers"("organizationId", "balanceMinor");

-- CreateIndex
CREATE UNIQUE INDEX "customers_organizationId_id_key" ON "customers"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_organizationId_phone_key" ON "customers"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "suppliers_organizationId_name_idx" ON "suppliers"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_organizationId_id_key" ON "suppliers"("organizationId", "id");

-- CreateIndex
CREATE INDEX "custom_configs_organizationId_kind_status_idx" ON "custom_configs"("organizationId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "custom_configs_organizationId_id_key" ON "custom_configs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "custom_configs_organizationId_kind_key_key" ON "custom_configs"("organizationId", "kind", "key");

-- CreateIndex
CREATE UNIQUE INDEX "custom_config_versions_organizationId_kind_key_version_key" ON "custom_config_versions"("organizationId", "kind", "key", "version");

-- CreateIndex
CREATE UNIQUE INDEX "user_dashboards_organizationId_id_key" ON "user_dashboards"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "user_dashboards_organizationId_userId_key" ON "user_dashboards"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "form_submissions_organizationId_formKey_createdAt_idx" ON "form_submissions"("organizationId", "formKey", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "form_submissions_organizationId_submittedBy_idx" ON "form_submissions"("organizationId", "submittedBy");

-- CreateIndex
CREATE UNIQUE INDEX "form_submissions_organizationId_id_key" ON "form_submissions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "form_submissions_organizationId_number_key" ON "form_submissions"("organizationId", "number");

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_status_kind_createdAt_idx" ON "workflow_tasks"("organizationId", "status", "kind", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_entity_entityId_status_idx" ON "workflow_tasks"("organizationId", "entity", "entityId", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_assigneeId_status_idx" ON "workflow_tasks"("organizationId", "assigneeId", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_escalationToId_status_idx" ON "workflow_tasks"("organizationId", "escalationToId", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_requestedBy_createdAt_idx" ON "workflow_tasks"("organizationId", "requestedBy", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "workflow_tasks_organizationId_decidedBy_idx" ON "workflow_tasks"("organizationId", "decidedBy");

-- CreateIndex
CREATE INDEX "workflow_tasks_status_escalateAt_idx" ON "workflow_tasks"("status", "escalateAt");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_tasks_organizationId_id_key" ON "workflow_tasks"("organizationId", "id");

-- CreateIndex
CREATE INDEX "workflow_runs_organizationId_workflowKey_createdAt_idx" ON "workflow_runs"("organizationId", "workflowKey", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "workflow_runs_organizationId_id_key" ON "workflow_runs"("organizationId", "id");

-- CreateIndex
CREATE INDEX "notifications_organizationId_userId_createdAt_idx" ON "notifications"("organizationId", "userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notifications_organizationId_userId_readAt_idx" ON "notifications"("organizationId", "userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_organizationId_id_key" ON "notifications"("organizationId", "id");

-- CreateIndex
CREATE INDEX "notification_deliveries_organizationId_notificationId_idx" ON "notification_deliveries"("organizationId", "notificationId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_organizationId_id_key" ON "notification_deliveries"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_notificationId_channel_key" ON "notification_deliveries"("notificationId", "channel");

-- CreateIndex
CREATE INDEX "notification_delivery_log_organizationId_deliveryId_at_idx" ON "notification_delivery_log"("organizationId", "deliveryId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "doc_folders_organizationId_id_key" ON "doc_folders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "doc_folders_organizationId_name_key" ON "doc_folders"("organizationId", "name");

-- CreateIndex
CREATE INDEX "stored_documents_organizationId_entityType_entityId_deleted_idx" ON "stored_documents"("organizationId", "entityType", "entityId", "deletedAt");

-- CreateIndex
CREATE INDEX "stored_documents_organizationId_folderId_deletedAt_idx" ON "stored_documents"("organizationId", "folderId", "deletedAt");

-- CreateIndex
CREATE INDEX "stored_documents_organizationId_updatedAt_idx" ON "stored_documents"("organizationId", "updatedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stored_documents_organizationId_id_key" ON "stored_documents"("organizationId", "id");

-- CreateIndex
CREATE INDEX "stored_document_versions_organizationId_documentId_idx" ON "stored_document_versions"("organizationId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "stored_document_versions_organizationId_id_key" ON "stored_document_versions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stored_document_versions_documentId_version_key" ON "stored_document_versions"("documentId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "storefronts_organizationId_key" ON "storefronts"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "storefronts_slug_key" ON "storefronts"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "storefronts_organizationId_id_key" ON "storefronts"("organizationId", "id");

-- CreateIndex
CREATE INDEX "online_listings_organizationId_published_sort_idx" ON "online_listings"("organizationId", "published", "sort");

-- CreateIndex
CREATE UNIQUE INDEX "online_listings_organizationId_id_key" ON "online_listings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "online_listings_organizationId_productId_key" ON "online_listings"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "online_listings_organizationId_publicId_key" ON "online_listings"("organizationId", "publicId");

-- CreateIndex
CREATE INDEX "online_listing_variants_organizationId_listingId_lineNo_idx" ON "online_listing_variants"("organizationId", "listingId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "online_listing_variants_organizationId_id_key" ON "online_listing_variants"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "online_listing_variants_organizationId_key_key" ON "online_listing_variants"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "online_listing_variants_organizationId_listingId_productId_key" ON "online_listing_variants"("organizationId", "listingId", "productId");

-- CreateIndex
CREATE INDEX "coupons_organizationId_active_createdAt_idx" ON "coupons"("organizationId", "active", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "coupons_organizationId_id_key" ON "coupons"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_organizationId_code_key" ON "coupons"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_uses_organizationId_id_key" ON "coupon_uses"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "coupon_uses_organizationId_couponId_phone_key" ON "coupon_uses"("organizationId", "couponId", "phone");

-- CreateIndex
CREATE INDEX "online_orders_organizationId_status_placedAt_idx" ON "online_orders"("organizationId", "status", "placedAt" DESC);

-- CreateIndex
CREATE INDEX "online_orders_organizationId_branchId_placedAt_idx" ON "online_orders"("organizationId", "branchId", "placedAt" DESC);

-- CreateIndex
CREATE INDEX "online_orders_organizationId_placedAt_idx" ON "online_orders"("organizationId", "placedAt" DESC);

-- CreateIndex
CREATE INDEX "online_orders_organizationId_customerId_idx" ON "online_orders"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "online_orders_organizationId_couponId_customerPhone_idx" ON "online_orders"("organizationId", "couponId", "customerPhone");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_organizationId_id_key" ON "online_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_organizationId_number_key" ON "online_orders"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_organizationId_publicToken_key" ON "online_orders"("organizationId", "publicToken");

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_organizationId_checkoutKey_key" ON "online_orders"("organizationId", "checkoutKey");

-- CreateIndex
CREATE INDEX "online_order_lines_organizationId_productId_idx" ON "online_order_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "online_order_lines_organizationId_id_key" ON "online_order_lines"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "online_order_lines_organizationId_orderId_lineNo_key" ON "online_order_lines"("organizationId", "orderId", "lineNo");

-- CreateIndex
CREATE INDEX "online_order_credit_notes_organizationId_orderId_at_idx" ON "online_order_credit_notes"("organizationId", "orderId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "online_order_credit_notes_organizationId_id_key" ON "online_order_credit_notes"("organizationId", "id");

-- CreateIndex
CREATE INDEX "online_order_events_organizationId_orderId_at_idx" ON "online_order_events"("organizationId", "orderId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "online_order_events_organizationId_id_key" ON "online_order_events"("organizationId", "id");

-- CreateIndex
CREATE INDEX "edu_courses_organizationId_status_name_idx" ON "edu_courses"("organizationId", "status", "name");

-- CreateIndex
CREATE UNIQUE INDEX "edu_courses_organizationId_id_key" ON "edu_courses"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_courses_organizationId_code_key" ON "edu_courses"("organizationId", "code");

-- CreateIndex
CREATE INDEX "edu_course_plans_organizationId_courseId_idx" ON "edu_course_plans"("organizationId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "edu_course_plans_courseId_lineNo_key" ON "edu_course_plans"("courseId", "lineNo");

-- CreateIndex
CREATE INDEX "edu_batches_organizationId_branchId_status_idx" ON "edu_batches"("organizationId", "branchId", "status");

-- CreateIndex
CREATE INDEX "edu_batches_organizationId_courseId_idx" ON "edu_batches"("organizationId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "edu_batches_organizationId_id_key" ON "edu_batches"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_batches_organizationId_code_key" ON "edu_batches"("organizationId", "code");

-- CreateIndex
CREATE INDEX "edu_students_organizationId_branchId_status_idx" ON "edu_students"("organizationId", "branchId", "status");

-- CreateIndex
CREATE INDEX "edu_students_organizationId_customerId_idx" ON "edu_students"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "edu_students_organizationId_name_idx" ON "edu_students"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "edu_students_organizationId_id_key" ON "edu_students"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_students_organizationId_admissionNo_key" ON "edu_students"("organizationId", "admissionNo");

-- CreateIndex
CREATE INDEX "edu_enrolments_organizationId_studentId_idx" ON "edu_enrolments"("organizationId", "studentId");

-- CreateIndex
CREATE INDEX "edu_enrolments_organizationId_batchId_status_idx" ON "edu_enrolments"("organizationId", "batchId", "status");

-- CreateIndex
CREATE INDEX "edu_enrolments_organizationId_branchId_status_idx" ON "edu_enrolments"("organizationId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "edu_enrolments_organizationId_id_key" ON "edu_enrolments"("organizationId", "id");

-- CreateIndex
CREATE INDEX "edu_instalments_organizationId_enrolmentId_idx" ON "edu_instalments"("organizationId", "enrolmentId");

-- CreateIndex
CREATE INDEX "edu_instalments_organizationId_dueDate_idx" ON "edu_instalments"("organizationId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "edu_instalments_organizationId_id_key" ON "edu_instalments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_instalments_enrolmentId_lineNo_key" ON "edu_instalments"("enrolmentId", "lineNo");

-- CreateIndex
CREATE INDEX "edu_concessions_organizationId_enrolmentId_idx" ON "edu_concessions"("organizationId", "enrolmentId");

-- CreateIndex
CREATE INDEX "edu_fee_receipts_organizationId_enrolmentId_idx" ON "edu_fee_receipts"("organizationId", "enrolmentId");

-- CreateIndex
CREATE UNIQUE INDEX "edu_fee_receipts_organizationId_id_key" ON "edu_fee_receipts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_fee_receipts_organizationId_invoiceId_key" ON "edu_fee_receipts"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "edu_fee_receipt_allocations_organizationId_receiptId_idx" ON "edu_fee_receipt_allocations"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "edu_fee_receipt_allocations_organizationId_instalmentId_idx" ON "edu_fee_receipt_allocations"("organizationId", "instalmentId");

-- CreateIndex
CREATE INDEX "edu_refunds_organizationId_enrolmentId_idx" ON "edu_refunds"("organizationId", "enrolmentId");

-- CreateIndex
CREATE INDEX "edu_class_sessions_organizationId_branchId_date_idx" ON "edu_class_sessions"("organizationId", "branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "edu_class_sessions_organizationId_id_key" ON "edu_class_sessions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "edu_class_sessions_organizationId_batchId_date_key" ON "edu_class_sessions"("organizationId", "batchId", "date");

-- CreateIndex
CREATE INDEX "edu_attendance_marks_organizationId_sessionId_idx" ON "edu_attendance_marks"("organizationId", "sessionId");

-- CreateIndex
CREATE INDEX "edu_attendance_marks_organizationId_studentId_idx" ON "edu_attendance_marks"("organizationId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "edu_attendance_marks_sessionId_studentId_key" ON "edu_attendance_marks"("sessionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_settings_organizationId_id_key" ON "clinic_settings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_settings_organizationId_key" ON "clinic_settings"("organizationId");

-- CreateIndex
CREATE INDEX "doctors_organizationId_branchId_active_idx" ON "doctors"("organizationId", "branchId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "doctors_organizationId_id_key" ON "doctors"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "doctors_organizationId_employeeId_key" ON "doctors"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "doctor_sessions_organizationId_doctorId_idx" ON "doctor_sessions"("organizationId", "doctorId");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_sessions_doctorId_lineNo_key" ON "doctor_sessions"("doctorId", "lineNo");

-- CreateIndex
CREATE INDEX "patients_organizationId_phone_idx" ON "patients"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "patients_organizationId_customerId_idx" ON "patients"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "patients_organizationId_name_idx" ON "patients"("organizationId", "name");

-- CreateIndex
CREATE INDEX "patients_organizationId_lastVisitAt_idx" ON "patients"("organizationId", "lastVisitAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "patients_organizationId_id_key" ON "patients"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "patients_organizationId_mrn_key" ON "patients"("organizationId", "mrn");

-- CreateIndex
CREATE INDEX "clinic_visits_organizationId_branchId_day_doctorId_idx" ON "clinic_visits"("organizationId", "branchId", "day", "doctorId");

-- CreateIndex
CREATE INDEX "clinic_visits_organizationId_patientId_day_idx" ON "clinic_visits"("organizationId", "patientId", "day" DESC);

-- CreateIndex
CREATE INDEX "clinic_visits_organizationId_doctorId_day_idx" ON "clinic_visits"("organizationId", "doctorId", "day");

-- CreateIndex
CREATE INDEX "clinic_visits_organizationId_invoiceId_idx" ON "clinic_visits"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visits_organizationId_id_key" ON "clinic_visits"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visits_organizationId_number_key" ON "clinic_visits"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visits_organizationId_slotKey_key" ON "clinic_visits"("organizationId", "slotKey");

-- CreateIndex
CREATE INDEX "clinic_visit_orders_organizationId_visitId_idx" ON "clinic_visit_orders"("organizationId", "visitId");

-- CreateIndex
CREATE INDEX "clinic_visit_orders_organizationId_productId_idx" ON "clinic_visit_orders"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "clinic_visit_orders_visitId_lineNo_key" ON "clinic_visit_orders"("visitId", "lineNo");

-- CreateIndex
CREATE INDEX "clinic_visit_events_organizationId_visitId_at_idx" ON "clinic_visit_events"("organizationId", "visitId", "at");

-- CreateIndex
CREATE INDEX "consultation_records_organizationId_patientId_createdAt_idx" ON "consultation_records"("organizationId", "patientId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "consultation_records_organizationId_id_key" ON "consultation_records"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "consultation_records_organizationId_visitId_key" ON "consultation_records"("organizationId", "visitId");

-- CreateIndex
CREATE INDEX "consultation_prescriptions_organizationId_recordId_idx" ON "consultation_prescriptions"("organizationId", "recordId");

-- CreateIndex
CREATE UNIQUE INDEX "consultation_prescriptions_recordId_lineNo_key" ON "consultation_prescriptions"("recordId", "lineNo");

-- CreateIndex
CREATE INDEX "consultation_addenda_organizationId_recordId_at_idx" ON "consultation_addenda"("organizationId", "recordId", "at");

-- CreateIndex
CREATE INDEX "hotel_room_types_organizationId_branchId_rateMinor_idx" ON "hotel_room_types"("organizationId", "branchId", "rateMinor");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_types_organizationId_id_key" ON "hotel_room_types"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_types_organizationId_branchId_code_key" ON "hotel_room_types"("organizationId", "branchId", "code");

-- CreateIndex
CREATE INDEX "hotel_rooms_organizationId_branchId_status_idx" ON "hotel_rooms"("organizationId", "branchId", "status");

-- CreateIndex
CREATE INDEX "hotel_rooms_organizationId_roomTypeId_idx" ON "hotel_rooms"("organizationId", "roomTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_rooms_organizationId_id_key" ON "hotel_rooms"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_rooms_organizationId_branchId_number_key" ON "hotel_rooms"("organizationId", "branchId", "number");

-- CreateIndex
CREATE INDEX "hotel_room_nights_organizationId_reservationId_idx" ON "hotel_room_nights"("organizationId", "reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_nights_organizationId_id_key" ON "hotel_room_nights"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_nights_organizationId_roomId_night_key" ON "hotel_room_nights"("organizationId", "roomId", "night");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_type_nights_organizationId_id_key" ON "hotel_room_type_nights"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_type_nights_organizationId_roomTypeId_night_key" ON "hotel_room_type_nights"("organizationId", "roomTypeId", "night");

-- CreateIndex
CREATE INDEX "hotel_reservations_organizationId_branchId_status_checkIn_idx" ON "hotel_reservations"("organizationId", "branchId", "status", "checkIn");

-- CreateIndex
CREATE INDEX "hotel_reservations_organizationId_branchId_status_checkOut_idx" ON "hotel_reservations"("organizationId", "branchId", "status", "checkOut");

-- CreateIndex
CREATE INDEX "hotel_reservations_organizationId_customerId_idx" ON "hotel_reservations"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "hotel_reservations_organizationId_roomId_status_idx" ON "hotel_reservations"("organizationId", "roomId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_reservations_organizationId_id_key" ON "hotel_reservations"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_reservations_organizationId_number_key" ON "hotel_reservations"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_reservations_organizationId_idempotencyKey_key" ON "hotel_reservations"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "hotel_charges_organizationId_reservationId_idx" ON "hotel_charges"("organizationId", "reservationId");

-- CreateIndex
CREATE INDEX "hotel_charges_organizationId_productId_idx" ON "hotel_charges"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "hotel_charges_organizationId_refId_idx" ON "hotel_charges"("organizationId", "refId");

-- CreateIndex
CREATE INDEX "hotel_charges_organizationId_kind_night_idx" ON "hotel_charges"("organizationId", "kind", "night");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_charges_organizationId_id_key" ON "hotel_charges"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_deposits_organizationId_id_key" ON "hotel_deposits"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_deposits_organizationId_reservationId_key_key" ON "hotel_deposits"("organizationId", "reservationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_refunds_organizationId_id_key" ON "hotel_refunds"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_refunds_organizationId_reservationId_key_key" ON "hotel_refunds"("organizationId", "reservationId", "key");

-- CreateIndex
CREATE INDEX "hotel_reservation_events_organizationId_reservationId_at_idx" ON "hotel_reservation_events"("organizationId", "reservationId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_reservation_events_organizationId_id_key" ON "hotel_reservation_events"("organizationId", "id");

-- CreateIndex
CREATE INDEX "hotel_housekeeping_logs_organizationId_branchId_at_idx" ON "hotel_housekeeping_logs"("organizationId", "branchId", "at" DESC);

-- CreateIndex
CREATE INDEX "hotel_housekeeping_logs_organizationId_roomId_at_idx" ON "hotel_housekeeping_logs"("organizationId", "roomId", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "hotel_housekeeping_logs_organizationId_id_key" ON "hotel_housekeeping_logs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_settings_organizationId_key" ON "hotel_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_settings_organizationId_id_key" ON "hotel_settings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_gst_slabs_organizationId_id_key" ON "hotel_gst_slabs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_gst_slabs_organizationId_settingsId_lineNo_key" ON "hotel_gst_slabs"("organizationId", "settingsId", "lineNo");

-- CreateIndex
CREATE INDEX "hotel_room_inventory_nights_organizationId_night_idx" ON "hotel_room_inventory_nights"("organizationId", "night");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_inventory_nights_organizationId_id_key" ON "hotel_room_inventory_nights"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_inventory_nights_organizationId_branchId_night_key" ON "hotel_room_inventory_nights"("organizationId", "branchId", "night");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_inventory_types_organizationId_id_key" ON "hotel_room_inventory_types"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_room_inventory_types_organizationId_inventoryId_roomT_key" ON "hotel_room_inventory_types"("organizationId", "inventoryId", "roomTypeId");

-- CreateIndex
CREATE INDEX "employees_organizationId_status_name_idx" ON "employees"("organizationId", "status", "name");

-- CreateIndex
CREATE INDEX "employees_organizationId_userId_idx" ON "employees"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "employees_organizationId_branchId_idx" ON "employees"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organizationId_id_key" ON "employees"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organizationId_code_key" ON "employees"("organizationId", "code");

-- CreateIndex
CREATE INDEX "employee_leave_balances_organizationId_employeeId_idx" ON "employee_leave_balances"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "employee_documents_organizationId_employeeId_addedAt_idx" ON "employee_documents"("organizationId", "employeeId", "addedAt");

-- CreateIndex
CREATE UNIQUE INDEX "employee_documents_organizationId_id_key" ON "employee_documents"("organizationId", "id");

-- CreateIndex
CREATE INDEX "attendance_organizationId_date_idx" ON "attendance"("organizationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_organizationId_id_key" ON "attendance"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_organizationId_employeeId_date_key" ON "attendance"("organizationId", "employeeId", "date");

-- CreateIndex
CREATE INDEX "leave_requests_organizationId_employeeId_from_idx" ON "leave_requests"("organizationId", "employeeId", "from");

-- CreateIndex
CREATE INDEX "leave_requests_organizationId_status_from_to_idx" ON "leave_requests"("organizationId", "status", "from", "to");

-- CreateIndex
CREATE INDEX "leave_requests_organizationId_createdAt_idx" ON "leave_requests"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "leave_requests_organizationId_id_key" ON "leave_requests"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_organizationId_id_key" ON "holidays"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_organizationId_date_key" ON "holidays"("organizationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_settings_organizationId_key" ON "payroll_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_settings_organizationId_id_key" ON "payroll_settings"("organizationId", "id");

-- CreateIndex
CREATE INDEX "payroll_runs_organizationId_period_idx" ON "payroll_runs"("organizationId", "period" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_runs_organizationId_id_key" ON "payroll_runs"("organizationId", "id");

-- CreateIndex
CREATE INDEX "payslips_organizationId_employeeId_period_idx" ON "payslips"("organizationId", "employeeId", "period" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "payslips_organizationId_id_key" ON "payslips"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_organizationId_runId_employeeId_key" ON "payslips"("organizationId", "runId", "employeeId");

-- CreateIndex
CREATE INDEX "payslip_lines_organizationId_payslipId_idx" ON "payslip_lines"("organizationId", "payslipId");

-- CreateIndex
CREATE INDEX "salary_advances_organizationId_employeeId_status_idx" ON "salary_advances"("organizationId", "employeeId", "status");

-- CreateIndex
CREATE INDEX "salary_advances_organizationId_date_idx" ON "salary_advances"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "salary_advances_organizationId_id_key" ON "salary_advances"("organizationId", "id");

-- CreateIndex
CREATE INDEX "reimbursements_organizationId_employeeId_createdAt_idx" ON "reimbursements"("organizationId", "employeeId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "reimbursements_organizationId_status_payout_idx" ON "reimbursements"("organizationId", "status", "payout");

-- CreateIndex
CREATE INDEX "reimbursements_organizationId_employeeUserId_createdAt_idx" ON "reimbursements"("organizationId", "employeeUserId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "reimbursements_organizationId_payrollRunId_idx" ON "reimbursements"("organizationId", "payrollRunId");

-- CreateIndex
CREATE INDEX "reimbursements_organizationId_exitId_idx" ON "reimbursements"("organizationId", "exitId");

-- CreateIndex
CREATE UNIQUE INDEX "reimbursements_organizationId_id_key" ON "reimbursements"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "reimbursements_organizationId_number_key" ON "reimbursements"("organizationId", "number");

-- CreateIndex
CREATE INDEX "review_cycles_organizationId_status_idx" ON "review_cycles"("organizationId", "status");

-- CreateIndex
CREATE INDEX "review_cycles_organizationId_periodTo_idx" ON "review_cycles"("organizationId", "periodTo" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "review_cycles_organizationId_id_key" ON "review_cycles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "review_cycles_organizationId_name_key" ON "review_cycles"("organizationId", "name");

-- CreateIndex
CREATE INDEX "review_cycle_items_organizationId_cycleId_idx" ON "review_cycle_items"("organizationId", "cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "review_cycle_items_cycleId_key_key" ON "review_cycle_items"("cycleId", "key");

-- CreateIndex
CREATE INDEX "performance_reviews_organizationId_employeeUserId_idx" ON "performance_reviews"("organizationId", "employeeUserId");

-- CreateIndex
CREATE INDEX "performance_reviews_organizationId_reviewerUserId_status_idx" ON "performance_reviews"("organizationId", "reviewerUserId", "status");

-- CreateIndex
CREATE INDEX "performance_reviews_organizationId_updatedAt_idx" ON "performance_reviews"("organizationId", "updatedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "performance_reviews_organizationId_id_key" ON "performance_reviews"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "performance_reviews_organizationId_cycleId_employeeId_key" ON "performance_reviews"("organizationId", "cycleId", "employeeId");

-- CreateIndex
CREATE INDEX "performance_ratings_organizationId_reviewId_idx" ON "performance_ratings"("organizationId", "reviewId");

-- CreateIndex
CREATE INDEX "exit_settlements_organizationId_employeeId_idx" ON "exit_settlements"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "exit_settlements_organizationId_status_lastWorkingDay_idx" ON "exit_settlements"("organizationId", "status", "lastWorkingDay");

-- CreateIndex
CREATE INDEX "exit_settlements_organizationId_lastWorkingDay_idx" ON "exit_settlements"("organizationId", "lastWorkingDay" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "exit_settlements_organizationId_id_key" ON "exit_settlements"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "exit_settlements_organizationId_number_key" ON "exit_settlements"("organizationId", "number");

-- CreateIndex
CREATE INDEX "exit_settlement_lines_organizationId_exitId_idx" ON "exit_settlement_lines"("organizationId", "exitId");

-- CreateIndex
CREATE INDEX "exit_salary_periods_organizationId_exitId_idx" ON "exit_salary_periods"("organizationId", "exitId");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_policies_organizationId_key" ON "settlement_policies"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_policies_organizationId_id_key" ON "settlement_policies"("organizationId", "id");

-- CreateIndex
CREATE INDEX "batches_organizationId_expiryDate_idx" ON "batches"("organizationId", "expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "batches_organizationId_id_key" ON "batches"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "batches_organizationId_productId_batchNo_key" ON "batches"("organizationId", "productId", "batchNo");

-- CreateIndex
CREATE INDEX "serials_organizationId_serialNo_idx" ON "serials"("organizationId", "serialNo");

-- CreateIndex
CREATE INDEX "serials_organizationId_productId_status_warehouseId_idx" ON "serials"("organizationId", "productId", "status", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "serials_organizationId_id_key" ON "serials"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "serials_organizationId_productId_serialNo_key" ON "serials"("organizationId", "productId", "serialNo");

-- CreateIndex
CREATE INDEX "stock_balances_organizationId_productId_warehouseId_idx" ON "stock_balances"("organizationId", "productId", "warehouseId");

-- CreateIndex
CREATE INDEX "stock_balances_organizationId_warehouseId_idx" ON "stock_balances"("organizationId", "warehouseId");

-- CreateIndex
CREATE INDEX "stock_balances_organizationId_branchId_idx" ON "stock_balances"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_balances_organizationId_id_key" ON "stock_balances"("organizationId", "id");

-- CreateIndex
CREATE INDEX "stock_movements_organizationId_productId_date_idx" ON "stock_movements"("organizationId", "productId", "date" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_organizationId_warehouseId_date_idx" ON "stock_movements"("organizationId", "warehouseId", "date" DESC);

-- CreateIndex
CREATE INDEX "stock_movements_organizationId_refId_idx" ON "stock_movements"("organizationId", "refId");

-- CreateIndex
CREATE INDEX "stock_movements_organizationId_date_idx" ON "stock_movements"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_organizationId_id_key" ON "stock_movements"("organizationId", "id");

-- CreateIndex
CREATE INDEX "stock_adjustments_organizationId_date_idx" ON "stock_adjustments"("organizationId", "date" DESC);

-- CreateIndex
CREATE INDEX "stock_adjustments_organizationId_branchId_date_idx" ON "stock_adjustments"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_organizationId_id_key" ON "stock_adjustments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustments_organizationId_number_key" ON "stock_adjustments"("organizationId", "number");

-- CreateIndex
CREATE INDEX "stock_adjustment_lines_organizationId_adjustmentId_idx" ON "stock_adjustment_lines"("organizationId", "adjustmentId");

-- CreateIndex
CREATE INDEX "stock_adjustment_lines_organizationId_productId_idx" ON "stock_adjustment_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_adjustment_lines_adjustmentId_lineNo_key" ON "stock_adjustment_lines"("adjustmentId", "lineNo");

-- CreateIndex
CREATE INDEX "stock_transfers_organizationId_status_date_idx" ON "stock_transfers"("organizationId", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "stock_transfers_organizationId_date_idx" ON "stock_transfers"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_organizationId_id_key" ON "stock_transfers"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_organizationId_number_key" ON "stock_transfers"("organizationId", "number");

-- CreateIndex
CREATE INDEX "stock_transfer_lines_organizationId_transferId_idx" ON "stock_transfer_lines"("organizationId", "transferId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfer_lines_transferId_lineNo_key" ON "stock_transfer_lines"("transferId", "lineNo");

-- CreateIndex
CREATE INDEX "stock_counts_organizationId_branchId_date_idx" ON "stock_counts"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "stock_counts_organizationId_id_key" ON "stock_counts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_counts_organizationId_number_key" ON "stock_counts"("organizationId", "number");

-- CreateIndex
CREATE INDEX "stock_count_lines_organizationId_countId_idx" ON "stock_count_lines"("organizationId", "countId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_count_lines_countId_lineNo_key" ON "stock_count_lines"("countId", "lineNo");

-- CreateIndex
CREATE INDEX "stock_reservations_organizationId_orderId_idx" ON "stock_reservations"("organizationId", "orderId");

-- CreateIndex
CREATE INDEX "stock_reservations_organizationId_productId_warehouseId_sta_idx" ON "stock_reservations"("organizationId", "productId", "warehouseId", "status");

-- CreateIndex
CREATE INDEX "stock_reservations_organizationId_status_expiresAt_idx" ON "stock_reservations"("organizationId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "stock_reservations_organizationId_id_key" ON "stock_reservations"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "reserved_stock_organizationId_id_key" ON "reserved_stock"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "reserved_stock_organizationId_productId_warehouseId_key" ON "reserved_stock"("organizationId", "productId", "warehouseId");

-- CreateIndex
CREATE INDEX "job_runs_organizationId_startedBy_createdAt_idx" ON "job_runs"("organizationId", "startedBy", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "job_runs_organizationId_status_createdAt_idx" ON "job_runs"("organizationId", "status", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "job_runs_organizationId_id_key" ON "job_runs"("organizationId", "id");

-- CreateIndex
CREATE INDEX "hotel_night_audit_schedules_enabled_idx" ON "hotel_night_audit_schedules"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_night_audit_schedules_organizationId_id_key" ON "hotel_night_audit_schedules"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_night_audit_schedules_organizationId_branchId_key" ON "hotel_night_audit_schedules"("organizationId", "branchId");

-- CreateIndex
CREATE INDEX "hotel_night_audit_runs_organizationId_night_idx" ON "hotel_night_audit_runs"("organizationId", "night" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "hotel_night_audit_runs_organizationId_id_key" ON "hotel_night_audit_runs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "hotel_night_audit_runs_organizationId_branchId_night_key" ON "hotel_night_audit_runs"("organizationId", "branchId", "night");

-- CreateIndex
CREATE INDEX "fleet_vehicles_organizationId_status_idx" ON "fleet_vehicles"("organizationId", "status");

-- CreateIndex
CREATE INDEX "fleet_vehicles_organizationId_branchId_idx" ON "fleet_vehicles"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "fleet_vehicles_organizationId_id_key" ON "fleet_vehicles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fleet_vehicles_organizationId_registrationNo_key" ON "fleet_vehicles"("organizationId", "registrationNo");

-- CreateIndex
CREATE INDEX "drivers_organizationId_name_idx" ON "drivers"("organizationId", "name");

-- CreateIndex
CREATE INDEX "drivers_organizationId_branchId_idx" ON "drivers"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "drivers_organizationId_id_key" ON "drivers"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "drivers_organizationId_employeeId_key" ON "drivers"("organizationId", "employeeId");

-- CreateIndex
CREATE INDEX "shipments_organizationId_status_date_idx" ON "shipments"("organizationId", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "shipments_organizationId_branchId_date_idx" ON "shipments"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE INDEX "shipments_organizationId_tripId_idx" ON "shipments"("organizationId", "tripId");

-- CreateIndex
CREATE INDEX "shipments_organizationId_billToCustomerId_invoiceId_idx" ON "shipments"("organizationId", "billToCustomerId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_organizationId_id_key" ON "shipments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_organizationId_number_key" ON "shipments"("organizationId", "number");

-- CreateIndex
CREATE INDEX "shipment_events_organizationId_shipmentId_at_idx" ON "shipment_events"("organizationId", "shipmentId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_events_organizationId_id_key" ON "shipment_events"("organizationId", "id");

-- CreateIndex
CREATE INDEX "trips_organizationId_status_plannedStart_idx" ON "trips"("organizationId", "status", "plannedStart" DESC);

-- CreateIndex
CREATE INDEX "trips_organizationId_branchId_plannedStart_idx" ON "trips"("organizationId", "branchId", "plannedStart" DESC);

-- CreateIndex
CREATE INDEX "trips_organizationId_vehicleId_startedAt_idx" ON "trips"("organizationId", "vehicleId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "trips_organizationId_driverId_status_idx" ON "trips"("organizationId", "driverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "trips_organizationId_id_key" ON "trips"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "trips_organizationId_number_key" ON "trips"("organizationId", "number");

-- CreateIndex
CREATE INDEX "trip_events_organizationId_tripId_at_idx" ON "trip_events"("organizationId", "tripId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "trip_events_organizationId_id_key" ON "trip_events"("organizationId", "id");

-- CreateIndex
CREATE INDEX "trip_expenses_organizationId_tripId_idx" ON "trip_expenses"("organizationId", "tripId");

-- CreateIndex
CREATE UNIQUE INDEX "trip_expenses_organizationId_id_key" ON "trip_expenses"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "trip_expenses_tripId_key_key" ON "trip_expenses"("tripId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "trip_expenses_organizationId_expenseId_key" ON "trip_expenses"("organizationId", "expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_settings_organizationId_id_key" ON "logistics_settings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "logistics_settings_organizationId_key" ON "logistics_settings"("organizationId");

-- CreateIndex
CREATE INDEX "boms_organizationId_productId_status_idx" ON "boms"("organizationId", "productId", "status");

-- CreateIndex
CREATE INDEX "boms_organizationId_status_createdAt_idx" ON "boms"("organizationId", "status", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "boms_organizationId_id_key" ON "boms"("organizationId", "id");

-- CreateIndex
CREATE INDEX "bom_components_organizationId_bomId_idx" ON "bom_components"("organizationId", "bomId");

-- CreateIndex
CREATE INDEX "bom_components_organizationId_productId_idx" ON "bom_components"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "bom_components_bomId_lineNo_key" ON "bom_components"("bomId", "lineNo");

-- CreateIndex
CREATE INDEX "bom_operations_organizationId_bomId_idx" ON "bom_operations"("organizationId", "bomId");

-- CreateIndex
CREATE UNIQUE INDEX "bom_operations_bomId_lineNo_key" ON "bom_operations"("bomId", "lineNo");

-- CreateIndex
CREATE INDEX "work_orders_organizationId_status_idx" ON "work_orders"("organizationId", "status");

-- CreateIndex
CREATE INDEX "work_orders_organizationId_branchId_createdAt_idx" ON "work_orders"("organizationId", "branchId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_organizationId_id_key" ON "work_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_organizationId_number_key" ON "work_orders"("organizationId", "number");

-- CreateIndex
CREATE INDEX "work_order_materials_organizationId_workOrderId_idx" ON "work_order_materials"("organizationId", "workOrderId");

-- CreateIndex
CREATE INDEX "work_order_materials_organizationId_productId_idx" ON "work_order_materials"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "work_order_materials_workOrderId_lineNo_key" ON "work_order_materials"("workOrderId", "lineNo");

-- CreateIndex
CREATE INDEX "work_order_operations_organizationId_workOrderId_idx" ON "work_order_operations"("organizationId", "workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "work_order_operations_workOrderId_lineNo_key" ON "work_order_operations"("workOrderId", "lineNo");

-- CreateIndex
CREATE INDEX "work_order_qc_organizationId_workOrderId_at_idx" ON "work_order_qc"("organizationId", "workOrderId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "work_order_qc_organizationId_id_key" ON "work_order_qc"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_billing_settings_key_key" ON "platform_billing_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "saas_billing_accounts_organizationId_key" ON "saas_billing_accounts"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "saas_billing_accounts_organizationId_id_key" ON "saas_billing_accounts"("organizationId", "id");

-- CreateIndex
CREATE INDEX "saas_billing_addons_organizationId_accountId_idx" ON "saas_billing_addons"("organizationId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "saas_invoices_number_key" ON "saas_invoices"("number");

-- CreateIndex
CREATE UNIQUE INDEX "saas_invoices_dedupeKey_key" ON "saas_invoices"("dedupeKey");

-- CreateIndex
CREATE INDEX "saas_invoices_organizationId_issueDate_idx" ON "saas_invoices"("organizationId", "issueDate" DESC);

-- CreateIndex
CREATE INDEX "saas_invoices_status_dueDate_idx" ON "saas_invoices"("status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "saas_invoices_organizationId_id_key" ON "saas_invoices"("organizationId", "id");

-- CreateIndex
CREATE INDEX "saas_invoice_lines_organizationId_invoiceId_idx" ON "saas_invoice_lines"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "saas_invoice_lines_organizationId_kind_idx" ON "saas_invoice_lines"("organizationId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "saas_invoice_lines_invoiceId_lineNo_key" ON "saas_invoice_lines"("invoiceId", "lineNo");

-- CreateIndex
CREATE INDEX "saas_payments_organizationId_invoiceId_idx" ON "saas_payments"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "saas_payments_status_idx" ON "saas_payments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "saas_payments_organizationId_id_key" ON "saas_payments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_orders_number_key" ON "marketplace_orders"("number");

-- CreateIndex
CREATE INDEX "marketplace_orders_organizationId_status_idx" ON "marketplace_orders"("organizationId", "status");

-- CreateIndex
CREATE INDEX "marketplace_orders_status_idx" ON "marketplace_orders"("status");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_orders_organizationId_id_key" ON "marketplace_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_orders_organizationId_idempotencyKey_key" ON "marketplace_orders"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "support_grants_organizationId_expiresAt_idx" ON "support_grants"("organizationId", "expiresAt" DESC);

-- CreateIndex
CREATE INDEX "support_grants_expiresAt_idx" ON "support_grants"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "support_grants_organizationId_id_key" ON "support_grants"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "platform_releases_version_key" ON "platform_releases"("version");

-- CreateIndex
CREATE INDEX "dedicated_deployments_customerName_idx" ON "dedicated_deployments"("customerName");

-- CreateIndex
CREATE INDEX "deployment_versions_deploymentId_at_idx" ON "deployment_versions"("deploymentId", "at");

-- CreateIndex
CREATE INDEX "document_templates_organizationId_docType_status_idx" ON "document_templates"("organizationId", "docType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "document_templates_organizationId_id_key" ON "document_templates"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_templates_organizationId_docType_name_key" ON "document_templates"("organizationId", "docType", "name");

-- CreateIndex
CREATE UNIQUE INDEX "document_template_versions_organizationId_templateId_versio_key" ON "document_template_versions"("organizationId", "templateId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "printer_profiles_organizationId_id_key" ON "printer_profiles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "printer_profiles_organizationId_name_key" ON "printer_profiles"("organizationId", "name");

-- CreateIndex
CREATE INDEX "projects_organizationId_branchId_status_idx" ON "projects"("organizationId", "branchId", "status");

-- CreateIndex
CREATE INDEX "projects_organizationId_customerId_idx" ON "projects"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "projects_organizationId_status_createdAt_idx" ON "projects"("organizationId", "status", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "projects_organizationId_id_key" ON "projects"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_organizationId_code_key" ON "projects"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "projects_organizationId_siteWarehouseId_key" ON "projects"("organizationId", "siteWarehouseId");

-- CreateIndex
CREATE INDEX "milestones_organizationId_projectId_sort_idx" ON "milestones"("organizationId", "projectId", "sort");

-- CreateIndex
CREATE INDEX "milestones_organizationId_invoiceId_idx" ON "milestones"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "milestones_organizationId_id_key" ON "milestones"("organizationId", "id");

-- CreateIndex
CREATE INDEX "project_tasks_organizationId_projectId_status_rank_idx" ON "project_tasks"("organizationId", "projectId", "status", "rank");

-- CreateIndex
CREATE INDEX "project_tasks_organizationId_assigneeId_status_idx" ON "project_tasks"("organizationId", "assigneeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_organizationId_id_key" ON "project_tasks"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_organizationId_projectId_number_key" ON "project_tasks"("organizationId", "projectId", "number");

-- CreateIndex
CREATE INDEX "timesheets_organizationId_projectId_date_idx" ON "timesheets"("organizationId", "projectId", "date" DESC);

-- CreateIndex
CREATE INDEX "timesheets_organizationId_personId_date_idx" ON "timesheets"("organizationId", "personId", "date" DESC);

-- CreateIndex
CREATE INDEX "timesheets_organizationId_taskId_idx" ON "timesheets"("organizationId", "taskId");

-- CreateIndex
CREATE UNIQUE INDEX "timesheets_organizationId_id_key" ON "timesheets"("organizationId", "id");

-- CreateIndex
CREATE INDEX "project_costs_organizationId_projectId_date_idx" ON "project_costs"("organizationId", "projectId", "date" DESC);

-- CreateIndex
CREATE INDEX "project_costs_organizationId_cropCycleId_date_idx" ON "project_costs"("organizationId", "cropCycleId", "date" DESC);

-- CreateIndex
CREATE INDEX "project_costs_organizationId_sourceId_idx" ON "project_costs"("organizationId", "sourceId");

-- CreateIndex
CREATE INDEX "project_costs_organizationId_expenseId_idx" ON "project_costs"("organizationId", "expenseId");

-- CreateIndex
CREATE INDEX "project_costs_organizationId_equipmentId_idx" ON "project_costs"("organizationId", "equipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "project_costs_organizationId_id_key" ON "project_costs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_costs_organizationId_idempotencyKey_key" ON "project_costs"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "pack_settings_organizationId_key" ON "pack_settings"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "pack_settings_organizationId_id_key" ON "pack_settings"("organizationId", "id");

-- CreateIndex
CREATE INDEX "purchase_orders_organizationId_supplierId_date_idx" ON "purchase_orders"("organizationId", "supplierId", "date" DESC);

-- CreateIndex
CREATE INDEX "purchase_orders_organizationId_status_idx" ON "purchase_orders"("organizationId", "status");

-- CreateIndex
CREATE INDEX "purchase_orders_organizationId_date_idx" ON "purchase_orders"("organizationId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_organizationId_id_key" ON "purchase_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_organizationId_number_key" ON "purchase_orders"("organizationId", "number");

-- CreateIndex
CREATE INDEX "purchase_order_lines_organizationId_orderId_idx" ON "purchase_order_lines"("organizationId", "orderId");

-- CreateIndex
CREATE INDEX "purchase_order_lines_organizationId_productId_idx" ON "purchase_order_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_lines_orderId_lineNo_key" ON "purchase_order_lines"("orderId", "lineNo");

-- CreateIndex
CREATE INDEX "purchase_receipts_organizationId_supplierId_date_idx" ON "purchase_receipts"("organizationId", "supplierId", "date" DESC);

-- CreateIndex
CREATE INDEX "purchase_receipts_organizationId_date_idx" ON "purchase_receipts"("organizationId", "date" DESC);

-- CreateIndex
CREATE INDEX "purchase_receipts_organizationId_originalReceiptId_idx" ON "purchase_receipts"("organizationId", "originalReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_receipts_organizationId_id_key" ON "purchase_receipts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_receipts_organizationId_number_key" ON "purchase_receipts"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_receipts_organizationId_idempotencyKey_key" ON "purchase_receipts"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "purchase_receipt_lines_organizationId_receiptId_idx" ON "purchase_receipt_lines"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "purchase_receipt_lines_organizationId_productId_idx" ON "purchase_receipt_lines"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_receipt_lines_receiptId_lineNo_key" ON "purchase_receipt_lines"("receiptId", "lineNo");

-- CreateIndex
CREATE INDEX "purchase_receipt_taxes_organizationId_receiptId_idx" ON "purchase_receipt_taxes"("organizationId", "receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_receipt_taxes_receiptId_seq_key" ON "purchase_receipt_taxes"("receiptId", "seq");

-- CreateIndex
CREATE INDEX "supplier_payments_organizationId_supplierId_date_idx" ON "supplier_payments"("organizationId", "supplierId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_organizationId_id_key" ON "supplier_payments"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_payments_organizationId_number_key" ON "supplier_payments"("organizationId", "number");

-- CreateIndex
CREATE INDEX "supplier_payment_allocations_organizationId_paymentId_idx" ON "supplier_payment_allocations"("organizationId", "paymentId");

-- CreateIndex
CREATE INDEX "supplier_payment_allocations_organizationId_receiptId_idx" ON "supplier_payment_allocations"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "re_projects_organizationId_branchId_idx" ON "re_projects"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "re_projects_organizationId_id_key" ON "re_projects"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "re_projects_organizationId_code_key" ON "re_projects"("organizationId", "code");

-- CreateIndex
CREATE INDEX "re_project_milestones_organizationId_projectId_idx" ON "re_project_milestones"("organizationId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "re_project_milestones_projectId_lineNo_key" ON "re_project_milestones"("projectId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "re_project_milestones_projectId_key_key" ON "re_project_milestones"("projectId", "key");

-- CreateIndex
CREATE INDEX "re_units_organizationId_projectId_status_idx" ON "re_units"("organizationId", "projectId", "status");

-- CreateIndex
CREATE INDEX "re_units_organizationId_branchId_idx" ON "re_units"("organizationId", "branchId");

-- CreateIndex
CREATE INDEX "re_units_organizationId_status_holdUntil_idx" ON "re_units"("organizationId", "status", "holdUntil");

-- CreateIndex
CREATE UNIQUE INDEX "re_units_organizationId_id_key" ON "re_units"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "re_units_organizationId_projectId_block_number_key" ON "re_units"("organizationId", "projectId", "block", "number");

-- CreateIndex
CREATE INDEX "re_channel_partners_organizationId_name_idx" ON "re_channel_partners"("organizationId", "name");

-- CreateIndex
CREATE INDEX "re_channel_partners_organizationId_branchId_idx" ON "re_channel_partners"("organizationId", "branchId");

-- CreateIndex
CREATE UNIQUE INDEX "re_channel_partners_organizationId_id_key" ON "re_channel_partners"("organizationId", "id");

-- CreateIndex
CREATE INDEX "re_leads_organizationId_branchId_stage_idx" ON "re_leads"("organizationId", "branchId", "stage");

-- CreateIndex
CREATE INDEX "re_leads_organizationId_phone_idx" ON "re_leads"("organizationId", "phone");

-- CreateIndex
CREATE INDEX "re_leads_organizationId_assignedTo_idx" ON "re_leads"("organizationId", "assignedTo");

-- CreateIndex
CREATE UNIQUE INDEX "re_leads_organizationId_id_key" ON "re_leads"("organizationId", "id");

-- CreateIndex
CREATE INDEX "re_site_visits_organizationId_leadId_idx" ON "re_site_visits"("organizationId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "re_site_visits_organizationId_id_key" ON "re_site_visits"("organizationId", "id");

-- CreateIndex
CREATE INDEX "re_lead_history_organizationId_leadId_at_idx" ON "re_lead_history"("organizationId", "leadId", "at");

-- CreateIndex
CREATE INDEX "re_bookings_organizationId_unitId_idx" ON "re_bookings"("organizationId", "unitId");

-- CreateIndex
CREATE INDEX "re_bookings_organizationId_projectId_status_idx" ON "re_bookings"("organizationId", "projectId", "status");

-- CreateIndex
CREATE INDEX "re_bookings_organizationId_customerId_idx" ON "re_bookings"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "re_bookings_organizationId_branchId_bookedAt_idx" ON "re_bookings"("organizationId", "branchId", "bookedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "re_bookings_organizationId_id_key" ON "re_bookings"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "re_bookings_organizationId_number_key" ON "re_bookings"("organizationId", "number");

-- CreateIndex
CREATE INDEX "re_schedule_rows_organizationId_bookingId_idx" ON "re_schedule_rows"("organizationId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "re_schedule_rows_organizationId_id_key" ON "re_schedule_rows"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "re_schedule_rows_bookingId_lineNo_key" ON "re_schedule_rows"("bookingId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "re_schedule_rows_bookingId_key_key" ON "re_schedule_rows"("bookingId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "re_schedule_rows_organizationId_demandInvoiceId_key" ON "re_schedule_rows"("organizationId", "demandInvoiceId");

-- CreateIndex
CREATE INDEX "re_interest_details_organizationId_scheduleRowId_idx" ON "re_interest_details"("organizationId", "scheduleRowId");

-- CreateIndex
CREATE UNIQUE INDEX "re_interest_details_scheduleRowId_seq_key" ON "re_interest_details"("scheduleRowId", "seq");

-- CreateIndex
CREATE INDEX "re_booking_documents_organizationId_bookingId_idx" ON "re_booking_documents"("organizationId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "re_booking_documents_bookingId_key_key" ON "re_booking_documents"("bookingId", "key");

-- CreateIndex
CREATE INDEX "re_commissions_organizationId_partyId_idx" ON "re_commissions"("organizationId", "partyId");

-- CreateIndex
CREATE UNIQUE INDEX "re_commissions_organizationId_id_key" ON "re_commissions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "re_commissions_bookingId_lineNo_key" ON "re_commissions"("bookingId", "lineNo");

-- CreateIndex
CREATE INDEX "re_commission_payouts_organizationId_commissionId_idx" ON "re_commission_payouts"("organizationId", "commissionId");

-- CreateIndex
CREATE INDEX "re_commission_payouts_organizationId_at_idx" ON "re_commission_payouts"("organizationId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "re_commission_payouts_commissionId_idempotencyKey_key" ON "re_commission_payouts"("commissionId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "re_receipt_keys_organizationId_bookingId_idx" ON "re_receipt_keys"("organizationId", "bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "re_receipt_keys_bookingId_key_key" ON "re_receipt_keys"("bookingId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "floors_organizationId_id_key" ON "floors"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "floors_organizationId_branchId_name_key" ON "floors"("organizationId", "branchId", "name");

-- CreateIndex
CREATE INDEX "dining_tables_organizationId_floorId_idx" ON "dining_tables"("organizationId", "floorId");

-- CreateIndex
CREATE UNIQUE INDEX "dining_tables_organizationId_id_key" ON "dining_tables"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "dining_tables_organizationId_branchId_name_key" ON "dining_tables"("organizationId", "branchId", "name");

-- CreateIndex
CREATE INDEX "restaurant_orders_organizationId_branchId_status_idx" ON "restaurant_orders"("organizationId", "branchId", "status");

-- CreateIndex
CREATE INDEX "restaurant_orders_organizationId_branchId_closedAt_idx" ON "restaurant_orders"("organizationId", "branchId", "closedAt");

-- CreateIndex
CREATE INDEX "restaurant_orders_organizationId_tableId_idx" ON "restaurant_orders"("organizationId", "tableId");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_orders_organizationId_id_key" ON "restaurant_orders"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_orders_organizationId_number_key" ON "restaurant_orders"("organizationId", "number");

-- CreateIndex
CREATE INDEX "restaurant_order_items_organizationId_orderId_idx" ON "restaurant_order_items"("organizationId", "orderId");

-- CreateIndex
CREATE INDEX "restaurant_order_items_organizationId_status_idx" ON "restaurant_order_items"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_order_items_organizationId_id_key" ON "restaurant_order_items"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_order_items_orderId_lineNo_key" ON "restaurant_order_items"("orderId", "lineNo");

-- CreateIndex
CREATE INDEX "restaurant_kots_organizationId_orderId_idx" ON "restaurant_kots"("organizationId", "orderId");

-- CreateIndex
CREATE UNIQUE INDEX "restaurant_kots_organizationId_id_key" ON "restaurant_kots"("organizationId", "id");

-- CreateIndex
CREATE INDEX "table_reservations_organizationId_branchId_at_idx" ON "table_reservations"("organizationId", "branchId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "table_reservations_organizationId_id_key" ON "table_reservations"("organizationId", "id");

-- CreateIndex
CREATE INDEX "alterations_organizationId_status_dueDate_idx" ON "alterations"("organizationId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "alterations_organizationId_branchId_dueDate_idx" ON "alterations"("organizationId", "branchId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "alterations_organizationId_id_key" ON "alterations"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "alterations_organizationId_number_key" ON "alterations"("organizationId", "number");

-- CreateIndex
CREATE INDEX "alteration_items_organizationId_alterationId_idx" ON "alteration_items"("organizationId", "alterationId");

-- CreateIndex
CREATE UNIQUE INDEX "alteration_items_alterationId_lineNo_key" ON "alteration_items"("alterationId", "lineNo");

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_date_idx" ON "sales_invoices"("organizationId", "date" DESC);

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_branchId_date_idx" ON "sales_invoices"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_customerId_date_idx" ON "sales_invoices"("organizationId", "customerId", "date" DESC);

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_sourceId_idx" ON "sales_invoices"("organizationId", "sourceId");

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_shiftId_idx" ON "sales_invoices"("organizationId", "shiftId");

-- CreateIndex
CREATE INDEX "sales_invoices_organizationId_originalInvoiceId_idx" ON "sales_invoices"("organizationId", "originalInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_organizationId_id_key" ON "sales_invoices"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_organizationId_number_key" ON "sales_invoices"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_organizationId_idempotencyKey_key" ON "sales_invoices"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "sales_invoice_lines_organizationId_invoiceId_idx" ON "sales_invoice_lines"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "sales_invoice_lines_organizationId_productId_idx" ON "sales_invoice_lines"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "sales_invoice_lines_serialNos_idx" ON "sales_invoice_lines" USING GIN ("serialNos");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_lines_organizationId_id_key" ON "sales_invoice_lines"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_lines_invoiceId_lineNo_key" ON "sales_invoice_lines"("invoiceId", "lineNo");

-- CreateIndex
CREATE INDEX "sales_invoice_line_batches_organizationId_lineId_idx" ON "sales_invoice_line_batches"("organizationId", "lineId");

-- CreateIndex
CREATE INDEX "sales_invoice_line_batches_organizationId_batchId_idx" ON "sales_invoice_line_batches"("organizationId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_line_batches_lineId_seq_key" ON "sales_invoice_line_batches"("lineId", "seq");

-- CreateIndex
CREATE INDEX "sales_invoice_taxes_organizationId_invoiceId_idx" ON "sales_invoice_taxes"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_taxes_invoiceId_seq_key" ON "sales_invoice_taxes"("invoiceId", "seq");

-- CreateIndex
CREATE INDEX "sales_invoice_payments_organizationId_invoiceId_idx" ON "sales_invoice_payments"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "sales_invoice_payments_organizationId_method_idx" ON "sales_invoice_payments"("organizationId", "method");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoice_payments_invoiceId_lineNo_key" ON "sales_invoice_payments"("invoiceId", "lineNo");

-- CreateIndex
CREATE INDEX "customer_receipts_organizationId_customerId_date_idx" ON "customer_receipts"("organizationId", "customerId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "customer_receipts_organizationId_id_key" ON "customer_receipts"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_receipts_organizationId_number_key" ON "customer_receipts"("organizationId", "number");

-- CreateIndex
CREATE INDEX "customer_receipt_allocations_organizationId_receiptId_idx" ON "customer_receipt_allocations"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "customer_receipt_allocations_organizationId_invoiceId_idx" ON "customer_receipt_allocations"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "register_shifts_organizationId_branchId_register_status_idx" ON "register_shifts"("organizationId", "branchId", "register", "status");

-- CreateIndex
CREATE INDEX "register_shifts_organizationId_openedAt_idx" ON "register_shifts"("organizationId", "openedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "register_shifts_organizationId_id_key" ON "register_shifts"("organizationId", "id");

-- CreateIndex
CREATE INDEX "register_cash_movements_organizationId_shiftId_idx" ON "register_cash_movements"("organizationId", "shiftId");

-- CreateIndex
CREATE INDEX "quotations_organizationId_status_date_idx" ON "quotations"("organizationId", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "quotations_organizationId_customerId_date_idx" ON "quotations"("organizationId", "customerId", "date" DESC);

-- CreateIndex
CREATE INDEX "quotations_organizationId_branchId_date_idx" ON "quotations"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "quotations_organizationId_id_key" ON "quotations"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_organizationId_number_key" ON "quotations"("organizationId", "number");

-- CreateIndex
CREATE INDEX "quotation_lines_organizationId_quotationId_idx" ON "quotation_lines"("organizationId", "quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_lines_quotationId_lineNo_key" ON "quotation_lines"("quotationId", "lineNo");

-- CreateIndex
CREATE INDEX "quotation_taxes_organizationId_quotationId_idx" ON "quotation_taxes"("organizationId", "quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_taxes_quotationId_seq_key" ON "quotation_taxes"("quotationId", "seq");

-- CreateIndex
CREATE INDEX "delivery_challans_organizationId_invoiceId_idx" ON "delivery_challans"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "delivery_challans_organizationId_status_date_idx" ON "delivery_challans"("organizationId", "status", "date" DESC);

-- CreateIndex
CREATE INDEX "delivery_challans_organizationId_branchId_date_idx" ON "delivery_challans"("organizationId", "branchId", "date" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_challans_organizationId_id_key" ON "delivery_challans"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_challans_organizationId_number_key" ON "delivery_challans"("organizationId", "number");

-- CreateIndex
CREATE INDEX "delivery_challan_lines_organizationId_challanId_idx" ON "delivery_challan_lines"("organizationId", "challanId");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_challan_lines_challanId_lineIndex_key" ON "delivery_challan_lines"("challanId", "lineIndex");

-- CreateIndex
CREATE UNIQUE INDEX "salon_service_configs_organizationId_id_key" ON "salon_service_configs"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salon_service_configs_organizationId_productId_key" ON "salon_service_configs"("organizationId", "productId");

-- CreateIndex
CREATE INDEX "salon_package_plans_organizationId_name_idx" ON "salon_package_plans"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "salon_package_plans_organizationId_id_key" ON "salon_package_plans"("organizationId", "id");

-- CreateIndex
CREATE INDEX "salon_package_plan_items_organizationId_planId_idx" ON "salon_package_plan_items"("organizationId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "salon_package_plan_items_planId_lineNo_key" ON "salon_package_plan_items"("planId", "lineNo");

-- CreateIndex
CREATE INDEX "salon_packages_organizationId_customerId_status_idx" ON "salon_packages"("organizationId", "customerId", "status");

-- CreateIndex
CREATE INDEX "salon_packages_organizationId_branchId_soldAt_idx" ON "salon_packages"("organizationId", "branchId", "soldAt" DESC);

-- CreateIndex
CREATE INDEX "salon_packages_organizationId_invoiceId_idx" ON "salon_packages"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "salon_packages_organizationId_id_key" ON "salon_packages"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salon_packages_organizationId_number_key" ON "salon_packages"("organizationId", "number");

-- CreateIndex
CREATE INDEX "salon_package_items_organizationId_packageId_idx" ON "salon_package_items"("organizationId", "packageId");

-- CreateIndex
CREATE UNIQUE INDEX "salon_package_items_organizationId_id_key" ON "salon_package_items"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salon_package_items_packageId_lineNo_key" ON "salon_package_items"("packageId", "lineNo");

-- CreateIndex
CREATE INDEX "salon_package_redemptions_organizationId_packageId_at_idx" ON "salon_package_redemptions"("organizationId", "packageId", "at");

-- CreateIndex
CREATE INDEX "salon_package_redemptions_organizationId_invoiceId_idx" ON "salon_package_redemptions"("organizationId", "invoiceId");

-- CreateIndex
CREATE INDEX "salon_membership_plans_organizationId_name_idx" ON "salon_membership_plans"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "salon_membership_plans_organizationId_id_key" ON "salon_membership_plans"("organizationId", "id");

-- CreateIndex
CREATE INDEX "salon_memberships_organizationId_customerId_endsAt_idx" ON "salon_memberships"("organizationId", "customerId", "endsAt" DESC);

-- CreateIndex
CREATE INDEX "salon_memberships_organizationId_invoiceId_idx" ON "salon_memberships"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "salon_memberships_organizationId_id_key" ON "salon_memberships"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salon_memberships_organizationId_number_key" ON "salon_memberships"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "salon_client_profiles_organizationId_id_key" ON "salon_client_profiles"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "salon_client_profiles_organizationId_customerId_key" ON "salon_client_profiles"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "job_cards_organizationId_branchId_createdAt_idx" ON "job_cards"("organizationId", "branchId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "job_cards_organizationId_status_promisedAt_idx" ON "job_cards"("organizationId", "status", "promisedAt");

-- CreateIndex
CREATE INDEX "job_cards_organizationId_assetSerialNo_idx" ON "job_cards"("organizationId", "assetSerialNo");

-- CreateIndex
CREATE INDEX "job_cards_organizationId_assetRegistrationNo_idx" ON "job_cards"("organizationId", "assetRegistrationNo");

-- CreateIndex
CREATE INDEX "job_cards_organizationId_vehicleId_createdAt_idx" ON "job_cards"("organizationId", "vehicleId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "job_cards_organizationId_id_key" ON "job_cards"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "job_cards_organizationId_number_key" ON "job_cards"("organizationId", "number");

-- CreateIndex
CREATE INDEX "job_card_parts_organizationId_jobCardId_idx" ON "job_card_parts"("organizationId", "jobCardId");

-- CreateIndex
CREATE INDEX "job_card_parts_organizationId_productId_idx" ON "job_card_parts"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "job_card_parts_jobCardId_lineNo_key" ON "job_card_parts"("jobCardId", "lineNo");

-- CreateIndex
CREATE INDEX "job_card_labour_organizationId_jobCardId_idx" ON "job_card_labour"("organizationId", "jobCardId");

-- CreateIndex
CREATE UNIQUE INDEX "job_card_labour_jobCardId_lineNo_key" ON "job_card_labour"("jobCardId", "lineNo");

-- CreateIndex
CREATE INDEX "job_card_technicians_organizationId_employeeId_idx" ON "job_card_technicians"("organizationId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "job_card_technicians_jobCardId_lineNo_key" ON "job_card_technicians"("jobCardId", "lineNo");

-- CreateIndex
CREATE INDEX "job_card_estimate_log_organizationId_jobCardId_at_idx" ON "job_card_estimate_log"("organizationId", "jobCardId", "at");

-- CreateIndex
CREATE INDEX "job_status_events_organizationId_jobCardId_at_idx" ON "job_status_events"("organizationId", "jobCardId", "at");

-- CreateIndex
CREATE INDEX "job_status_events_organizationId_alterationId_at_idx" ON "job_status_events"("organizationId", "alterationId", "at");

-- CreateIndex
CREATE INDEX "job_advances_organizationId_jobCardId_idx" ON "job_advances"("organizationId", "jobCardId");

-- CreateIndex
CREATE INDEX "job_advances_organizationId_alterationId_idx" ON "job_advances"("organizationId", "alterationId");

-- CreateIndex
CREATE UNIQUE INDEX "job_advances_jobCardId_key_key" ON "job_advances"("jobCardId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "job_advances_alterationId_key_key" ON "job_advances"("alterationId", "key");

-- CreateIndex
CREATE INDEX "job_advance_refunds_organizationId_jobCardId_idx" ON "job_advance_refunds"("organizationId", "jobCardId");

-- CreateIndex
CREATE INDEX "job_advance_refunds_organizationId_alterationId_idx" ON "job_advance_refunds"("organizationId", "alterationId");

-- CreateIndex
CREATE UNIQUE INDEX "job_advance_refunds_jobCardId_key_key" ON "job_advance_refunds"("jobCardId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "job_advance_refunds_alterationId_key_key" ON "job_advance_refunds"("alterationId", "key");

-- CreateIndex
CREATE INDEX "appointments_organizationId_branchId_start_idx" ON "appointments"("organizationId", "branchId", "start");

-- CreateIndex
CREATE INDEX "appointments_organizationId_staffId_start_idx" ON "appointments"("organizationId", "staffId", "start");

-- CreateIndex
CREATE INDEX "appointments_organizationId_customerId_start_idx" ON "appointments"("organizationId", "customerId", "start" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "appointments_organizationId_id_key" ON "appointments"("organizationId", "id");

-- CreateIndex
CREATE INDEX "appointment_services_organizationId_appointmentId_idx" ON "appointment_services"("organizationId", "appointmentId");

-- CreateIndex
CREATE UNIQUE INDEX "appointment_services_appointmentId_lineNo_key" ON "appointment_services"("appointmentId", "lineNo");

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organizationId_reversalOf_fkey" FOREIGN KEY ("organizationId", "reversalOf") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organizationId_reversedBy_fkey" FOREIGN KEY ("organizationId", "reversedBy") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organizationId_entryId_fkey" FOREIGN KEY ("organizationId", "entryId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "accounts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "accounts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "accounts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_organizationId_journalId_fkey" FOREIGN KEY ("organizationId", "journalId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depreciation_lines" ADD CONSTRAINT "depreciation_lines_organizationId_runId_fkey" FOREIGN KEY ("organizationId", "runId") REFERENCES "depreciation_runs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "depreciation_lines" ADD CONSTRAINT "depreciation_lines_organizationId_assetId_fkey" FOREIGN KEY ("organizationId", "assetId") REFERENCES "fixed_assets"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plots" ADD CONSTRAINT "plots_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_organizationId_plotId_fkey" FOREIGN KEY ("organizationId", "plotId") REFERENCES "plots"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_organizationId_produceProductId_fkey" FOREIGN KEY ("organizationId", "produceProductId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_applications" ADD CONSTRAINT "input_applications_organizationId_cycleId_fkey" FOREIGN KEY ("organizationId", "cycleId") REFERENCES "crop_cycles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_applications" ADD CONSTRAINT "input_applications_organizationId_plotId_fkey" FOREIGN KEY ("organizationId", "plotId") REFERENCES "plots"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_applications" ADD CONSTRAINT "input_applications_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_applications" ADD CONSTRAINT "input_applications_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_application_lines" ADD CONSTRAINT "input_application_lines_organizationId_applicationId_fkey" FOREIGN KEY ("organizationId", "applicationId") REFERENCES "input_applications"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "input_application_lines" ADD CONSTRAINT "input_application_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_organizationId_cycleId_fkey" FOREIGN KEY ("organizationId", "cycleId") REFERENCES "crop_cycles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_organizationId_plotId_fkey" FOREIGN KEY ("organizationId", "plotId") REFERENCES "plots"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvests" ADD CONSTRAINT "harvests_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvest_lines" ADD CONSTRAINT "harvest_lines_organizationId_harvestId_fkey" FOREIGN KEY ("organizationId", "harvestId") REFERENCES "harvests"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "harvest_lines" ADD CONSTRAINT "harvest_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_sales" ADD CONSTRAINT "crop_sales_organizationId_cycleId_fkey" FOREIGN KEY ("organizationId", "cycleId") REFERENCES "crop_cycles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_sales" ADD CONSTRAINT "crop_sales_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_organizationId_lastJobId_fkey" FOREIGN KEY ("organizationId", "lastJobId") REFERENCES "job_cards"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_reminder_logs" ADD CONSTRAINT "service_reminder_logs_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "vehicles"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_organizationId_parentId_fkey" FOREIGN KEY ("organizationId", "parentId") REFERENCES "categories"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_organizationId_categoryId_fkey" FOREIGN KEY ("organizationId", "categoryId") REFERENCES "categories"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_organizationId_variantGroupId_fkey" FOREIGN KEY ("organizationId", "variantGroupId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_organizationId_recipeId_fkey" FOREIGN KEY ("organizationId", "recipeId") REFERENCES "recipes"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_requests" ADD CONSTRAINT "material_requests_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_organizationId_requestId_fkey" FOREIGN KEY ("organizationId", "requestId") REFERENCES "material_requests"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_lines" ADD CONSTRAINT "material_request_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_fulfilments" ADD CONSTRAINT "material_request_fulfilments_organizationId_requestId_fkey" FOREIGN KEY ("organizationId", "requestId") REFERENCES "material_requests"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_fulfilments" ADD CONSTRAINT "material_request_fulfilments_organizationId_purchaseOrderI_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_fulfilments" ADD CONSTRAINT "material_request_fulfilments_organizationId_transferId_fkey" FOREIGN KEY ("organizationId", "transferId") REFERENCES "stock_transfers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_fulfilment_lines" ADD CONSTRAINT "material_request_fulfilment_lines_organizationId_fulfilmen_fkey" FOREIGN KEY ("organizationId", "fulfilmentId") REFERENCES "material_request_fulfilments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_request_fulfilment_lines" ADD CONSTRAINT "material_request_fulfilment_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_issues" ADD CONSTRAINT "site_issues_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_issues" ADD CONSTRAINT "site_issues_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_issues" ADD CONSTRAINT "site_issues_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_issue_lines" ADD CONSTRAINT "site_issue_lines_organizationId_issueId_fkey" FOREIGN KEY ("organizationId", "issueId") REFERENCES "site_issues"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_issue_lines" ADD CONSTRAINT "site_issue_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_revisions" ADD CONSTRAINT "contract_revisions_organizationId_contractId_fkey" FOREIGN KEY ("organizationId", "contractId") REFERENCES "contracts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_payments" ADD CONSTRAINT "contract_payments_organizationId_contractId_fkey" FOREIGN KEY ("organizationId", "contractId") REFERENCES "contracts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_payments" ADD CONSTRAINT "contract_payments_organizationId_paymentId_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "supplier_payments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ra_bills" ADD CONSTRAINT "ra_bills_organizationId_contractId_fkey" FOREIGN KEY ("organizationId", "contractId") REFERENCES "contracts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ra_bills" ADD CONSTRAINT "ra_bills_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ra_bills" ADD CONSTRAINT "ra_bills_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ra_bills" ADD CONSTRAINT "ra_bills_organizationId_tdsCoveredById_fkey" FOREIGN KEY ("organizationId", "tdsCoveredById") REFERENCES "ra_bills"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_sheets" ADD CONSTRAINT "labour_sheets_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_sheets" ADD CONSTRAINT "labour_sheets_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_sheets" ADD CONSTRAINT "labour_sheets_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_sheet_lines" ADD CONSTRAINT "labour_sheet_lines_organizationId_sheetId_fkey" FOREIGN KEY ("organizationId", "sheetId") REFERENCES "labour_sheets"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_progress" ADD CONSTRAINT "daily_progress_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_progress_activities" ADD CONSTRAINT "daily_progress_activities_organizationId_reportId_fkey" FOREIGN KEY ("organizationId", "reportId") REFERENCES "daily_progress"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_organizationId_roleId_fkey" FOREIGN KEY ("organizationId", "roleId") REFERENCES "roles"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_organizationId_roleId_fkey" FOREIGN KEY ("organizationId", "roleId") REFERENCES "roles"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_entitlements" ADD CONSTRAINT "module_entitlements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_entitlements" ADD CONSTRAINT "module_entitlements_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "module_definitions"("moduleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sequences" ADD CONSTRAINT "sequences_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_dashboards" ADD CONSTRAINT "user_dashboards_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_submissions" ADD CONSTRAINT "form_submissions_organizationId_submittedBy_fkey" FOREIGN KEY ("organizationId", "submittedBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_organizationId_requestedBy_fkey" FOREIGN KEY ("organizationId", "requestedBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_tasks" ADD CONSTRAINT "workflow_tasks_organizationId_decidedBy_fkey" FOREIGN KEY ("organizationId", "decidedBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_organizationId_notificationId_fkey" FOREIGN KEY ("organizationId", "notificationId") REFERENCES "notifications"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_delivery_log" ADD CONSTRAINT "notification_delivery_log_organizationId_deliveryId_fkey" FOREIGN KEY ("organizationId", "deliveryId") REFERENCES "notification_deliveries"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_organizationId_folderId_fkey" FOREIGN KEY ("organizationId", "folderId") REFERENCES "doc_folders"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_organizationId_createdBy_fkey" FOREIGN KEY ("organizationId", "createdBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_documents" ADD CONSTRAINT "stored_documents_organizationId_deletedBy_fkey" FOREIGN KEY ("organizationId", "deletedBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_document_versions" ADD CONSTRAINT "stored_document_versions_organizationId_documentId_fkey" FOREIGN KEY ("organizationId", "documentId") REFERENCES "stored_documents"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_document_versions" ADD CONSTRAINT "stored_document_versions_organizationId_uploadedBy_fkey" FOREIGN KEY ("organizationId", "uploadedBy") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storefronts" ADD CONSTRAINT "storefronts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storefronts" ADD CONSTRAINT "storefronts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_listings" ADD CONSTRAINT "online_listings_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_listing_variants" ADD CONSTRAINT "online_listing_variants_organizationId_listingId_fkey" FOREIGN KEY ("organizationId", "listingId") REFERENCES "online_listings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_listing_variants" ADD CONSTRAINT "online_listing_variants_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_uses" ADD CONSTRAINT "coupon_uses_organizationId_couponId_fkey" FOREIGN KEY ("organizationId", "couponId") REFERENCES "coupons"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_couponId_fkey" FOREIGN KEY ("organizationId", "couponId") REFERENCES "coupons"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_payReceiptId_fkey" FOREIGN KEY ("organizationId", "payReceiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_orders" ADD CONSTRAINT "online_orders_organizationId_refundJournalId_fkey" FOREIGN KEY ("organizationId", "refundJournalId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "online_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_lines" ADD CONSTRAINT "online_order_lines_organizationId_listingId_fkey" FOREIGN KEY ("organizationId", "listingId") REFERENCES "online_listings"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_credit_notes" ADD CONSTRAINT "online_order_credit_notes_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "online_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_credit_notes" ADD CONSTRAINT "online_order_credit_notes_organizationId_creditNoteId_fkey" FOREIGN KEY ("organizationId", "creditNoteId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "online_order_events" ADD CONSTRAINT "online_order_events_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "online_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_courses" ADD CONSTRAINT "edu_courses_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_course_plans" ADD CONSTRAINT "edu_course_plans_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "edu_courses"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_batches" ADD CONSTRAINT "edu_batches_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_batches" ADD CONSTRAINT "edu_batches_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "edu_courses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_students" ADD CONSTRAINT "edu_students_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_students" ADD CONSTRAINT "edu_students_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "edu_students"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "edu_batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_courseId_fkey" FOREIGN KEY ("organizationId", "courseId") REFERENCES "edu_courses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_transferToEnrolmentId_fkey" FOREIGN KEY ("organizationId", "transferToEnrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_enrolments" ADD CONSTRAINT "edu_enrolments_organizationId_transferFromEnrolmentId_fkey" FOREIGN KEY ("organizationId", "transferFromEnrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_instalments" ADD CONSTRAINT "edu_instalments_organizationId_enrolmentId_fkey" FOREIGN KEY ("organizationId", "enrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_concessions" ADD CONSTRAINT "edu_concessions_organizationId_enrolmentId_fkey" FOREIGN KEY ("organizationId", "enrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_fee_receipts" ADD CONSTRAINT "edu_fee_receipts_organizationId_enrolmentId_fkey" FOREIGN KEY ("organizationId", "enrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_fee_receipts" ADD CONSTRAINT "edu_fee_receipts_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_fee_receipt_allocations" ADD CONSTRAINT "edu_fee_receipt_allocations_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "edu_fee_receipts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_fee_receipt_allocations" ADD CONSTRAINT "edu_fee_receipt_allocations_organizationId_instalmentId_fkey" FOREIGN KEY ("organizationId", "instalmentId") REFERENCES "edu_instalments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_refunds" ADD CONSTRAINT "edu_refunds_organizationId_enrolmentId_fkey" FOREIGN KEY ("organizationId", "enrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_refunds" ADD CONSTRAINT "edu_refunds_organizationId_creditNoteId_fkey" FOREIGN KEY ("organizationId", "creditNoteId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_class_sessions" ADD CONSTRAINT "edu_class_sessions_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "edu_batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_class_sessions" ADD CONSTRAINT "edu_class_sessions_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_attendance_marks" ADD CONSTRAINT "edu_attendance_marks_organizationId_sessionId_fkey" FOREIGN KEY ("organizationId", "sessionId") REFERENCES "edu_class_sessions"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_attendance_marks" ADD CONSTRAINT "edu_attendance_marks_organizationId_studentId_fkey" FOREIGN KEY ("organizationId", "studentId") REFERENCES "edu_students"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "edu_attendance_marks" ADD CONSTRAINT "edu_attendance_marks_organizationId_enrolmentId_fkey" FOREIGN KEY ("organizationId", "enrolmentId") REFERENCES "edu_enrolments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_settings" ADD CONSTRAINT "clinic_settings_organizationId_consultationProductId_fkey" FOREIGN KEY ("organizationId", "consultationProductId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctors" ADD CONSTRAINT "doctors_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_sessions" ADD CONSTRAINT "doctor_sessions_organizationId_doctorId_fkey" FOREIGN KEY ("organizationId", "doctorId") REFERENCES "doctors"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_organizationId_patientId_fkey" FOREIGN KEY ("organizationId", "patientId") REFERENCES "patients"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_organizationId_doctorId_fkey" FOREIGN KEY ("organizationId", "doctorId") REFERENCES "doctors"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visits" ADD CONSTRAINT "clinic_visits_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visit_orders" ADD CONSTRAINT "clinic_visit_orders_organizationId_visitId_fkey" FOREIGN KEY ("organizationId", "visitId") REFERENCES "clinic_visits"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visit_orders" ADD CONSTRAINT "clinic_visit_orders_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clinic_visit_events" ADD CONSTRAINT "clinic_visit_events_organizationId_visitId_fkey" FOREIGN KEY ("organizationId", "visitId") REFERENCES "clinic_visits"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_records" ADD CONSTRAINT "consultation_records_organizationId_visitId_fkey" FOREIGN KEY ("organizationId", "visitId") REFERENCES "clinic_visits"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_records" ADD CONSTRAINT "consultation_records_organizationId_patientId_fkey" FOREIGN KEY ("organizationId", "patientId") REFERENCES "patients"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_records" ADD CONSTRAINT "consultation_records_organizationId_doctorId_fkey" FOREIGN KEY ("organizationId", "doctorId") REFERENCES "doctors"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_records" ADD CONSTRAINT "consultation_records_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_prescriptions" ADD CONSTRAINT "consultation_prescriptions_organizationId_recordId_fkey" FOREIGN KEY ("organizationId", "recordId") REFERENCES "consultation_records"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_prescriptions" ADD CONSTRAINT "consultation_prescriptions_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_addenda" ADD CONSTRAINT "consultation_addenda_organizationId_recordId_fkey" FOREIGN KEY ("organizationId", "recordId") REFERENCES "consultation_records"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_types" ADD CONSTRAINT "hotel_room_types_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_types" ADD CONSTRAINT "hotel_room_types_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_rooms" ADD CONSTRAINT "hotel_rooms_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_rooms" ADD CONSTRAINT "hotel_rooms_organizationId_roomTypeId_fkey" FOREIGN KEY ("organizationId", "roomTypeId") REFERENCES "hotel_room_types"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_rooms" ADD CONSTRAINT "hotel_rooms_organizationId_hkAssigneeId_fkey" FOREIGN KEY ("organizationId", "hkAssigneeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_rooms" ADD CONSTRAINT "hotel_rooms_organizationId_currentReservationId_fkey" FOREIGN KEY ("organizationId", "currentReservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_nights" ADD CONSTRAINT "hotel_room_nights_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_nights" ADD CONSTRAINT "hotel_room_nights_organizationId_roomId_fkey" FOREIGN KEY ("organizationId", "roomId") REFERENCES "hotel_rooms"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_nights" ADD CONSTRAINT "hotel_room_nights_organizationId_reservationId_fkey" FOREIGN KEY ("organizationId", "reservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_type_nights" ADD CONSTRAINT "hotel_room_type_nights_organizationId_roomTypeId_fkey" FOREIGN KEY ("organizationId", "roomTypeId") REFERENCES "hotel_room_types"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservations" ADD CONSTRAINT "hotel_reservations_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservations" ADD CONSTRAINT "hotel_reservations_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservations" ADD CONSTRAINT "hotel_reservations_organizationId_roomTypeId_fkey" FOREIGN KEY ("organizationId", "roomTypeId") REFERENCES "hotel_room_types"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservations" ADD CONSTRAINT "hotel_reservations_organizationId_roomId_fkey" FOREIGN KEY ("organizationId", "roomId") REFERENCES "hotel_rooms"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservations" ADD CONSTRAINT "hotel_reservations_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_charges" ADD CONSTRAINT "hotel_charges_organizationId_reservationId_fkey" FOREIGN KEY ("organizationId", "reservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_charges" ADD CONSTRAINT "hotel_charges_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_deposits" ADD CONSTRAINT "hotel_deposits_organizationId_reservationId_fkey" FOREIGN KEY ("organizationId", "reservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_deposits" ADD CONSTRAINT "hotel_deposits_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_refunds" ADD CONSTRAINT "hotel_refunds_organizationId_reservationId_fkey" FOREIGN KEY ("organizationId", "reservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_refunds" ADD CONSTRAINT "hotel_refunds_organizationId_journalId_fkey" FOREIGN KEY ("organizationId", "journalId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_reservation_events" ADD CONSTRAINT "hotel_reservation_events_organizationId_reservationId_fkey" FOREIGN KEY ("organizationId", "reservationId") REFERENCES "hotel_reservations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_housekeeping_logs" ADD CONSTRAINT "hotel_housekeeping_logs_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_housekeeping_logs" ADD CONSTRAINT "hotel_housekeeping_logs_organizationId_roomId_fkey" FOREIGN KEY ("organizationId", "roomId") REFERENCES "hotel_rooms"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_gst_slabs" ADD CONSTRAINT "hotel_gst_slabs_organizationId_settingsId_fkey" FOREIGN KEY ("organizationId", "settingsId") REFERENCES "hotel_settings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_inventory_nights" ADD CONSTRAINT "hotel_room_inventory_nights_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_inventory_types" ADD CONSTRAINT "hotel_room_inventory_types_organizationId_inventoryId_fkey" FOREIGN KEY ("organizationId", "inventoryId") REFERENCES "hotel_room_inventory_nights"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_room_inventory_types" ADD CONSTRAINT "hotel_room_inventory_types_organizationId_roomTypeId_fkey" FOREIGN KEY ("organizationId", "roomTypeId") REFERENCES "hotel_room_types"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_leave_balances" ADD CONSTRAINT "employee_leave_balances_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_organizationId_runId_fkey" FOREIGN KEY ("organizationId", "runId") REFERENCES "payroll_runs"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslip_lines" ADD CONSTRAINT "payslip_lines_organizationId_payslipId_fkey" FOREIGN KEY ("organizationId", "payslipId") REFERENCES "payslips"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_organizationId_payrollRunId_fkey" FOREIGN KEY ("organizationId", "payrollRunId") REFERENCES "payroll_runs"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reimbursements" ADD CONSTRAINT "reimbursements_organizationId_exitId_fkey" FOREIGN KEY ("organizationId", "exitId") REFERENCES "exit_settlements"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_cycle_items" ADD CONSTRAINT "review_cycle_items_organizationId_cycleId_fkey" FOREIGN KEY ("organizationId", "cycleId") REFERENCES "review_cycles"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_organizationId_cycleId_fkey" FOREIGN KEY ("organizationId", "cycleId") REFERENCES "review_cycles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_organizationId_reviewerUserId_fkey" FOREIGN KEY ("organizationId", "reviewerUserId") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_ratings" ADD CONSTRAINT "performance_ratings_organizationId_reviewId_fkey" FOREIGN KEY ("organizationId", "reviewId") REFERENCES "performance_reviews"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_settlements" ADD CONSTRAINT "exit_settlements_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_settlements" ADD CONSTRAINT "exit_settlements_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_settlement_lines" ADD CONSTRAINT "exit_settlement_lines_organizationId_exitId_fkey" FOREIGN KEY ("organizationId", "exitId") REFERENCES "exit_settlements"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exit_salary_periods" ADD CONSTRAINT "exit_salary_periods_organizationId_exitId_fkey" FOREIGN KEY ("organizationId", "exitId") REFERENCES "exit_settlements"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serials" ADD CONSTRAINT "serials_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "serials" ADD CONSTRAINT "serials_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_organizationId_batchId_fkey" FOREIGN KEY ("organizationId", "batchId") REFERENCES "batches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_organizationId_adjustmentId_fkey" FOREIGN KEY ("organizationId", "adjustmentId") REFERENCES "stock_adjustments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustment_lines" ADD CONSTRAINT "stock_adjustment_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_fromWarehouseId_fkey" FOREIGN KEY ("organizationId", "fromWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_toWarehouseId_fkey" FOREIGN KEY ("organizationId", "toWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_fromBranchId_fkey" FOREIGN KEY ("organizationId", "fromBranchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_organizationId_toBranchId_fkey" FOREIGN KEY ("organizationId", "toBranchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_organizationId_transferId_fkey" FOREIGN KEY ("organizationId", "transferId") REFERENCES "stock_transfers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_lines" ADD CONSTRAINT "stock_transfer_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_organizationId_adjustmentId_fkey" FOREIGN KEY ("organizationId", "adjustmentId") REFERENCES "stock_adjustments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_organizationId_countId_fkey" FOREIGN KEY ("organizationId", "countId") REFERENCES "stock_counts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reserved_stock" ADD CONSTRAINT "reserved_stock_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reserved_stock" ADD CONSTRAINT "reserved_stock_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_organizationId_startedBy_fkey" FOREIGN KEY ("organizationId", "startedBy") REFERENCES "users"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_night_audit_schedules" ADD CONSTRAINT "hotel_night_audit_schedules_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hotel_night_audit_runs" ADD CONSTRAINT "hotel_night_audit_runs_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fleet_vehicles" ADD CONSTRAINT "fleet_vehicles_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_consignorCustomerId_fkey" FOREIGN KEY ("organizationId", "consignorCustomerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_consigneeCustomerId_fkey" FOREIGN KEY ("organizationId", "consigneeCustomerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_billToCustomerId_fkey" FOREIGN KEY ("organizationId", "billToCustomerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "trips"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_organizationId_shipmentId_fkey" FOREIGN KEY ("organizationId", "shipmentId") REFERENCES "shipments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "fleet_vehicles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_organizationId_driverId_fkey" FOREIGN KEY ("organizationId", "driverId") REFERENCES "drivers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_organizationId_bataExpenseId_fkey" FOREIGN KEY ("organizationId", "bataExpenseId") REFERENCES "expenses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_events" ADD CONSTRAINT "trip_events_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "trips"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_organizationId_tripId_fkey" FOREIGN KEY ("organizationId", "tripId") REFERENCES "trips"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_organizationId_expenseId_fkey" FOREIGN KEY ("organizationId", "expenseId") REFERENCES "expenses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "boms" ADD CONSTRAINT "boms_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_components" ADD CONSTRAINT "bom_components_organizationId_bomId_fkey" FOREIGN KEY ("organizationId", "bomId") REFERENCES "boms"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_components" ADD CONSTRAINT "bom_components_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bom_operations" ADD CONSTRAINT "bom_operations_organizationId_bomId_fkey" FOREIGN KEY ("organizationId", "bomId") REFERENCES "boms"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_organizationId_bomId_fkey" FOREIGN KEY ("organizationId", "bomId") REFERENCES "boms"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_materials" ADD CONSTRAINT "work_order_materials_organizationId_workOrderId_fkey" FOREIGN KEY ("organizationId", "workOrderId") REFERENCES "work_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_materials" ADD CONSTRAINT "work_order_materials_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_operations" ADD CONSTRAINT "work_order_operations_organizationId_workOrderId_fkey" FOREIGN KEY ("organizationId", "workOrderId") REFERENCES "work_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_qc" ADD CONSTRAINT "work_order_qc_organizationId_workOrderId_fkey" FOREIGN KEY ("organizationId", "workOrderId") REFERENCES "work_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_billing_accounts" ADD CONSTRAINT "saas_billing_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_billing_addons" ADD CONSTRAINT "saas_billing_addons_organizationId_accountId_fkey" FOREIGN KEY ("organizationId", "accountId") REFERENCES "saas_billing_accounts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_billing_addons" ADD CONSTRAINT "saas_billing_addons_moduleId_fkey" FOREIGN KEY ("moduleId") REFERENCES "module_definitions"("moduleId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_invoices" ADD CONSTRAINT "saas_invoices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_invoice_lines" ADD CONSTRAINT "saas_invoice_lines_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "saas_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saas_payments" ADD CONSTRAINT "saas_payments_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "saas_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_orders" ADD CONSTRAINT "marketplace_orders_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketplace_orders" ADD CONSTRAINT "marketplace_orders_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "saas_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dedicated_deployments" ADD CONSTRAINT "dedicated_deployments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deployment_versions" ADD CONSTRAINT "deployment_versions_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "dedicated_deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_template_versions" ADD CONSTRAINT "document_template_versions_organizationId_templateId_fkey" FOREIGN KEY ("organizationId", "templateId") REFERENCES "document_templates"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "printer_profiles" ADD CONSTRAINT "printer_profiles_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organizationId_siteWarehouseId_fkey" FOREIGN KEY ("organizationId", "siteWarehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_organizationId_billingProductId_fkey" FOREIGN KEY ("organizationId", "billingProductId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_organizationId_milestoneId_fkey" FOREIGN KEY ("organizationId", "milestoneId") REFERENCES "milestones"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheets" ADD CONSTRAINT "timesheets_organizationId_taskId_fkey" FOREIGN KEY ("organizationId", "taskId") REFERENCES "project_tasks"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_organizationId_cropCycleId_fkey" FOREIGN KEY ("organizationId", "cropCycleId") REFERENCES "crop_cycles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_organizationId_expenseId_fkey" FOREIGN KEY ("organizationId", "expenseId") REFERENCES "expenses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_costs" ADD CONSTRAINT "project_costs_organizationId_equipmentId_fkey" FOREIGN KEY ("organizationId", "equipmentId") REFERENCES "equipment"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_organizationId_purchaseOrderId_fkey" FOREIGN KEY ("organizationId", "purchaseOrderId") REFERENCES "purchase_orders"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_organizationId_originalReceiptId_fkey" FOREIGN KEY ("organizationId", "originalReceiptId") REFERENCES "purchase_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipts" ADD CONSTRAINT "purchase_receipts_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipt_lines" ADD CONSTRAINT "purchase_receipt_lines_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "purchase_receipts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipt_lines" ADD CONSTRAINT "purchase_receipt_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_receipt_taxes" ADD CONSTRAINT "purchase_receipt_taxes_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "purchase_receipts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payments" ADD CONSTRAINT "supplier_payments_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "suppliers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocations" ADD CONSTRAINT "supplier_payment_allocations_organizationId_paymentId_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "supplier_payments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_payment_allocations" ADD CONSTRAINT "supplier_payment_allocations_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "purchase_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_projects" ADD CONSTRAINT "re_projects_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_projects" ADD CONSTRAINT "re_projects_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_project_milestones" ADD CONSTRAINT "re_project_milestones_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "re_projects"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_units" ADD CONSTRAINT "re_units_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "re_projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_units" ADD CONSTRAINT "re_units_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_units" ADD CONSTRAINT "re_units_organizationId_holdLeadId_fkey" FOREIGN KEY ("organizationId", "holdLeadId") REFERENCES "re_leads"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_units" ADD CONSTRAINT "re_units_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_channel_partners" ADD CONSTRAINT "re_channel_partners_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "re_projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_channelPartnerId_fkey" FOREIGN KEY ("organizationId", "channelPartnerId") REFERENCES "re_channel_partners"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_assignedTo_fkey" FOREIGN KEY ("organizationId", "assignedTo") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_leads" ADD CONSTRAINT "re_leads_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_site_visits" ADD CONSTRAINT "re_site_visits_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "re_leads"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_lead_history" ADD CONSTRAINT "re_lead_history_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "re_leads"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_projectId_fkey" FOREIGN KEY ("organizationId", "projectId") REFERENCES "re_projects"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_unitId_fkey" FOREIGN KEY ("organizationId", "unitId") REFERENCES "re_units"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_leadId_fkey" FOREIGN KEY ("organizationId", "leadId") REFERENCES "re_leads"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_channelPartnerId_fkey" FOREIGN KEY ("organizationId", "channelPartnerId") REFERENCES "re_channel_partners"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_bookings" ADD CONSTRAINT "re_bookings_organizationId_salesPersonId_fkey" FOREIGN KEY ("organizationId", "salesPersonId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_schedule_rows" ADD CONSTRAINT "re_schedule_rows_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_schedule_rows" ADD CONSTRAINT "re_schedule_rows_organizationId_demandInvoiceId_fkey" FOREIGN KEY ("organizationId", "demandInvoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_interest_details" ADD CONSTRAINT "re_interest_details_organizationId_scheduleRowId_fkey" FOREIGN KEY ("organizationId", "scheduleRowId") REFERENCES "re_schedule_rows"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_booking_documents" ADD CONSTRAINT "re_booking_documents_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_commissions" ADD CONSTRAINT "re_commissions_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_commission_payouts" ADD CONSTRAINT "re_commission_payouts_organizationId_commissionId_fkey" FOREIGN KEY ("organizationId", "commissionId") REFERENCES "re_commissions"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_commission_payouts" ADD CONSTRAINT "re_commission_payouts_organizationId_journalId_fkey" FOREIGN KEY ("organizationId", "journalId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_receipt_keys" ADD CONSTRAINT "re_receipt_keys_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "re_bookings"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "re_receipt_keys" ADD CONSTRAINT "re_receipt_keys_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "floors" ADD CONSTRAINT "floors_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_organizationId_floorId_fkey" FOREIGN KEY ("organizationId", "floorId") REFERENCES "floors"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_organizationId_currentOrderId_fkey" FOREIGN KEY ("organizationId", "currentOrderId") REFERENCES "restaurant_orders"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_organizationId_tableId_fkey" FOREIGN KEY ("organizationId", "tableId") REFERENCES "dining_tables"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_order_items" ADD CONSTRAINT "restaurant_order_items_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "restaurant_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_order_items" ADD CONSTRAINT "restaurant_order_items_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_order_items" ADD CONSTRAINT "restaurant_order_items_organizationId_billedInvoiceId_fkey" FOREIGN KEY ("organizationId", "billedInvoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "restaurant_kots" ADD CONSTRAINT "restaurant_kots_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "restaurant_orders"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_reservations" ADD CONSTRAINT "table_reservations_organizationId_tableId_fkey" FOREIGN KEY ("organizationId", "tableId") REFERENCES "dining_tables"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alterations" ADD CONSTRAINT "alterations_organizationId_billInvoiceId_fkey" FOREIGN KEY ("organizationId", "billInvoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alteration_items" ADD CONSTRAINT "alteration_items_organizationId_alterationId_fkey" FOREIGN KEY ("organizationId", "alterationId") REFERENCES "alterations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "warehouses"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_shiftId_fkey" FOREIGN KEY ("organizationId", "shiftId") REFERENCES "register_shifts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_originalInvoiceId_fkey" FOREIGN KEY ("organizationId", "originalInvoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organizationId_templateId_fkey" FOREIGN KEY ("organizationId", "templateId") REFERENCES "document_templates"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_line_batches" ADD CONSTRAINT "sales_invoice_line_batches_organizationId_lineId_fkey" FOREIGN KEY ("organizationId", "lineId") REFERENCES "sales_invoice_lines"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_taxes" ADD CONSTRAINT "sales_invoice_taxes_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_payments" ADD CONSTRAINT "sales_invoice_payments_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_payments" ADD CONSTRAINT "sales_invoice_payments_organizationId_creditNoteId_fkey" FOREIGN KEY ("organizationId", "creditNoteId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_receipts" ADD CONSTRAINT "customer_receipts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_receipts" ADD CONSTRAINT "customer_receipts_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_receipt_allocations" ADD CONSTRAINT "customer_receipt_allocations_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_receipt_allocations" ADD CONSTRAINT "customer_receipt_allocations_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "register_shifts" ADD CONSTRAINT "register_shifts_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "register_cash_movements" ADD CONSTRAINT "register_cash_movements_organizationId_shiftId_fkey" FOREIGN KEY ("organizationId", "shiftId") REFERENCES "register_shifts"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organizationId_convertedInvoiceId_fkey" FOREIGN KEY ("organizationId", "convertedInvoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organizationId_copiedFromId_fkey" FOREIGN KEY ("organizationId", "copiedFromId") REFERENCES "quotations"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_organizationId_quotationId_fkey" FOREIGN KEY ("organizationId", "quotationId") REFERENCES "quotations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_taxes" ADD CONSTRAINT "quotation_taxes_organizationId_quotationId_fkey" FOREIGN KEY ("organizationId", "quotationId") REFERENCES "quotations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_organizationId_challanId_fkey" FOREIGN KEY ("organizationId", "challanId") REFERENCES "delivery_challans"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_challan_lines" ADD CONSTRAINT "delivery_challan_lines_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_service_configs" ADD CONSTRAINT "salon_service_configs_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_plans" ADD CONSTRAINT "salon_package_plans_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_plan_items" ADD CONSTRAINT "salon_package_plan_items_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "salon_package_plans"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_plan_items" ADD CONSTRAINT "salon_package_plan_items_organizationId_serviceId_fkey" FOREIGN KEY ("organizationId", "serviceId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_packages" ADD CONSTRAINT "salon_packages_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "salon_package_plans"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_packages" ADD CONSTRAINT "salon_packages_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_packages" ADD CONSTRAINT "salon_packages_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_packages" ADD CONSTRAINT "salon_packages_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_items" ADD CONSTRAINT "salon_package_items_organizationId_packageId_fkey" FOREIGN KEY ("organizationId", "packageId") REFERENCES "salon_packages"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_items" ADD CONSTRAINT "salon_package_items_organizationId_serviceId_fkey" FOREIGN KEY ("organizationId", "serviceId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_redemptions" ADD CONSTRAINT "salon_package_redemptions_organizationId_packageId_fkey" FOREIGN KEY ("organizationId", "packageId") REFERENCES "salon_packages"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_redemptions" ADD CONSTRAINT "salon_package_redemptions_organizationId_serviceId_fkey" FOREIGN KEY ("organizationId", "serviceId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_redemptions" ADD CONSTRAINT "salon_package_redemptions_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_redemptions" ADD CONSTRAINT "salon_package_redemptions_organizationId_staffId_fkey" FOREIGN KEY ("organizationId", "staffId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_package_redemptions" ADD CONSTRAINT "salon_package_redemptions_organizationId_appointmentId_fkey" FOREIGN KEY ("organizationId", "appointmentId") REFERENCES "appointments"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_membership_plans" ADD CONSTRAINT "salon_membership_plans_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_memberships" ADD CONSTRAINT "salon_memberships_organizationId_planId_fkey" FOREIGN KEY ("organizationId", "planId") REFERENCES "salon_membership_plans"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_memberships" ADD CONSTRAINT "salon_memberships_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_memberships" ADD CONSTRAINT "salon_memberships_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_memberships" ADD CONSTRAINT "salon_memberships_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_client_profiles" ADD CONSTRAINT "salon_client_profiles_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salon_client_profiles" ADD CONSTRAINT "salon_client_profiles_organizationId_preferredStaffId_fkey" FOREIGN KEY ("organizationId", "preferredStaffId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_organizationId_vehicleId_fkey" FOREIGN KEY ("organizationId", "vehicleId") REFERENCES "vehicles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_parts" ADD CONSTRAINT "job_card_parts_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_parts" ADD CONSTRAINT "job_card_parts_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_labour" ADD CONSTRAINT "job_card_labour_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_labour" ADD CONSTRAINT "job_card_labour_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_labour" ADD CONSTRAINT "job_card_labour_organizationId_technicianId_fkey" FOREIGN KEY ("organizationId", "technicianId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_technicians" ADD CONSTRAINT "job_card_technicians_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_technicians" ADD CONSTRAINT "job_card_technicians_organizationId_employeeId_fkey" FOREIGN KEY ("organizationId", "employeeId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_card_estimate_log" ADD CONSTRAINT "job_card_estimate_log_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_status_events" ADD CONSTRAINT "job_status_events_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_status_events" ADD CONSTRAINT "job_status_events_organizationId_alterationId_fkey" FOREIGN KEY ("organizationId", "alterationId") REFERENCES "alterations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advances" ADD CONSTRAINT "job_advances_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advances" ADD CONSTRAINT "job_advances_organizationId_alterationId_fkey" FOREIGN KEY ("organizationId", "alterationId") REFERENCES "alterations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advances" ADD CONSTRAINT "job_advances_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "customer_receipts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advance_refunds" ADD CONSTRAINT "job_advance_refunds_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advance_refunds" ADD CONSTRAINT "job_advance_refunds_organizationId_alterationId_fkey" FOREIGN KEY ("organizationId", "alterationId") REFERENCES "alterations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_advance_refunds" ADD CONSTRAINT "job_advance_refunds_organizationId_journalId_fkey" FOREIGN KEY ("organizationId", "journalId") REFERENCES "journal_entries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizationId_branchId_fkey" FOREIGN KEY ("organizationId", "branchId") REFERENCES "branches"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizationId_customerId_fkey" FOREIGN KEY ("organizationId", "customerId") REFERENCES "customers"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "sales_invoices"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizationId_jobCardId_fkey" FOREIGN KEY ("organizationId", "jobCardId") REFERENCES "job_cards"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_organizationId_staffId_fkey" FOREIGN KEY ("organizationId", "staffId") REFERENCES "employees"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_organizationId_appointmentId_fkey" FOREIGN KEY ("organizationId", "appointmentId") REFERENCES "appointments"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

