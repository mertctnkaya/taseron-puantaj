-- Taşeron Puantaj — 0021 Kurucu Test / Dev Lab Altyapısı

-- 1) Sahte test kullanıcılarını gerçek hesaplardan ayırmak için is_test_user bayrağı
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_test_user boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_profiles_is_test_user
  ON public.profiles (is_test_user)
  WHERE is_test_user = true;

-- 2) Sahte test işçisi oluştur (auth.users + profiles + opsiyonel hr_worker_memberships)
CREATE OR REPLACE FUNCTION public.founder_sim_create_worker(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_tc_kimlik_no text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_iban text DEFAULT NULL,
  p_hr_org_id uuid DEFAULT NULL,
  p_workspace_id uuid DEFAULT NULL,
  p_stop_id uuid DEFAULT NULL,
  p_share_tc boolean DEFAULT true,
  p_share_iban boolean DEFAULT true,
  p_share_documents boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid := gen_random_uuid();
  v_name text := trim(coalesce(p_full_name, ''));
  v_email text;
  v_share_any boolean;
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Çalışan adı boş bırakılamaz.';
  END IF;

  v_email := coalesce(
    nullif(lower(trim(p_email)), ''),
    'sim_' || substr(replace(v_user_id::text, '-', ''), 1, 10) || '@sim.taseron.local'
  );
  v_share_any := coalesce(p_share_tc, true) OR coalesce(p_share_iban, true) OR coalesce(p_share_documents, true);

  INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    recovery_token,
    email_change_token_new,
    email_change
  )
  VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object(
      'full_name', v_name,
      'requested_role', 'worker',
      'kvkk_accepted', true,
      'is_test_user', true
    ),
    now(),
    now(),
    '',
    '',
    '',
    ''
  );

  UPDATE public.profiles
  SET
    full_name = v_name,
    phone = nullif(trim(p_phone), ''),
    email = v_email,
    tc_kimlik_no = nullif(trim(p_tc_kimlik_no), ''),
    bank_name = nullif(trim(p_bank_name), ''),
    iban = nullif(trim(p_iban), ''),
    system_role = 'worker',
    is_active = true,
    is_test_user = true,
    kvkk_accepted_at = now(),
    default_share_sensitive_with_hr = v_share_any
  WHERE id = v_user_id;

  IF p_hr_org_id IS NOT NULL THEN
    INSERT INTO public.hr_worker_memberships (
      hr_org_id,
      worker_id,
      assigned_workspace_id,
      primary_stop_id,
      is_currently_active,
      status,
      share_sensitive_data,
      share_tc,
      share_iban,
      share_documents
    )
    VALUES (
      p_hr_org_id,
      v_user_id,
      p_workspace_id,
      p_stop_id,
      true,
      'active',
      v_share_any,
      coalesce(p_share_tc, true),
      coalesce(p_share_iban, true),
      coalesce(p_share_documents, true)
    );
  END IF;

  RETURN jsonb_build_object('id', v_user_id, 'email', v_email);
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_create_worker(
  text, text, text, text, text, text, uuid, uuid, uuid, boolean, boolean, boolean
) TO authenticated;

-- 3) Sahte test işçisinin profil, durak, İK ve gizlilik ayarlarını güncelle
CREATE OR REPLACE FUNCTION public.founder_sim_update_worker(
  p_worker_id uuid,
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_tc_kimlik_no text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_iban text DEFAULT NULL,
  p_hr_org_id uuid DEFAULT NULL,
  p_workspace_id uuid DEFAULT NULL,
  p_stop_id uuid DEFAULT NULL,
  p_share_tc boolean DEFAULT true,
  p_share_iban boolean DEFAULT true,
  p_share_documents boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_name text := trim(coalesce(p_full_name, ''));
  v_email text;
  v_share_any boolean;
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_worker_id AND is_test_user = true
  ) THEN
    RAISE EXCEPTION 'Yalnızca test kullanıcıları buradan düzenlenebilir.';
  END IF;

  IF v_name = '' THEN
    RAISE EXCEPTION 'Çalışan adı boş bırakılamaz.';
  END IF;

  v_share_any := coalesce(p_share_tc, true) OR coalesce(p_share_iban, true) OR coalesce(p_share_documents, true);
  v_email := nullif(lower(trim(p_email)), '');

  UPDATE public.profiles
  SET
    full_name = v_name,
    phone = nullif(trim(p_phone), ''),
    email = coalesce(v_email, email),
    tc_kimlik_no = nullif(trim(p_tc_kimlik_no), ''),
    bank_name = nullif(trim(p_bank_name), ''),
    iban = nullif(trim(p_iban), ''),
    default_share_sensitive_with_hr = v_share_any
  WHERE id = p_worker_id;

  IF p_hr_org_id IS NOT NULL THEN
    UPDATE public.hr_worker_memberships
    SET is_currently_active = false
    WHERE worker_id = p_worker_id
      AND hr_org_id <> p_hr_org_id
      AND is_currently_active = true;

    INSERT INTO public.hr_worker_memberships (
      hr_org_id,
      worker_id,
      assigned_workspace_id,
      primary_stop_id,
      is_currently_active,
      status,
      share_sensitive_data,
      share_tc,
      share_iban,
      share_documents
    )
    VALUES (
      p_hr_org_id,
      p_worker_id,
      p_workspace_id,
      p_stop_id,
      true,
      'active',
      v_share_any,
      coalesce(p_share_tc, true),
      coalesce(p_share_iban, true),
      coalesce(p_share_documents, true)
    )
    ON CONFLICT (hr_org_id, worker_id) DO UPDATE
      SET
        assigned_workspace_id = EXCLUDED.assigned_workspace_id,
        primary_stop_id = EXCLUDED.primary_stop_id,
        is_currently_active = true,
        status = 'active',
        share_sensitive_data = EXCLUDED.share_sensitive_data,
        share_tc = EXCLUDED.share_tc,
        share_iban = EXCLUDED.share_iban,
        share_documents = EXCLUDED.share_documents,
        updated_at = now();
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_update_worker(
  uuid, text, text, text, text, text, text, uuid, uuid, uuid, boolean, boolean, boolean
) TO authenticated;

