-- Taşeron Puantaj — 0016 Alan Bazlı Hassas Veri Paylaşımı (T.C., IBAN, Belgeler)

ALTER TABLE public.hr_worker_memberships
  ADD COLUMN IF NOT EXISTS share_tc boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS share_iban boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS share_documents boolean NOT NULL DEFAULT true;

UPDATE public.hr_worker_memberships
SET
  share_tc = false,
  share_iban = false,
  share_documents = false
WHERE share_sensitive_data = false;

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
      AND m.share_documents = true
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  );
$$;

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

  SELECT id INTO v_default_ws
  FROM public.factory_hr_links
  WHERE hr_org_id = v_org.id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  UPDATE public.hr_worker_memberships
  SET is_currently_active = false
  WHERE worker_id = auth.uid() AND is_currently_active = true;

  INSERT INTO public.hr_worker_memberships (
    hr_org_id,
    worker_id,
    assigned_workspace_id,
    is_currently_active,
    status,
    share_sensitive_data,
    share_tc,
    share_iban,
    share_documents
  )
  VALUES (
    v_org.id,
    auth.uid(),
    v_default_ws,
    true,
    'active',
    coalesce(v_default_share, true),
    coalesce(v_default_share, true),
    coalesce(v_default_share, true),
    coalesce(v_default_share, true)
  )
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
