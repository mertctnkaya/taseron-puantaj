-- Taşeron Puantaj — 0001 Başlangıç Veritabanı Şeması
-- Tüm tablolar PostgreSQL + RLS + Multi-Tenant mimari ile uyumludur.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Türkçe karakter normalizasyonu (arama ve fuzzy matching için)
CREATE OR REPLACE FUNCTION public.tr_normalize(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT trim(
    regexp_replace(
      translate(
        lower(coalesce(input, '')),
        'çğıİöşüâîû',
        'cgiiiosuaiu'
      ),
      '[^a-z0-9\s]',
      ' ',
      'g'
    )
  );
$$;

-- Otomatik updated_at güncelleyici
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. PROFILES
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text UNIQUE,
  phone_verified_at timestamptz,
  email text,
  tc_kimlik_no text,
  system_role text NOT NULL DEFAULT 'worker' CHECK (system_role IN ('super_admin', 'hr', 'worker')),
  is_active boolean NOT NULL DEFAULT true,
  kvkk_accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Yeni auth kullanıcısı oluşunca otomatik profile satırı aç
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, phone, email, system_role, kvkk_accepted_at)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data->>'full_name', 'Yeni Kullanıcı'),
    nullif(NEW.phone, ''),
    NEW.email,
    coalesce(nullif(NEW.raw_user_meta_data->>'requested_role', ''), 'worker'),
    CASE
      WHEN (NEW.raw_user_meta_data->>'kvkk_accepted')::boolean IS TRUE THEN now()
      ELSE NULL
    END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Güvenlik: İstemci kayıt olurken super_admin olamasın
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profile_role_values;
ALTER TABLE public.profiles ADD CONSTRAINT chk_profile_role_values CHECK (system_role IN ('super_admin', 'hr', 'worker'));

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. WORKER DOCUMENTS (Özel Belge Deposu — Private Storage)
CREATE TABLE IF NOT EXISTS public.worker_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('adli_sicil', 'nufus_kayit', 'kimlik_on', 'kimlik_arka', 'saglik_raporu', 'isg_belgesi', 'diger')),
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  verified_by_hr_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz
);

-- 3. FACTORIES & SHIFTS (Kurucu tarafından yönetilir)
CREATE TABLE IF NOT EXISTS public.factories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  city text NOT NULL DEFAULT 'Kocaeli',
  district text NOT NULL,
  address text,
  maps_url text,
  gate_note text,
  default_cancel_cutoff_time time NOT NULL DEFAULT '20:00',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_factories_updated_at
  BEFORE UPDATE ON public.factories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.factory_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factory_id uuid NOT NULL REFERENCES public.factories(id) ON DELETE CASCADE,
  name text NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  cancel_cutoff_time time,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. HR ORGANIZATIONS & MEMBERS (İK Firmaları ve Üyeleri)
CREATE TABLE IF NOT EXISTS public.hr_organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  invite_code text NOT NULL UNIQUE,
  requested_doc_types text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_hr_organizations_updated_at
  BEFORE UPDATE ON public.hr_organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.hr_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hr_org_id uuid NOT NULL REFERENCES public.hr_organizations(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'hr_manager' CHECK (role IN ('org_owner', 'hr_manager', 'field_supervisor')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hr_org_id, profile_id)
);

-- 5. FACTORY <-> HR LINKS (Çalışma Alanları / Workspaces)
CREATE TABLE IF NOT EXISTS public.factory_hr_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  factory_id uuid NOT NULL REFERENCES public.factories(id) ON DELETE CASCADE,
  hr_org_id uuid NOT NULL REFERENCES public.hr_organizations(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  chat_enabled boolean NOT NULL DEFAULT true,
  chat_auto_close_time time,
  linked_by_admin uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (factory_id, hr_org_id)
);

-- 6. MASTER STOPS & CORRIDOR TEMPLATES (Global Durak Envanteri)
CREATE TABLE IF NOT EXISTS public.master_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  canonical_name text NOT NULL,
  city text NOT NULL DEFAULT 'Kocaeli',
  district text NOT NULL,
  address text,
  maps_url text,
  aliases text[] NOT NULL DEFAULT ARRAY[]::text[],
  search_text text,
  unique_worker_count integer NOT NULL DEFAULT 0,
  stop_type text NOT NULL DEFAULT 'specific_stop' CHECK (stop_type IN ('specific_stop', 'general_area', 'ad_route_only')),
  confidence text NOT NULL DEFAULT 'verified' CHECK (confidence IN ('verified', 'uncertain')),
  is_ambiguous boolean NOT NULL DEFAULT false,
  ambiguity_group text,
  default_corridor text,
  notes text,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.update_master_stop_search_text()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.search_text := public.tr_normalize(
    coalesce(NEW.canonical_name, '') || ' ' ||
    coalesce(NEW.district, '') || ' ' ||
    coalesce(NEW.address, '') || ' ' ||
    array_to_string(coalesce(NEW.aliases, ARRAY[]::text[]), ' ')
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_master_stops_search
  BEFORE INSERT OR UPDATE ON public.master_stops
  FOR EACH ROW EXECUTE FUNCTION public.update_master_stop_search_text();

CREATE INDEX IF NOT EXISTS idx_master_stops_search_trgm
  ON public.master_stops USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_master_stops_district
  ON public.master_stops (district);

CREATE TABLE IF NOT EXISTS public.corridor_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  sample_plate text,
  time_window text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.corridor_template_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corridor_id uuid NOT NULL REFERENCES public.corridor_templates(id) ON DELETE CASCADE,
  master_stop_id uuid REFERENCES public.master_stops(id) ON DELETE SET NULL,
  stop_order integer NOT NULL,
  label text NOT NULL,
  pickup_time time
);

