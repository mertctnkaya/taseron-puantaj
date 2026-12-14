-- Taşeron Puantaj — 0028 Çekirdek Güvenlik Sertleştirme, Davet Kodu Kontrolü, İK Üyelik Onayı & Rate Limiting

-- 1. İK Davet Kodu Kontrol & Üyelik Onay Alanları
ALTER TABLE public.hr_organizations
  ADD COLUMN IF NOT EXISTS invite_code_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS invite_code_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS require_member_approval boolean NOT NULL DEFAULT true;

-- 2. hr_worker_memberships.status içine 'pending_approval' ekle
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'hr_worker_memberships'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%status%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.hr_worker_memberships DROP CONSTRAINT %I', v_conname);
  END IF;
END $$;

ALTER TABLE public.hr_worker_memberships
  ADD CONSTRAINT hr_worker_memberships_status_check
  CHECK (status IN ('pending_approval', 'active', 'left', 'removed', 'blacklisted'));

-- 3. PostgreSQL Rate Limit Altyapısı (RLS ile doğrudan erişime tamamen kapalı)
CREATE TABLE IF NOT EXISTS public.rpc_rate_limits (
  id bigserial PRIMARY KEY,
  bucket text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rpc_rate_limits_bucket_time
  ON public.rpc_rate_limits (bucket, created_at DESC);

ALTER TABLE public.rpc_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.enforce_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cutoff timestamptz := now() - make_interval(secs => greatest(1, p_window_seconds));
  v_count integer;
BEGIN
  DELETE FROM public.rpc_rate_limits
  WHERE bucket = p_bucket
    AND created_at < v_cutoff;

  SELECT count(*)::integer INTO v_count
  FROM public.rpc_rate_limits
  WHERE bucket = p_bucket
    AND created_at >= v_cutoff;

  IF v_count >= p_limit THEN
    RAISE EXCEPTION 'Çok fazla istek gönderdiniz. Lütfen biraz bekleyip tekrar deneyin.';
  END IF;

  INSERT INTO public.rpc_rate_limits (bucket, created_at)
  VALUES (p_bucket, now());
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;

-- 4. Anon kullanıcı tarama açığını (check_registration_available) kapat
REVOKE EXECUTE ON FUNCTION public.check_registration_available(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.check_registration_available(text, text) FROM PUBLIC;

-- 5. join_hr_by_code: Rate Limit + Davet Kodu Açık/Süre Kontrolü + İK Onay Akışı (pending_approval)
CREATE OR REPLACE FUNCTION public.join_hr_by_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org public.hr_organizations%ROWTYPE;
  v_existing public.hr_worker_memberships%ROWTYPE;
  v_default_ws uuid;
  v_membership_id uuid;
  v_target_status text;
  v_has_other_active boolean := false;
  v_make_active boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  PERFORM public.enforce_rate_limit('join_hr:' || v_uid::text, 8, 900);

  SELECT * INTO v_org
  FROM public.hr_organizations
  WHERE upper(invite_code) = upper(trim(coalesce(p_invite_code, '')))
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Geçersiz veya aktif olmayan İK davet kodu.';
  END IF;

  IF v_org.invite_code_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Bu İK firmasının davet kodu şu anda geçici olarak kapatılmıştır.';
  END IF;

  IF v_org.invite_code_expires_at IS NOT NULL AND v_org.invite_code_expires_at <= now() THEN
    RAISE EXCEPTION 'Bu davet kodunun süresi dolmuştur. Lütfen İK yöneticinizden güncel kodu isteyin.';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_worker_memberships
  WHERE hr_org_id = v_org.id AND worker_id = v_uid;

  IF FOUND AND v_existing.status = 'blacklisted' THEN
    RAISE EXCEPTION 'Bu İK firmasına katılım yetkiniz bulunmamaktadır.';
  END IF;

  IF FOUND AND v_existing.status = 'pending_approval' THEN
    RETURN jsonb_build_object(
      'membership_id', v_existing.id,
      'hr_org_id', v_org.id,
      'hr_org_name', v_org.name,
      'assigned_workspace_id', v_existing.assigned_workspace_id,
      'status', 'pending_approval'
    );
  END IF;

  SELECT id INTO v_default_ws
  FROM public.factory_hr_links
  WHERE hr_org_id = v_org.id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  v_target_status := CASE
    WHEN v_org.require_member_approval IS TRUE THEN 'pending_approval'
    ELSE 'active'
  END;

  IF v_target_status = 'pending_approval' THEN
    INSERT INTO public.hr_worker_memberships (
      hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status
    )
    VALUES (v_org.id, v_uid, v_default_ws, false, 'pending_approval')
    ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
      status = 'pending_approval',
      is_currently_active = false,
      assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws),
      updated_at = now()
    RETURNING id INTO v_membership_id;
  ELSE
    UPDATE public.hr_worker_memberships
    SET is_currently_active = false
    WHERE worker_id = v_uid AND is_currently_active = true;

    INSERT INTO public.hr_worker_memberships (
      hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status
    )
    VALUES (v_org.id, v_uid, v_default_ws, true, 'active')
    ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
      status = 'active',
      is_currently_active = true,
      assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws),
      updated_at = now()
    RETURNING id INTO v_membership_id;
  END IF;

  RETURN jsonb_build_object(
    'membership_id', v_membership_id,
    'hr_org_id', v_org.id,
    'hr_org_name', v_org.name,
    'assigned_workspace_id', v_default_ws,
    'status', v_target_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_hr_by_code(text) TO authenticated;

-- 6. İK Üyelik Onay / Reddet RPC (Tekli & Toplu)
CREATE OR REPLACE FUNCTION public.hr_review_worker_memberships(
  p_membership_ids uuid[],
  p_action text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mem public.hr_worker_memberships%ROWTYPE;
  v_has_other_active boolean;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Geçersiz onay işlemi.';
  END IF;

  IF p_membership_ids IS NULL OR array_length(p_membership_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_mem IN
    SELECT *
    FROM public.hr_worker_memberships
    WHERE id = ANY(p_membership_ids)
  LOOP
    IF NOT public.auth_is_super_admin() AND NOT EXISTS (
      SELECT 1
      FROM public.hr_members hm
      WHERE hm.hr_org_id = v_mem.hr_org_id
        AND hm.profile_id = v_uid
        AND hm.is_active = true
        AND hm.role IN ('org_owner', 'hr_manager')
    ) THEN
      RAISE EXCEPTION 'Bu üyeliği onaylama veya reddetme yetkiniz yok.';
    END IF;

    IF p_action = 'approve' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.hr_worker_memberships other
        WHERE other.worker_id = v_mem.worker_id
          AND other.id <> v_mem.id
          AND other.is_currently_active = true
          AND other.status = 'active'
      ) INTO v_has_other_active;

      UPDATE public.hr_worker_memberships
      SET
        status = 'active',
        is_currently_active = NOT v_has_other_active,
        updated_at = now()
      WHERE id = v_mem.id;
    ELSE
      UPDATE public.hr_worker_memberships
      SET
        status = 'removed',
        is_currently_active = false,
        updated_at = now()
      WHERE id = v_mem.id;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_review_worker_memberships(uuid[], text) TO authenticated;

-- 7. İK Davet Kodu Ayarlarını Güncelleme RPC
CREATE OR REPLACE FUNCTION public.hr_update_invite_settings(
  p_hr_org_id uuid,
  p_invite_code text,
  p_enabled boolean,
  p_expires_at timestamptz DEFAULT NULL,
  p_require_approval boolean DEFAULT true
)
RETURNS public.hr_organizations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_invite_code, '')));
  v_row public.hr_organizations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF NOT public.auth_is_super_admin() AND NOT public.auth_is_hr_org_owner(p_hr_org_id) THEN
    RAISE EXCEPTION 'Davet kodu ayarlarını yalnızca İK Firma Sahibi değiştirebilir.';
  END IF;

  IF v_code !~ '^[A-Z0-9-]{4,24}$' THEN
    RAISE EXCEPTION 'Davet kodu 4–24 karakter arası yalnızca büyük harf, rakam ve tire (-) içermelidir.';
  END IF;

  UPDATE public.hr_organizations
  SET
    invite_code = v_code,
    invite_code_enabled = coalesce(p_enabled, true),
    invite_code_expires_at = p_expires_at,
    require_member_approval = coalesce(p_require_approval, true),
    updated_at = now()
  WHERE id = p_hr_org_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'İK firması bulunamadı.';
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_update_invite_settings(uuid, text, boolean, timestamptz, boolean) TO authenticated;

