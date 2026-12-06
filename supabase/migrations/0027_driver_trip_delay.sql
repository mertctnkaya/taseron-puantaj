-- Taşeron Puantaj — 0027 Şoför Sefer Gecikme Duyurusu (Yevmiyeci Ekranına Canlı Bildirim)

ALTER TABLE public.shift_shuttle_trips
  ADD COLUMN IF NOT EXISTS driver_delay_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS driver_delay_note text,
  ADD COLUMN IF NOT EXISTS driver_delay_updated_at timestamptz;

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
  v_driver_phone text;
  v_my_norm_phone text;
  v_delay integer;
  v_note text;
  v_updated_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT t.workspace_id, sr.driver_phone
  INTO v_workspace_id, v_driver_phone
  FROM public.shift_shuttle_trips t
  JOIN public.shuttle_routes sr ON sr.id = t.route_id
  WHERE t.id = p_trip_id;

  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Sefer kaydı bulunamadı.';
  END IF;

  SELECT public.normalize_tr_phone_digits(phone) INTO v_my_norm_phone
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT public.auth_is_super_admin()
     AND NOT public.auth_is_workspace_hr(v_workspace_id)
     AND NOT EXISTS (
       SELECT 1
       FROM public.shuttle_routes sr
       JOIN public.shift_shuttle_trips t ON t.route_id = sr.id
       WHERE t.id = p_trip_id
         AND (
           sr.driver_profile_id = v_uid
           OR (
             v_my_norm_phone IS NOT NULL
             AND public.normalize_tr_phone_digits(sr.driver_phone) = v_my_norm_phone
           )
         )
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

GRANT EXECUTE ON FUNCTION public.driver_report_trip_delay(uuid, integer, text) TO authenticated;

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
