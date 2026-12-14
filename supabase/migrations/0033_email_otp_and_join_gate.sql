-- Taşeron Puantaj — 0033 E-posta 6 Haneli Doğrulama Kodu & İK Katılım Kilidi

-- 1. Profilde e-posta doğrulama zaman damgası
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

-- 2. E-posta OTP Kodları Tablosu (RLS ile istemcilere tamamen kapalı)
CREATE TABLE IF NOT EXISTS public.email_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_verify_profile_created
  ON public.email_verification_codes (profile_id, created_at DESC);

ALTER TABLE public.email_verification_codes ENABLE ROW LEVEL SECURITY;

-- 3. Edge Function (service_role) için 6 haneli e-posta doğrulama kodu üreticisi
CREATE OR REPLACE FUNCTION public.issue_email_verification_code(
  p_profile_id uuid,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_recent timestamptz;
  v_code text;
  v_hash text;
BEGIN
  IF p_profile_id IS NULL THEN
    RAISE EXCEPTION 'Kullanıcı kimliği gerekli.';
  END IF;

  IF length(v_email) > 254
     OR v_email LIKE '%..%'
     OR v_email !~ '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
     OR v_email LIKE '%@tel.taseronpuantaj.app' THEN
    RAISE EXCEPTION 'Lütfen geçerli bir kişisel e-posta adresi girin.';
  END IF;

  PERFORM public.enforce_rate_limit('email_otp:' || p_profile_id::text, 5, 3600);

  SELECT created_at INTO v_recent
  FROM public.email_verification_codes
  WHERE profile_id = p_profile_id
    AND consumed_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_recent IS NOT NULL AND v_recent > now() - interval '60 seconds' THEN
    RAISE EXCEPTION 'Yeni kod istemek için lütfen 1 dakika bekleyin.';
  END IF;

  v_code := lpad(floor(random() * 1000000)::integer::text, 6, '0');
  v_hash := encode(extensions.digest(v_code, 'sha256'), 'hex');

  INSERT INTO public.email_verification_codes (
    profile_id,
    email,
    code_hash,
    expires_at
  )
  VALUES (
    p_profile_id,
    v_email,
    v_hash,
    now() + interval '10 minutes'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'email', v_email,
    'code', v_code,
    'expires_in_seconds', 600
  );
END;
$$;

REVOKE ALL ON FUNCTION public.issue_email_verification_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_email_verification_code(uuid, text) TO service_role;

-- 4. 6 haneli e-posta doğrulama kodunu doğrula ve email_verified_at damgala
CREATE OR REPLACE FUNCTION public.verify_email_verification_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_row public.email_verification_codes%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF length(v_clean) <> 6 THEN
    RAISE EXCEPTION 'Lütfen e-postanıza gelen 6 haneli kodu eksiksiz girin.';
  END IF;

  SELECT * INTO v_row
  FROM public.email_verification_codes
  WHERE profile_id = v_uid
    AND consumed_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aktif doğrulama kodu bulunamadı. Lütfen yeni kod isteyin.';
  END IF;

  IF v_row.expires_at < v_now THEN
    RAISE EXCEPTION 'Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.';
  END IF;

  IF v_row.attempts >= 5 THEN
    RAISE EXCEPTION 'Çok fazla hatalı deneme yaptınız. Lütfen yeni kod isteyin.';
  END IF;

  IF v_row.code_hash <> encode(extensions.digest(v_clean, 'sha256'), 'hex') THEN
    UPDATE public.email_verification_codes
    SET attempts = attempts + 1
    WHERE id = v_row.id;
    RAISE EXCEPTION 'Doğrulama kodu hatalı.';
  END IF;

  UPDATE public.email_verification_codes
  SET consumed_at = v_now
  WHERE id = v_row.id;

  UPDATE public.profiles
  SET
    email = v_row.email,
    email_verified_at = v_now,
    updated_at = v_now
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'email', v_row.email,
    'email_verified_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_email_verification_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_email_verification_code(text) TO authenticated;

-- 5. E-posta değiştiğinde email_verified_at sıfırla
CREATE OR REPLACE FUNCTION public.update_my_contact_email(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_prev_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF length(v_email) > 254
     OR v_email LIKE '%..%'
     OR v_email !~ '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$' THEN
    RAISE EXCEPTION 'Lütfen geçerli bir e-posta adresi girin.';
  END IF;

  IF v_email LIKE '%@tel.taseronpuantaj.app' THEN
    RAISE EXCEPTION 'Lütfen kendi kişisel e-posta adresinizi girin.';
  END IF;

  SELECT lower(trim(coalesce(email, ''))) INTO v_prev_email
  FROM public.profiles
  WHERE id = v_uid;

  UPDATE public.profiles
  SET
    email = v_email,
    email_verified_at = CASE WHEN v_prev_email = v_email THEN email_verified_at ELSE NULL END,
    updated_at = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object('ok', true, 'email', v_email);
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_contact_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_contact_email(text) TO authenticated;

-- 6. İK'ya Katılım Kilidi: E-posta doğrulanmamışsa yeni İK firmasına katılımı engelle
CREATE OR REPLACE FUNCTION public.join_hr_by_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email_verified_at timestamptz;
  v_org public.hr_organizations%ROWTYPE;
  v_existing public.hr_worker_memberships%ROWTYPE;
  v_default_ws uuid;
  v_membership_id uuid;
  v_target_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT email_verified_at INTO v_email_verified_at
  FROM public.profiles
  WHERE id = v_uid;

  IF v_email_verified_at IS NULL THEN
    RAISE EXCEPTION 'İK firmasına katılabilmek için önce e-posta adresinizi 6 haneli kod ile doğrulamanız gerekiyor.';
  END IF;

  PERFORM public.enforce_rate_limit('join_hr:' || v_uid::text, 8, 900);

  SELECT * INTO v_org
  FROM public.hr_organizations
  WHERE upper(invite_code) = upper(trim(coalesce(p_invite_code, '')))
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Geçersiz veya aktif olmayan İK davet kodu.';
  END IF;

  IF v_org.invite_code_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Bu İK firmasının davet kodu şu anda geçici olarak kapatılmıştır.';
  END IF;

  IF v_org.invite_code_expires_at IS NOT NULL AND v_org.invite_code_expires_at <= now() THEN
    RAISE EXCEPTION 'Bu davet kodunun süresi dolmuştur. Lütfen İK yöneticinizden güncel kodu isteyin.';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_worker_memberships
  WHERE hr_org_id = v_org.id AND worker_id = v_uid;

  IF FOUND AND v_existing.status = 'blacklisted' THEN
    RAISE EXCEPTION 'Bu İK firmasına katılım yetkiniz bulunmamaktadır.';
  END IF;

  IF FOUND AND v_existing.status = 'pending_approval' THEN
    RETURN jsonb_build_object(
      'membership_id', v_existing.id,
      'hr_org_id', v_org.id,
      'hr_org_name', v_org.name,
      'assigned_workspace_id', v_existing.assigned_workspace_id,
      'status', 'pending_approval'
    );
  END IF;

  SELECT id INTO v_default_ws
  FROM public.factory_hr_links
  WHERE hr_org_id = v_org.id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  v_target_status := CASE
    WHEN v_org.require_member_approval IS TRUE THEN 'pending_approval'
    ELSE 'active'
  END;

  IF v_target_status = 'pending_approval' THEN
    INSERT INTO public.hr_worker_memberships (
      hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status
    )
    VALUES (v_org.id, v_uid, v_default_ws, false, 'pending_approval')
    ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
      status = 'pending_approval',
      is_currently_active = false,
      assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws),
      updated_at = now()
    RETURNING id INTO v_membership_id;
  ELSE
    UPDATE public.hr_worker_memberships
    SET is_currently_active = false
    WHERE worker_id = v_uid AND is_currently_active = true;

    INSERT INTO public.hr_worker_memberships (
      hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status
    )
    VALUES (v_org.id, v_uid, v_default_ws, true, 'active')
    ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
      status = 'active',
      is_currently_active = true,
      assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws),
      updated_at = now()
    RETURNING id INTO v_membership_id;
  END IF;

  RETURN jsonb_build_object(
    'membership_id', v_membership_id,
    'hr_org_id', v_org.id,
    'hr_org_name', v_org.name,
    'assigned_workspace_id', v_default_ws,
    'status', v_target_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.join_hr_by_code(text) TO authenticated;
