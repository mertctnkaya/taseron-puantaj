export type SystemRole = 'super_admin' | 'hr' | 'worker' | 'driver';
export type BoardingStatus = 'pending' | 'boarded' | 'no_show';
export type HrRole = 'org_owner' | 'hr_manager' | 'field_supervisor';
export type HrOrgStatus = 'pending' | 'active' | 'suspended';
export type StopType = 'specific_stop' | 'general_area' | 'ad_route_only';
export type StopConfidence = 'verified' | 'uncertain';

export type DocType =
  | 'adli_sicil'
  | 'nufus_kayit'
  | 'kimlik_on'
  | 'kimlik_arka'
  | 'saglik_raporu'
  | 'isg_belgesi'
  | 'diger';

export type IntentStatus =
  | 'coming'
  | 'not_coming'
  | 'waitlist'
  | 'late_cancelled'
  | 'no_response';

export type ActualAttendanceStatus = 'pending' | 'present' | 'absent' | 'half_day' | 'late';
export type ShiftStatus = 'open' | 'full' | 'closed' | 'locked';

export interface Profile {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  full_name: string;
  phone: string | null;
  phone_verified_at: string | null;
  email: string | null;
  email_verified_at?: string | null;
  tc_kimlik_no: string | null;
  bank_name?: string | null;
  iban?: string | null;
  system_role: SystemRole;
  is_active: boolean;
  default_share_sensitive_with_hr?: boolean;
  kvkk_accepted_at: string | null;
  created_at: string;
}

export interface WorkerDocument {
  id: string;
  worker_id: string;
  doc_type: DocType;
  storage_path: string;
  file_name: string;
  mime_type: string;
  uploaded_at: string;
  verified_by_hr_id: string | null;
  verified_at: string | null;
  demo_data_url?: string;
}