-- 8. Doğrulanmamış telefon taklidi & sahte İK kaydı açığını kapat
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'first_name', '')), '');
  v_last text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'last_name', '')), '');
  v_phone text;
  v_full text;
BEGIN
  v_phone := coalesce(
    nullif(NEW.phone, ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '')
  );

  v_full := coalesce(
    nullif(trim(concat_ws(' ', v_first, v_last)), ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), ''),
    'Yeni Kullanıcı'
  );

  -- Güvenlik: self-signup her zaman 'worker' olarak açılır; şoför ve İK rolleri yalnızca yetkili atamayla verilir.
  INSERT INTO public.profiles (
    id,
    first_name,
    last_name,
    full_name,
    phone,
    email,
    system_role,
    kvkk_accepted_at
  )
  VALUES (
    NEW.id,
    coalesce(v_first, v_full),
    coalesce(v_last, ''),
    v_full,
    v_phone,
    NEW.email,
    'worker',
    CASE
      WHEN (NEW.raw_user_meta_data->>'kvkk_accepted')::boolean IS TRUE THEN now()
      ELSE NULL
    END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Şoför RPC'lerinde phone bypass'ı kaldır: yalnızca İK tarafından araçta driver_profile_id ile atanmış sürücü erişebilir
CREATE OR REPLACE FUNCTION public.driver_get_my_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_routes jsonb := '[]'::jsonb;
  v_trips jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', sr.id,
      'workspace_id', sr.workspace_id,
      'name', sr.name,
      'plate_number', sr.plate_number,
      'capacity', sr.capacity,
      'driver_name', sr.driver_name,
      'driver_phone', sr.driver_phone,
      'factory_name', f.name,
      'hr_org_name', ho.name
    )
    ORDER BY f.name ASC, sr.name ASC
  ), '[]'::jsonb)
  INTO v_routes
  FROM public.shuttle_routes sr
  JOIN public.factory_hr_links fhl ON fhl.id = sr.workspace_id
  JOIN public.factories f ON f.id = fhl.factory_id
  JOIN public.hr_organizations ho ON ho.id = fhl.hr_org_id
  WHERE sr.is_active = true
    AND sr.driver_profile_id = v_uid;

  SELECT coalesce(jsonb_agg(trip_obj ORDER BY (trip_obj->>'shift_date') ASC, (trip_obj->>'planned_start_time') ASC, (trip_obj->>'trip_direction') ASC), '[]'::jsonb)
  INTO v_trips
  FROM (
    SELECT jsonb_build_object(
      'id', t.id,
      'shift_instance_id', t.shift_instance_id,
      'workspace_id', t.workspace_id,
      'route_id', t.route_id,
      'route_name', sr.name,
      'plate_number', sr.plate_number,
      'factory_name', f.name,
      'factory_address', f.address,
      'factory_maps_url', f.maps_url,
      'factory_lat', f.lat,
      'factory_lng', f.lng,
      'hr_org_name', ho.name,
      'shift_title', si.title,
      'shift_date', si.shift_date,
      'planned_start_time', to_char(si.planned_start_time, 'HH24:MI'),
      'planned_end_time', to_char(coalesce(si.actual_end_time, si.planned_end_time), 'HH24:MI'),
      'trip_direction', coalesce(t.trip_direction, 'arrival'),
      'departure_time', to_char(t.departure_time, 'HH24:MI'),
      'driver_delay_minutes', coalesce(t.driver_delay_minutes, 0),
      'driver_delay_note', t.driver_delay_note,
      'driver_delay_updated_at', t.driver_delay_updated_at,
      'stops', coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'stop_slug', st_elem->>'stop_slug',
            'stop_name', coalesce(ms_stop.canonical_name, st_elem->>'stop_name'),
            'stop_order', (st_elem->>'stop_order')::int,
            'pickup_time', st_elem->>'pickup_time',
            'address', ms_stop.address,
            'maps_url', ms_stop.maps_url,
            'lat', ms_stop.lat,
            'lng', ms_stop.lng
          )
          ORDER BY (st_elem->>'stop_order')::int ASC
        )
        FROM jsonb_array_elements(coalesce(t.stops, '[]'::jsonb)) AS st_elem
        LEFT JOIN public.master_stops ms_stop
          ON ms_stop.slug = st_elem->>'stop_slug'
      ), '[]'::jsonb),
      'passengers', coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'attendance_id', a.id,
            'worker_name', wp.full_name,
            'worker_phone', wp.phone,
            'stop_slug', ms_w.slug,
            'stop_name', coalesce(ms_w.canonical_name, 'Durak Belirtilmedi'),
            'stop_address', ms_w.address,
            'stop_maps_url', ms_w.maps_url,
            'boarding_status', coalesce(a.boarding_status, 'pending')
          )
          ORDER BY wp.full_name ASC
        )
        FROM public.attendance_records a
        JOIN public.shift_instances asi ON asi.id = a.shift_instance_id
        JOIN public.profiles wp ON wp.id = a.worker_id
        LEFT JOIN public.hr_worker_memberships wm
          ON wm.worker_id = a.worker_id
         AND wm.hr_org_id = fhl.hr_org_id
         AND wm.status = 'active'
        LEFT JOIN public.master_stops ms_w
          ON ms_w.id = coalesce(a.override_stop_id, wm.primary_stop_id)
        WHERE a.intent_status = 'coming'
          AND (
            (
              coalesce(t.trip_direction, 'arrival') = 'arrival'
              AND asi.workspace_id = t.workspace_id
              AND asi.shift_date = si.shift_date
              AND asi.planned_start_time = si.planned_start_time
              AND coalesce(a.assigned_shuttle_route_id, wm.assigned_shuttle_route_id) = t.route_id
            )
            OR (
              coalesce(t.trip_direction, 'arrival') = 'departure'
              AND a.shift_instance_id = t.shift_instance_id
              AND a.departure_shuttle_route_id = t.route_id
            )
          )
      ), '[]'::jsonb)
    ) AS trip_obj
    FROM public.shift_shuttle_trips t
    JOIN public.shuttle_routes sr ON sr.id = t.route_id
    JOIN public.shift_instances si ON si.id = t.shift_instance_id
    JOIN public.factory_hr_links fhl ON fhl.id = t.workspace_id
    JOIN public.factories f ON f.id = fhl.factory_id
    JOIN public.hr_organizations ho ON ho.id = fhl.hr_org_id
    WHERE t.status = 'published'
      AND sr.is_active = true
      AND si.shift_date >= current_date
      AND sr.driver_profile_id = v_uid
  ) sub;

  RETURN jsonb_build_object(
    'routes', v_routes,
    'trips', v_trips
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.driver_mark_boarding(
  p_attendance_id uuid,
  p_boarding_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_authorized boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF p_boarding_status NOT IN ('pending', 'boarded', 'no_show') THEN
    RAISE EXCEPTION 'Geçersiz biniş durumu.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.attendance_records a
    JOIN public.shift_instances si ON si.id = a.shift_instance_id
    JOIN public.factory_hr_links fhl ON fhl.id = si.workspace_id
    LEFT JOIN public.hr_worker_memberships wm
      ON wm.worker_id = a.worker_id
     AND wm.hr_org_id = fhl.hr_org_id
     AND wm.status = 'active'
    JOIN public.shuttle_routes sr
      ON sr.id IN (
        coalesce(a.assigned_shuttle_route_id, wm.assigned_shuttle_route_id),
        a.departure_shuttle_route_id
      )
    WHERE a.id = p_attendance_id
      AND (
        public.auth_is_super_admin()
        OR public.auth_is_workspace_hr(si.workspace_id)
        OR sr.driver_profile_id = v_uid
      )
  ) INTO v_authorized;

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Bu yolcuyu işaretleme yetkiniz bulunmuyor.';
  END IF;

  UPDATE public.attendance_records
  SET boarding_status = p_boarding_status,
      boarding_updated_at = now()
  WHERE id = p_attendance_id;

  RETURN jsonb_build_object(
    'attendance_id', p_attendance_id,
    'boarding_status', p_boarding_status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.driver_report_trip_delay(
  p_trip_id uuid,
  p_delay_minutes integer,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_workspace_id uuid;
  v_delay integer;
  v_note text;
  v_updated_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  PERFORM public.enforce_rate_limit('driver_delay:' || v_uid::text, 6, 300);

  SELECT t.workspace_id
  INTO v_workspace_id
  FROM public.shift_shuttle_trips t
  WHERE t.id = p_trip_id;

  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Sefer kaydı bulunamadı.';
  END IF;

  IF NOT public.auth_is_super_admin()
     AND NOT public.auth_is_workspace_hr(v_workspace_id)
     AND NOT EXISTS (
       SELECT 1
       FROM public.shuttle_routes sr
       JOIN public.shift_shuttle_trips t ON t.route_id = sr.id
       WHERE t.id = p_trip_id
         AND sr.driver_profile_id = v_uid
     ) THEN
    RAISE EXCEPTION 'Bu sefere gecikme bildirimi gönderme yetkiniz yok.';
  END IF;

  v_delay := greatest(0, least(180, coalesce(p_delay_minutes, 0)));
  v_note := CASE WHEN v_delay = 0 THEN NULL ELSE nullif(trim(p_note), '') END;
  v_updated_at := CASE WHEN v_delay = 0 THEN NULL ELSE now() END;

  UPDATE public.shift_shuttle_trips
  SET
    driver_delay_minutes = v_delay,
    driver_delay_note = v_note,
    driver_delay_updated_at = v_updated_at,
    updated_at = now()
  WHERE id = p_trip_id;

  RETURN jsonb_build_object(
    'trip_id', p_trip_id,
    'driver_delay_minutes', v_delay,
    'driver_delay_note', v_note,
    'driver_delay_updated_at', v_updated_at
  );
END;
$$;

-- 9. DB Seviyesinde Güvenli URL CHECK Kısıtları & Spam Rate-Limit Tetikleyicileri
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_master_stops_maps_url_http') THEN
    ALTER TABLE public.master_stops
      ADD CONSTRAINT chk_master_stops_maps_url_http
      CHECK (maps_url IS NULL OR maps_url ~* '^https?://') NOT VALID;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_stop_requests_maps_url_http') THEN
    ALTER TABLE public.stop_requests
      ADD CONSTRAINT chk_stop_requests_maps_url_http
      CHECK (maps_url IS NULL OR maps_url ~* '^https?://') NOT VALID;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_factories_maps_url_http') THEN
    ALTER TABLE public.factories
      ADD CONSTRAINT chk_factories_maps_url_http
      CHECK (maps_url IS NULL OR maps_url ~* '^https?://') NOT VALID;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.trg_fn_rate_limit_stop_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.auth_is_super_admin() THEN
    PERFORM public.enforce_rate_limit('stop_req:' || auth.uid()::text, 5, 3600);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_limit_stop_requests ON public.stop_requests;
CREATE TRIGGER trg_rate_limit_stop_requests
  BEFORE INSERT ON public.stop_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_rate_limit_stop_requests();

CREATE OR REPLACE FUNCTION public.trg_fn_rate_limit_chat_messages()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.auth_is_super_admin() THEN
    PERFORM public.enforce_rate_limit('chat_msg:' || auth.uid()::text, 12, 60);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rate_limit_chat_messages ON public.chat_messages;
CREATE TRIGGER trg_rate_limit_chat_messages
  BEFORE INSERT ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_rate_limit_chat_messages();
