-- Taşeron Puantaj — 0034 Çoklu Banka & IBAN Yönetimi (Varsayılan + İK Bazlı Atama)

CREATE TABLE IF NOT EXISTS public.worker_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bank_name text NOT NULL,
  iban text NOT NULL,
  iban_enc bytea,
  is_default boolean NOT NULL DEFAULT false,
  assigned_hr_org_id uuid REFERENCES public.hr_organizations(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (worker_id, iban)
);

CREATE INDEX IF NOT EXISTS idx_worker_bank_accounts_worker
  ON public.worker_bank_accounts (worker_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_worker_bank_single_default
  ON public.worker_bank_accounts (worker_id)
  WHERE is_default = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_worker_bank_single_per_hr
  ON public.worker_bank_accounts (worker_id, assigned_hr_org_id)
  WHERE assigned_hr_org_id IS NOT NULL;

-- 1. IBAN alanı AES-256 şifreleme tetikleyicisi
CREATE OR REPLACE FUNCTION public.trg_encrypt_worker_bank_account()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
BEGIN
  NEW.bank_name := trim(coalesce(NEW.bank_name, ''));
  NEW.iban := upper(regexp_replace(coalesce(NEW.iban, ''), '\s+', '', 'g'));
  NEW.iban_enc := private.encrypt_pii(NEW.iban);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_worker_bank_accounts_encrypt ON public.worker_bank_accounts;
CREATE TRIGGER trg_worker_bank_accounts_encrypt
  BEFORE INSERT OR UPDATE ON public.worker_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.trg_encrypt_worker_bank_account();

-- 2. Varsayılan (veya en güncel) hesabı profiles.bank_name / profiles.iban ile senkronize tut
CREATE OR REPLACE FUNCTION public.trg_sync_default_bank_to_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_worker_id uuid := coalesce(NEW.worker_id, OLD.worker_id);
  v_bank text;
  v_iban text;
BEGIN
  SELECT bank_name, iban
  INTO v_bank, v_iban
  FROM public.worker_bank_accounts
  WHERE worker_id = v_worker_id
  ORDER BY is_default DESC, created_at DESC
  LIMIT 1;

  UPDATE public.profiles
  SET
    bank_name = v_bank,
    iban = v_iban,
    updated_at = now()
  WHERE id = v_worker_id;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_worker_bank_accounts_sync_profile ON public.worker_bank_accounts;
CREATE TRIGGER trg_worker_bank_accounts_sync_profile
  AFTER INSERT OR UPDATE OR DELETE ON public.worker_bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_default_bank_to_profile();

-- 3. Mevcut profillerdeki tekil IBAN kayıtlarını worker_bank_accounts içine taşı
INSERT INTO public.worker_bank_accounts (worker_id, bank_name, iban, is_default)
SELECT
  p.id,
  coalesce(nullif(trim(p.bank_name), ''), 'Diğer'),
  upper(regexp_replace(p.iban, '\s+', '', 'g')),
  true
FROM public.profiles p
WHERE p.iban IS NOT NULL
  AND length(regexp_replace(p.iban, '\s+', '', 'g')) = 26
  AND p.deleted_at IS NULL
ON CONFLICT (worker_id, iban) DO NOTHING;

-- 4. RLS Politikaları
ALTER TABLE public.worker_bank_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS worker_bank_accounts_own ON public.worker_bank_accounts;
CREATE POLICY worker_bank_accounts_own ON public.worker_bank_accounts
  FOR ALL
  USING (worker_id = auth.uid())
  WITH CHECK (worker_id = auth.uid());

DROP POLICY IF EXISTS worker_bank_accounts_hr_read ON public.worker_bank_accounts;
CREATE POLICY worker_bank_accounts_hr_read ON public.worker_bank_accounts
  FOR SELECT
  USING (
    public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.hr_members hm
      JOIN public.hr_worker_memberships wm ON wm.hr_org_id = hm.hr_org_id
      WHERE hm.profile_id = auth.uid()
        AND hm.is_active = true
        AND hm.role IN ('org_owner', 'hr_manager')
        AND wm.worker_id = worker_bank_accounts.worker_id
        AND wm.status = 'active'
        AND coalesce(wm.share_iban, wm.share_sensitive_data, true) = true
        AND (
          worker_bank_accounts.assigned_hr_org_id = hm.hr_org_id
          OR worker_bank_accounts.is_default = true
        )
    )
  );

