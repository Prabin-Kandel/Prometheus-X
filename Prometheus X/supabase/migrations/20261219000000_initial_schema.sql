 
-- Prometheus X
-- Initial database schema
-- Reconstructed from the existing Supabase database.
-- Does not create or modify Supabase-managed schemas.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- =========================================================
-- 1. ADMIN LOGIN CHALLENGES
-- =========================================================

CREATE TABLE public.admin_login_challenges (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    email text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT admin_login_challenges_pkey PRIMARY KEY (id),
    CONSTRAINT admin_login_challenges_user_id_fkey
        FOREIGN KEY (user_id)
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    CONSTRAINT admin_login_challenges_attempts_check
        CHECK (attempts >= 0 AND attempts <= 5)
);

CREATE INDEX admin_login_challenges_expiry_idx
    ON public.admin_login_challenges (expires_at);

CREATE INDEX admin_login_challenges_user_created_idx
    ON public.admin_login_challenges (user_id, created_at DESC);

-- =========================================================
-- 2. ADMIN SESSIONS
-- =========================================================

CREATE TABLE public.admin_sessions (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,

    CONSTRAINT admin_sessions_pkey PRIMARY KEY (id),
    CONSTRAINT admin_sessions_user_id_fkey
        FOREIGN KEY (user_id)
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    CONSTRAINT admin_sessions_token_hash_key UNIQUE (token_hash)
);

CREATE INDEX admin_sessions_user_expiry_idx
    ON public.admin_sessions (user_id, expires_at DESC);

-- =========================================================
-- 3. AUTHORIZED LOGIN CHALLENGES
-- =========================================================

CREATE TABLE public.authorized_login_challenges (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    email text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT authorized_login_challenges_pkey PRIMARY KEY (id),
    CONSTRAINT authorized_login_challenges_user_id_fkey
        FOREIGN KEY (user_id)
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    CONSTRAINT authorized_login_challenges_attempts_check
        CHECK (attempts >= 0 AND attempts <= 5)
);

CREATE INDEX authorized_login_challenges_email_created_idx
    ON public.authorized_login_challenges (email, created_at DESC);

CREATE INDEX authorized_login_challenges_expiry_idx
    ON public.authorized_login_challenges (expires_at);

-- =========================================================
-- 4. AUTHORIZED REPORTS
-- =========================================================

CREATE TABLE public.authorized_reports (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    submitter_user_id uuid,
    submitter_name text NOT NULL,
    submitter_email text NOT NULL,
    category text NOT NULL,
    subject text NOT NULL,
    message text NOT NULL,
    status text NOT NULL DEFAULT 'new'::text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    resolved_at timestamptz,

    CONSTRAINT authorized_reports_pkey PRIMARY KEY (id),
    CONSTRAINT authorized_reports_submitter_user_id_fkey
        FOREIGN KEY (submitter_user_id)
        REFERENCES auth.users(id)
        ON DELETE SET NULL,
    CONSTRAINT authorized_reports_category_check
        CHECK (category IN (
            'Website issue',
            'Access issue',
            'Data issue',
            'Suggestion'
        )),
    CONSTRAINT authorized_reports_status_check
        CHECK (status IN ('new', 'reviewed', 'resolved'))
);

CREATE INDEX authorized_reports_created_at_idx
    ON public.authorized_reports (created_at DESC);

CREATE INDEX authorized_reports_status_created_idx
    ON public.authorized_reports (status, created_at DESC);

CREATE INDEX authorized_reports_submitter_idx
    ON public.authorized_reports (submitter_user_id, created_at DESC);

-- =========================================================
-- 5. AUTHORIZED USERS
-- =========================================================

CREATE TABLE public.authorized_users (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    email text NOT NULL,
    email_normalized text,
    label text NOT NULL DEFAULT ''::text,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'active'::text,
    approved_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT authorized_users_pkey PRIMARY KEY (id),
    CONSTRAINT authorized_users_created_by_fkey
        FOREIGN KEY (created_by)
        REFERENCES auth.users(id)
        ON DELETE RESTRICT,
    CONSTRAINT authorized_users_email_normalized_unique
        UNIQUE (email_normalized),
    CONSTRAINT authorized_users_email_normalized_check
        CHECK (
            email_normalized ~
            '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        ),
    CONSTRAINT authorized_users_label_check
        CHECK (char_length(label) <= 60),
    CONSTRAINT authorized_users_status_check
        CHECK (status IN ('active', 'inactive'))
);

CREATE INDEX authorized_users_created_at_idx
    ON public.authorized_users (created_at DESC);

-- =========================================================
-- 6. PROFILES
-- =========================================================

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    email text NOT NULL,
    status text NOT NULL DEFAULT 'pending'::text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT profiles_pkey PRIMARY KEY (id),
    CONSTRAINT profiles_id_fkey
        FOREIGN KEY (id)
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    CONSTRAINT profiles_status_check
        CHECK (status IN ('pending', 'active', 'suspended'))
);

-- =========================================================
-- 7. USER ROLES
-- =========================================================

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL,
    role text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT user_roles_pkey PRIMARY KEY (user_id),
    CONSTRAINT user_roles_user_id_fkey
        FOREIGN KEY (user_id)
        REFERENCES auth.users(id)
        ON DELETE CASCADE,
    CONSTRAINT user_roles_role_check
        CHECK (role IN ('admin', 'authorized_user'))
);

-- =========================================================
-- 8. ROW LEVEL SECURITY
-- =========================================================

ALTER TABLE public.admin_login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authorized_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
