
-- ============================================================
-- PROMETHEUS X MODULES
-- Database Recovery: Initial Schema
-- Reconstructed: 2026-12-19
--
-- IMPORTANT:
-- Recovery copy only. Do not execute against the live database.
-- ============================================================

-- 1. MODULES
CREATE TABLE public.px_modules (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL,
    module_code text NOT NULL,
    description text NOT NULL DEFAULT ''::text,
    status text NOT NULL DEFAULT 'inactive'::text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    location text NOT NULL DEFAULT ''::text,
    factors jsonb NOT NULL DEFAULT '[]'::jsonb,

    CONSTRAINT px_modules_pkey PRIMARY KEY (id),
    CONSTRAINT px_modules_module_code_key UNIQUE (module_code),
    CONSTRAINT px_modules_status_check
        CHECK (status IN ('draft', 'active', 'disabled', 'retired'))
);

-- 2. MODULE DEVICES
CREATE TABLE public.px_module_devices (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    module_id uuid NOT NULL,
    device_code text NOT NULL,
    credential_hash text NOT NULL,
    credential_version integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'active'::text,
    last_seen_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    latitude double precision,
    longitude double precision,
    gps_fix boolean NOT NULL DEFAULT false,
    location_updated_at timestamptz,

    CONSTRAINT px_module_devices_pkey PRIMARY KEY (id),
    CONSTRAINT px_module_devices_module_id_fkey
        FOREIGN KEY (module_id)
        REFERENCES public.px_modules(id)
        ON DELETE RESTRICT,
    CONSTRAINT px_module_devices_credential_version_check
        CHECK (credential_version >= 1),
    CONSTRAINT px_module_devices_latitude_check
        CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    CONSTRAINT px_module_devices_longitude_check
        CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    CONSTRAINT px_module_devices_status_check
        CHECK (status IN ('active', 'disabled', 'revoked'))
);

-- 3. MODULE MEASUREMENTS
CREATE TABLE public.px_module_measurements (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    module_id uuid NOT NULL,
    device_id uuid NOT NULL,
    event_id text NOT NULL,
    recorded_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_module_measurements_pkey PRIMARY KEY (id),
    CONSTRAINT px_module_measurements_device_id_event_id_key
        UNIQUE (device_id, event_id),
    CONSTRAINT px_module_measurements_device_id_fkey
        FOREIGN KEY (device_id)
        REFERENCES public.px_module_devices(id)
        ON DELETE RESTRICT,
    CONSTRAINT px_module_measurements_module_id_fkey
        FOREIGN KEY (module_id)
        REFERENCES public.px_modules(id)
        ON DELETE RESTRICT,
    CONSTRAINT px_module_measurements_event_id_check
        CHECK (length(event_id) BETWEEN 1 AND 100)
);

-- 4. SENSOR READINGS
CREATE TABLE public.px_sensor_readings (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    measurement_id uuid NOT NULL,
    factor text NOT NULL,
    value numeric NOT NULL,
    unit text NOT NULL DEFAULT ''::text,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_sensor_readings_pkey PRIMARY KEY (id),
    CONSTRAINT px_sensor_readings_measurement_id_factor_key
        UNIQUE (measurement_id, factor),
    CONSTRAINT px_sensor_readings_measurement_id_fkey
        FOREIGN KEY (measurement_id)
        REFERENCES public.px_module_measurements(id)
        ON DELETE CASCADE,
    CONSTRAINT px_sensor_readings_factor_check
        CHECK (factor ~ '^[a-z][a-z0-9_]{1,49}$'),
    CONSTRAINT px_sensor_readings_unit_check
        CHECK (length(unit) <= 32),
    CONSTRAINT px_sensor_readings_value_check
        CHECK (
            abs(value) <
            '10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000'::numeric
        )
);

-- 5. FIRE RISK
CREATE TABLE public.px_fire_risk (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    device_id uuid NOT NULL,
    measurement_id uuid,
    fire_probability numeric NOT NULL,
    risk_level text NOT NULL,
    prediction_status text NOT NULL,
    model_version text,
    predicted_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_fire_risk_pkey PRIMARY KEY (id),
    CONSTRAINT px_fire_risk_device_id_fkey
        FOREIGN KEY (device_id)
        REFERENCES public.px_module_devices(id),
    CONSTRAINT px_fire_risk_measurement_id_fkey
        FOREIGN KEY (measurement_id)
        REFERENCES public.px_module_measurements(id),
    CONSTRAINT px_fire_risk_fire_probability_check
        CHECK (fire_probability >= 0 AND fire_probability <= 100),
    CONSTRAINT px_fire_risk_risk_level_check
        CHECK (risk_level IN ('Low', 'Moderate', 'High', 'Critical'))
);

-- 6. MODULE ADMINS
CREATE TABLE public.px_module_admins (
    admin_id text NOT NULL,
    password_hash text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_module_admins_pkey PRIMARY KEY (admin_id)
);

-- 7. MODULE ADMIN SESSIONS
CREATE TABLE public.px_module_admin_sessions (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    admin_id text NOT NULL,
    token_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,

    CONSTRAINT px_module_admin_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT px_module_admin_sessions_token_hash_key UNIQUE (token_hash),
    CONSTRAINT px_module_admin_sessions_admin_id_fkey
        FOREIGN KEY (admin_id)
        REFERENCES public.px_module_admins(admin_id)
        ON DELETE CASCADE
);

-- 8. MODULE AUDIT LOG
CREATE TABLE public.px_module_audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY,
    admin_id text,
    event_type text NOT NULL,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_module_audit_log_pkey PRIMARY KEY (id)
);

-- 9. MODULE AUTH ATTEMPTS
CREATE TABLE public.px_module_auth_attempts (
    id bigint GENERATED ALWAYS AS IDENTITY,
    admin_id text NOT NULL,
    attempt_key text NOT NULL,
    succeeded boolean NOT NULL DEFAULT false,
    attempted_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT px_module_auth_attempts_pkey PRIMARY KEY (id)
);

-- 10. PUBLIC ACCESS REQUESTS
CREATE TABLE public.px_public_access_requests (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    name text NOT NULL,
    email text NOT NULL,
    purpose text NOT NULL,
    message text NOT NULL,
    status text NOT NULL DEFAULT 'pending'::text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by text,

    CONSTRAINT px_public_access_requests_pkey PRIMARY KEY (id),
    CONSTRAINT px_public_access_requests_email_check
        CHECK (char_length(email) BETWEEN 3 AND 254),
    CONSTRAINT px_public_access_requests_message_check
        CHECK (char_length(message) BETWEEN 1 AND 5000),
    CONSTRAINT px_public_access_requests_name_check
        CHECK (char_length(name) BETWEEN 1 AND 120),
    CONSTRAINT px_public_access_requests_purpose_check
        CHECK (char_length(purpose) BETWEEN 1 AND 200),
    CONSTRAINT px_public_access_requests_status_check
        CHECK (status IN ('pending', 'approved', 'rejected'))
);

-- END OF INITIAL SCHEMA
