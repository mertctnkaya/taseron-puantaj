-- Taşeron Puantaj — 0025 Dinamik Servis Rotası Koordinatları & Şoför Navigasyon Desteği

-- 1. Durak ve fabrika tablolarına opsiyonel koordinat sütunları ekle
ALTER TABLE public.master_stops
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision;

ALTER TABLE public.factories
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision;

-- 2. hr_upsert_master_stop RPC'sine p_lat / p_lng desteği ekle
DROP FUNCTION IF EXISTS public.hr_upsert_master_stop(uuid, text, text, text, text, text[], boolean, uuid);

CREATE OR REPLACE FUNCTION public.hr_upsert_master_stop(
  p_stop_id uuid DEFAULT NULL,
  p_canonical_name text DEFAULT NULL,
  p_district text DEFAULT 'Gebze',
  p_address text DEFAULT NULL,
  p_maps_url text DEFAULT NULL,
  p_aliases text[] DEFAULT NULL,
  p_is_ambiguous boolean DEFAULT false,
  p_workspace_id uuid DEFAULT NULL,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL
)
RETURNS public.master_stops
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
  v_district text;
  v_aliases text[];
  v_slug text;
  v_row public.master_stops%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF NOT public.auth_is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  ) THEN
    RAISE EXCEPTION 'Global durak havuzunu düzenleme yetkiniz yok.';
  END IF;

  v_name := trim(coalesce(p_canonical_name, ''));
  IF v_name = '' THEN
    RAISE EXCEPTION 'Durak adı boş bırakılamaz.';
  END IF;

  v_district := coalesce(nullif(trim(p_district), ''), 'Belirsiz');
  v_aliases := CASE
    WHEN p_aliases IS NOT NULL AND array_length(p_aliases, 1) > 0 THEN p_aliases
    ELSE ARRAY[lower(v_name)]
  END;

  IF p_stop_id IS NOT NULL THEN
    UPDATE public.master_stops
    SET
      canonical_name = v_name,
      district = v_district,
      address = nullif(trim(p_address), ''),
      maps_url = nullif(trim(p_maps_url), ''),
      aliases = v_aliases,
      is_ambiguous = coalesce(p_is_ambiguous, false),
      confidence = CASE WHEN coalesce(p_is_ambiguous, false) THEN 'uncertain' ELSE 'verified' END,
      lat = coalesce(p_lat, lat),
      lng = coalesce(p_lng, lng),
      updated_at = now()
    WHERE id = p_stop_id
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Düzenlenecek durak bulunamadı.';
    END IF;
  ELSE
    v_slug := 'ozel_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);

    INSERT INTO public.master_stops (
      slug,
      canonical_name,
      city,
      district,
      address,
      maps_url,
      aliases,
      unique_worker_count,
      stop_type,
      confidence,
      is_ambiguous,
      lat,
      lng,
      notes
    )
    VALUES (
      v_slug,
      v_name,
      'Kocaeli',
      v_district,
      nullif(trim(p_address), ''),
      nullif(trim(p_maps_url), ''),
      v_aliases,
      1,
      'specific_stop',
      CASE WHEN coalesce(p_is_ambiguous, false) THEN 'uncertain' ELSE 'verified' END,
      coalesce(p_is_ambiguous, false),
      p_lat,
      p_lng,
      'İK tarafından eklendi'
    )
    RETURNING * INTO v_row;

    IF p_workspace_id IS NOT NULL AND (public.auth_is_super_admin() OR public.auth_is_workspace_hr(p_workspace_id)) THEN
      INSERT INTO public.hr_supported_stops (workspace_id, master_stop_id, is_enabled)
      VALUES (p_workspace_id, v_row.id, true)
      ON CONFLICT (workspace_id, master_stop_id) DO UPDATE
        SET is_enabled = true;
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_upsert_master_stop(
  uuid, text, text, text, text, text[], boolean, uuid, double precision, double precision
) TO authenticated;

-- 3. Şoför paneli RPC'sine fabrika konum ve durak lat/lng alanlarını ekle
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
