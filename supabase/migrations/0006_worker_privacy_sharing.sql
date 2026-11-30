-- Taşeron Puantaj — 0006 Çalışan İK Bazlı Hassas Veri Paylaşımı & Varsayılan Gizlilik Ayarı

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS default_share_sensitive_with_hr boolean NOT NULL DEFAULT true;

ALTER TABLE public.hr_worker_memberships
  ADD COLUMN IF NOT EXISTS share_sensitive_data boolean NOT NULL DEFAULT true;

-- İK yöneticisi yalnızca aktif ve veri paylaşımı açık çalışanların T.C./belge verisini görebilir
CREATE OR REPLACE FUNCTION public.auth_can_hr_view_worker_sensitive(p_worker_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hr_worker_memberships m
    JOIN public.hr_members hm ON hm.hr_org_id = m.hr_org_id
    WHERE m.worker_id = p_worker_id
      AND m.status = 'active'
      AND m.share_sensitive_data = true
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  );
$$;

-- İK Davet Koduyla Katıl: profildeki varsayılan paylaşım tercihini ilk değer olarak uygula
CREATE OR REPLACE FUNCTION public.join_hr_by_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.hr_organizations%ROWTYPE;
  v_existing public.hr_worker_memberships%ROWTYPE;
  v_default_ws uuid;
  v_default_share boolean := true;
  v_membership_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT * INTO v_org
  FROM public.hr_organizations
  WHERE upper(invite_code) = upper(trim(p_invite_code))
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Geçersiz veya aktif olmayan İK davet kodu.';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_worker_memberships
  WHERE hr_org_id = v_org.id AND worker_id = auth.uid();

  IF FOUND AND v_existing.status = 'blacklisted' THEN
    RAISE EXCEPTION 'Bu İK firmasına katılım yetkiniz bulunmamaktadır.';
  END IF;

  SELECT coalesce(default_share_sensitive_with_hr, true) INTO v_default_share
  FROM public.profiles
  WHERE id = auth.uid();

  -- Eğer İK'nın tek aktif fabrikası varsa otomatik ata
  SELECT id INTO v_default_ws
  FROM public.factory_hr_links
  WHERE hr_org_id = v_org.id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  -- Mevcut aktif diğer İK üyeliklerini pasife çek (Tek Aktif İK kuralı)
  UPDATE public.hr_worker_memberships
  SET is_currently_active = false
  WHERE worker_id = auth.uid() AND is_currently_active = true;

  INSERT INTO public.hr_worker_memberships (
    hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status, share_sensitive_data
  )
  VALUES (v_org.id, auth.uid(), v_default_ws, true, 'active', coalesce(v_default_share, true))
  ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
    status = 'active',
    is_currently_active = true,
    assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws)
  RETURNING id INTO v_membership_id;

  RETURN jsonb_build_object(
    'membership_id', v_membership_id,
    'hr_org_id', v_org.id,
    'hr_org_name', v_org.name,
    'assigned_workspace_id', v_default_ws
  );
END;
$$;
