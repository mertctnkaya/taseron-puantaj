-- Taşeron Puantaj — 0029 Tam KVKK Teknik Paketi (Şifreleme, Audit Log, Versiyonlu Rıza & Veri İmha)
-- Faz 1: pgcrypto alan şifreleme + değiştirilemez erişim izi + Madde 11 dışa aktarım/anonimleştirme + otomatik imha

-- 1. pgcrypto eklentisi ve özel şifreleme anahtarı şeması
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.kvkk_keys (
  key_name text PRIMARY KEY,
  secret_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.kvkk_keys FROM PUBLIC, anon, authenticated;

INSERT INTO private.kvkk_keys (key_name, secret_key)
VALUES ('profile_pii_v1', encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (key_name) DO NOTHING;

CREATE OR REPLACE FUNCTION private.encrypt_pii(p_plain text)
RETURNS bytea
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
DECLARE
  v_secret text;
  v_clean text := nullif(trim(coalesce(p_plain, '')), '');
BEGIN
  IF v_clean IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT secret_key INTO v_secret FROM private.kvkk_keys WHERE key_name = 'profile_pii_v1';
  IF v_secret IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN extensions.pgp_sym_encrypt(v_clean, v_secret, 'cipher-algo=aes256');
END;
$$;

CREATE OR REPLACE FUNCTION private.decrypt_pii(p_cipher bytea)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
DECLARE
  v_secret text;
BEGIN
  IF p_cipher IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT secret_key INTO v_secret FROM private.kvkk_keys WHERE key_name = 'profile_pii_v1';
  IF v_secret IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN extensions.pgp_sym_decrypt(p_cipher, v_secret);
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.encrypt_pii(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.decrypt_pii(bytea) FROM PUBLIC, anon, authenticated;

-- 2. profiles üzerinde şifreli PII sütunları ve yumuşak/anonim silme tarihi
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tc_kimlik_no_enc bytea,
  ADD COLUMN IF NOT EXISTS iban_enc bytea,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE OR REPLACE FUNCTION public.sync_profile_pii_encryption()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.tc_kimlik_no IS DISTINCT FROM OLD.tc_kimlik_no THEN
    NEW.tc_kimlik_no_enc := private.encrypt_pii(NEW.tc_kimlik_no);
  END IF;
  IF TG_OP = 'INSERT' OR NEW.iban IS DISTINCT FROM OLD.iban THEN
    NEW.iban_enc := private.encrypt_pii(NEW.iban);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_pii_encryption ON public.profiles;
CREATE TRIGGER trg_profiles_sync_pii_encryption
  BEFORE INSERT OR UPDATE OF tc_kimlik_no, iban ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_pii_encryption();

-- Mevcut kayıtlar için tek seferlik geriye dönük şifreli alan doldurma
UPDATE public.profiles
SET
  tc_kimlik_no_enc = COALESCE(tc_kimlik_no_enc, private.encrypt_pii(tc_kimlik_no)),
  iban_enc = COALESCE(iban_enc, private.encrypt_pii(iban))
WHERE (tc_kimlik_no IS NOT NULL AND tc_kimlik_no_enc IS NULL)
   OR (iban IS NOT NULL AND iban_enc IS NULL);

-- 3. Değiştirilemez KVKK Erişim İzi (Append-Only Audit Logs)
CREATE TABLE IF NOT EXISTS public.kvkk_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  hr_org_id uuid REFERENCES public.hr_organizations(id) ON DELETE SET NULL,
  target_worker_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (char_length(action) BETWEEN 2 AND 80),
  resource_type text,
  resource_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kvkk_audit_org_created
  ON public.kvkk_audit_logs (hr_org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kvkk_audit_worker_created
  ON public.kvkk_audit_logs (target_worker_id, created_at DESC);

ALTER TABLE public.kvkk_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kvkk_audit_select_authorized ON public.kvkk_audit_logs;
CREATE POLICY kvkk_audit_select_authorized ON public.kvkk_audit_logs
  FOR SELECT TO authenticated
  USING (
    public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.hr_members hm
      WHERE hm.hr_org_id = kvkk_audit_logs.hr_org_id
        AND hm.profile_id = auth.uid()
        AND hm.is_active = true
        AND hm.role = 'org_owner'
    )
    OR target_worker_id = auth.uid()
  );

CREATE OR REPLACE FUNCTION public.log_kvkk_audit(
  p_hr_org_id uuid,
  p_target_worker_id uuid,
  p_action text,
  p_resource_type text DEFAULT NULL,
  p_resource_id text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_action text := left(trim(coalesce(p_action, '')), 80);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF char_length(v_action) < 2 THEN
    RAISE EXCEPTION 'Geçersiz audit işlem adı.';
  END IF;

  IF NOT public.auth_is_super_admin() THEN
    IF p_hr_org_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.hr_members hm
        WHERE hm.hr_org_id = p_hr_org_id
          AND hm.profile_id = v_uid
          AND hm.is_active = true
      ) AND p_target_worker_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Bu firma için KVKK erişim kaydı oluşturma yetkiniz yok.';
      END IF;
    ELSIF p_target_worker_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Yetkisiz KVKK erişim kaydı.';
    END IF;
  END IF;

  INSERT INTO public.kvkk_audit_logs (
    actor_id,
    hr_org_id,
    target_worker_id,
    action,
    resource_type,
    resource_id,
    metadata
  )
  VALUES (
    v_uid,
    p_hr_org_id,
    p_target_worker_id,
    v_action,
    nullif(trim(coalesce(p_resource_type, '')), ''),
    nullif(trim(coalesce(p_resource_id, '')), ''),
    coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_kvkk_audit(uuid, uuid, text, text, text, jsonb) TO authenticated;

-- 4. Versiyonlu KVKK Aydınlatma / Açık Rıza Onay Geçmişi
CREATE TABLE IF NOT EXISTS public.kvkk_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (char_length(consent_type) BETWEEN 2 AND 80),
  policy_version text NOT NULL DEFAULT 'v1.0',
  accepted boolean NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kvkk_consents_user_created
  ON public.kvkk_consents (user_id, created_at DESC);

ALTER TABLE public.kvkk_consents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kvkk_consents_select_own ON public.kvkk_consents;
CREATE POLICY kvkk_consents_select_own ON public.kvkk_consents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.auth_is_super_admin());

DROP POLICY IF EXISTS kvkk_consents_insert_own ON public.kvkk_consents;
CREATE POLICY kvkk_consents_insert_own ON public.kvkk_consents
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.record_kvkk_consent(
  p_consent_type text,
  p_policy_version text DEFAULT 'v1.0',
  p_accepted boolean DEFAULT true,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  INSERT INTO public.kvkk_consents (
    user_id,
    consent_type,
    policy_version,
    accepted,
    metadata
  )
  VALUES (
    v_uid,
    left(trim(coalesce(p_consent_type, 'genel')), 80),
    left(trim(coalesce(p_policy_version, 'v1.0')), 24),
    coalesce(p_accepted, false),
    coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_kvkk_consent(text, text, boolean, jsonb) TO authenticated;

-- 5. KVKK Madde 11 — Çalışanın Tüm Verilerini JSON Olarak Dışa Aktarması
CREATE OR REPLACE FUNCTION public.worker_export_my_kvkk_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_memberships jsonb;
  v_consents jsonb;
  v_docs jsonb;
  v_attendance jsonb;
  v_absences jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil bulunamadı.';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'hr_org_id', m.hr_org_id,
    'status', m.status,
    'is_currently_active', m.is_currently_active,
    'share_sensitive_data', m.share_sensitive_data,
    'share_tc', m.share_tc,
    'share_iban', m.share_iban,
    'share_documents', m.share_documents,
    'joined_at', m.joined_at
  ) ORDER BY m.joined_at DESC), '[]'::jsonb)
  INTO v_memberships
  FROM public.hr_worker_memberships m
  WHERE m.worker_id = v_uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'consent_type', c.consent_type,
    'policy_version', c.policy_version,
    'accepted', c.accepted,
    'created_at', c.created_at
  ) ORDER BY c.created_at DESC), '[]'::jsonb)
  INTO v_consents
  FROM public.kvkk_consents c
  WHERE c.user_id = v_uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id,
    'doc_type', d.doc_type,
    'file_name', d.file_name,
    'mime_type', d.mime_type,
    'uploaded_at', d.uploaded_at
  ) ORDER BY d.uploaded_at DESC), '[]'::jsonb)
  INTO v_docs
  FROM public.worker_documents d
  WHERE d.worker_id = v_uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'shift_instance_id', a.shift_instance_id,
    'intent_status', a.intent_status,
    'actual_status', a.actual_status,
    'worked_hours', a.worked_hours,
    'overtime_hours', a.overtime_hours,
    'calculated_wage_tl', a.calculated_wage_tl
  ) ORDER BY a.created_at DESC), '[]'::jsonb)
  INTO v_attendance
  FROM public.attendance_records a
  WHERE a.worker_id = v_uid;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'start_date', ab.start_date,
    'end_date', ab.end_date,
    'reason_category', ab.reason_category,
    'reason_note', ab.reason_note,
    'created_at', ab.created_at
  ) ORDER BY ab.created_at DESC), '[]'::jsonb)
  INTO v_absences
  FROM public.worker_absences ab
  WHERE ab.worker_id = v_uid;

  INSERT INTO public.kvkk_audit_logs (
    actor_id, target_worker_id, action, resource_type, metadata
  )
  VALUES (
    v_uid, v_uid, 'export_own_data', 'profiles', jsonb_build_object('format', 'json')
  );

  RETURN jsonb_build_object(
    'exported_at', now(),
    'profile', jsonb_build_object(
      'id', v_profile.id,
      'full_name', v_profile.full_name,
      'phone', v_profile.phone,
      'email', v_profile.email,
      'tc_kimlik_no', COALESCE(private.decrypt_pii(v_profile.tc_kimlik_no_enc), v_profile.tc_kimlik_no),
      'bank_name', v_profile.bank_name,
      'iban', COALESCE(private.decrypt_pii(v_profile.iban_enc), v_profile.iban),
      'kvkk_accepted_at', v_profile.kvkk_accepted_at,
      'created_at', v_profile.created_at
    ),
    'consents', v_consents,
    'memberships', v_memberships,
    'documents', v_docs,
    'attendance_records', v_attendance,
    'absences', v_absences
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.worker_export_my_kvkk_data() TO authenticated;

-- 6. KVKK Madde 11 — Hesap Silme & Kişisel Veri Anonimleştirme
CREATE OR REPLACE FUNCTION public.worker_anonymize_my_account(p_confirm_text text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF upper(trim(coalesce(p_confirm_text, ''))) <> 'HESABIMI SIL' THEN
    RAISE EXCEPTION 'Onay için kutuya HESABIMI SIL yazmanız gerekir.';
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

-- 7. Veri Saklama ve İmha (Retention Cleanup)
CREATE OR REPLACE FUNCTION public.kvkk_run_retention_cleanup(p_inactive_days integer DEFAULT 180)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_days integer := GREATEST(30, LEAST(coalesce(p_inactive_days, 180), 3650));
  v_pruned_rate_limits integer := 0;
  v_pruned_docs integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF NOT public.auth_is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.profile_id = v_uid
      AND hm.is_active = true
      AND hm.role = 'org_owner'
  ) THEN
    RAISE EXCEPTION 'Veri imha temizliğini yalnızca Kurucu veya İK Firma Sahibi çalıştırabilir.';
  END IF;

  DELETE FROM public.rpc_rate_limits
  WHERE window_started_at < now() - interval '7 days';
  GET DIAGNOSTICS v_pruned_rate_limits = ROW_COUNT;

  WITH inactive_workers AS (
    SELECT m.worker_id
    FROM public.hr_worker_memberships m
    GROUP BY m.worker_id
    HAVING count(*) FILTER (WHERE m.status IN ('active', 'pending_approval')) = 0
       AND max(m.updated_at) < now() - make_interval(days => v_days)
  )
  DELETE FROM public.worker_documents d
  USING inactive_workers iw
  WHERE d.worker_id = iw.worker_id;
  GET DIAGNOSTICS v_pruned_docs = ROW_COUNT;

  INSERT INTO public.kvkk_audit_logs (
    actor_id, action, resource_type, metadata
  )
  VALUES (
    v_uid,
    'retention_cleanup',
    'worker_documents',
    jsonb_build_object(
      'inactive_days', v_days,
      'pruned_rate_limits', v_pruned_rate_limits,
      'pruned_documents', v_pruned_docs
    )
  );

  RETURN jsonb_build_object(
    'pruned_rate_limits', v_pruned_rate_limits,
    'pruned_documents', v_pruned_docs,
    'ran_at', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.kvkk_run_retention_cleanup(integer) TO authenticated;
