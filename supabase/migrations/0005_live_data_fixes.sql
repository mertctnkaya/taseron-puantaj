-- Taşeron Puantaj — 0005 Canlı Veri Geçişi ve Şema/RLS Düzeltmeleri

-- 1. Vardiyalara başlık kolonu ekle
ALTER TABLE public.shift_instances
  ADD COLUMN IF NOT EXISTS title text;

-- 2. Servis güzergah durakları için İK yazma RLS politikası
DROP POLICY IF EXISTS route_stops_manage ON public.shuttle_route_stops;
CREATE POLICY route_stops_manage ON public.shuttle_route_stops
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.shuttle_routes sr
      WHERE sr.id = route_id
        AND (public.auth_is_super_admin() OR public.auth_is_workspace_hr(sr.workspace_id))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shuttle_routes sr
      WHERE sr.id = route_id
        AND (public.auth_is_super_admin() OR public.auth_is_workspace_hr(sr.workspace_id))
    )
  );

-- 3. Aynı İK organizasyonundaki aktif üyelerin birbirlerinin profilini görebilmesi
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      JOIN public.hr_members hm ON hm.hr_org_id = m.hr_org_id
      WHERE m.worker_id = profiles.id AND hm.profile_id = auth.uid() AND hm.is_active = true
    )
    OR EXISTS (
      SELECT 1 FROM public.hr_members hm1
      JOIN public.hr_members hm2 ON hm1.hr_org_id = hm2.hr_org_id
      WHERE hm1.profile_id = profiles.id
        AND hm2.profile_id = auth.uid()
        AND hm1.is_active = true
        AND hm2.is_active = true
    )
  );

-- 4. İK Ekibine E-posta veya Telefonla Mevcut Kullanıcı Ekleme RPC
CREATE OR REPLACE FUNCTION public.add_hr_member_by_contact(
  p_hr_org_id uuid,
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_role text DEFAULT 'hr_manager'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_norm_phone text := NULL;
  v_target_id uuid;
  v_member_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF NOT (public.auth_is_super_admin() OR public.auth_is_hr_org_manager(p_hr_org_id)) THEN
    RAISE EXCEPTION 'İK ekibine üye ekleme yetkiniz yok.';
  END IF;

  IF p_role NOT IN ('org_owner', 'hr_manager', 'field_supervisor') THEN
    RAISE EXCEPTION 'Geçersiz İK rolü.';
  END IF;

  IF length(v_digits) = 10 AND left(v_digits, 1) = '5' THEN
    v_norm_phone := '+90' || v_digits;
  ELSIF length(v_digits) = 11 AND left(v_digits, 2) = '05' THEN
    v_norm_phone := '+9' || v_digits;
  ELSIF length(v_digits) = 12 AND left(v_digits, 3) = '905' THEN
    v_norm_phone := '+' || v_digits;
  ELSIF length(v_digits) > 0 THEN
    v_norm_phone := '+' || v_digits;
  END IF;

  SELECT id INTO v_target_id
  FROM public.profiles
  WHERE (v_clean_email IS NOT NULL AND lower(email) = v_clean_email)
     OR (v_norm_phone IS NOT NULL AND phone = v_norm_phone)
  LIMIT 1;

  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'Bu e-posta veya telefon numarasıyla kayıtlı kullanıcı bulunamadı. Kullanıcının önce uygulamaya kayıt olması gerekir.';
  END IF;

  INSERT INTO public.hr_members (hr_org_id, profile_id, role, is_active)
  VALUES (p_hr_org_id, v_target_id, p_role, true)
  ON CONFLICT (hr_org_id, profile_id) DO UPDATE SET
    role = EXCLUDED.role,
    is_active = true
  RETURNING id INTO v_member_id;

  UPDATE public.profiles
  SET system_role = 'hr'
  WHERE id = v_target_id AND system_role = 'worker';

  RETURN v_member_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.add_hr_member_by_contact(uuid, text, text, text) TO authenticated, service_role;

-- 5. Yeni kullanıcı kaydında telefon fallback'i ve İK organizasyonu / sahibi kaydı açma
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text := coalesce(nullif(NEW.raw_user_meta_data->>'requested_role', ''), 'worker');
  v_company text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'hr_company_name', '')), '');
  v_prefix text;
  v_invite text;
  v_org_id uuid;
BEGIN
  IF v_role NOT IN ('hr', 'worker') THEN
    v_role := 'worker';
  END IF;

  INSERT INTO public.profiles (id, full_name, phone, email, system_role, kvkk_accepted_at)
  VALUES (
    NEW.id,
    coalesce(nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), ''), 'Yeni Kullanıcı'),
    coalesce(nullif(NEW.phone, ''), nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '')),
    NEW.email,
    v_role,
    CASE
      WHEN (NEW.raw_user_meta_data->>'kvkk_accepted')::boolean IS TRUE THEN now()
      ELSE NULL
    END
  )
  ON CONFLICT (id) DO NOTHING;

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
