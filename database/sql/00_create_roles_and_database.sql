-- =============================================================================================================
-- GoDevsFlow — step 0: the application role and an empty database.
--
-- Run this connected to the built-in "postgres" database as a superuser (on this Mac: your own user).
-- In pgAdmin: Servers → (your server) → Databases → postgres → Query Tool, paste, press F5.
-- Run the two parts separately if your tool complains: CREATE DATABASE cannot run inside a transaction block.
-- =============================================================================================================

-- 1. The role the API connects as. It is NOT a superuser and does NOT bypass row-level security, so the
--    tenant_isolation policies apply to every query it runs. Local development uses no password (trust auth);
--    on a server, set one:  ALTER ROLE gdf_app PASSWORD '...';   (never commit it)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gdf_app') THEN
    CREATE ROLE gdf_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

-- 2. A fresh database for practising with these scripts. It does not touch your existing "godevsflow" database.
--    (To start again later: DROP DATABASE godevsflow_sql; then run this line again.)
CREATE DATABASE godevsflow_sql;

-- Next: connect to godevsflow_sql and run 01_schema_ddl.sql.