-- 4) Test işçisi yerine vardiya beyanı bildir (Geliyorum / Gelmiyorum / Geç İptal / Yedek)
CREATE OR REPLACE FUNCTION public.founder_sim_set_attendance(
  p_worker_id uuid,
  p_shift_id uuid,
  p_intent_status text,
  p_intent_reason text DEFAULT NULL,
  p_override_stop_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_worker_id AND is_test_user = true
  ) THEN
    RAISE EXCEPTION 'Yalnızca test kullanıcıları için simülasyon yapılabilir.';
  END IF;

  IF p_intent_status NOT IN ('coming', 'not_coming', 'waitlist', 'late_cancelled', 'no_response') THEN
    RAISE EXCEPTION 'Geçersiz beyan durumu.';
  END IF;

  INSERT INTO public.attendance_records (
    shift_instance_id,
    worker_id,
    override_stop_id,
    intent_status,
    intent_reason,
    intent_updated_at
  )
  VALUES (
    p_shift_id,
    p_worker_id,
    p_override_stop_id,
    p_intent_status,
    nullif(trim(p_intent_reason), ''),
    now()
  )
  ON CONFLICT (shift_instance_id, worker_id) DO UPDATE
    SET
      intent_status = EXCLUDED.intent_status,
      intent_reason = EXCLUDED.intent_reason,
      override_stop_id = coalesce(EXCLUDED.override_stop_id, public.attendance_records.override_stop_id),
      intent_updated_at = now();
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_set_attendance(uuid, uuid, text, text, uuid) TO authenticated;

-- 5) Test işçisi adına özel durak talebi gönder
CREATE OR REPLACE FUNCTION public.founder_sim_submit_stop_request(
  p_worker_id uuid,
  p_workspace_id uuid,
  p_proposed_name text,
  p_district text DEFAULT 'Gebze',
  p_description text DEFAULT NULL,
  p_maps_url text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_worker_id AND is_test_user = true
  ) THEN
    RAISE EXCEPTION 'Yalnızca test kullanıcıları için simülasyon yapılabilir.';
  END IF;

  INSERT INTO public.stop_requests (
    workspace_id,
    requested_by,
    proposed_name,
    district,
    description,
    maps_url,
    status
  )
  VALUES (
    p_workspace_id,
    p_worker_id,
    trim(p_proposed_name),
    coalesce(nullif(trim(p_district), ''), 'Gebze'),
    nullif(trim(p_description), ''),
    nullif(trim(p_maps_url), ''),
    'pending_hr'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_submit_stop_request(uuid, uuid, text, text, text, text) TO authenticated;

-- 6) Test işçisi adına fabrika sohbetine mesaj gönder
CREATE OR REPLACE FUNCTION public.founder_sim_send_chat_message(
  p_worker_id uuid,
  p_workspace_id uuid,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_worker_id AND is_test_user = true
  ) THEN
    RAISE EXCEPTION 'Yalnızca test kullanıcıları için simülasyon yapılabilir.';
  END IF;

  IF trim(coalesce(p_body, '')) = '' THEN
    RAISE EXCEPTION 'Mesaj metni boş olamaz.';
  END IF;

  INSERT INTO public.chat_messages (workspace_id, sender_id, body)
  VALUES (p_workspace_id, p_worker_id, trim(p_body));
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_send_chat_message(uuid, uuid, text) TO authenticated;

-- 7) Tek test işçisini sil (sadece is_test_user = true olan hesaplar)
CREATE OR REPLACE FUNCTION public.founder_sim_delete_worker(p_worker_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  DELETE FROM auth.users
  WHERE id = p_worker_id
    AND EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = p_worker_id AND p.is_test_user = true
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_delete_worker(uuid) TO authenticated;

-- 8) Tüm test işçilerini tek seferde temizle
CREATE OR REPLACE FUNCTION public.founder_sim_purge_all()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF NOT public.auth_is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Kurucu tarafından yapılabilir.';
  END IF;

  WITH target_ids AS (
    SELECT id FROM public.profiles WHERE is_test_user = true
  ),
  deleted AS (
    DELETE FROM auth.users
    WHERE id IN (SELECT id FROM target_ids)
    RETURNING id
  )
  SELECT count(*)::integer INTO v_count FROM deleted;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.founder_sim_purge_all() TO authenticated;
