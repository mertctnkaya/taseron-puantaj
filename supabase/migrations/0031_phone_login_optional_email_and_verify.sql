-- Taşeron Puantaj — 0031 Opsiyonel E-posta, Telefon Girişi Çözümleyici, Doğrulama & Telefonla Hesap Silme

-- 1. Yeni kullanıcı triggerı: sentetik telefon-epostalarını profiles.email içine yazma
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'first_name', '')), '');
  v_last text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'last_name', '')), '');
  v_raw_phone text;
  v_norm_digits text;
  v_phone text;
  v_full text;
  v_clean_email text;
BEGIN
  v_raw_phone := coalesce(
    nullif(NEW.phone, ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'phone', '')), '')
  );

  v_norm_digits := public.normalize_tr_phone_digits(v_raw_phone);
  IF v_norm_digits IS NOT NULL AND length(v_norm_digits) = 10 THEN
    v_phone := '+90' || v_norm_digits;
  ELSE
    v_phone := v_raw_phone;
  END IF;

  v_full := coalesce(
    nullif(trim(concat_ws(' ', v_first, v_last)), ''),
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), ''),
    'Yeni Kullanıcı'
  );

  IF NEW.email IS NOT NULL AND lower(trim(NEW.email)) NOT LIKE '%@tel.taseronpuantaj.app' THEN
    v_clean_email := lower(trim(NEW.email));
  ELSE
    v_clean_email := NULL;
  END IF;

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
    v_clean_email,
    'worker',
    CASE
      WHEN (NEW.raw_user_meta_data->>'kvkk_accepted')::boolean IS TRUE THEN now()
      ELSE NULL
    END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 2. Edge Function (service_role) için telefon numarasından Auth giriş e-postasını çözümle
CREATE OR REPLACE FUNCTION public.resolve_login_email_by_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_digits text := public.normalize_tr_phone_digits(p_phone);
  v_email text;
BEGIN
  IF v_digits IS NULL OR length(v_digits) <> 10 THEN
    RETURN NULL;
  END IF;

  SELECT u.email
  INTO v_email
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.is_active = true
    AND p.deleted_at IS NULL
    AND public.normalize_tr_phone_digits(p.phone) = v_digits
  ORDER BY p.created_at DESC
  LIMIT 1;

  RETURN v_email;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email_by_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_login_email_by_phone(text) TO service_role;

-- 3. Telefon Doğrulama Kodları Tablosu (RLS ile istemcilere tamamen kapalı)
CREATE TABLE IF NOT EXISTS public.phone_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone text NOT NULL,
  code_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_phone_verify_profile_created
  ON public.phone_verification_codes (profile_id, created_at DESC);

ALTER TABLE public.phone_verification_codes ENABLE ROW LEVEL SECURITY;

