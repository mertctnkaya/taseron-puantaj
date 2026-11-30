-- Taşeron Puantaj — 0007 hr_members & profiles RLS Sonsuz Özyineleme (500) Düzeltmesi

-- 1. İK Firma Sahibi kontrolü (SECURITY DEFINER sayesinde hr_members kendi kendini sorgulamaz)
CREATE OR REPLACE FUNCTION public.auth_is_hr_org_owner(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.hr_members
    WHERE hr_org_id = p_org_id
      AND profile_id = auth.uid()
      AND role = 'org_owner'
      AND is_active = true
  );
$$;

-- 2. Profil görüntüleme yetkisi (SECURITY DEFINER ile RLS özyinelemesini keser)
CREATE OR REPLACE FUNCTION public.auth_can_view_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p_profile_id = auth.uid()
    OR public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      JOIN public.hr_members hm ON hm.hr_org_id = m.hr_org_id
      WHERE m.worker_id = p_profile_id
        AND hm.profile_id = auth.uid()
        AND hm.is_active = true
    )
    OR EXISTS (
      SELECT 1 FROM public.hr_members hm1
      JOIN public.hr_members hm2 ON hm1.hr_org_id = hm2.hr_org_id
      WHERE hm1.profile_id = p_profile_id
        AND hm2.profile_id = auth.uid()
        AND hm1.is_active = true
        AND hm2.is_active = true
    );
$$;

-- 3. Sonsuz özyineleme yapan politikaları SECURITY DEFINER fonksiyonlarla yenile
DROP POLICY IF EXISTS hr_members_manage ON public.hr_members;
CREATE POLICY hr_members_manage ON public.hr_members
  FOR ALL
  USING (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_owner(hr_org_id)
  )
  WITH CHECK (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_owner(hr_org_id)
  );

DROP POLICY IF EXISTS hr_orgs_update_admin_or_owner ON public.hr_organizations;
CREATE POLICY hr_orgs_update_admin_or_owner ON public.hr_organizations
  FOR UPDATE USING (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_owner(id)
  );

DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (public.auth_can_view_profile(id));

GRANT EXECUTE ON FUNCTION public.auth_is_hr_org_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.auth_can_view_profile(uuid) TO authenticated, service_role;
