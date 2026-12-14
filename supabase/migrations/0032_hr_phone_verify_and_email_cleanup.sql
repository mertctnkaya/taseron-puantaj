-- Taşeron Puantaj — 0032 Mock Telefon Kodlarını Kaldır + İK Onayıyla Telefon Doğrulama Damgası

-- 1. Ekranda kod gösteren geçici telefon doğrulama RPC'lerini kaldır
DROP FUNCTION IF EXISTS public.request_phone_verification_code();
DROP FUNCTION IF EXISTS public.verify_phone_verification_code(text);

-- 2. İK yöneticisi çalışan üyeliğini onayladığında telefonunu da doğrulanmış olarak işaretle
CREATE OR REPLACE FUNCTION public.hr_review_worker_memberships(
  p_membership_ids uuid[],
  p_action text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mem public.hr_worker_memberships%ROWTYPE;
  v_has_other_active boolean;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Geçersiz onay işlemi.';
  END IF;

  IF p_membership_ids IS NULL OR array_length(p_membership_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;

  FOR v_mem IN
    SELECT *
    FROM public.hr_worker_memberships
    WHERE id = ANY(p_membership_ids)
  LOOP
    IF NOT public.auth_is_super_admin() AND NOT EXISTS (
      SELECT 1
      FROM public.hr_members hm
      WHERE hm.hr_org_id = v_mem.hr_org_id
        AND hm.profile_id = v_uid
        AND hm.is_active = true
        AND hm.role IN ('org_owner', 'hr_manager')
    ) THEN
      RAISE EXCEPTION 'Bu üyeliği onaylama veya reddetme yetkiniz yok.';
    END IF;

    IF p_action = 'approve' THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.hr_worker_memberships other
        WHERE other.worker_id = v_mem.worker_id
          AND other.id <> v_mem.id
          AND other.is_currently_active = true
          AND other.status = 'active'
      ) INTO v_has_other_active;

      UPDATE public.hr_worker_memberships
      SET
        status = 'active',
        is_currently_active = NOT v_has_other_active,
        updated_at = now()
      WHERE id = v_mem.id;

      UPDATE public.profiles
      SET
        phone_verified_at = coalesce(phone_verified_at, now()),
        updated_at = now()
      WHERE id = v_mem.worker_id
        AND phone IS NOT NULL;
    ELSE
      UPDATE public.hr_worker_memberships
      SET
        status = 'removed',
        is_currently_active = false,
        updated_at = now()
      WHERE id = v_mem.id;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_review_worker_memberships(uuid[], text) TO authenticated;
