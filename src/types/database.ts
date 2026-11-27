export type SystemRole = 'super_admin' | 'hr' | 'worker';
export type HrRole = 'org_owner' | 'hr_manager' | 'field_supervisor';
export type HrOrgStatus = 'pending' | 'active' | 'suspended';
export type StopType = 'specific_stop' | 'general_area' | 'ad_route_only';
export type StopConfidence = 'verified' | 'uncertain';

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  phone_verified_at: string | null;
  email: string | null;
  tc_kimlik_no: string | null;
  system_role: SystemRole;
  is_active: boolean;
  kvkk_accepted_at: string | null;
  created_at: string;
}

export interface FactoryShift {
  id: string;
  factory_id: string;
  name: string;
  start_time: string;
  end_time: string;
  cancel_cutoff_time: string | null;
  is_active: boolean;
}

export interface Factory {
  id: string;
  code: string;
  name: string;
  city: string;
  district: string;
  address: string | null;
  maps_url: string | null;
  gate_note: string | null;
  default_cancel_cutoff_time: string;
  is_active: boolean;
  created_at: string;
  shifts?: FactoryShift[];
}

export interface HrMember {
  id: string;
  hr_org_id: string;
  profile_id: string;
  full_name?: string;
  phone?: string | null;
  email?: string | null;
  role: HrRole;
  is_active: boolean;
}

export interface HrOrganization {
  id: string;
  name: string;
  invite_code: string;
  requested_doc_types: string[];
  status: HrOrgStatus;
  created_at: string;
  members?: HrMember[];
}

export interface FactoryHrLink {
  id: string;
  factory_id: string;
  hr_org_id: string;
  is_active: boolean;
  chat_enabled: boolean;
  chat_auto_close_time: string | null;
  created_at: string;
}

export interface MasterStop {
  id?: string;
  slug: string;
  canonical_name: string;
  city: string;
  district: string;
  address: string | null;
  maps_url: string | null;
  aliases: string[];
  unique_worker_count: number;
  stop_type: StopType;
  confidence: StopConfidence;
  is_ambiguous: boolean;
  ambiguity_group: string | null;
  default_corridor: string | null;
  notes: string | null;
}

export interface CorridorStopItem {
  stop_order: number;
  label: string;
  pickup_time: string | null;
  matched_slug: string | null;
}

export interface CorridorTemplate {
  slug: string;
  name: string;
  sample_plate: string | null;
  time_window: string | null;
  stops: CorridorStopItem[];
}

export interface WorkerSummary {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  phone_verified: boolean;
  active_hr_name: string | null;
  active_factory_name: string | null;
  primary_stop_name: string | null;
  is_active: boolean;
  created_at: string;
}
