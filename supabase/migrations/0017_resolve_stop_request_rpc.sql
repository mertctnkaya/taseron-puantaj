-- Taşeron Puantaj — 0017 Özel Durak Talebi Onay/Red RPC

CREATE OR REPLACE FUNCTION public.hr_resolve_stop_request(
  p_request_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.stop_requests%ROWTYPE;
  v_org_id uuid;
  v_stop_id uuid;
  v_district text;
  v_slug text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF p_status NOT IN ('approved_workspace', 'rejected') THEN
    RAISE EXCEPTION 'Geçersiz talep durumu.';
  END IF;

  SELECT * INTO v_req
  FROM public.stop_requests
  WHERE id = p_request_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Durak talebi bulunamadı.';
  END IF;

  SELECT hr_org_id INTO v_org_id
  FROM public.factory_hr_links
  WHERE id = v_req.workspace_id;

  IF NOT public.auth_is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = v_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager', 'field_supervisor')
  ) THEN
    RAISE EXCEPTION 'Bu durak talebini yönetme yetkiniz yok.';
  END IF;

  IF p_status = 'rejected' THEN
    UPDATE public.stop_requests
    SET status = 'rejected',
        resolved_by = auth.uid()
    WHERE id = p_request_id;

    RETURN jsonb_build_object('status', 'rejected', 'stop_id', NULL);
  END IF;

  v_district := coalesce(nullif(trim(v_req.district), ''), 'Belirsiz');

  SELECT id INTO v_stop_id
  FROM public.master_stops
  WHERE is_archived = false
    AND lower(trim(canonical_name)) = lower(trim(v_req.proposed_name))
    AND lower(coalesce(district, '')) = lower(v_district)
  LIMIT 1;

  IF v_stop_id IS NOT NULL THEN
    UPDATE public.master_stops
    SET
      address = coalesce(address, nullif(trim(v_req.description), '')),
      maps_url = coalesce(maps_url, nullif(trim(v_req.maps_url), '')),
      updated_at = now()
    WHERE id = v_stop_id;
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
      notes
    )
    VALUES (
      v_slug,
      trim(v_req.proposed_name),
      'Kocaeli',
      v_district,
      nullif(trim(v_req.description), ''),
      nullif(trim(v_req.maps_url), ''),
      ARRAY[lower(trim(v_req.proposed_name))],
      1,
      'specific_stop',
      'verified',
      false,
      'Çalışan talebi ile eklendi'
    )
    RETURNING id INTO v_stop_id;
  END IF;

  INSERT INTO public.hr_supported_stops (workspace_id, master_stop_id, is_enabled)
  VALUES (v_req.workspace_id, v_stop_id, true)
  ON CONFLICT (workspace_id, master_stop_id) DO UPDATE
    SET is_enabled = true;

  UPDATE public.hr_worker_memberships
  SET primary_stop_id = v_stop_id
  WHERE worker_id = v_req.requested_by
    AND hr_org_id = v_org_id
    AND primary_stop_id IS NULL;

  UPDATE public.stop_requests
  SET status = 'approved_workspace',
      resolved_by = auth.uid()
  WHERE id = p_request_id;

  RETURN jsonb_build_object('status', 'approved_workspace', 'stop_id', v_stop_id);
END;
$$;
