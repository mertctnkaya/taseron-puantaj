-- Taşeron Puantaj — 0002 Sıkı Multi-Tenant RLS Politikaları, Private Storage ve RPC Fonksiyonları

-- Yardımcı SECURITY DEFINER fonksiyonlar
CREATE OR REPLACE FUNCTION public.auth_is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND system_role = 'super_admin' AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_is_hr_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.hr_members
    WHERE hr_org_id = p_org_id AND profile_id = auth.uid() AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_is_hr_org_manager(p_org_id uuid)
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
      AND is_active = true
      AND role IN ('org_owner', 'hr_manager')
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_is_workspace_hr(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.factory_hr_links fhl
    JOIN public.hr_members hm ON hm.hr_org_id = fhl.hr_org_id
    WHERE fhl.id = p_workspace_id
      AND fhl.is_active = true
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_is_workspace_worker(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.hr_worker_memberships m
    WHERE m.assigned_workspace_id = p_workspace_id
      AND m.worker_id = auth.uid()
      AND m.is_currently_active = true
      AND m.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.auth_can_hr_view_worker_sensitive(p_worker_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hr_worker_memberships m
    JOIN public.hr_members hm ON hm.hr_org_id = m.hr_org_id
    WHERE m.worker_id = p_worker_id
      AND m.status = 'active'
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  );
$$;

-- Tüm tablolarda RLS aktif et (Varsayılan DENY ALL)
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'profiles', 'worker_documents', 'factories', 'factory_shifts',
    'hr_organizations', 'hr_members', 'factory_hr_links',
    'master_stops', 'corridor_templates', 'corridor_template_stops',
    'hr_supported_stops', 'stop_requests', 'shuttle_routes', 'shuttle_route_stops',
    'hr_worker_memberships', 'shift_instances', 'attendance_records',
    'worker_absences', 'announcements', 'announcement_reads',
    'chat_messages', 'device_tokens', 'notification_logs', 'audit_logs'
  ]) LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END $$;

-- PROFILES
CREATE POLICY profiles_select_own_or_admin ON public.profiles
  FOR SELECT USING (
    id = auth.uid()
    OR public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      JOIN public.hr_members hm ON hm.hr_org_id = m.hr_org_id
      WHERE m.worker_id = profiles.id AND hm.profile_id = auth.uid() AND hm.is_active = true
    )
  );

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.auth_is_super_admin())
  WITH CHECK (
    public.auth_is_super_admin()
    OR (
      id = auth.uid()
      AND system_role = (SELECT system_role FROM public.profiles p WHERE p.id = auth.uid())
    )
  );

-- WORKER DOCUMENTS (Sadece çalışan kendisi + org_owner/hr_manager)
CREATE POLICY docs_select_owner_or_hr ON public.worker_documents
  FOR SELECT USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
    OR public.auth_can_hr_view_worker_sensitive(worker_id)
  );

CREATE POLICY docs_insert_own ON public.worker_documents
  FOR INSERT WITH CHECK (worker_id = auth.uid());

CREATE POLICY docs_delete_own ON public.worker_documents
  FOR DELETE USING (worker_id = auth.uid() OR public.auth_is_super_admin());

-- FACTORIES & SHIFTS
CREATE POLICY factories_select_auth ON public.factories
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY factories_admin_all ON public.factories
  FOR ALL USING (public.auth_is_super_admin()) WITH CHECK (public.auth_is_super_admin());

CREATE POLICY factory_shifts_select_auth ON public.factory_shifts
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY factory_shifts_admin_all ON public.factory_shifts
  FOR ALL USING (public.auth_is_super_admin()) WITH CHECK (public.auth_is_super_admin());

-- HR ORGANIZATIONS & MEMBERS
CREATE POLICY hr_orgs_select ON public.hr_organizations
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_member(id)
    OR EXISTS (
      SELECT 1 FROM public.hr_worker_memberships m
      WHERE m.hr_org_id = hr_organizations.id AND m.worker_id = auth.uid()
    )
  );

CREATE POLICY hr_orgs_insert_hr ON public.hr_organizations
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY hr_orgs_update_admin_or_owner ON public.hr_organizations
  FOR UPDATE USING (
    public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.hr_members hm
      WHERE hm.hr_org_id = id AND hm.profile_id = auth.uid() AND hm.role = 'org_owner'
    )
  );

CREATE POLICY hr_members_select ON public.hr_members
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_member(hr_org_id)
    OR profile_id = auth.uid()
  );

CREATE POLICY hr_members_manage ON public.hr_members
  FOR ALL USING (
    public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.hr_members hm
      WHERE hm.hr_org_id = hr_members.hr_org_id AND hm.profile_id = auth.uid() AND hm.role = 'org_owner'
    )
  );