-- 5. Çalışan Çoklu IBAN Ekleme / Atama / Silme RPC'leri
CREATE OR REPLACE FUNCTION public.worker_add_bank_account(
  p_bank_name text,
  p_iban text,
  p_assignment text DEFAULT 'default'
)
RETURNS public.worker_bank_accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_bank text := trim(coalesce(p_bank_name, ''));
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '\s+', '', 'g'));
  v_assign text := trim(coalesce(p_assignment, 'default'));
  v_count integer;
  v_is_default boolean := false;
  v_hr_org_id uuid := NULL;
  v_row public.worker_bank_accounts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF v_bank = '' THEN
    RAISE EXCEPTION 'Lütfen banka adını seçin.';
  END IF;

  IF v_iban !~ '^TR[0-9]{24}$' THEN
    RAISE EXCEPTION 'Geçerli bir TR IBAN girin (TR ile başlayan toplam 26 karakter).';
  END IF;

  SELECT count(*) INTO v_count
  FROM public.worker_bank_accounts
  WHERE worker_id = v_uid;

  IF v_count >= 5 THEN
    RAISE EXCEPTION 'En fazla 5 banka hesabı (IBAN) ekleyebilirsiniz.';
  END IF;

  IF v_assign = 'default' THEN
    v_is_default := true;
  ELSIF v_assign = 'none' THEN
    v_is_default := false;
  ELSIF v_assign LIKE 'hr:%' THEN
    v_hr_org_id := NULLIF(substring(v_assign FROM 4), '')::uuid;
    IF v_hr_org_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      WHERE m.worker_id = v_uid
        AND m.hr_org_id = v_hr_org_id
        AND m.status IN ('active', 'pending_approval')
    ) THEN
      RAISE EXCEPTION 'Seçilen İK firmasıyla aktif veya bekleyen kaydınız bulunamadı.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Geçersiz IBAN paylaşım ataması.';
  END IF;

  IF v_is_default THEN
    UPDATE public.worker_bank_accounts
    SET is_default = false, updated_at = now()
    WHERE worker_id = v_uid AND is_default = true;
  END IF;

  IF v_hr_org_id IS NOT NULL THEN
    UPDATE public.worker_bank_accounts
    SET assigned_hr_org_id = NULL, updated_at = now()
    WHERE worker_id = v_uid AND assigned_hr_org_id = v_hr_org_id;
  END IF;

  INSERT INTO public.worker_bank_accounts (
    worker_id,
    bank_name,
    iban,
    is_default,
    assigned_hr_org_id
  )
  VALUES (
    v_uid,
    v_bank,
    v_iban,
    v_is_default,
    v_hr_org_id
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Bu IBAN numarası hesabınızda zaten kayıtlı.';
END;
$$;

REVOKE ALL ON FUNCTION public.worker_add_bank_account(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_add_bank_account(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.worker_set_bank_account_assignment(
  p_account_id uuid,
  p_assignment text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_assign text := trim(coalesce(p_assignment, ''));
  v_is_default boolean := false;
  v_hr_org_id uuid := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.worker_bank_accounts
    WHERE id = p_account_id AND worker_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Banka hesabı bulunamadı.';
  END IF;

  IF v_assign = 'default' THEN
    v_is_default := true;
  ELSIF v_assign = 'none' THEN
    v_is_default := false;
  ELSIF v_assign LIKE 'hr:%' THEN
    v_hr_org_id := NULLIF(substring(v_assign FROM 4), '')::uuid;
    IF v_hr_org_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      WHERE m.worker_id = v_uid
        AND m.hr_org_id = v_hr_org_id
        AND m.status IN ('active', 'pending_approval')
    ) THEN
      RAISE EXCEPTION 'Seçilen İK firmasıyla aktif veya bekleyen kaydınız bulunamadı.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Geçersiz IBAN paylaşım ataması.';
  END IF;

  IF v_is_default THEN
    UPDATE public.worker_bank_accounts
    SET is_default = false, updated_at = now()
    WHERE worker_id = v_uid AND is_default = true AND id <> p_account_id;
  END IF;

  IF v_hr_org_id IS NOT NULL THEN
    UPDATE public.worker_bank_accounts
    SET assigned_hr_org_id = NULL, updated_at = now()
    WHERE worker_id = v_uid AND assigned_hr_org_id = v_hr_org_id AND id <> p_account_id;
  END IF;

  UPDATE public.worker_bank_accounts
  SET
    is_default = v_is_default,
    assigned_hr_org_id = v_hr_org_id,
    updated_at = now()
  WHERE id = p_account_id AND worker_id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.worker_set_bank_account_assignment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_set_bank_account_assignment(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.worker_delete_bank_account(p_account_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_was_default boolean := false;
  v_next_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT is_default INTO v_was_default
  FROM public.worker_bank_accounts
  WHERE id = p_account_id AND worker_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Banka hesabı bulunamadı.';
  END IF;

  DELETE FROM public.worker_bank_accounts
  WHERE id = p_account_id AND worker_id = v_uid;

  IF v_was_default THEN
    SELECT id INTO v_next_id
    FROM public.worker_bank_accounts
    WHERE worker_id = v_uid AND assigned_hr_org_id IS NULL
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_next_id IS NOT NULL THEN
      UPDATE public.worker_bank_accounts
      SET is_default = true, updated_at = now()
      WHERE id = v_next_id;
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.worker_delete_bank_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.worker_delete_bank_account(uuid) TO authenticated;

-- 6. KVKK Hesap Silme işleminde tüm IBAN hesaplarını temizle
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
  DELETE FROM public.worker_bank_accounts WHERE worker_id = v_uid;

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
    email_verified_at = NULL,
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
