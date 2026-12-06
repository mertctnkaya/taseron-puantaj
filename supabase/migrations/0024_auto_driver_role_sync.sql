-- Taşeron Puantaj — 0024 Telefon Numarasına Göre Otomatik Şoför Rolü Senkronizasyonu
-- Kayıt ekranında rol seçimi kaldırılır:
-- 1) Kayıt olan telefon numarası aktif bir servis aracında (shuttle_routes.driver_phone) kayıtlıysa otomatik 'driver' olur.
-- 2) İK araç şoför telefonunu eklerse eşleşen 'worker' hesabı otomatik 'driver' olur.
-- 3) İK araç şoför telefonunu silerse/değiştirirse ve kişinin başka aktif aracı kalmazsa otomatik 'worker' olur.
-- Not: 'super_admin' ve 'hr' hesaplarının rolüne asla dokunulmaz.

-- 1. BEFORE INSERT/UPDATE: shuttle_routes.driver_profile_id alanını son 10 hane ile eşleştir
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
  IF NEW.is_active IS NOT TRUE THEN
    NEW.driver_profile_id := NULL;
    RETURN NEW;
  END IF;

  v_norm := public.normalize_tr_phone_digits(NEW.driver_phone);
  IF v_norm IS NULL THEN
    NEW.driver_profile_id := NULL;
    RETURN NEW;
  END IF;

  SELECT id INTO v_profile_id
  FROM public.profiles
  WHERE public.normalize_tr_phone_digits(phone) = v_norm
    AND system_role IN ('worker', 'driver')
  ORDER BY CASE WHEN system_role = 'driver' THEN 0 ELSE 1 END, created_at ASC
  LIMIT 1;

  NEW.driver_profile_id := v_profile_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_link_shuttle_route_driver ON public.shuttle_routes;
CREATE TRIGGER trg_link_shuttle_route_driver
  BEFORE INSERT OR UPDATE OF driver_phone, is_active ON public.shuttle_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_link_shuttle_route_driver();

-- 2. AFTER INSERT/UPDATE/DELETE: Eşleşen hesabı otomatik driver yap, aracı kalmayan şoförü worker'a döndür
CREATE OR REPLACE FUNCTION public.trg_fn_sync_driver_profile_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Yeni atanan aktif şoför hesabını 'driver' yap (sadece 'worker' ise)
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.is_active = true AND NEW.driver_profile_id IS NOT NULL THEN
    UPDATE public.profiles
    SET system_role = 'driver',
        updated_at = now()
    WHERE id = NEW.driver_profile_id
      AND system_role = 'worker';
  END IF;

  -- Eski şoförün numarası silindiyse, değiştiyse veya araç pasif/silindiyse:
  -- Başka aktif aracı kalmadıysa tekrar 'worker' yap
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.driver_profile_id IS NOT NULL THEN
    IF TG_OP = 'DELETE'
       OR NEW.is_active IS NOT TRUE
       OR NEW.driver_profile_id IS DISTINCT FROM OLD.driver_profile_id
    THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.shuttle_routes sr
        WHERE sr.is_active = true
          AND sr.driver_profile_id = OLD.driver_profile_id
      ) THEN
        UPDATE public.profiles
        SET system_role = 'worker',
            updated_at = now()
        WHERE id = OLD.driver_profile_id
          AND system_role = 'driver';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_driver_profile_roles ON public.shuttle_routes;
CREATE TRIGGER trg_sync_driver_profile_roles
  AFTER INSERT OR UPDATE OF driver_profile_id, is_active OR DELETE ON public.shuttle_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_sync_driver_profile_roles();

-- 3. handle_new_user(): Kayıt olan telefon numarası aktif bir araçta kayıtlıysa otomatik 'driver' yap ve bağla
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
  v_norm_phone text;
  v_full text;
  v_prefix text;
  v_invite text;
  v_org_id uuid;
  v_is_registered_driver boolean := false;
BEGIN
  IF v_role NOT IN ('hr', 'worker', 'driver') THEN
    v_role := 'worker';
  END IF;

  v_phone := coalesce(
    nullif(NEW.phone, ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '')
  );
  v_norm_phone := public.normalize_tr_phone_digits(v_phone);

  -- Telefon numarası aktif bir servis aracında kayıtlıysa rolü otomatik 'driver' yap
  IF v_role = 'worker' AND v_norm_phone IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.shuttle_routes sr
      WHERE sr.is_active = true
        AND public.normalize_tr_phone_digits(sr.driver_phone) = v_norm_phone
    ) INTO v_is_registered_driver;

    IF v_is_registered_driver THEN
      v_role := 'driver';
    END IF;
  END IF;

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
  IF v_norm_phone IS NOT NULL AND v_role IN ('worker', 'driver') THEN
    UPDATE public.shuttle_routes
    SET driver_profile_id = NEW.id
    WHERE is_active = true
      AND driver_profile_id IS NULL
      AND public.normalize_tr_phone_digits(driver_phone) = v_norm_phone;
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

-- 4. Mevcut kayıtları senkronize et: aktif araç telefonu eşleşen 'worker' hesaplarını 'driver' yap
UPDATE public.shuttle_routes sr
SET driver_profile_id = p.id
FROM public.profiles p
WHERE sr.is_active = true
  AND sr.driver_profile_id IS NULL
  AND p.system_role IN ('worker', 'driver')
  AND public.normalize_tr_phone_digits(sr.driver_phone) IS NOT NULL
  AND public.normalize_tr_phone_digits(sr.driver_phone) = public.normalize_tr_phone_digits(p.phone);

UPDATE public.profiles p
SET system_role = 'driver',
    updated_at = now()
WHERE p.system_role = 'worker'
  AND EXISTS (
    SELECT 1
    FROM public.shuttle_routes sr
    WHERE sr.is_active = true
      AND sr.driver_profile_id = p.id
  );
