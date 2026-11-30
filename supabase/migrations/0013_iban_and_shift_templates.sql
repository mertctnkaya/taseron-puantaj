-- Taşeron Puantaj — 0013 Banka/IBAN Bilgisi, Her Gün Sabit Vardiya Şablonları ve Geliş/Dönüş Servis Ayrımı

-- 1. Çalışan profiline banka ve IBAN alanları
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS iban text;

-- 2. Her gün otomatik oluşan sabit vardiya şablonları (örn. 10:00-18:30 Part-Time, 10:00-22:00 12 Saat)
CREATE TABLE IF NOT EXISTS public.hr_shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  title text NOT NULL,
  planned_start_time time NOT NULL,
  planned_end_time time NOT NULL,
  daily_wage_tl numeric(10,2),
  overtime_hourly_wage_tl numeric(10,2),
  quota integer,
  cancel_cutoff_time time NOT NULL DEFAULT '20:30',
  schedule_note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_hr_shift_templates_updated_at ON public.hr_shift_templates;
CREATE TRIGGER trg_hr_shift_templates_updated_at
  BEFORE UPDATE ON public.hr_shift_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.hr_shift_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_shift_templates_select ON public.hr_shift_templates;
CREATE POLICY hr_shift_templates_select ON public.hr_shift_templates
  FOR SELECT USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
    OR public.auth_is_workspace_worker(workspace_id)
  );

DROP POLICY IF EXISTS hr_shift_templates_manage ON public.hr_shift_templates;
CREATE POLICY hr_shift_templates_manage ON public.hr_shift_templates
  FOR ALL USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
  )
  WITH CHECK (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hr_shift_templates TO authenticated, service_role;

-- 3. Vardiya kayıtlarını sabit vardiya şablonuyla ilişkilendir (aynı gün çift oluşumu önle)
ALTER TABLE public.shift_instances
  ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.hr_shift_templates(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_shift_instances_template_date
  ON public.shift_instances (workspace_id, template_id, shift_date)
  WHERE template_id IS NOT NULL;

-- 4. Vardiya servis seferlerinde Geliş (arrival) / Dönüş (departure) yön ayrımı
ALTER TABLE public.shift_shuttle_trips
  ADD COLUMN IF NOT EXISTS trip_direction text NOT NULL DEFAULT 'arrival'
  CHECK (trip_direction IN ('arrival', 'departure'));

ALTER TABLE public.shift_shuttle_trips
  DROP CONSTRAINT IF EXISTS shift_shuttle_trips_shift_instance_id_route_id_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_shift_shuttle_trips_shift_route_dir'
  ) THEN
    ALTER TABLE public.shift_shuttle_trips
      ADD CONSTRAINT uq_shift_shuttle_trips_shift_route_dir
      UNIQUE (shift_instance_id, route_id, trip_direction);
  END IF;
END $$;

-- 5. Yoklama kaydına dönüş servis aracı ataması (geliş: assigned_shuttle_route_id, dönüş: departure_shuttle_route_id)
ALTER TABLE public.attendance_records
  ADD COLUMN IF NOT EXISTS departure_shuttle_route_id uuid REFERENCES public.shuttle_routes(id) ON DELETE SET NULL;
