-- Taşeron Puantaj — 0011 Profillerde Ad (first_name) ve Soyad (last_name) Alanları

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text;

-- Mevcut kayıtları full_name üzerinden ad / soyad olarak doldur
UPDATE public.profiles
SET
  first_name = CASE
    WHEN position(' ' in trim(full_name)) > 0
      THEN trim(regexp_replace(trim(full_name), '\s+[^\s]+$', ''))
    ELSE trim(full_name)
  END,
  last_name = CASE
    WHEN position(' ' in trim(full_name)) > 0
      THEN trim(regexp_replace(trim(full_name), '^.*\s+', ''))
    ELSE ''
  END
WHERE first_name IS NULL;

-- Yeni kullanıcı kaydında first_name + last_name + full_name birlikte yaz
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
  v_full text;
  v_prefix text;
  v_invite text;
  v_org_id uuid;
BEGIN
  IF v_role NOT IN ('hr', 'worker') THEN
    v_role := 'worker';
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
