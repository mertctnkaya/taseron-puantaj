-- Taşeron Puantaj — 0004 Tablo İzinleri ve Faz 2 RPC Fonksiyonları

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;

-- Çalışan Katılım Niyeti Gönderme RPC (Kontenjan/Waitlist + Çakışma Engeli + Geç İptal)
CREATE OR REPLACE FUNCTION public.submit_attendance_intent(
  p_shift_id uuid,
  p_intent text,
  p_reason text DEFAULT NULL,
  p_override_stop_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shift public.shift_instances%ROWTYPE;
  v_existing public.attendance_records%ROWTYPE;
  v_coming_count integer;
  v_final_intent text;
  v_next_waitlist_id uuid;
  v_conflict boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT * INTO v_shift FROM public.shift_instances WHERE id = p_shift_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vardiya bulunamadı.';
  END IF;

  IF v_shift.status IN ('closed', 'locked') THEN
    RAISE EXCEPTION 'Bu vardiya kapatılmış veya kilitlenmiştir.';
  END IF;

  IF NOT public.auth_is_workspace_worker(v_shift.workspace_id) THEN
    RAISE EXCEPTION 'Bu çalışma alanında aktif yetkiniz yok.';
  END IF;

  SELECT * INTO v_existing
  FROM public.attendance_records
  WHERE shift_instance_id = p_shift_id AND worker_id = auth.uid();

  v_final_intent := p_intent;

  IF p_intent = 'coming' THEN
    -- Aynı gün saat aralığı çakışan başka aktif vardiyada "coming" var mı?
    SELECT EXISTS (
      SELECT 1
      FROM public.attendance_records ar
      JOIN public.shift_instances si ON si.id = ar.shift_instance_id
      WHERE ar.worker_id = auth.uid()
        AND ar.shift_instance_id <> p_shift_id
        AND ar.intent_status = 'coming'
        AND si.shift_date = v_shift.shift_date
        AND coalesce(si.actual_start_time, si.planned_start_time) < coalesce(v_shift.actual_end_time, v_shift.planned_end_time)
        AND coalesce(si.actual_end_time, si.planned_end_time) > coalesce(v_shift.actual_start_time, v_shift.planned_start_time)
    ) INTO v_conflict;

    IF v_conflict THEN
      RAISE EXCEPTION 'Aynı gün saatleri çakışan başka bir vardiyada katılım kaydınız bulunuyor.';
    END IF;

    -- Kontenjan doluysa otomatik waitlist yap
    IF v_shift.quota IS NOT NULL THEN
      SELECT count(*) INTO v_coming_count
      FROM public.attendance_records
      WHERE shift_instance_id = p_shift_id
        AND intent_status = 'coming'
        AND worker_id <> auth.uid();

      IF v_coming_count >= v_shift.quota THEN
        v_final_intent := 'waitlist';
      END IF;
    END IF;
  ELSIF p_intent = 'not_coming' THEN
    -- Önceki durum coming iken son iptal saati geçtiyse late_cancelled olur
    IF FOUND AND v_existing.intent_status = 'coming' AND now() > v_shift.cancel_cutoff_at THEN
      v_final_intent := 'late_cancelled';
    END IF;
  END IF;

  INSERT INTO public.attendance_records (
    shift_instance_id, worker_id, intent_status, intent_reason, intent_updated_at, override_stop_id
  )
  VALUES (
    p_shift_id, auth.uid(), v_final_intent, p_reason, now(), p_override_stop_id
  )
  ON CONFLICT (shift_instance_id, worker_id) DO UPDATE SET
    intent_status = EXCLUDED.intent_status,
    intent_reason = EXCLUDED.intent_reason,
    intent_updated_at = now(),
    override_stop_id = coalesce(EXCLUDED.override_stop_id, attendance_records.override_stop_id);

  -- Eğer iptal edildiyse ve kota varsa sıradaki waitlist kişisini otomatik içeri al
  IF v_final_intent IN ('not_coming', 'late_cancelled') AND v_shift.quota IS NOT NULL THEN
    SELECT id INTO v_next_waitlist_id
    FROM public.attendance_records
    WHERE shift_instance_id = p_shift_id AND intent_status = 'waitlist'
    ORDER BY intent_updated_at ASC NULLS LAST
    LIMIT 1;

    IF v_next_waitlist_id IS NOT NULL THEN
      UPDATE public.attendance_records
      SET intent_status = 'coming', intent_updated_at = now()
      WHERE id = v_next_waitlist_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('intent_status', v_final_intent);
END;
$$;

-- Çalışanın bir İK firmasından ayrılması
CREATE OR REPLACE FUNCTION public.leave_hr_membership(p_membership_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.hr_worker_memberships
  SET status = 'left', is_currently_active = false
  WHERE id = p_membership_id AND worker_id = auth.uid();
END;
$$;
