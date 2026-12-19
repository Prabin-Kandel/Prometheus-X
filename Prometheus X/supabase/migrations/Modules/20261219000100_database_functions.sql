
-- ============================================================
-- PROMETHEUS X MODULES
-- Database Recovery: Database Functions
-- Reconstructed: 2026-12-19
--
-- Recovery copy only. Do not execute on the live database.
-- ============================================================

-- 1. Store module measurement and sensor readings
CREATE OR REPLACE FUNCTION public.px_store_measurement(
    p_module_id uuid,
    p_device_id uuid,
    p_event_id text,
    p_recorded_at timestamp with time zone,
    p_readings jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_measurement_id uuid;
    v_inserted integer := 0;
    v_item jsonb;
BEGIN
    IF p_module_id IS NULL
       OR p_device_id IS NULL
       OR p_event_id IS NULL
       OR length(p_event_id) > 120 THEN
        RAISE EXCEPTION 'Invalid measurement identity';
    END IF;

    IF jsonb_typeof(p_readings) <> 'array'
       OR jsonb_array_length(p_readings) < 1
       OR jsonb_array_length(p_readings) > 30 THEN
        RAISE EXCEPTION 'Readings must be an array of 1 to 30 values';
    END IF;

    -- Re-check active device and module inside the transaction.
    IF NOT EXISTS (
        SELECT 1
        FROM public.px_module_devices d
        JOIN public.px_modules m ON m.id = d.module_id
        WHERE d.id = p_device_id
          AND d.module_id = p_module_id
          AND d.status = 'active'
          AND m.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Device or parent module is not active';
    END IF;

    INSERT INTO public.px_module_measurements (
        module_id,
        device_id,
        event_id,
        recorded_at,
        received_at
    )
    VALUES (
        p_module_id,
        p_device_id,
        p_event_id,
        p_recorded_at,
        now()
    )
    ON CONFLICT (device_id, event_id) DO NOTHING
    RETURNING id INTO v_measurement_id;

    IF v_measurement_id IS NULL THEN
        RETURN jsonb_build_object(
            'duplicate', true,
            'inserted', 0
        );
    END IF;

    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_readings)
    LOOP
        IF COALESCE(v_item->>'factor', '') = ''
           OR (v_item->>'value') IS NULL
           OR (v_item->>'value') !~ '^-?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$' THEN
            RAISE EXCEPTION 'Invalid reading factor or numeric value';
        END IF;

        INSERT INTO public.px_sensor_readings (
            measurement_id,
            factor,
            value,
            unit
        )
        VALUES (
            v_measurement_id,
            v_item->>'factor',
            (v_item->>'value')::numeric,
            LEFT(COALESCE(v_item->>'unit', ''), 32)
        );

        v_inserted := v_inserted + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'duplicate', false,
        'measurement_id', v_measurement_id,
        'inserted', v_inserted
    );
END;
$function$;


-- 2. Automatically enable RLS on newly created public tables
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
        WHERE command_tag IN (
            'CREATE TABLE',
            'CREATE TABLE AS',
            'SELECT INTO'
        )
        AND object_type IN ('table', 'partitioned table')
    LOOP
        IF cmd.schema_name IS NOT NULL
           AND cmd.schema_name IN ('public')
           AND cmd.schema_name NOT IN (
               'pg_catalog',
               'information_schema'
           )
           AND cmd.schema_name NOT LIKE 'pg_toast%'
           AND cmd.schema_name NOT LIKE 'pg_temp%' THEN

            BEGIN
                SELECT c.relname
                INTO tbl
                FROM pg_catalog.pg_class c
                WHERE c.oid = cmd.objid;

                EXECUTE format(
                    'ALTER TABLE IF EXISTS %I.%I ENABLE ROW LEVEL SECURITY',
                    cmd.schema_name,
                    tbl
                );

                RAISE LOG
                    'rls_auto_enable: enabled RLS on %',
                    cmd.object_identity;

            EXCEPTION
                WHEN OTHERS THEN
                    RAISE LOG
                        'rls_auto_enable: failed to enable RLS on %',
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


-- 3. Function execution permissions
-- Recovered ACL: postgres and service_role only.
REVOKE ALL ON FUNCTION public.px_store_measurement(
    uuid, uuid, text, timestamptz, jsonb
) FROM PUBLIC;

REVOKE ALL ON FUNCTION public.px_store_measurement(
    uuid, uuid, text, timestamptz, jsonb
) FROM anon, authenticated;

GRANT EXECUTE ON FUNCTION public.px_store_measurement(
    uuid, uuid, text, timestamptz, jsonb
) TO postgres, service_role;

-- rls_auto_enable retains its recovered default ACL.
-- Its event-trigger execution is managed by PostgreSQL.

-- END OF DATABASE FUNCTIONS
