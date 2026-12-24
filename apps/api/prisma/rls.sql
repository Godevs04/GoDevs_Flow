-- Row-level security and grants for the application role. Idempotent: runs after every migration
-- (`pnpm --filter @godevsflow/api db:migrate`, the test template and the seed), so a table added later is
-- covered without anyone remembering to add it here.
--
-- Every table with a NOT NULL "organizationId" column gets one policy: a row is visible and writable only
-- when it belongs to the organisation named in the transaction setting app.org_id, or when app.bypass is
-- 'on' (platform jobs, sign-in lookups, seeds — set only by withoutTenant() in code). With neither set,
-- nothing is visible: a query that escaped the tenant layer fails closed.
--
-- The app connects as :"app_role" (NOSUPERUSER, NOBYPASSRLS), so these policies apply to it. The schema
-- owner runs migrations and is not subject to them. Foreign keys are checked without RLS; tenant tables
-- therefore reference each other through (organizationId, id) composite keys.

GRANT USAGE ON SCHEMA public TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_role";
REVOKE ALL ON TABLE public._prisma_migrations FROM :"app_role";

-- Audit trails are append-only for the application.
REVOKE UPDATE, DELETE ON TABLE public.audit_logs, public.platform_audit_logs FROM :"app_role";
-- Ledgers are append-only: corrections are new reversing rows. A journal entry may only be linked to the
-- entry that reverses it.
REVOKE UPDATE, DELETE ON TABLE public.stock_movements, public.journal_lines FROM :"app_role";
REVOKE UPDATE, DELETE ON TABLE public.journal_entries FROM :"app_role";
-- A shift's recounts are added next to the first count, never edited.
REVOKE UPDATE, DELETE ON TABLE public.register_shift_corrections, public.industry_changes FROM :"app_role";
GRANT UPDATE ("reversedBy") ON TABLE public.journal_entries TO :"app_role";

CREATE OR REPLACE FUNCTION public.gdf_tenant_visible(org uuid) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT current_setting('app.bypass', true) = 'on'
        OR org = nullif(current_setting('app.org_id', true), '')::uuid
  $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
    WHERE c.table_schema = 'public' AND c.column_name = 'organizationId' AND c.is_nullable = 'NO'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON public.%I USING (public.gdf_tenant_visible("organizationId")) WITH CHECK (public.gdf_tenant_visible("organizationId"))', t);
  END LOOP;
END $$;

-- An organisation sees only its own row.
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON public.organizations;
CREATE POLICY tenant_isolation ON public.organizations USING (public.gdf_tenant_visible(id)) WITH CHECK (public.gdf_tenant_visible(id));

-- Our own mail belongs to the platform, also when it is about a business. Work done for a business sees and writes only its own rows.
ALTER TABLE public.system_mails ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_or_own ON public.system_mails;
CREATE POLICY platform_or_own ON public.system_mails
  USING (nullif(current_setting('app.org_id', true), '') IS NULL OR public.gdf_tenant_visible("organizationId"))
  WITH CHECK (nullif(current_setting('app.org_id', true), '') IS NULL OR public.gdf_tenant_visible("organizationId"));

-- Configuration history and the notification delivery log are append-only for the application.
REVOKE UPDATE, DELETE ON TABLE public.custom_config_versions, public.notification_delivery_log FROM :"app_role";
