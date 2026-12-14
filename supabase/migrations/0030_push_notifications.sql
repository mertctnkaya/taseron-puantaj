-- Taşeron Puantaj — 0030 Firebase Cloud Messaging (FCM HTTP v1) Web Push Bildirimleri

ALTER TABLE public.device_tokens
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_device_tokens_profile_active
  ON public.device_tokens (profile_id)
  WHERE is_active = true;

-- Giriş yapmış kullanıcının cihaz FCM tokenını güvenli biçimde kaydeder / günceller
CREATE OR REPLACE FUNCTION public.upsert_device_token(
  p_token text,
  p_platform text DEFAULT 'web',
  p_user_agent text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
  v_platform text := lower(trim(coalesce(p_platform, 'web')));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF length(v_token) < 10 OR length(v_token) > 4096 THEN
    RAISE EXCEPTION 'Geçersiz bildirim token değeri.';
  END IF;

  IF v_platform NOT IN ('web', 'android', 'ios') THEN
    RAISE EXCEPTION 'Geçersiz platform değeri.';
  END IF;

  INSERT INTO public.device_tokens (
    profile_id,
    fcm_token,
    platform,
    user_agent,
    is_active,
    created_at,
    updated_at,
    last_seen_at
  )
  VALUES (
    v_uid,
    v_token,
    v_platform,
    left(nullif(trim(coalesce(p_user_agent, '')), ''), 400),
    true,
    now(),
    now(),
    now()
  )
  ON CONFLICT (fcm_token) DO UPDATE SET
    profile_id = EXCLUDED.profile_id,
    platform = EXCLUDED.platform,
    user_agent = EXCLUDED.user_agent,
    is_active = true,
    updated_at = now(),
    last_seen_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_device_token(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_device_token(text, text, text) TO authenticated;

-- Çıkış yapıldığında veya bildirim kapatıldığında yalnızca kendi cihaz tokenını pasife alır
CREATE OR REPLACE FUNCTION public.deactivate_device_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
BEGIN
  IF v_uid IS NULL OR v_token = '' THEN
    RETURN;
  END IF;

  UPDATE public.device_tokens
  SET
    is_active = false,
    updated_at = now()
  WHERE profile_id = v_uid
    AND fcm_token = v_token;
END;
$$;

REVOKE ALL ON FUNCTION public.deactivate_device_token(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deactivate_device_token(text) TO authenticated;

-- Edge Function (service_role) için sunucu tarafı yetki doğrulama + alıcı token çözümleyici
CREATE OR REPLACE FUNCTION public.resolve_push_targets(
  p_caller_id uuid,
  p_event text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_super_admin boolean := false;
  v_caller_norm_phone text;
  v_recipient_ids uuid[] := ARRAY[]::uuid[];
  v_tokens text[] := ARRAY[]::text[];
  v_title text;
  v_body text;
  v_url text := '/';
  v_tag text := 'taseron-puantaj';
BEGIN
  IF p_caller_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'Kimlik doğrulaması gerekli.');
  END IF;

  SELECT
    (p.system_role = 'super_admin' AND p.is_active = true),
    public.normalize_tr_phone_digits(p.phone)
  INTO v_is_super_admin, v_caller_norm_phone
  FROM public.profiles p
  WHERE p.id = p_caller_id
    AND p.is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'error', 'Aktif kullanıcı profili bulunamadı.');
  END IF;

  IF p_event = 'test_self' THEN
    v_recipient_ids := ARRAY[p_caller_id];
    v_title := 'Test Bildirimi';
    v_body := 'Taşeron Puantaj anlık bildirimleri bu cihazda aktif.';
    v_url := '/';
    v_tag := 'test-push';

  ELSIF p_event = 'driver_delay' THEN
    DECLARE
      v_trip_id uuid := NULLIF(trim(coalesce(p_payload->>'trip_id', '')), '')::uuid;
      v_delay_minutes integer := greatest(0, least(180, coalesce((p_payload->>'delay_minutes')::integer, 0)));
      v_note text := NULLIF(trim(coalesce(p_payload->>'note', '')), '');
      v_hr_org_id uuid;
      v_workspace_id uuid;
      v_route_id uuid;
      v_shift_instance_id uuid;
      v_shift_date date;
      v_planned_start time;
      v_trip_direction text;
      v_route_name text;
      v_driver_profile_id uuid;
      v_driver_phone text;
      v_is_hr boolean := false;
    BEGIN
      IF v_trip_id IS NULL OR v_delay_minutes <= 0 THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Geçerli sefer ve gecikme süresi gerekli.');
      END IF;

      SELECT
        t.workspace_id,
        t.route_id,
        t.shift_instance_id,
        coalesce(t.trip_direction, 'arrival'),
        fhl.hr_org_id,
        si.shift_date,
        si.planned_start_time,
        sr.name,
        sr.driver_profile_id,
        sr.driver_phone
      INTO
        v_workspace_id,
        v_route_id,
        v_shift_instance_id,
        v_trip_direction,
        v_hr_org_id,
        v_shift_date,
        v_planned_start,
        v_route_name,
        v_driver_profile_id,
        v_driver_phone
      FROM public.shift_shuttle_trips t
      JOIN public.shuttle_routes sr ON sr.id = t.route_id
      JOIN public.shift_instances si ON si.id = t.shift_instance_id
      JOIN public.factory_hr_links fhl ON fhl.id = t.workspace_id
      WHERE t.id = v_trip_id;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Sefer kaydı bulunamadı.');
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.hr_members hm
        WHERE hm.hr_org_id = v_hr_org_id
          AND hm.profile_id = p_caller_id
          AND hm.is_active = true
      ) INTO v_is_hr;

      IF NOT v_is_super_admin
         AND NOT v_is_hr
         AND v_driver_profile_id IS DISTINCT FROM p_caller_id
         AND (
           v_caller_norm_phone IS NULL
           OR public.normalize_tr_phone_digits(v_driver_phone) IS DISTINCT FROM v_caller_norm_phone
         ) THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Bu sefere gecikme bildirimi gönderme yetkiniz yok.');
      END IF;

      SELECT coalesce(array_agg(DISTINCT a.worker_id), ARRAY[]::uuid[])
      INTO v_recipient_ids
      FROM public.attendance_records a
      JOIN public.shift_instances asi ON asi.id = a.shift_instance_id
      LEFT JOIN public.hr_worker_memberships wm
        ON wm.worker_id = a.worker_id
       AND wm.hr_org_id = v_hr_org_id
       AND wm.status = 'active'
      WHERE a.intent_status = 'coming'
        AND (
          (
            v_trip_direction = 'arrival'
            AND asi.workspace_id = v_workspace_id
            AND asi.shift_date = v_shift_date
            AND asi.planned_start_time = v_planned_start
            AND coalesce(a.assigned_shuttle_route_id, wm.assigned_shuttle_route_id) = v_route_id
          )
          OR (
            v_trip_direction = 'departure'
            AND a.shift_instance_id = v_shift_instance_id
            AND a.departure_shuttle_route_id = v_route_id
          )
        );

      v_title := 'Servis Gecikme Duyurusu';
      v_body := format(
        '%s: +%s dk gecikme%s',
        coalesce(v_route_name, 'Servis'),
        v_delay_minutes,
        CASE WHEN v_note IS NOT NULL THEN ' • ' || left(v_note, 120) ELSE '' END
      );
      v_url := '/worker/shuttle';
      v_tag := 'driver-delay-' || v_trip_id::text;
    END;

  ELSIF p_event = 'membership_reviewed' THEN
    DECLARE
      v_membership_ids uuid[];
      v_action text := lower(trim(coalesce(p_payload->>'action', '')));
      v_unauthorized_count integer := 0;
      v_org_name text;
    BEGIN
      IF v_action NOT IN ('approve', 'reject') THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Geçersiz üyelik inceleme işlemi.');
      END IF;

      SELECT coalesce(array_agg(elem::uuid), ARRAY[]::uuid[])
      INTO v_membership_ids
      FROM jsonb_array_elements_text(coalesce(p_payload->'membership_ids', '[]'::jsonb)) AS elem;

      IF coalesce(array_length(v_membership_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Üyelik kimliği belirtilmedi.');
      END IF;

      IF NOT v_is_super_admin THEN
        SELECT count(*)
        INTO v_unauthorized_count
        FROM (
          SELECT DISTINCT m.hr_org_id
          FROM public.hr_worker_memberships m
          WHERE m.id = ANY(v_membership_ids)
        ) req
        WHERE NOT EXISTS (
          SELECT 1 FROM public.hr_members hm
          WHERE hm.hr_org_id = req.hr_org_id
            AND hm.profile_id = p_caller_id
            AND hm.is_active = true
        );

        IF v_unauthorized_count > 0 THEN
          RETURN jsonb_build_object('allowed', false, 'error', 'Bu üyelikler için bildirim yetkiniz yok.');
        END IF;
      END IF;

      SELECT
        coalesce(array_agg(DISTINCT m.worker_id), ARRAY[]::uuid[]),
        max(ho.name)
      INTO v_recipient_ids, v_org_name
      FROM public.hr_worker_memberships m
      JOIN public.hr_organizations ho ON ho.id = m.hr_org_id
      WHERE m.id = ANY(v_membership_ids);

      IF v_action = 'approve' THEN
        v_title := 'İK Üyeliğiniz Onaylandı';
        v_body := format('%s katılım talebiniz onaylandı. Vardiyaları görüntüleyebilirsiniz.', coalesce(v_org_name, 'İK firmanız'));
      ELSE
        v_title := 'İK Başvurunuz Güncellendi';
        v_body := format('%s katılım başvurunuz onaylanmadı.', coalesce(v_org_name, 'İK firması'));
      END IF;
      v_url := '/worker';
      v_tag := 'membership-review';
    END;

  ELSIF p_event = 'shift_created' THEN
    DECLARE
      v_shift_id uuid := NULLIF(trim(coalesce(p_payload->>'shift_id', '')), '')::uuid;
      v_hr_org_id uuid;
      v_workspace_id uuid;
      v_factory_name text;
      v_shift_title text;
      v_shift_date date;
      v_start_time time;
      v_is_hr boolean := false;
    BEGIN
      IF v_shift_id IS NULL THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Vardiya kimliği gerekli.');
      END IF;

      SELECT
        si.workspace_id,
        fhl.hr_org_id,
        f.name,
        si.title,
        si.shift_date,
        si.planned_start_time
      INTO
        v_workspace_id,
        v_hr_org_id,
        v_factory_name,
        v_shift_title,
        v_shift_date,
        v_start_time
      FROM public.shift_instances si
      JOIN public.factory_hr_links fhl ON fhl.id = si.workspace_id
      JOIN public.factories f ON f.id = fhl.factory_id
      WHERE si.id = v_shift_id;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Vardiya kaydı bulunamadı.');
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.hr_members hm
        WHERE hm.hr_org_id = v_hr_org_id
          AND hm.profile_id = p_caller_id
          AND hm.is_active = true
      ) INTO v_is_hr;

      IF NOT v_is_super_admin AND NOT v_is_hr THEN
        RETURN jsonb_build_object('allowed', false, 'error', 'Bu vardiya için bildirim gönderme yetkiniz yok.');
      END IF;

      SELECT coalesce(array_agg(DISTINCT m.worker_id), ARRAY[]::uuid[])
      INTO v_recipient_ids
      FROM public.hr_worker_memberships m
      WHERE m.hr_org_id = v_hr_org_id
        AND m.status = 'active'
        AND (m.assigned_workspace_id IS NULL OR m.assigned_workspace_id = v_workspace_id);

      v_title := 'Yeni Vardiya Açıldı';
      v_body := format(
        '%s • %s (%s %s)',
        coalesce(v_factory_name, 'Fabrika'),
        coalesce(v_shift_title, 'Vardiya'),
        to_char(v_shift_date, 'DD.MM.YYYY'),
        to_char(v_start_time, 'HH24:MI')
      );
      v_url := '/worker';
      v_tag := 'shift-' || v_shift_id::text;
    END;

  ELSE
    RETURN jsonb_build_object('allowed', false, 'error', 'Desteklenmeyen bildirim olayı.');
  END IF;

  IF coalesce(array_length(v_recipient_ids, 1), 0) > 0 THEN
    SELECT coalesce(array_agg(DISTINCT dt.fcm_token), ARRAY[]::text[])
    INTO v_tokens
    FROM public.device_tokens dt
    WHERE dt.profile_id = ANY(v_recipient_ids)
      AND dt.is_active = true;
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'title', v_title,
    'body', v_body,
    'url', v_url,
    'tag', v_tag,
    'tokens', to_jsonb(coalesce(v_tokens, ARRAY[]::text[]))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_push_targets(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_push_targets(uuid, text, jsonb) TO service_role;
