-- Taşeron Puantaj — 0010 Kayıt Öncesi E-posta ve Telefon Çift Kayıt Kontrolü

CREATE OR REPLACE FUNCTION public.check_registration_available(
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_clean_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_norm_phone text := NULL;
  v_email_taken boolean := false;
  v_phone_taken boolean := false;
BEGIN
  IF length(v_digits) = 10 AND left(v_digits, 1) = '5' THEN
    v_norm_phone := '+90' || v_digits;
  ELSIF length(v_digits) = 11 AND left(v_digits, 2) = '05' THEN
    v_norm_phone := '+9' || v_digits;
  ELSIF length(v_digits) = 12 AND left(v_digits, 3) = '905' THEN
    v_norm_phone := '+' || v_digits;
  ELSIF length(v_digits) > 0 THEN
    v_norm_phone := '+' || v_digits;
  END IF;

  IF v_clean_email IS NOT NULL THEN
    SELECT (
      EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = v_clean_email)
      OR EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_clean_email)
    ) INTO v_email_taken;
  END IF;

  IF v_norm_phone IS NOT NULL THEN
    SELECT (
      EXISTS (SELECT 1 FROM public.profiles WHERE phone = v_norm_phone)
      OR EXISTS (
        SELECT 1 FROM auth.users
        WHERE phone = v_norm_phone
           OR raw_user_meta_data->>'phone' = v_norm_phone
      )
    ) INTO v_phone_taken;
  END IF;

  RETURN jsonb_build_object(
    'email_taken', coalesce(v_email_taken, false),
    'phone_taken', coalesce(v_phone_taken, false)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_registration_available(text, text) TO anon, authenticated, service_role;
