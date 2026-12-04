-- Taşeron Puantaj — 0023 Kurucu Dev Lab Veritabanı Temizlik & Sıfırlama RPC'leri

-- 1) Veritabanındaki veri kategorilerinin anlık satır sayılarını döndür
CREATE OR REPLACE FUNCTION public.founder_dev_data_counts(p_workspace_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_test_users integer := 0;
  v_real_workers integer := 0;
  v_shifts integer := 0;
  v_attendance integer := 0;
  v_shift_templates integer := 0;
  v_shuttles integer := 0;
  v_stop_requests integer := 0;
  v_chat_ann integer := 0;
  v_payment_batches integer := 0;
  v_abs_docs integer := 0;
  v_custom_stops integer := 0;
  v_logs integer := 0;
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  SELECT count(*)::integer INTO v_test_users
  FROM public.profiles
  WHERE is_test_user = true;

  SELECT count(*)::integer INTO v_real_workers
  FROM public.profiles
  WHERE system_role IN ('worker', 'driver') AND is_test_user = false;

  SELECT count(*)::integer INTO v_shifts
  FROM public.shift_instances
  WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

  SELECT count(*)::integer INTO v_attendance
  FROM public.attendance_records ar
  JOIN public.shift_instances si ON si.id = ar.shift_instance_id
  WHERE p_workspace_id IS NULL OR si.workspace_id = p_workspace_id;

  SELECT count(*)::integer INTO v_shift_templates
  FROM public.hr_shift_templates
  WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

  SELECT (
    (SELECT count(*) FROM public.shuttle_routes WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id) +
    (SELECT count(*) FROM public.shift_shuttle_trips sst
      JOIN public.shift_instances si ON si.id = sst.shift_instance_id
      WHERE p_workspace_id IS NULL OR si.workspace_id = p_workspace_id) +
    (SELECT count(*) FROM public.hr_route_templates WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id)
  )::integer INTO v_shuttles;

  SELECT count(*)::integer INTO v_stop_requests
  FROM public.stop_requests
  WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

  SELECT (
    (SELECT count(*) FROM public.chat_messages WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id) +
    (SELECT count(*) FROM public.announcements WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id)
  )::integer INTO v_chat_ann;

  SELECT count(*)::integer INTO v_payment_batches
  FROM public.hr_payment_batches
  WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

  SELECT (
    (SELECT count(*) FROM public.worker_absences) +
    (SELECT count(*) FROM public.worker_documents)
  )::integer INTO v_abs_docs;

  SELECT count(*)::integer INTO v_custom_stops
  FROM public.master_stops
  WHERE slug LIKE 'ozel_%';

  SELECT (
    (SELECT count(*) FROM public.notification_logs WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id) +
    (SELECT count(*) FROM public.audit_logs)
  )::integer INTO v_logs;

  RETURN jsonb_build_object(
    'test_users', v_test_users,
    'real_workers', v_real_workers,
    'shifts_and_attendance', v_shifts + v_attendance,
    'shifts', v_shifts,
    'attendance', v_attendance,
    'shift_templates', v_shift_templates,
    'shuttles_and_templates', v_shuttles,
    'stop_requests', v_stop_requests,
    'chat_and_announcements', v_chat_ann,
    'payment_batches', v_payment_batches,
    'absences_and_docs', v_abs_docs,
    'custom_stops', v_custom_stops,
    'logs', v_logs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_dev_data_counts(uuid) TO authenticated;

-- 2) Seçili kategorideki verileri güvenli şekilde tek seferde sil (Kurucu, İK, Fabrikalar ve 112 temel durak korunur)
CREATE OR REPLACE FUNCTION public.founder_dev_purge_data(
  p_target text,
  p_workspace_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_deleted integer := 0;
  v_part integer := 0;
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF p_target = 'test_users' THEN
    WITH del AS (
      DELETE FROM auth.users
      WHERE id IN (SELECT id FROM public.profiles WHERE is_test_user = true)
      RETURNING id
    )
    SELECT count(*)::integer INTO v_deleted FROM del;

  ELSIF p_target = 'real_workers' THEN
    WITH del AS (
      DELETE FROM auth.users
      WHERE id IN (
        SELECT id FROM public.profiles
        WHERE system_role IN ('worker', 'driver') AND is_test_user = false
      )
      RETURNING id
    )
    SELECT count(*)::integer INTO v_deleted FROM del;

  ELSIF p_target = 'shifts_and_attendance' THEN
    DELETE FROM public.shift_shuttle_trips sst
    USING public.shift_instances si
    WHERE sst.shift_instance_id = si.id
      AND (p_workspace_id IS NULL OR si.workspace_id = p_workspace_id);

    DELETE FROM public.attendance_records ar
    USING public.shift_instances si
    WHERE ar.shift_instance_id = si.id
      AND (p_workspace_id IS NULL OR si.workspace_id = p_workspace_id);
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    DELETE FROM public.hr_shift_template_skips
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.shift_instances
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

  ELSIF p_target = 'shift_templates' THEN
    DELETE FROM public.hr_shift_template_skips
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    UPDATE public.shift_instances
    SET template_id = NULL
    WHERE template_id IN (
      SELECT id FROM public.hr_shift_templates
      WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id
    );

    DELETE FROM public.hr_shift_templates
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

  ELSIF p_target = 'shuttles_and_templates' THEN
    DELETE FROM public.shift_shuttle_trips sst
    USING public.shift_instances si
    WHERE sst.shift_instance_id = si.id
      AND (p_workspace_id IS NULL OR si.workspace_id = p_workspace_id);
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    DELETE FROM public.hr_route_templates
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    DELETE FROM public.shuttle_routes
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

  ELSIF p_target = 'stop_requests' THEN
    DELETE FROM public.stop_requests
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

  ELSIF p_target = 'chat_and_announcements' THEN
    DELETE FROM public.chat_messages
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    DELETE FROM public.announcements
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

  ELSIF p_target = 'payment_batches' THEN
    DELETE FROM public.hr_payment_batches
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

  ELSIF p_target = 'absences_and_docs' THEN
    DELETE FROM public.worker_absences;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    DELETE FROM public.worker_documents;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

  ELSIF p_target = 'custom_stops' THEN
    UPDATE public.hr_worker_memberships
    SET primary_stop_id = NULL
    WHERE primary_stop_id IN (SELECT id FROM public.master_stops WHERE slug LIKE 'ozel_%');

    UPDATE public.hr_worker_memberships
    SET secondary_stop_id = NULL
    WHERE secondary_stop_id IN (SELECT id FROM public.master_stops WHERE slug LIKE 'ozel_%');

    UPDATE public.attendance_records
    SET override_stop_id = NULL
    WHERE override_stop_id IN (SELECT id FROM public.master_stops WHERE slug LIKE 'ozel_%');

    DELETE FROM public.master_stops
    WHERE slug LIKE 'ozel_%';
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

  ELSIF p_target = 'logs' THEN
    DELETE FROM public.notification_logs
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;
    GET DIAGNOSTICS v_part = ROW_COUNT;
    v_deleted := v_deleted + v_part;

    IF p_workspace_id IS NULL THEN
      DELETE FROM public.audit_logs;
      GET DIAGNOSTICS v_part = ROW_COUNT;
      v_deleted := v_deleted + v_part;
    END IF;

  ELSIF p_target = 'full_operational_reset' THEN
    DELETE FROM public.shift_shuttle_trips sst
    USING public.shift_instances si
    WHERE sst.shift_instance_id = si.id
      AND (p_workspace_id IS NULL OR si.workspace_id = p_workspace_id);

    DELETE FROM public.attendance_records ar
    USING public.shift_instances si
    WHERE ar.shift_instance_id = si.id
      AND (p_workspace_id IS NULL OR si.workspace_id = p_workspace_id);

    DELETE FROM public.hr_shift_template_skips
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.shift_instances
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.hr_shift_templates
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.hr_route_templates
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.shuttle_routes
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.stop_requests
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.chat_messages
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.announcements
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.hr_payment_batches
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    DELETE FROM public.notification_logs
    WHERE p_workspace_id IS NULL OR workspace_id = p_workspace_id;

    IF p_workspace_id IS NULL THEN
      DELETE FROM public.worker_absences;
      DELETE FROM public.worker_documents;
      DELETE FROM public.audit_logs;

      WITH del_users AS (
        DELETE FROM auth.users
        WHERE id IN (
          SELECT id FROM public.profiles
          WHERE is_test_user = true OR system_role IN ('worker', 'driver')
        )
        RETURNING id
      )
      SELECT count(*)::integer INTO v_part FROM del_users;
      v_deleted := v_deleted + v_part;

      UPDATE public.hr_worker_memberships
      SET primary_stop_id = NULL, secondary_stop_id = NULL
      WHERE primary_stop_id IN (SELECT id FROM public.master_stops WHERE slug LIKE 'ozel_%')
         OR secondary_stop_id IN (SELECT id FROM public.master_stops WHERE slug LIKE 'ozel_%');

      DELETE FROM public.master_stops WHERE slug LIKE 'ozel_%';
    END IF;
    v_deleted := greatest(v_deleted, 1);

  ELSE
    RAISE EXCEPTION 'Geçersiz temizleme hedefi: %', p_target;
  END IF;

  RETURN jsonb_build_object('target', p_target, 'deleted', v_deleted);
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_dev_purge_data(text, uuid) TO authenticated;