-- FACTORY_HR_LINKS
CREATE POLICY links_select ON public.factory_hr_links
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_hr_org_member(hr_org_id)
    OR public.auth_is_workspace_worker(id)
  );

CREATE POLICY links_admin_all ON public.factory_hr_links
  FOR ALL USING (public.auth_is_super_admin()) WITH CHECK (public.auth_is_super_admin());

-- MASTER STOPS & CORRIDOR TEMPLATES (Okuma tüm giriş yapmış kullanıcılara açık, yazma sadece Kurucu)
CREATE POLICY master_stops_select ON public.master_stops
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY master_stops_admin_all ON public.master_stops
  FOR ALL USING (public.auth_is_super_admin()) WITH CHECK (public.auth_is_super_admin());

CREATE POLICY corridors_select ON public.corridor_templates
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY corridor_stops_select ON public.corridor_template_stops
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- HR SUPPORTED STOPS & STOP REQUESTS
CREATE POLICY hr_stops_select ON public.hr_supported_stops
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

CREATE POLICY hr_stops_manage ON public.hr_supported_stops
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
  WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

CREATE POLICY stop_requests_select ON public.stop_requests
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR requested_by = auth.uid()
  );

CREATE POLICY stop_requests_insert ON public.stop_requests
  FOR INSERT WITH CHECK (requested_by = auth.uid() AND public.auth_is_workspace_worker(workspace_id));

CREATE POLICY stop_requests_update ON public.stop_requests
  FOR UPDATE USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

-- SHUTTLE ROUTES
CREATE POLICY routes_select ON public.shuttle_routes
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

CREATE POLICY routes_manage ON public.shuttle_routes
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
  WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

CREATE POLICY route_stops_select ON public.shuttle_route_stops
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.shuttle_routes sr
      WHERE sr.id = route_id AND (
        public.auth_is_super_admin()
        OR public.auth_is_workspace_hr(sr.workspace_id)
        OR public.auth_is_workspace_worker(sr.workspace_id)
      )
    )
  );

-- WORKER MEMBERSHIPS
CREATE POLICY memberships_select ON public.hr_worker_memberships
  FOR SELECT USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
    OR public.auth_is_hr_org_member(hr_org_id)
  );

CREATE POLICY memberships_update_hr_or_worker ON public.hr_worker_memberships
  FOR UPDATE USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
    OR public.auth_is_hr_org_member(hr_org_id)
  );

-- SHIFT INSTANCES & ATTENDANCE
CREATE POLICY shifts_select ON public.shift_instances
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

CREATE POLICY shifts_manage ON public.shift_instances
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
  WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

CREATE POLICY attendance_select ON public.attendance_records
  FOR SELECT USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.shift_instances si
      WHERE si.id = shift_instance_id AND public.auth_is_workspace_hr(si.workspace_id)
    )
  );

CREATE POLICY attendance_manage ON public.attendance_records
  FOR ALL USING (
    public.auth_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.shift_instances si
      WHERE si.id = shift_instance_id AND public.auth_is_workspace_hr(si.workspace_id)
    )
  );

-- ABSENCES, ANNOUNCEMENTS, CHAT, TOKENS, LOGS
CREATE POLICY absences_select ON public.worker_absences
  FOR SELECT USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
  );

CREATE POLICY absences_insert_own ON public.worker_absences
  FOR INSERT WITH CHECK (worker_id = auth.uid() AND public.auth_is_workspace_worker(workspace_id));

CREATE POLICY announcements_select ON public.announcements
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

CREATE POLICY announcements_manage ON public.announcements
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

CREATE POLICY chat_select ON public.chat_messages
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

CREATE POLICY chat_insert ON public.chat_messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND (
      public.auth_is_workspace_hr(workspace_id)
      OR (
        public.auth_is_workspace_worker(workspace_id)
        AND EXISTS (
          SELECT 1 FROM public.factory_hr_links fhl
          WHERE fhl.id = workspace_id AND fhl.chat_enabled = true
        )
      )
    )
  );

-- KVKK: Sohbet mesajlarında telefon numarası/TC kesinlikle dönmeyen güvenli View
CREATE OR REPLACE VIEW public.chat_messages_safe AS
SELECT
  cm.id,
  cm.workspace_id,
  cm.sender_id,
  p.full_name AS sender_name,
  p.system_role AS sender_role,
  cm.body,
  cm.is_deleted,
  cm.created_at
FROM public.chat_messages cm
JOIN public.profiles p ON p.id = cm.sender_id;

CREATE POLICY tokens_own ON public.device_tokens
  FOR ALL USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());

