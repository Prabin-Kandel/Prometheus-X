
# Prometheus X Modules — Database Migrations

This directory contains the SQL migrations for the Prometheus X Modules database.

## Migration Files

### 1. `20261219000000_initial_schema.sql`

Defines the initial database schema.

Includes ten public tables:

- `px_modules`
- `px_module_devices`
- `px_module_measurements`
- `px_sensor_readings`
- `px_fire_risk`
- `px_module_admins`
- `px_module_admin_sessions`
- `px_module_audit_log`
- `px_module_auth_attempts`
- `px_public_access_requests`

Includes column definitions, defaults, primary keys, foreign keys, unique constraints, and CHECK constraints.

### 2. `20261219000100_database_functions.sql`

Defines the custom PostgreSQL functions:

- `px_store_measurement()` — Validates and stores hardware measurements and sensor readings.
- `rls_auto_enable()` — Automatically enables Row Level Security on newly created public tables.

Includes function security settings and execution permissions.

### 3. `20261219000200_indexes_and_security.sql`

Defines additional database indexes and security permissions.

Includes:
- Device and module lookup indexes.
- Measurement and sensor-reading indexes.
- Fire-risk indexes.
- Authentication and session indexes.
- Normalized unique indexes.
- RLS configuration for all ten tables.
- Database role permissions.

### 4. `20261219000300_event_triggers.sql`

Defines the custom database event trigger:

- `ensure_rls` — Automatically enables RLS on newly created public tables.

Also documents Supabase-managed event triggers and database extensions.

## Database Security

- Row Level Security is enabled on all ten public tables.
- FORCE ROW LEVEL SECURITY is disabled.
- No public RLS policies are defined.
- Measurement storage function execution is restricted to authorized database roles.

## Project Information

**Project:** Prometheus X Modules  
**Database:** Supabase / PostgreSQL
