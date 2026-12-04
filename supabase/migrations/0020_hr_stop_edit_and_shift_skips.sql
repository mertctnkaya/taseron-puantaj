-- Taşeron Puantaj — 0020 İK Durak Düzenleme, Talep İnceleme & Vardiya Şablon İstisnaları

-- 1) Özel durak talebini İK tarafından düzenlenebilir alanlarla onayla/reddet
DROP FUNCTION IF EXISTS public.hr_resolve_stop_request(uuid, text);

CREATE OR REPLACE FUNCTION public.hr_resolve_stop_request(
  p_request_id uuid,
  p_status text,
  p_proposed_name text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_maps_url text DEFAULT NULL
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
  v_name text;
  v_district text;
  v_address text;
  v_maps_url text;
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

  v_name := coalesce(nullif(trim(p_proposed_name), ''), trim(v_req.proposed_name));
  v_district := coalesce(nullif(trim(p_district), ''), nullif(trim(v_req.district), ''), 'Belirsiz');
  v_address := coalesce(nullif(trim(p_address), ''), nullif(trim(v_req.description), ''));
  v_maps_url := coalesce(nullif(trim(p_maps_url), ''), nullif(trim(v_req.maps_url), ''));

  IF v_name = '' THEN
    RAISE EXCEPTION 'Durak adı boş bırakılamaz.';
  END IF;

  SELECT id INTO v_stop_id
  FROM public.master_stops
  WHERE is_archived = false
    AND lower(trim(canonical_name)) = lower(v_name)
    AND lower(coalesce(district, '')) = lower(v_district)
  LIMIT 1;

  IF v_stop_id IS NOT NULL THEN
    UPDATE public.master_stops
    SET
      address = coalesce(v_address, address),
      maps_url = coalesce(v_maps_url, maps_url),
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
      v_name,
      'Kocaeli',
      v_district,
      v_address,
      v_maps_url,
      ARRAY[lower(v_name)],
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
      proposed_name = v_name,
      district = v_district,
      description = v_address,
      maps_url = v_maps_url,
      resolved_by = auth.uid()
  WHERE id = p_request_id;

  RETURN jsonb_build_object('status', 'approved_workspace', 'stop_id', v_stop_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_resolve_stop_request(uuid, text, text, text, text, text) TO authenticated;

-- 2) İK yöneticilerinin global durak havuzunda (master_stops) durak eklemesi ve belirsiz durakları netleştirmesi
CREATE OR REPLACE FUNCTION public.hr_upsert_master_stop(
  p_stop_id uuid DEFAULT NULL,
  p_canonical_name text DEFAULT NULL,
  p_district text DEFAULT 'Gebze',
  p_address text DEFAULT NULL,
  p_maps_url text DEFAULT NULL,
  p_aliases text[] DEFAULT NULL,
  p_is_ambiguous boolean DEFAULT false,
  p_workspace_id uuid DEFAULT NULL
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

GRANT EXECUTE ON FUNCTION public.hr_upsert_master_stop(uuid, text, text, text, text, text[], boolean, uuid) TO authenticated;

-- 3) Sabit şablondan silinen günlük vardiyaların aynı gün/yarın yeniden otomatik açılmaması için istisna tablosu
CREATE TABLE IF NOT EXISTS public.hr_shift_template_skips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.hr_shift_templates(id) ON DELETE CASCADE,
  skip_date date NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, skip_date)
);

ALTER TABLE public.hr_shift_template_skips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_shift_template_skips_access ON public.hr_shift_template_skips;
CREATE POLICY hr_shift_template_skips_access
ON public.hr_shift_template_skips
FOR ALL
TO authenticated
USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));
