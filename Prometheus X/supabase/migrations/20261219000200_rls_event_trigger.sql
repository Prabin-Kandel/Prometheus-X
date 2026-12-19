
-- Prometheus X
-- Automatic Row Level Security event trigger
-- Reconstructed from the existing Supabase database.

-- The function public.rls_auto_enable()
-- must exist before this migration is applied.

CREATE EVENT TRIGGER ensure_rls
ON ddl_command_end
EXECUTE FUNCTION public.rls_auto_enable();

ALTER EVENT TRIGGER ensure_rls ENABLE;
