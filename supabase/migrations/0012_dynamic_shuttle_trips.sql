-- Taşeron Puantaj — 0012 Dinamik Vardiya Sefer Planlayıcı, İK Araç Havuzu ve İK Özel Şablonları

-- 1. Eski global plakalı koridor presetlerini temizle
DELETE FROM public.corridor_template_stops;
DELETE FROM public.corridor_templates;

-- 2. Araç havuzuna hizmet verdiği ilçeler kolonu ekle
ALTER TABLE public.shuttle_routes
  ADD COLUMN IF NOT EXISTS service_districts text[] NOT NULL DEFAULT ARRAY[]::text[];

-- 3. İK'ya Özel Kayıtlı Rota Şablonları ("Kendi Şablonum")
CREATE TABLE IF NOT EXISTS public.hr_route_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  name text NOT NULL,
  default_route_id uuid REFERENCES public.shuttle_routes(id) ON DELETE SET NULL,
  stops jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Vardiyaya Özel Dinamik Sefer Planı (Taslak -> Yayınlandı)
CREATE TABLE IF NOT EXISTS public.shift_shuttle_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_instance_id uuid NOT NULL REFERENCES public.shift_instances(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  route_id uuid NOT NULL REFERENCES public.shuttle_routes(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  stops jsonb NOT NULL DEFAULT '[]'::jsonb,
  departure_time time,
  interval_minutes integer NOT NULL DEFAULT 5,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_instance_id, route_id)
);

CREATE TRIGGER trg_shift_shuttle_trips_updated_at
  BEFORE UPDATE ON public.shift_shuttle_trips
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.hr_route_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shift_shuttle_trips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_route_templates_hr_all ON public.hr_route_templates;
CREATE POLICY hr_route_templates_hr_all ON public.hr_route_templates
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
  WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

DROP POLICY IF EXISTS shift_shuttle_trips_select ON public.shift_shuttle_trips;
CREATE POLICY shift_shuttle_trips_select ON public.shift_shuttle_trips
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR (public.auth_is_workspace_worker(workspace_id) AND status = 'published')
  );

DROP POLICY IF EXISTS shift_shuttle_trips_manage ON public.shift_shuttle_trips;
CREATE POLICY shift_shuttle_trips_manage ON public.shift_shuttle_trips
  FOR ALL USING (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id))
  WITH CHECK (public.auth_is_super_admin() OR public.auth_is_workspace_hr(workspace_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_route_templates, public.shift_shuttle_trips TO authenticated, service_role;
