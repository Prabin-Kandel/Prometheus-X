
-- ============================================================
-- PROMETHEUS X MODULES
-- Database Recovery: Indexes and Security
-- Reconstructed: 2026-12-19
--
-- Recovery copy only. Do not execute on the live database.
-- ============================================================

-- ============================================================
-- 1. INDEXES
-- ============================================================

-- px_fire_risk
CREATE INDEX idx_px_fire_risk_device
ON public.px_fire_risk (device_id);

CREATE INDEX idx_px_fire_risk_predicted_at
ON public.px_fire_risk (predicted_at DESC);


-- px_module_admin_sessions
CREATE INDEX px_module_sessions_admin_idx
ON public.px_module_admin_sessions (admin_id);

CREATE INDEX px_module_sessions_expiry_idx
ON public.px_module_admin_sessions (expires_at);


-- px_module_auth_attempts
CREATE INDEX px_module_attempts_lookup_idx
ON public.px_module_auth_attempts (attempt_key, attempted_at DESC);


-- px_module_devices
CREATE UNIQUE INDEX px_module_devices_code_normalized_uidx
ON public.px_module_devices (upper(btrim(device_code)));

CREATE INDEX px_module_devices_module_idx
ON public.px_module_devices (module_id);


-- px_module_measurements
CREATE INDEX px_module_measurements_module_time_idx
ON public.px_module_measurements (module_id, recorded_at DESC);


-- px_modules
CREATE UNIQUE INDEX px_modules_code_normalized_uidx
ON public.px_modules (upper(btrim(module_code)));

CREATE UNIQUE INDEX px_modules_name_normalized_uidx
ON public.px_modules (lower(btrim(name)));


-- px_public_access_requests
CREATE INDEX px_public_access_requests_email_created_idx
ON public.px_public_access_requests (lower(email), created_at DESC);

CREATE INDEX px_public_access_requests_status_created_idx
ON public.px_public_access_requests (status, created_at DESC);


-- px_sensor_readings
CREATE INDEX px_sensor_readings_measurement_idx
ON public.px_sensor_readings (measurement_id);


-- ============================================================
-- 2. ROW LEVEL SECURITY
-- ============================================================

-- All 10 recovered tables had RLS enabled.
-- FORCE ROW LEVEL SECURITY was false on all tables.
-- No public RLS policies were found.

ALTER TABLE public.px_fire_risk
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_admin_sessions
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_admins
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_audit_log
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_auth_attempts
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_devices
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_module_measurements
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_modules
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_public_access_requests
    ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.px_sensor_readings
    ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 3. TABLE PERMISSIONS
-- ============================================================

-- Preserve the recovered postgres permissions.

GRANT ALL PRIVILEGES ON TABLE
    public.px_fire_risk,
    public.px_module_admin_sessions,
    public.px_module_admins,
    public.px_module_audit_log,
    public.px_module_auth_attempts,
    public.px_module_devices,
    public.px_module_measurements,
    public.px_modules,
    public.px_public_access_requests,
    public.px_sensor_readings
TO postgres;


-- service_role permissions

GRANT INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE
ON TABLE public.px_fire_risk
TO service_role;

GRANT REFERENCES, TRIGGER, TRUNCATE
ON TABLE
    public.px_module_admin_sessions,
    public.px_module_admins,
    public.px_module_audit_log,
    public.px_module_auth_attempts,
    public.px_sensor_readings
TO service_role;

GRANT INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE
ON TABLE public.px_module_devices
TO service_role;

GRANT INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE
ON TABLE
    public.px_module_measurements,
    public.px_modules,
    public.px_public_access_requests
TO service_role;


-- anon and authenticated permissions recovered on px_fire_risk only.
GRANT REFERENCES, TRIGGER, TRUNCATE
ON TABLE public.px_fire_risk
TO anon, authenticated;


-- ============================================================
-- 4. IDENTITY SEQUENCE PERMISSIONS
-- ============================================================

-- Identity sequences were owned by postgres.
-- No additional sequence grants were recovered.
-- Identity sequences are created automatically by their tables.

-- END OF INDEXES AND SECURITY