export interface WorkerBankAccount {
  id: string;
  worker_id: string;
  bank_name: string;
  iban: string;
  is_default: boolean;
  assigned_hr_org_id: string | null;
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
  lat?: number | null;
  lng?: number | null;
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

export type PaymentScheduleType = 'monthly_cycle' | 'weekly' | 'biweekly' | 'multi_day';

export interface PaymentScheduleConfig {
  type: PaymentScheduleType;
  cycle_day?: number;
  weekly_payout_day?: number;
  payout_days?: number[];
  cutoff_lag_days: number;
}

export interface HrPaymentBatch {
  id: string;
  hr_org_id: string;
  workspace_id: string;
  period_start: string;
  period_end: string;
  expected_pay_date: string | null;
  total_wage_tl: number;
  worker_count: number;
  status: 'paid' | 'pending';
  paid_at: string;
  paid_by: string | null;
  note: string | null;
}

export interface HrOrganization {
  id: string;
  name: string;
  invite_code: string;
  invite_code_enabled?: boolean;
  invite_code_expires_at?: string | null;
  require_member_approval?: boolean;
  requested_doc_types: DocType[];
  preferred_bank?: string | null;
  payment_schedule?: PaymentScheduleConfig | null;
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
  lat?: number | null;
  lng?: number | null;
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

export interface ShuttleRouteStop {
  id: string;
  route_id: string;
  stop_slug: string;
  stop_name: string;
  stop_order: number;
  pickup_time: string | null;
}

export interface ShuttleRoute {
  id: string;
  workspace_id: string;
  name: string;
  plate_number: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  driver_profile_id?: string | null;
  show_driver_phone_to_workers: boolean;
  capacity: number;
  service_districts?: string[];
  is_active: boolean;
  stops: ShuttleRouteStop[];
}

export interface TripStopItem {
  stop_slug: string;
  master_stop_id?: string | null;
  stop_name: string;
  stop_order: number;
  pickup_time: string | null;
}

export interface HrRouteTemplate {
  id: string;
  workspace_id: string;
  name: string;
  default_route_id: string | null;
  stops: TripStopItem[];
  created_at: string;
}

export interface ShiftShuttleTrip {
  id: string;
  shift_instance_id: string;
  workspace_id: string;
  route_id: string;
  trip_direction?: 'arrival' | 'departure';
  status: 'draft' | 'published';
  stops: TripStopItem[];
  departure_time: string | null;
  interval_minutes: number;
  published_at: string | null;
  driver_delay_minutes?: number | null;
  driver_delay_note?: string | null;
  driver_delay_updated_at?: string | null;
}

export interface HrShiftTemplate {
  id: string;
  workspace_id: string;
  title: string;
  planned_start_time: string;
  planned_end_time: string;
  daily_wage_tl: number | null;
  overtime_hourly_wage_tl: number | null;
  quota: number | null;
  cancel_cutoff_time: string;
  schedule_note: string | null;
  is_active: boolean;
  created_at: string;
}

export interface DocsChecklist {
  kimlik: boolean;
  sgk: boolean;
  isg: boolean;
  saglik: boolean;
}

export interface HrWorkerMembership {
  id: string;
  hr_org_id: string;
  hr_org_name?: string;
  worker_id: string;
  worker_name: string;
  worker_phone: string | null;
  worker_email: string | null;
  worker_tc_kimlik_no?: string | null;
  worker_bank_name?: string | null;
  worker_iban?: string | null;
  assigned_workspace_id: string | null;
  assigned_factory_name?: string | null;
  is_currently_active: boolean;
  primary_stop_slug: string | null;
  secondary_stop_slug: string | null;
  custom_stop_text: string | null;
  assigned_shuttle_route_id: string | null;
  status: 'active' | 'pending_approval' | 'left' | 'removed' | 'blacklisted';
  share_sensitive_data?: boolean;
  share_tc?: boolean;
  share_iban?: boolean;
  share_documents?: boolean;
  docs_checklist: DocsChecklist;
  reliability_score?: number;
  late_cancel_count?: number;
  joined_at: string;
}

export interface ShiftInstance {
  id: string;
  workspace_id: string;
  template_id?: string | null;
  title: string;
  shift_date: string;
  planned_start_time: string;
  planned_end_time: string;
  actual_start_time: string | null;
  actual_end_time: string | null;
  daily_wage_tl: number | null;
  overtime_hourly_wage_tl: number | null;
  schedule_note: string | null;
  cancel_cutoff_at: string;
  quota: number | null;
  status: ShiftStatus;
}

export interface AttendanceRecord {
  id: string;
  shift_instance_id: string;
  worker_id: string;
  worker_name: string;
  worker_phone: string | null;
  worker_bank_name?: string | null;
  worker_iban?: string | null;
  stop_slug: string | null;
  stop_name: string | null;
  assigned_shuttle_route_id: string | null;
  departure_shuttle_route_id?: string | null;
  intent_status: IntentStatus;
  intent_reason: string | null;
  intent_updated_at: string | null;
  actual_status: ActualAttendanceStatus;
  boarding_status?: BoardingStatus;
  worked_start_time: string | null;
  worked_end_time: string | null;
  worked_hours: number | null;
  overtime_hours: number;
  calculated_wage_tl: number | null;
  hr_note: string | null;
}

export interface WorkerAbsence {
  id: string;
  workspace_id: string;
  worker_id: string;
  start_date: string;
  end_date: string;
  reason_category: string;
  reason_note: string | null;
  created_at: string;
}

export interface Announcement {
  id: string;
  workspace_id: string;
  title: string;
  body: string;
  is_pinned: boolean;
  created_by_name: string;
  created_at: string;
}

export interface StopRequest {
  id: string;
  workspace_id: string;
  requested_by: string;
  worker_name: string;
  proposed_name: string;
  district: string;
  description: string | null;
  maps_url?: string | null;
  status: 'pending_hr' | 'approved_workspace' | 'rejected';
  created_at: string;
}

export interface WorkerSummary {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  bank_name?: string | null;
  iban?: string | null;
  phone_verified: boolean;
  active_hr_name: string | null;
  active_factory_name: string | null;
  primary_stop_name: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  workspace_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: SystemRole;
  body: string;
  is_deleted: boolean;
  is_pinned: boolean;
  created_at: string;
}
