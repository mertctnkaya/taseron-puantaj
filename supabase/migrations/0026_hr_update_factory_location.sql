-- Taşeron Puantaj — 0026 İK Fabrika Konumu & Harita Koordinatı Güncelleme RPC

CREATE OR REPLACE FUNCTION public.hr_update_factory_location(
  p_workspace_id uuid,
  p_district text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_gate_note text DEFAULT NULL,
  p_maps_url text DEFAULT NULL,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL
)
RETURNS public.factories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_factory_id uuid;
  v_hr_org_id uuid;
  v_row public.factories%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT fhl.factory_id, fhl.hr_org_id
  INTO v_factory_id, v_hr_org_id
  FROM public.factory_hr_links fhl
  WHERE fhl.id = p_workspace_id;

  IF v_factory_id IS NULL THEN
    RAISE EXCEPTION 'Çalışma alanı / fabrika bağlantısı bulunamadı.';
  END IF;

  IF NOT public.auth_is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = v_hr_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  ) THEN
    RAISE EXCEPTION 'Fabrika konumunu güncelleme yetkiniz yok.';
  END IF;

  UPDATE public.factories
  SET
    district = coalesce(nullif(trim(p_district), ''), district),
    address = nullif(trim(p_address), ''),
    gate_note = nullif(trim(p_gate_note), ''),
    maps_url = nullif(trim(p_maps_url), ''),
    lat = p_lat,
    lng = p_lng,
    updated_at = now()
  WHERE id = v_factory_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Güncellenecek fabrika bulunamadı.';
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_update_factory_location(
  uuid,
  text,
  text,
  text,
  text,
  double precision,
  double precision
) TO authenticated;
