
# Prometheus X — Database Migrations

This directory contains the SQL migrations for the Prometheus X database.

## Migration Files

### 1. `20261219000000_initial_schema.sql`

Defines the initial database schema.

Includes seven public tables:

- `admin_login_challenges`
- `admin_sessions`
- `authorized_login_challenges`
- `authorized_reports`
- `authorized_users`
- `profiles`
- `user_roles`

Includes table definitions, relationships, constraints, defaults, and indexes.

### 2. `20261219000100_database_functions.sql`

Defines the custom PostgreSQL database functions:

- `consume_authorized_otp_challenge()`
- `is_authorized_email()`
- `rls_auto_enable()`

Includes function security settings and execution permissions.

### 3. `20261219000200_rls_event_trigger.sql`

Defines the custom database event trigger:

- `ensure_rls` — Automatically enables Row Level Security on newly created public tables.

## Database Security

- Row Level Security is enabled on all seven public tables.
- FORCE ROW LEVEL SECURITY is disabled.
- No public RLS policies are defined.

## Project Information

**Project:** Prometheus X  
**Database:** Supabase / PostgreSQL
