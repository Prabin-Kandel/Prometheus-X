
-- Prometheus X
-- Custom database functions
-- Reconstructed from the existing Supabase database.

-- =========================================================
-- 1. CONSUME AUTHORIZED OTP CHALLENGE
-- =========================================================

CREATE OR REPLACE FUNCTION public.consume_authorized_otp_challenge(
    p_challenge_id uuid,
    p_code_hash text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    challenge public.authorized_login_challenges%rowtype;
BEGIN
    SELECT *
    INTO challenge
    FROM public.authorized_login_challenges
    WHERE id = p_challenge_id
    FOR UPDATE;

    IF NOT FOUND
       OR challenge.consumed_at IS NOT NULL
       OR challenge.expires_at <= now() THEN
        RETURN 'invalid';
    END IF;

    IF challenge.attempts >= 5 THEN
        RETURN 'too_many_attempts';
    END IF;

    IF challenge.code_hash <> p_code_hash THEN
        UPDATE public.authorized_login_challenges
        SET attempts = attempts + 1
        WHERE id = p_challenge_id;

        IF challenge.attempts + 1 >= 5 THEN
            RETURN 'too_many_attempts';
        END IF;

        RETURN 'incorrect';
    END IF;

    UPDATE public.authorized_login_challenges
    SET consumed_at = now()
    WHERE id = p_challenge_id;

    RETURN 'verified';
END;
$function$;

-- =========================================================
-- 2. CHECK AUTHORIZED EMAIL
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_authorized_email(
    p_email text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.authorized_users
        WHERE email_normalized = lower(btrim(p_email))
          AND status = 'active'
    );
$function$;

-- =========================================================
-- 3. AUTOMATIC RLS ENABLEMENT
-- =========================================================

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
RETURNS event_trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
    cmd record;
    tbl name;
BEGIN
    FOR cmd IN
        SELECT *
        FROM pg_event_trigger_ddl_commands()
        WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
          AND object_type IN ('table', 'partitioned table')
    LOOP
        IF cmd.schema_name IS NOT NULL
           AND cmd.schema_name IN ('public')
           AND cmd.schema_name NOT IN ('pg_catalog', 'information_schema')
           AND cmd.schema_name NOT LIKE 'pg_toast%'
           AND cmd.schema_name NOT LIKE 'pg_temp%' THEN

            BEGIN
                SELECT c.relname
                INTO tbl
                FROM pg_catalog.pg_class c
                WHERE c.oid = cmd.objid;

                EXECUTE format(
                    'alter table if exists %I.%I enable row level security',
                    cmd.schema_name,
                    tbl
                );

                RAISE LOG 'rls_auto_enable: enabled RLS on %',
                    cmd.object_identity;

            EXCEPTION
                WHEN OTHERS THEN
                    RAISE LOG 'rls_auto_enable: failed to enable RLS on %',
                        cmd.object_identity;
            END;
        ELSE
            RAISE LOG
                'rls_auto_enable: skip % (either system schema or not in enforced list: %.)',
                cmd.object_identity,
                cmd.schema_name;
        END IF;
    END LOOP;
END;
$function$;

-- =========================================================
-- 4. FUNCTION PERMISSIONS
-- =========================================================

REVOKE ALL ON FUNCTION
    public.consume_authorized_otp_challenge(uuid, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    public.consume_authorized_otp_challenge(uuid, text)
TO service_role;

REVOKE ALL ON FUNCTION
    public.is_authorized_email(text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
    public.is_authorized_email(text)
TO anon, authenticated;