CREATE POLICY audit_admin_read ON public.audit_logs
  FOR SELECT USING (public.auth_is_super_admin());

-- PRIVATE STORAGE BUCKET (worker-documents)
INSERT INTO storage.buckets (id, name, public)
VALUES ('worker-documents', 'worker-documents', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_worker_docs_upload ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'worker-documents'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

CREATE POLICY storage_worker_docs_read ON storage.objects
  FOR SELECT USING (
    bucket_id = 'worker-documents'
    AND (
      auth.uid()::text = (storage.foldername(name))[1]
      OR public.auth_is_super_admin()
      OR public.auth_can_hr_view_worker_sensitive(((storage.foldername(name))[1])::uuid)
    )
  );

-- RPC: İK Davet Koduyla Katıl (Tek Aktif İK Kuralı Dahil)
CREATE OR REPLACE FUNCTION public.join_hr_by_code(p_invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.hr_organizations%ROWTYPE;
  v_existing public.hr_worker_memberships%ROWTYPE;
  v_default_ws uuid;
  v_membership_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT * INTO v_org
  FROM public.hr_organizations
  WHERE upper(invite_code) = upper(trim(p_invite_code))
    AND status = 'active'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Geçersiz veya aktif olmayan İK davet kodu.';
  END IF;

  SELECT * INTO v_existing
  FROM public.hr_worker_memberships
  WHERE hr_org_id = v_org.id AND worker_id = auth.uid();

  IF FOUND AND v_existing.status = 'blacklisted' THEN
    RAISE EXCEPTION 'Bu İK firmasına katılım yetkiniz bulunmamaktadır.';
  END IF;

  -- Eğer İK'nın tek aktif fabrikası varsa otomatik ata
  SELECT id INTO v_default_ws
  FROM public.factory_hr_links
  WHERE hr_org_id = v_org.id AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;

  -- Mevcut aktif diğer İK üyeliklerini pasife çek (Tek Aktif İK kuralı)
  UPDATE public.hr_worker_memberships
  SET is_currently_active = false
  WHERE worker_id = auth.uid() AND is_currently_active = true;

  INSERT INTO public.hr_worker_memberships (
    hr_org_id, worker_id, assigned_workspace_id, is_currently_active, status
  )
  VALUES (v_org.id, auth.uid(), v_default_ws, true, 'active')
  ON CONFLICT (hr_org_id, worker_id) DO UPDATE SET
    status = 'active',
    is_currently_active = true,
    assigned_workspace_id = coalesce(hr_worker_memberships.assigned_workspace_id, v_default_ws)
  RETURNING id INTO v_membership_id;

  RETURN jsonb_build_object(
    'membership_id', v_membership_id,
    'hr_org_id', v_org.id,
    'hr_org_name', v_org.name,
    'assigned_workspace_id', v_default_ws
  );
END;
$$;

-- RPC: Çalışanın Aktif İK Değiştirmesi (Tek Aktif İK Kuralı)
CREATE OR REPLACE FUNCTION public.switch_active_hr_membership(p_membership_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.hr_worker_memberships
    WHERE id = p_membership_id AND worker_id = auth.uid() AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Geçerli bir İK üyeliği bulunamadı.';
  END IF;

  UPDATE public.hr_worker_memberships
  SET is_currently_active = false
  WHERE worker_id = auth.uid() AND is_currently_active = true;

  UPDATE public.hr_worker_memberships
  SET is_currently_active = true
  WHERE id = p_membership_id AND worker_id = auth.uid();
END;
$$;

-- RPC: Akıllı Türkçe Durak Arama
CREATE OR REPLACE FUNCTION public.search_stops(
  p_query text DEFAULT '',
  p_district text DEFAULT NULL,
  p_workspace_id uuid DEFAULT NULL
)
RETURNS SETOF public.master_stops
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH q AS (
    SELECT public.tr_normalize(p_query) AS norm_q
  )
  SELECT ms.*
  FROM public.master_stops ms, q
  WHERE ms.is_archived = false
    AND (p_district IS NULL OR p_district = 'Tümü' OR ms.district = p_district)
    AND (
      p_workspace_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.hr_supported_stops hs
        WHERE hs.workspace_id = p_workspace_id
          AND hs.master_stop_id = ms.id
          AND hs.is_enabled = true
      )
    )
    AND (
      q.norm_q = ''
      OR ms.search_text LIKE '%' || q.norm_q || '%'
      OR similarity(ms.search_text, q.norm_q) >= 0.20
    )
  ORDER BY
    CASE WHEN q.norm_q = '' THEN 0 ELSE similarity(ms.search_text, q.norm_q) END DESC,
    ms.unique_worker_count DESC,
    ms.canonical_name ASC
  LIMIT 150;
$$;
