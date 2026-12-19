
-- ============================================================
-- PROMETHEUS X MODULES
-- Database Recovery: Event Triggers
-- Reconstructed: 2026-12-19
--
-- Recovery copy only. Do not execute on the live database.
-- ============================================================

-- IMPORTANT:
-- Only ensure_rls is a custom event trigger.
-- The remaining six triggers are Supabase-managed.
-- Do not manually recreate Supabase-managed triggers.

-- ============================================================
-- 1. CUSTOM EVENT TRIGGER
-- ============================================================

-- Automatically enable RLS on newly created public tables.

CREATE EVENT TRIGGER ensure_rls
ON ddl_command_end
EXECUTE FUNCTION public.rls_auto_enable();


-- ============================================================
-- 2. SUPABASE-MANAGED EVENT TRIGGER INVENTORY
-- ============================================================

-- The following triggers were found in the recovered database.
-- They are documented here for reference only.
--
-- issue_graphql_placeholder
-- Event: sql_drop
-- Function: set_graphql_placeholder()
--
-- issue_pg_cron_access
-- Event: ddl_command_end
-- Function: grant_pg_cron_access()
--
-- issue_pg_graphql_access
-- Event: ddl_command_end
-- Function: grant_pg_graphql_access()
--
-- issue_pg_net_access
-- Event: ddl_command_end
-- Function: grant_pg_net_access()
--
-- pgrst_ddl_watch
-- Event: ddl_command_end
-- Function: pgrst_ddl_watch()
--
-- pgrst_drop_watch
-- Event: sql_drop
-- Function: pgrst_drop_watch()
--
-- These are managed by Supabase/PostgreSQL extensions.
-- Their definitions and ownership are not reconstructed here.


-- ============================================================
-- 3. EXTENSION INVENTORY
-- ============================================================

-- Recovered extensions:
--
-- pg_stat_statements  1.11  schema: extensions
-- pgcrypto            1.3   schema: extensions
-- plpgsql             1.0   schema: pg_catalog
-- supabase_vault      0.3.1 schema: vault
-- uuid-ossp           1.1   schema: extensions
--
-- Supabase-managed extensions should not be blindly recreated.
-- Verify availability and versions in the target environment.


-- ============================================================
-- 4. OTHER RECOVERY NOTES
-- ============================================================

-- No public views or materialized views were found.
-- No custom public enums, domains, composite types, or ranges
-- were found.
--
-- All 10 public tables had RLS enabled.
-- FORCE ROW LEVEL SECURITY was false.
-- No public RLS policies were found.
--
-- Supabase-managed roles are not recreated by this migration.
--
-- END OF EVENT TRIGGERS
