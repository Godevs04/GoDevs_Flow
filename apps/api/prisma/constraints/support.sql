-- Customer support. Idempotent; applied after rls.sql by scripts/apply-rls.mjs, as the schema owner.

ALTER TABLE support_settings DROP CONSTRAINT IF EXISTS support_settings_ranges_chk;
ALTER TABLE support_settings ADD CONSTRAINT support_settings_ranges_chk CHECK (
  key = 'default' AND "slotMinutes" BETWEEN 10 AND 120 AND "slotCapacity" BETWEEN 1 AND 50 AND "bookAheadDays" BETWEEN 1 AND 60
  AND "noticeMinutes" BETWEEN 0 AND 10080 AND (NOT "emailEnabled" OR "supportEmail" IS NOT NULL)
);

ALTER TABLE support_conversations DROP CONSTRAINT IF EXISTS support_conversations_state_chk;
ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_state_chk CHECK (
  length(subject) BETWEEN 1 AND 150 AND "reopenedCount" >= 0
  AND (status IN ('resolved', 'closed')) = ("resolvedAt" IS NOT NULL)
  AND (status IN ('open', 'waiting_support')) = ("waitingSince" IS NOT NULL)
);

ALTER TABLE support_messages DROP CONSTRAINT IF EXISTS support_messages_author_chk;
ALTER TABLE support_messages ADD CONSTRAINT support_messages_author_chk CHECK (
  num_nonnulls("userId", "staffId") = 1 AND length(body) BETWEEN 1 AND 4000
);

ALTER TABLE support_files DROP CONSTRAINT IF EXISTS support_files_kind_chk;
ALTER TABLE support_files ADD CONSTRAINT support_files_kind_chk CHECK (
  mime IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') AND "sizeBytes" BETWEEN 1 AND 5242880
);

ALTER TABLE support_calls DROP CONSTRAINT IF EXISTS support_calls_state_chk;
ALTER TABLE support_calls ADD CONSTRAINT support_calls_state_chk CHECK (
  "endsAt" > "startsAt" AND length(topic) BETWEEN 1 AND 300 AND (phone IS NULL OR phone ~ '^\+?\d{8,15}$')
  AND (status = 'cancelled') = ("cancelledBy" IS NOT NULL) AND (status = 'completed') = ("completedAt" IS NOT NULL)
);

ALTER TABLE support_internal_entries DROP CONSTRAINT IF EXISTS support_internal_entries_shape_chk;
ALTER TABLE support_internal_entries ADD CONSTRAINT support_internal_entries_shape_chk CHECK (
  num_nonnulls("conversationId", "callId") = 1 AND (kind <> 'note' OR (body IS NOT NULL AND "staffId" IS NOT NULL)) AND length(body) <= 4000
);

ALTER TABLE support_enquiries DROP CONSTRAINT IF EXISTS support_enquiries_size_chk;
ALTER TABLE support_enquiries ADD CONSTRAINT support_enquiries_size_chk CHECK (
  length(name) <= 100 AND length(business) <= 120 AND length(email) <= 254 AND length(phone) <= 20 AND length(message) <= 4000
);

-- Notes and history are for TeamGoDevs. A tenant's session may add a line of history but cannot read any, its own included.
DROP POLICY IF EXISTS tenant_isolation ON public.support_internal_entries;
CREATE POLICY tenant_isolation ON public.support_internal_entries
  USING (coalesce(current_setting('app.bypass', true), '') = 'on') WITH CHECK (public.gdf_tenant_visible("organizationId"));

-- What was written stays as it was written.
REVOKE UPDATE, DELETE ON TABLE public.support_messages, public.support_files, public.support_internal_entries, public.support_enquiry_notes FROM :"app_role";
REVOKE DELETE ON TABLE public.support_conversations, public.support_calls, public.support_enquiries, public.support_settings FROM :"app_role";