-- Giriş yapmış kullanıcı için telefon doğrulama kodu üret (rate-limit korumalı)
CREATE OR REPLACE FUNCTION public.request_phone_verification_code()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_phone text;
  v_digits text;
  v_recent timestamptz;
  v_code text;
  v_hash text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  PERFORM public.enforce_rate_limit('phone_verify_req:' || v_uid::text, 5, 3600);

  SELECT phone INTO v_phone
  FROM public.profiles
  WHERE id = v_uid AND is_active = true AND deleted_at IS NULL;

  v_digits := public.normalize_tr_phone_digits(v_phone);
  IF v_digits IS NULL OR length(v_digits) <> 10 THEN
    RAISE EXCEPTION 'Hesabınızda geçerli bir Türkiye cep telefonu numarası kayıtlı değil.';
  END IF;

  SELECT created_at INTO v_recent
  FROM public.phone_verification_codes
  WHERE profile_id = v_uid
    AND consumed_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_recent IS NOT NULL AND v_recent > now() - interval '60 seconds' THEN
    RAISE EXCEPTION 'Yeni kod istemek için lütfen 1 dakika bekleyin.';
  END IF;

  v_code := lpad(floor(random() * 1000000)::integer::text, 6, '0');
  v_hash := encode(extensions.digest(v_code, 'sha256'), 'hex');

  INSERT INTO public.phone_verification_codes (
    profile_id,
    phone,
    code_hash,
    expires_at
  )
  VALUES (
    v_uid,
    '+90' || v_digits,
    v_hash,
    now() + interval '5 minutes'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'phone', '+90' || v_digits,
    'expires_in_seconds', 300,
    'test_code', v_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_phone_verification_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_phone_verification_code() TO authenticated;

-- 6 haneli telefon doğrulama kodunu kontrol et ve phone_verified_at damgala
CREATE OR REPLACE FUNCTION public.verify_phone_verification_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  v_row public.phone_verification_codes%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF length(v_clean) <> 6 THEN
    RAISE EXCEPTION 'Lütfen 6 haneli doğrulama kodunu eksiksiz girin.';
  END IF;

  SELECT * INTO v_row
  FROM public.phone_verification_codes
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
    UPDATE public.phone_verification_codes
    SET attempts = attempts + 1
    WHERE id = v_row.id;
    RAISE EXCEPTION 'Doğrulama kodu hatalı.';
  END IF;

  UPDATE public.phone_verification_codes
  SET consumed_at = v_now
  WHERE id = v_row.id;

  UPDATE public.profiles
  SET
    phone_verified_at = v_now,
    updated_at = v_now
  WHERE id = v_uid;

  RETURN jsonb_build_object(
    'ok', true,
    'phone_verified_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_phone_verification_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_phone_verification_code(text) TO authenticated;

-- 4. Ayarlar'dan iletişim e-postasını kaydetme / güncelleme
CREATE OR REPLACE FUNCTION public.update_my_contact_email(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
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

  UPDATE public.profiles
  SET
    email = v_email,
    updated_at = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object('ok', true, 'email', v_email);
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_contact_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_contact_email(text) TO authenticated;

-- 5. Hesap Silme Onayı: HESABIMI SIL yerine kullanıcının kendi telefon numarasını doğrular
CREATE OR REPLACE FUNCTION public.worker_anonymize_my_account(p_confirm_text text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_my_phone text;
  v_my_email text;
  v_expected_digits text;
  v_input_digits text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT phone, email
  INTO v_my_phone, v_my_email
  FROM public.profiles
  WHERE id = v_uid;

  v_expected_digits := public.normalize_tr_phone_digits(v_my_phone);
  v_input_digits := public.normalize_tr_phone_digits(p_confirm_text);

  IF v_expected_digits IS NOT NULL AND length(v_expected_digits) = 10 THEN
    IF v_input_digits IS DISTINCT FROM v_expected_digits THEN
      RAISE EXCEPTION 'Onay için hesabınıza kayıtlı telefon numaranızı doğru yazmalısınız.';
    END IF;
  ELSIF v_my_email IS NOT NULL AND trim(v_my_email) <> '' THEN
    IF lower(trim(coalesce(p_confirm_text, ''))) <> lower(trim(v_my_email)) THEN
      RAISE EXCEPTION 'Onay için hesabınıza kayıtlı e-posta adresinizi yazmalısınız.';
    END IF;
  ELSIF upper(trim(coalesce(p_confirm_text, ''))) <> 'ONAYLIYORUM' THEN
    RAISE EXCEPTION 'Onay bilgisi eşleşmedi.';
  END IF;

  INSERT INTO public.kvkk_audit_logs (
    actor_id, target_worker_id, action, resource_type, metadata
  )
  VALUES (
    v_uid, v_uid, 'delete_account', 'profiles', jsonb_build_object('mode', 'self_anonymize')
  );

  DELETE FROM public.worker_documents WHERE worker_id = v_uid;

  UPDATE public.hr_worker_memberships
  SET
    status = 'left',
    is_currently_active = false,
    share_sensitive_data = false,
    share_tc = false,
    share_iban = false,
    share_documents = false,
    custom_stop_text = NULL,
    updated_at = v_now
  WHERE worker_id = v_uid;

  UPDATE public.profiles
  SET
    full_name = 'Anonim Kullanıcı',
    first_name = NULL,
    last_name = NULL,
    phone = NULL,
    email = NULL,
    tc_kimlik_no = NULL,
    tc_kimlik_no_enc = NULL,
    bank_name = NULL,
    iban = NULL,
    iban_enc = NULL,
    default_share_sensitive_with_hr = false,
    is_active = false,
    deleted_at = v_now,
    updated_at = v_now
  WHERE id = v_uid;

  RETURN jsonb_build_object('ok', true, 'deleted_at', v_now);
END;
$$;

GRANT EXECUTE ON FUNCTION public.worker_anonymize_my_account(text) TO authenticated;