-- 7. HR SUPPORTED STOPS & STOP REQUESTS
CREATE TABLE IF NOT EXISTS public.hr_supported_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  master_stop_id uuid NOT NULL REFERENCES public.master_stops(id) ON DELETE CASCADE,
  is_enabled boolean NOT NULL DEFAULT true,
  custom_pickup_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, master_stop_id)
);

CREATE TABLE IF NOT EXISTS public.stop_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  proposed_name text NOT NULL,
  district text,
  description text,
  maps_url text,
  status text NOT NULL DEFAULT 'pending_hr' CHECK (status IN ('pending_hr', 'approved_workspace', 'proposed_global', 'approved_global', 'rejected')),
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. SHUTTLE ROUTES (Çoklu Servis Araçları)
CREATE TABLE IF NOT EXISTS public.shuttle_routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  name text NOT NULL,
  plate_number text,
  driver_name text,
  driver_phone text,
  show_driver_phone_to_workers boolean NOT NULL DEFAULT false,
  capacity integer NOT NULL DEFAULT 19,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.shuttle_route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id uuid NOT NULL REFERENCES public.shuttle_routes(id) ON DELETE CASCADE,
  master_stop_id uuid NOT NULL REFERENCES public.master_stops(id) ON DELETE CASCADE,
  stop_order integer NOT NULL,
  pickup_time time,
  UNIQUE (route_id, master_stop_id)
);

-- 9. HR WORKER MEMBERSHIPS (Çoklu İK Kaydı + Tek Aktif İK Kuralı)
CREATE TABLE IF NOT EXISTS public.hr_worker_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hr_org_id uuid NOT NULL REFERENCES public.hr_organizations(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_workspace_id uuid REFERENCES public.factory_hr_links(id) ON DELETE SET NULL,
  is_currently_active boolean NOT NULL DEFAULT false,
  primary_stop_id uuid REFERENCES public.master_stops(id) ON DELETE SET NULL,
  secondary_stop_id uuid REFERENCES public.master_stops(id) ON DELETE SET NULL,
  custom_stop_text text,
  assigned_shuttle_route_id uuid REFERENCES public.shuttle_routes(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'removed', 'blacklisted')),
  docs_checklist jsonb NOT NULL DEFAULT '{"kimlik": false, "sgk": false, "isg": false, "saglik": false}'::jsonb,
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hr_org_id, worker_id)
);

-- Tek Aktif İK garantisi (Aynı çalışan aynı anda en fazla 1 aktif İK'ya sahip olabilir)
CREATE UNIQUE INDEX IF NOT EXISTS uq_worker_single_active_hr
  ON public.hr_worker_memberships (worker_id)
  WHERE is_currently_active = true AND status = 'active';

-- 10. SHIFT INSTANCES & ATTENDANCE (Dinamik Saat, Yevmiye TL, Çift Yönlü Yoklama)
CREATE TABLE IF NOT EXISTS public.shift_instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  factory_shift_id uuid REFERENCES public.factory_shifts(id) ON DELETE SET NULL,
  shift_date date NOT NULL,
  planned_start_time time NOT NULL,
  planned_end_time time NOT NULL,
  actual_start_time time,
  actual_end_time time,
  daily_wage_tl numeric(10, 2),
  overtime_hourly_wage_tl numeric(10, 2),
  schedule_note text,
  cancel_cutoff_at timestamptz NOT NULL,
  quota integer,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'full', 'closed', 'locked')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_instance_id uuid NOT NULL REFERENCES public.shift_instances(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  intent_status text NOT NULL DEFAULT 'no_response' CHECK (intent_status IN ('coming', 'not_coming', 'waitlist', 'late_cancelled', 'no_response')),
  intent_reason text,
  intent_updated_at timestamptz,
  override_stop_id uuid REFERENCES public.master_stops(id) ON DELETE SET NULL,
  assigned_shuttle_route_id uuid REFERENCES public.shuttle_routes(id) ON DELETE SET NULL,
  actual_status text NOT NULL DEFAULT 'pending' CHECK (actual_status IN ('pending', 'present', 'absent', 'half_day', 'late')),
  worked_start_time time,
  worked_end_time time,
  worked_hours numeric(4, 2),
  overtime_hours numeric(4, 2) DEFAULT 0,
  calculated_wage_tl numeric(10, 2),
  hr_note text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shift_instance_id, worker_id)
);

-- 11. ABSENCES, ANNOUNCEMENTS, CHAT, NOTIFICATIONS, AUDIT
CREATE TABLE IF NOT EXISTS public.worker_absences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason_category text NOT NULL,
  reason_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  is_pinned boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcement_reads (
  announcement_id uuid NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  is_deleted boolean NOT NULL DEFAULT false,
  deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  fcm_token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  sent_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('all', 'shift', 'stop', 'route', 'single')),
  target_ref text,
  title text NOT NULL,
  body text NOT NULL,
  sent_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
