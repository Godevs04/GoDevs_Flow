-- CreateEnum
CREATE TYPE "SupportChannel" AS ENUM ('ticket', 'chat');

-- CreateEnum
CREATE TYPE "SupportCategory" AS ENUM ('billing', 'account', 'how_to', 'problem', 'data', 'idea', 'other');

-- CreateEnum
CREATE TYPE "SupportPriority" AS ENUM ('low', 'normal', 'high', 'urgent');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('open', 'waiting_customer', 'waiting_support', 'resolved', 'closed');

-- CreateEnum
CREATE TYPE "SupportCallStatus" AS ENUM ('requested', 'confirmed', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "SupportEntryKind" AS ENUM ('note', 'status', 'priority', 'category', 'assignee', 'time');

-- CreateEnum
CREATE TYPE "SupportEnquiryKind" AS ENUM ('enterprise', 'general');

-- CreateEnum
CREATE TYPE "SupportEnquiryStatus" AS ENUM ('new', 'contacted', 'closed');

-- CreateTable
CREATE TABLE "support_settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL DEFAULT 'default',
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "ticketsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "chatEnabled" BOOLEAN NOT NULL DEFAULT false,
    "phoneEnabled" BOOLEAN NOT NULL DEFAULT false,
    "supportEmail" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "hours" JSONB NOT NULL DEFAULT '{}',
    "holidays" JSONB NOT NULL DEFAULT '[]',
    "slotMinutes" INTEGER NOT NULL DEFAULT 30,
    "slotCapacity" INTEGER NOT NULL DEFAULT 1,
    "bookAheadDays" INTEGER NOT NULL DEFAULT 14,
    "noticeMinutes" INTEGER NOT NULL DEFAULT 120,
    "targets" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_conversations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "number" TEXT NOT NULL,
    "channel" "SupportChannel" NOT NULL,
    "subject" TEXT NOT NULL,
    "category" "SupportCategory" NOT NULL,
    "urgency" "SupportPriority" NOT NULL DEFAULT 'normal',
    "priority" "SupportPriority",
    "status" "SupportStatus" NOT NULL DEFAULT 'open',
    "createdById" UUID NOT NULL,
    "assigneeId" UUID,
    "waitingSince" TIMESTAMPTZ(3),
    "lastMessageAt" TIMESTAMPTZ(3) NOT NULL,
    "lastStaffAt" TIMESTAMPTZ(3),
    "firstAnsweredAt" TIMESTAMPTZ(3),
    "resolvedAt" TIMESTAMPTZ(3),
    "reopenedCount" INTEGER NOT NULL DEFAULT 0,
    "customerReadAt" TIMESTAMPTZ(3),
    "customerNotifiedAt" TIMESTAMPTZ(3),
    "staffReadAt" TIMESTAMPTZ(3),
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "conversationId" UUID NOT NULL,
    "userId" UUID,
    "staffId" UUID,
    "body" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_files" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "messageId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_calls" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "userId" UUID NOT NULL,
    "phone" TEXT,
    "topic" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "status" "SupportCallStatus" NOT NULL DEFAULT 'requested',
    "assigneeId" UUID,
    "cancelReason" TEXT,
    "cancelledBy" "ActorType",
    "completedAt" TIMESTAMPTZ(3),
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_internal_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL DEFAULT (NULLIF(current_setting('app.org_id'::text, true), ''::text))::uuid,
    "conversationId" UUID,
    "callId" UUID,
    "kind" "SupportEntryKind" NOT NULL,
    "staffId" UUID,
    "body" TEXT,
    "from" TEXT,
    "to" TEXT,
    "idempotencyKey" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_internal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_enquiries" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "SupportEnquiryKind" NOT NULL,
    "name" TEXT NOT NULL,
    "business" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "message" TEXT NOT NULL,
    "status" "SupportEnquiryStatus" NOT NULL DEFAULT 'new',
    "assigneeId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "support_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_enquiry_notes" (
    "id" UUID NOT NULL,
    "enquiryId" UUID NOT NULL,
    "staffId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_enquiry_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "support_settings_key_key" ON "support_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "support_conversations_number_key" ON "support_conversations"("number");

-- CreateIndex
CREATE INDEX "support_conversations_organizationId_createdById_lastMessag_idx" ON "support_conversations"("organizationId", "createdById", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "support_conversations_status_waitingSince_idx" ON "support_conversations"("status", "waitingSince");

-- CreateIndex
CREATE INDEX "support_conversations_assigneeId_status_idx" ON "support_conversations"("assigneeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "support_conversations_organizationId_id_key" ON "support_conversations"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "support_conversations_organizationId_idempotencyKey_key" ON "support_conversations"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "support_messages_organizationId_conversationId_at_idx" ON "support_messages"("organizationId", "conversationId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "support_messages_organizationId_id_key" ON "support_messages"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "support_messages_organizationId_idempotencyKey_key" ON "support_messages"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "support_files_storageKey_key" ON "support_files"("storageKey");

-- CreateIndex
CREATE INDEX "support_files_organizationId_messageId_idx" ON "support_files"("organizationId", "messageId");

-- CreateIndex
CREATE UNIQUE INDEX "support_files_messageId_sha256_key" ON "support_files"("messageId", "sha256");

-- CreateIndex
CREATE INDEX "support_calls_organizationId_userId_startsAt_idx" ON "support_calls"("organizationId", "userId", "startsAt" DESC);

-- CreateIndex
CREATE INDEX "support_calls_startsAt_status_idx" ON "support_calls"("startsAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "support_calls_organizationId_id_key" ON "support_calls"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "support_calls_organizationId_idempotencyKey_key" ON "support_calls"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "support_internal_entries_organizationId_conversationId_at_idx" ON "support_internal_entries"("organizationId", "conversationId", "at");

-- CreateIndex
CREATE INDEX "support_internal_entries_organizationId_callId_at_idx" ON "support_internal_entries"("organizationId", "callId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "support_internal_entries_organizationId_idempotencyKey_key" ON "support_internal_entries"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "support_enquiries_reference_key" ON "support_enquiries"("reference");

-- CreateIndex
CREATE INDEX "support_enquiries_status_createdAt_idx" ON "support_enquiries"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "support_enquiries_email_createdAt_idx" ON "support_enquiries"("email", "createdAt");

-- CreateIndex
CREATE INDEX "support_enquiry_notes_enquiryId_at_idx" ON "support_enquiry_notes"("enquiryId", "at");

-- AddForeignKey
ALTER TABLE "support_conversations" ADD CONSTRAINT "support_conversations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_conversations" ADD CONSTRAINT "support_conversations_organizationId_createdById_fkey" FOREIGN KEY ("organizationId", "createdById") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_conversations" ADD CONSTRAINT "support_conversations_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_organizationId_conversationId_fkey" FOREIGN KEY ("organizationId", "conversationId") REFERENCES "support_conversations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_files" ADD CONSTRAINT "support_files_organizationId_messageId_fkey" FOREIGN KEY ("organizationId", "messageId") REFERENCES "support_messages"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_organizationId_userId_fkey" FOREIGN KEY ("organizationId", "userId") REFERENCES "users"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_calls" ADD CONSTRAINT "support_calls_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_internal_entries" ADD CONSTRAINT "support_internal_entries_organizationId_conversationId_fkey" FOREIGN KEY ("organizationId", "conversationId") REFERENCES "support_conversations"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_internal_entries" ADD CONSTRAINT "support_internal_entries_organizationId_callId_fkey" FOREIGN KEY ("organizationId", "callId") REFERENCES "support_calls"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_internal_entries" ADD CONSTRAINT "support_internal_entries_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_enquiries" ADD CONSTRAINT "support_enquiries_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_enquiry_notes" ADD CONSTRAINT "support_enquiry_notes_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "support_enquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_enquiry_notes" ADD CONSTRAINT "support_enquiry_notes_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "platform_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

