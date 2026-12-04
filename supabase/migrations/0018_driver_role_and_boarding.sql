-- Taşeron Puantaj — 0018 Şoför (driver) Rolü, Telefon Hibrit Eşleştirme ve Yolcu Biniş Takibi

-- 1. profiles.system_role kısıtına 'driver' ekle
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_system_role_check,
  DROP CONSTRAINT IF EXISTS chk_profile_role_values;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_system_role_check
  CHECK (system_role IN ('super_admin', 'hr', 'worker', 'driver'));

-- 2. Telefon numarasının son 10 hanesini normalize eden yardımcı fonksiyon
CREATE OR REPLACE FUNCTION public.normalize_tr_phone_digits(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
      THEN right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
    ELSE NULL
  END;
$$;

-- 3. shuttle_routes -> şoför profili bağlantısı
ALTER TABLE public.shuttle_routes
  ADD COLUMN IF NOT EXISTS driver_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.trg_fn_link_shuttle_route_driver()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm text;
  v_profile_id uuid;
BEGIN
  v_norm := public.normalize_tr_phone_digits(NEW.driver_phone);
  IF v_norm IS NULL THEN
    NEW.driver_profile_id := NULL;
    RETURN NEW;
  END IF;

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE public.normalize_tr_phone_digits(phone) = v_norm
  ORDER BY CASE WHEN system_role = 'driver' THEN 0 ELSE 1 END, created_at ASC
  LIMIT 1;

  NEW.driver_profile_id := v_profile_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_shuttle_route_driver ON public.shuttle_routes;
CREATE TRIGGER trg_link_shuttle_route_driver
  BEFORE INSERT OR UPDATE OF driver_phone ON public.shuttle_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_link_shuttle_route_driver();

-- Mevcut araç kayıtlarını telefon üzerinden profillerle eşleştir
UPDATE public.shuttle_routes sr
SET driver_profile_id = p.id
FROM public.profiles p
WHERE sr.driver_profile_id IS NULL
  AND public.normalize_tr_phone_digits(sr.driver_phone) IS NOT NULL
  AND public.normalize_tr_phone_digits(sr.driver_phone) = public.normalize_tr_phone_digits(p.phone);

-- 4. handle_new_user() güncellemesi: 'driver' kaydı + mevcut araçlarla otomatik eşleşme
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := coalesce(nullif(NEW.raw_user_meta_data->>'requested_role', ''), 'worker');
  v_company text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'hr_company_name', '')), '');
  v_first text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'first_name', '')), '');
  v_last text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'last_name', '')), '');
  v_phone text;
  v_full text;
  v_prefix text;
  v_invite text;
  v_org_id uuid;
BEGIN
  IF v_role NOT IN ('hr', 'worker', 'driver') THEN
    v_role := 'worker';
  END IF;

  v_phone := coalesce(
    nullif(NEW.phone, ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '')
  );

  v_full := coalesce(
    nullif(trim(concat_ws(' ', v_first, v_last)), ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), ''),
    'Yeni Kullanıcı'
  );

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
    v_role,
    CASE
      WHEN (NEW.raw_user_meta_data->>'kvkk_accepted')::boolean IS TRUE THEN now()
      ELSE NULL
    END
  )
  ON CONFLICT (id) DO NOTHING;

  -- Eğer bu telefon numarasıyla İK tarafından önceden araç tanımlanmışsa şoföre otomatik bağla
  IF public.normalize_tr_phone_digits(v_phone) IS NOT NULL THEN
    UPDATE public.shuttle_routes
    SET driver_profile_id = NEW.id
    WHERE driver_profile_id IS NULL
      AND public.normalize_tr_phone_digits(driver_phone) = public.normalize_tr_phone_digits(v_phone);
  END IF;

  IF v_role = 'hr' AND v_company IS NOT NULL THEN
    v_prefix := coalesce(nullif(left(regexp_replace(upper(v_company), '[^A-Z0-9]', '', 'g'), 5), ''), 'IK');
    v_invite := v_prefix || '-' || (1000 + floor(random() * 9000))::int::text;

    INSERT INTO public.hr_organizations (name, invite_code, requested_doc_types, status, created_by)
    VALUES (v_company, v_invite, ARRAY['kimlik_on', 'adli_sicil'], 'pending', NEW.id)
    RETURNING id INTO v_org_id;

    INSERT INTO public.hr_members (hr_org_id, profile_id, role, is_active)
    VALUES (v_org_id, NEW.id, 'org_owner', true)
    ON CONFLICT (hr_org_id, profile_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. attendance_records üzerinde yolcu biniş durumu
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS boarding_status text NOT NULL DEFAULT 'pending'
    CHECK (boarding_status IN ('pending', 'boarded', 'no_show')),
  ADD COLUMN IF NOT EXISTS boarding_updated_at timestamptz;

-- 6. Şoför Paneli Veri RPC'si (yalnızca kendi aracına ait seferler ve yolcu isim/telefon/durak bilgisi)
CREATE OR REPLACE FUNCTION public.driver_get_my_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_my_norm_phone text;
  v_routes jsonb := '[]'::jsonb;
  v_trips jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT public.normalize_tr_phone_digits(phone) INTO v_my_norm_phone
  FROM public.profiles
  WHERE id = v_uid;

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
    AND (
      sr.driver_profile_id = v_uid
      OR (
        v_my_norm_phone IS NOT NULL
        AND public.normalize_tr_phone_digits(sr.driver_phone) = v_my_norm_phone
      )
    );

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
      'hr_org_name', ho.name,
      'shift_title', si.title,
      'shift_date', si.shift_date,
      'planned_start_time', to_char(si.planned_start_time, 'HH24:MI'),
      'planned_end_time', to_char(coalesce(si.actual_end_time, si.planned_end_time), 'HH24:MI'),
      'trip_direction', coalesce(t.trip_direction, 'arrival'),
      'departure_time', to_char(t.departure_time, 'HH24:MI'),
      'stops', coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'stop_slug', st_elem->>'stop_slug',
            'stop_name', coalesce(ms_stop.canonical_name, st_elem->>'stop_name'),
            'stop_order', (st_elem->>'stop_order')::int,
            'pickup_time', st_elem->>'pickup_time',
            'address', ms_stop.address,
            'maps_url', ms_stop.maps_url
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
      AND si.shift_date >= (current_date - interval '2 days')::date
      AND (
        sr.driver_profile_id = v_uid
        OR (
          v_my_norm_phone IS NOT NULL
          AND public.normalize_tr_phone_digits(sr.driver_phone) = v_my_norm_phone
        )
      )
  ) sub;

  RETURN jsonb_build_object(
    'routes', v_routes,
    'trips', v_trips
  );
END;
$$;

-- 7. Şoför yolcu biniş işaretleme RPC'si ('boarded' / 'no_show' / 'pending')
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
  v_my_norm_phone text;
  v_authorized boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF p_boarding_status NOT IN ('pending', 'boarded', 'no_show') THEN
    RAISE EXCEPTION 'Geçersiz biniş durumu.';
  END IF;

  SELECT public.normalize_tr_phone_digits(phone) INTO v_my_norm_phone
  FROM public.profiles
  WHERE id = v_uid;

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
        OR sr.driver_profile_id = v_uid
        OR (
          v_my_norm_phone IS NOT NULL
          AND public.normalize_tr_phone_digits(sr.driver_phone) = v_my_norm_phone
        )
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
    'id', p_attendance_id,
    'boarding_status', p_boarding_status
  );
END;
$$;
