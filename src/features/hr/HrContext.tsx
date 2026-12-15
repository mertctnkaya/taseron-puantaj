import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import { triggerPushEvent } from '@/lib/pushNotifications';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { calculateHourlyRate, computeCancelCutoffIso } from '@/lib/bankUtils';
import {
  extractCoordsFromMapsUrl,
  haversineKm,
  resolveStopCoords,
} from '@/lib/routeOptimizer';
import { compareStopsByDistrict } from '@/lib/turkishSearch';
import { assertValidOptionalHttpUrl } from '@/lib/urlSafety';
import {
  createEmptyDb,
  mapCorridors,
  trimTime,
  trimTimeNullable,
  type DbCorridorTemplateRow,
  type DbCorridorTemplateStopRow,
} from '@/lib/supabaseMappers';
import { useAuth } from '@/features/auth/AuthContext';

function getLocalDateIsoOffset(deltaDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildShiftInsertPayload(
  tpl: {
    id: string;
    workspace_id: string;
    title: string;
    planned_start_time: string;
    planned_end_time: string;
    daily_wage_tl: number | null;
    overtime_hourly_wage_tl: number | null;
    quota: number | null;
    cancel_cutoff_time?: string | null;
    schedule_note: string | null;
  },
  dateStr: string,
  createdBy: string | null,
) {
  const cutoffTime = tpl.cancel_cutoff_time || '20:30';
  const cutoffIso = computeCancelCutoffIso(dateStr, tpl.planned_start_time, cutoffTime);
  return {
    workspace_id: tpl.workspace_id,
    template_id: tpl.id,
    title: tpl.title,
    shift_date: dateStr,
    planned_start_time: tpl.planned_start_time,
    planned_end_time: tpl.planned_end_time,
    daily_wage_tl: tpl.daily_wage_tl,
    overtime_hourly_wage_tl: tpl.overtime_hourly_wage_tl,
    quota: tpl.quota,
    cancel_cutoff_at: cutoffIso,
    schedule_note: tpl.schedule_note,
    status: 'open' as const,
    created_by: createdBy,
  };
}

function buildDemoShiftFromTemplate(
  tpl: HrShiftTemplate,
  dateStr: string,
): ShiftInstance {
  return {
    id: `si-${tpl.id}-${dateStr}`,
    workspace_id: tpl.workspace_id,
    template_id: tpl.id,
    title: tpl.title,
    shift_date: dateStr,
    planned_start_time: tpl.planned_start_time,
    planned_end_time: tpl.planned_end_time,
    actual_start_time: null,
    actual_end_time: null,
    daily_wage_tl: tpl.daily_wage_tl,
    overtime_hourly_wage_tl: tpl.overtime_hourly_wage_tl,
    schedule_note: tpl.schedule_note,
    cancel_cutoff_at: computeCancelCutoffIso(
      dateStr,
      tpl.planned_start_time,
      tpl.cancel_cutoff_time || '20:30',
    ),
    quota: tpl.quota,
    status: 'open',
  };
}
import type {
  ActualAttendanceStatus,
  Announcement,
  AttendanceRecord,
  BoardingStatus,
  CorridorTemplate,
  DocType,
  DocsChecklist,
  Factory,
  FactoryHrLink,
  HrMember,
  HrOrganization,
  HrPaymentBatch,
  HrRole,
  HrRouteTemplate,
  HrShiftTemplate,
  HrWorkerMembership,
  MasterStop,
  PaymentScheduleConfig,
  ShiftInstance,
  ShiftShuttleTrip,
  ShiftStatus,
  ShuttleRoute,
  StopRequest,
  TripStopItem,
  WorkerDocument,
} from '@/types/database';

interface HrContextValue {
  hrOrg: HrOrganization | null;
  myRole: HrRole;
  isOrgOwner: boolean;
  canLockPeriod: boolean;
  canManageSensitive: boolean;
  canManageConfig: boolean;
  workspaces: Array<FactoryHrLink & { factory: Factory | undefined }>;
  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;
  activeFactory: Factory | undefined;
  activeWorkspaceLink: FactoryHrLink | undefined;
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  supportedStopSlugs: string[];
  shuttleRoutes: ShuttleRoute[];
  routeTemplates: HrRouteTemplate[];
  shiftTemplates: HrShiftTemplate[];
  shiftTrips: ShiftShuttleTrip[];
  memberships: HrWorkerMembership[];
  shifts: ShiftInstance[];
  attendance: AttendanceRecord[];
  announcements: Announcement[];
  stopRequests: StopRequest[];
  documents: WorkerDocument[];
  paymentBatches: HrPaymentBatch[];
  regenerateInviteCode: () => Promise<string>;
  updateInviteSettings: (payload: {
    inviteCode: string;
    enabled: boolean;
    expiresAt: string | null;
    requireApproval: boolean;
  }) => Promise<void>;
  reviewWorkerMemberships: (
    membershipIds: string[],
    action: 'approve' | 'reject',
  ) => Promise<number>;
  updateRequestedDocTypes: (docTypes: DocType[]) => Promise<void>;
  updatePreferredBank: (bankName: string | null) => Promise<void>;
  updatePaymentSchedule: (schedule: PaymentScheduleConfig | null) => Promise<void>;
  updateFactoryLocation: (patch: {
    district: string;
    address: string;
    gate_note: string;
    maps_url: string;
    lat: number | null;
    lng: number | null;
  }) => Promise<void>;
  markPaymentBatch: (payload: {
    period_start: string;
    period_end: string;
    expected_pay_date: string | null;
    total_wage_tl: number;
    worker_count: number;
    paid: boolean;
    note?: string;
  }) => Promise<void>;
  toggleSupportedStop: (stopSlug: string) => Promise<void>;
  createShuttleRoute: (payload: {
    name: string;
    plate_number: string;
    driver_name: string;
    driver_phone: string;
    capacity: number;
    service_districts?: string[];
    corridorSlug?: string;
    stopSlugs?: string[];
  }) => Promise<void>;
  updateShuttleRoute: (
    routeId: string,
    payload: {
      name: string;
      plate_number: string;
      driver_name: string;
      driver_phone: string;
      capacity: number;
      service_districts?: string[];
    },
  ) => Promise<void>;
  upsertShiftTrip: (payload: {
    shift_instance_id: string;
    route_id: string;
    trip_direction?: 'arrival' | 'departure';
    stops: TripStopItem[];
    departure_time?: string | null;
    interval_minutes?: number;
    status?: 'draft' | 'published';
  }) => Promise<void>;
  updateShiftTrip: (
    tripId: string,
    patch: Partial<Pick<ShiftShuttleTrip, 'stops' | 'departure_time' | 'interval_minutes' | 'status'>>,
  ) => Promise<void>;
  deleteShiftTrip: (tripId: string) => Promise<void>;
  copyTripsFromShift: (
    sourceShiftId: string,
    targetShiftId: string,
    tripDirection?: 'arrival' | 'departure',
  ) => Promise<void>;
  saveRouteTemplate: (payload: {
    name: string;
    default_route_id: string | null;
    stops: TripStopItem[];
  }) => Promise<void>;
  deleteRouteTemplate: (templateId: string) => Promise<void>;
  autoAssignShiftPassengers: (
    shiftId: string,
    direction?: 'arrival' | 'departure',
    pooledShiftIds?: string[],
  ) => Promise<number>;
  createShiftTemplate: (payload: {
    title: string;
    planned_start_time: string;
    planned_end_time: string;
    daily_wage_tl: number | null;
    overtime_hourly_wage_tl: number | null;
    quota: number | null;
    cancel_cutoff_time: string;
    schedule_note: string;
  }) => Promise<void>;
  toggleShiftTemplateActive: (templateId: string, isActive: boolean) => Promise<void>;
  deleteShiftTemplate: (templateId: string) => Promise<void>;
  markShiftOffDay: (shiftId: string) => Promise<void>;
  reopenShift: (shiftId: string) => Promise<void>;
  deleteShiftInstance: (shiftId: string) => Promise<void>;
  createShiftInstance: (payload: {
    title: string;
    shift_date: string;
    planned_start_time: string;
    planned_end_time: string;
    daily_wage_tl: number | null;
    overtime_hourly_wage_tl: number | null;
    quota: number | null;
    cancel_cutoff_time: string;
    schedule_note: string;
  }) => Promise<void>;
  updateShiftScheduleAndWage: (
    shiftId: string,
    payload: {
      actual_start_time: string | null;
      actual_end_time: string | null;
      daily_wage_tl: number | null;
      overtime_hourly_wage_tl: number | null;
      schedule_note: string | null;
      status: ShiftStatus;
    },
  ) => Promise<void>;
  updateAttendanceRecord: (
    recordId: string,
    patch: Partial<
      Pick<
        AttendanceRecord,
        | 'intent_status'
        | 'actual_status'
        | 'worked_start_time'
        | 'worked_end_time'
        | 'worked_hours'
        | 'overtime_hours'
        | 'calculated_wage_tl'
        | 'assigned_shuttle_route_id'
        | 'departure_shuttle_route_id'
        | 'hr_note'
      >
    >,
  ) => Promise<void>;
  updateWorkerMembership: (
    membershipId: string,
    patch: Partial<
      Pick<
        HrWorkerMembership,
        | 'assigned_workspace_id'
        | 'primary_stop_slug'
        | 'assigned_shuttle_route_id'
        | 'status'
        | 'docs_checklist'
      >
    >,
  ) => Promise<void>;
  createAnnouncement: (title: string, body: string, isPinned: boolean) => Promise<void>;
  deleteAnnouncement: (id: string) => Promise<void>;
  resolveStopRequest: (
    requestId: string,
    status: 'approved_workspace' | 'rejected',
    override?: {
      canonical_name: string;
      district: string;
      address: string;
      maps_url: string | null;
    },
  ) => Promise<void>;
  upsertMasterStop: (payload: {
    id?: string;
    canonical_name: string;
    district: string;
    address: string;
    maps_url: string | null;
    lat?: number | null;
    lng?: number | null;
    aliases: string[];
    is_ambiguous: boolean;
    enableForWorkspace?: boolean;
  }) => Promise<void>;
  updateMemberRole: (memberId: string, role: HrRole) => Promise<void>;
  addHrMember: (fullName: string, email: string, phone: string, role: HrRole) => Promise<void>;
  updateWorkspaceChatSettings: (chatEnabled: boolean, autoCloseTime: string | null) => Promise<void>;
  lockShiftsInRange: (startDate: string, endDate: string, lock: boolean) => Promise<number>;
  bulkMarkComingFromParser: (
    shiftId: string,
    entries: Array<{ workerId: string; stopSlug: string | null }>,
  ) => Promise<number>;
  copyComingWorkersToShift: (sourceShiftId: string, targetShiftId: string) => Promise<number>;
  bulkApproveComingAttendance: (
    shiftId: string,
    workedHours: number | null,
    dailyWageTl: number | null,
  ) => Promise<number>;
}

interface RawHrMemberRow {
  id: string;
  hr_org_id: string;
  profile_id: string;
  role: HrRole;
  is_active: boolean;
  profiles?: { full_name?: string; phone?: string | null; email?: string | null } | null;
}

interface RawMembershipRow {
  id: string;
  hr_org_id: string;
  worker_id: string;
  assigned_workspace_id: string | null;
  is_currently_active: boolean;
  primary_stop_id: string | null;
  secondary_stop_id: string | null;
  custom_stop_text: string | null;
  assigned_shuttle_route_id: string | null;
  status: HrWorkerMembership['status'];
  share_sensitive_data?: boolean;
  share_tc?: boolean;
  share_iban?: boolean;
  share_documents?: boolean;
  docs_checklist: DocsChecklist;
  joined_at: string;
  profiles?: {
    full_name?: string;
    phone?: string | null;
    email?: string | null;
    tc_kimlik_no?: string | null;
    bank_name?: string | null;
    iban?: string | null;
  } | null;
}

interface RawRouteStopRow {
  id: string;
  route_id: string;
  master_stop_id: string;
  stop_order: number;
  pickup_time: string | null;
}

interface RawShiftRow {
  id: string;
  workspace_id: string;
  template_id?: string | null;
  title?: string | null;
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

interface RawAttendanceRow {
  id: string;
  shift_instance_id: string;
  worker_id: string;
  override_stop_id: string | null;
  assigned_shuttle_route_id: string | null;
  departure_shuttle_route_id?: string | null;
  intent_status: AttendanceRecord['intent_status'];
  intent_reason: string | null;
  intent_updated_at: string | null;
  actual_status: ActualAttendanceStatus;
  boarding_status?: BoardingStatus;
  worked_start_time: string | null;
  worked_end_time: string | null;
  worked_hours: number | null;
  overtime_hours: number | null;
  calculated_wage_tl: number | null;
  hr_note: string | null;
}

const HrContext = createContext<HrContextValue | null>(null);

export function HrProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [db, setDb] = useState<DemoDatabase>(() =>
    isSupabaseConfigured ? createEmptyDb() : loadDemoDb(),
  );

  const userId = user?.id;

  const refreshRemote = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase || !userId) return;
    const sb = supabase;

    // Round 1: üyelik + org'dan bağımsız global lookup'ları paralel çek
    const [myMemberRes, factoriesRes, stopsRes, corridorsRes, corridorStopsRes] = await Promise.all([
      sb
        .from('hr_members')
        .select('id, hr_org_id, role')
        .eq('profile_id', userId)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle(),
      sb.from('factories').select('*').order('name', { ascending: true }),
      sb
        .from('master_stops')
        .select('*')
        .eq('is_archived', false)
        .order('unique_worker_count', { ascending: false }),
      sb.from('corridor_templates').select('*'),
      sb.from('corridor_template_stops').select('*').order('stop_order', { ascending: true }),
    ]);

    const myMemberRow = myMemberRes.data;
    if (!myMemberRow) {
      setDb(createEmptyDb());
      return;
    }

    const orgId = myMemberRow.hr_org_id as string;

    // Round 2: org bazlı veriler
    const [orgRes, membersRes, linksRes, workerMemRes] = await Promise.all([
      sb.from('hr_organizations').select('*').eq('id', orgId).single(),
      sb
        .from('hr_members')
        .select('id, hr_org_id, profile_id, role, is_active, profiles(full_name, phone, email)')
        .eq('hr_org_id', orgId),
      sb
        .from('factory_hr_links')
        .select('*')
        .eq('hr_org_id', orgId)
        .eq('is_active', true)
        .order('created_at', { ascending: true }),
      sb
        .from('hr_worker_memberships')
        .select(
          'id, hr_org_id, worker_id, assigned_workspace_id, is_currently_active, primary_stop_id, secondary_stop_id, custom_stop_text, assigned_shuttle_route_id, status, share_sensitive_data, share_tc, share_iban, share_documents, docs_checklist, joined_at, profiles(full_name, phone, email, tc_kimlik_no, bank_name, iban)',
        )
        .eq('hr_org_id', orgId)
        .order('joined_at', { ascending: false }),
    ]);

    const stops = (stopsRes.data || []) as MasterStop[];
    const stopById = new Map<string, MasterStop>();
    for (const s of stops) {
      if (s.id) stopById.set(s.id, s);
    }

    const factories = (factoriesRes.data || []) as Factory[];
    const factoryById = new Map(factories.map((f) => [f.id, f]));
    const links = (linksRes.data || []) as FactoryHrLink[];
    const linkById = new Map(links.map((l) => [l.id, l]));

    const workspaceIds = links.map((l) => l.id);
    const rawMemberships = (workerMemRes.data || []) as RawMembershipRow[];
    const workerIds = Array.from(new Set(rawMemberships.map((m) => m.worker_id)));

    // Round 3: workspace & worker detayları (nested select ile Round 4 ortadan kalkar)
    const [
      supStopsRes,
      routesRes,
      shiftsRes,
      tripsRes,
      annRes,
      reqRes,
      docsRes,
      templatesRes,
      shiftTemplatesRes,
      paymentBatchesRes,
      bankAccountsRes,
    ] = await Promise.all([
      workspaceIds.length > 0
        ? sb
            .from('hr_supported_stops')
            .select('workspace_id, master_stop_id, is_enabled')
            .in('workspace_id', workspaceIds)
            .eq('is_enabled', true)
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('shuttle_routes')
            .select('*, shuttle_route_stops(*)')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('shift_instances')
            .select('*, attendance_records(*)')
            .in('workspace_id', workspaceIds)
            .order('shift_date', { ascending: false })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('shift_shuttle_trips')
            .select('*')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('announcements')
            .select('*, profiles:created_by(full_name)')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('stop_requests')
            .select('*, profiles:requested_by(full_name)')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      workerIds.length > 0
        ? sb
            .from('worker_documents')
            .select('*')
            .in('worker_id', workerIds)
            .order('uploaded_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('hr_route_templates')
            .select('*')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('hr_shift_templates')
            .select('*')
            .in('workspace_id', workspaceIds)
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] }),
      workspaceIds.length > 0
        ? sb
            .from('hr_payment_batches')
            .select('*')
            .in('workspace_id', workspaceIds)
            .order('period_start', { ascending: false })
        : Promise.resolve({ data: [] }),
      workerIds.length > 0
        ? sb
            .from('worker_bank_accounts')
            .select('id, worker_id, bank_name, iban, is_default, assigned_hr_org_id')
            .in('worker_id', workerIds)
        : Promise.resolve({ data: [] }),
    ]);

    type RawRouteWithStops = Omit<ShuttleRoute, 'stops'> & {
      shuttle_route_stops?: RawRouteStopRow[] | null;
    };
    type RawShiftWithAttendance = RawShiftRow & {
      attendance_records?: RawAttendanceRow[] | null;
    };

    const rawRoutes = (routesRes.data || []) as RawRouteWithStops[];
    let rawShifts = (shiftsRes.data || []) as RawShiftWithAttendance[];
    const shiftTemplates: HrShiftTemplate[] = (
      (shiftTemplatesRes.data || []) as Array<
        Omit<HrShiftTemplate, 'planned_start_time' | 'planned_end_time' | 'cancel_cutoff_time'> & {
          planned_start_time: string;
          planned_end_time: string;
          cancel_cutoff_time: string;
        }
      >
    ).map((st) => ({
      ...st,
      planned_start_time: trimTime(st.planned_start_time),
      planned_end_time: trimTime(st.planned_end_time),
      cancel_cutoff_time: trimTime(st.cancel_cutoff_time || '20:30'),
      daily_wage_tl: st.daily_wage_tl !== null ? Number(st.daily_wage_tl) : null,
      overtime_hourly_wage_tl:
        st.overtime_hourly_wage_tl !== null ? Number(st.overtime_hourly_wage_tl) : null,
    }));

    // Aktif sabit günlük vardiya şablonları için bugün ve yarın henüz yoksa (ve o gün için silinmemişse) otomatik oluştur
    const targetDates = [getLocalDateIsoOffset(0), getLocalDateIsoOffset(1)];
    let skippedTemplateKeys = new Set<string>();
    if (workspaceIds.length > 0 && shiftTemplates.some((t) => t.is_active)) {
      const { data: skipRows, error: skipErr } = await sb
        .from('hr_shift_template_skips')
        .select('template_id, skip_date')
        .in('workspace_id', workspaceIds)
        .in('skip_date', targetDates);
      if (!skipErr && skipRows) {
        skippedTemplateKeys = new Set(
          (skipRows as Array<{ template_id: string; skip_date: string }>).map(
            (r) => `${r.template_id}:${r.skip_date}`,
          ),
        );
      }
    }
    const insertPayloads: Array<ReturnType<typeof buildShiftInsertPayload>> = [];
    for (const dateStr of targetDates) {
      for (const tpl of shiftTemplates) {
        if (!tpl.is_active) continue;
        if (skippedTemplateKeys.has(`${tpl.id}:${dateStr}`)) continue;
        const exists = rawShifts.some(
          (s) => s.shift_date === dateStr && s.template_id === tpl.id,
        );
        if (!exists) {
          insertPayloads.push(buildShiftInsertPayload(tpl, dateStr, userId));
        }
      }
    }
    if (insertPayloads.length > 0 && workspaceIds.length > 0) {
      const { data: insertedShifts } = await sb
        .from('shift_instances')
        .insert(insertPayloads)
        .select('*');
      if (insertedShifts && insertedShifts.length > 0) {
        rawShifts = [
          ...(insertedShifts as RawShiftRow[]).map((s) => ({ ...s, attendance_records: [] })),
          ...rawShifts,
        ];
      }
    }

    const orgRow = orgRes.data as HrOrganization | null;
    const hrMembers: HrMember[] = ((membersRes.data || []) as RawHrMemberRow[]).map((m) => ({
      id: m.id,
      hr_org_id: m.hr_org_id,
      profile_id: m.profile_id,
      role: m.role,
      is_active: m.is_active,
      full_name: m.profiles?.full_name,
      phone: m.profiles?.phone ?? null,
      email: m.profiles?.email ?? null,
    }));

    const orgs: HrOrganization[] = orgRow ? [{ ...orgRow, members: hrMembers }] : [];

    const supportedMap: Record<string, string[]> = {};
    for (const row of (supStopsRes.data || []) as Array<{
      workspace_id: string;
      master_stop_id: string;
    }>) {
      const stop = stopById.get(row.master_stop_id);
      if (!stop) continue;
      if (!supportedMap[row.workspace_id]) supportedMap[row.workspace_id] = [];
      supportedMap[row.workspace_id].push(stop.slug);
    }

    const shuttleRoutes: ShuttleRoute[] = rawRoutes.map((row) => {
      const { shuttle_route_stops: embeddedStops, ...r } = row;
      return {
        ...r,
        service_districts: Array.isArray(r.service_districts) ? r.service_districts : [],
        stops: (embeddedStops || [])
          .slice()
          .sort((a, b) => a.stop_order - b.stop_order)
          .map((rs) => {
            const stop = stopById.get(rs.master_stop_id);
            return {
              id: rs.id,
              route_id: rs.route_id,
              stop_slug: stop?.slug || rs.master_stop_id,
              stop_name: stop?.canonical_name || 'Durak',
              stop_order: rs.stop_order,
              pickup_time: trimTimeNullable(rs.pickup_time),
            };
          }),
      };
    });

    const routeTemplates: HrRouteTemplate[] = (
      (templatesRes.data || []) as HrRouteTemplate[]
    ).map((tpl) => ({
      ...tpl,
      stops: Array.isArray(tpl.stops) ? tpl.stops : [],
    }));

    const shiftTrips: ShiftShuttleTrip[] = (
      (tripsRes.data || []) as ShiftShuttleTrip[]
    ).map((trip) => ({
      ...trip,
      trip_direction: trip.trip_direction || 'arrival',
      departure_time: trimTimeNullable(trip.departure_time),
      interval_minutes: Number.isFinite(trip.interval_minutes) ? trip.interval_minutes : 5,
      stops: Array.isArray(trip.stops) ? trip.stops : [],
    }));

    type RawBankAccountRow = {
      id: string;
      worker_id: string;
      bank_name: string;
      iban: string;
      is_default: boolean;
      assigned_hr_org_id: string | null;
    };
    const bankAccountsByWorker = new Map<string, RawBankAccountRow[]>();
    for (const acc of (bankAccountsRes.data || []) as RawBankAccountRow[]) {
      const list = bankAccountsByWorker.get(acc.worker_id) || [];
      list.push(acc);
      bankAccountsByWorker.set(acc.worker_id, list);
    }

    const memberships: HrWorkerMembership[] = rawMemberships.map((m) => {
      const ws = m.assigned_workspace_id ? linkById.get(m.assigned_workspace_id) : undefined;
      const fac = ws ? factoryById.get(ws.factory_id) : undefined;
      const sharesSensitive = m.share_sensitive_data ?? true;
      const shareTc = m.share_tc ?? sharesSensitive;
      const shareIban = m.share_iban ?? sharesSensitive;
      const shareDocuments = m.share_documents ?? sharesSensitive;
      const workerAccounts = bankAccountsByWorker.get(m.worker_id) || [];
      const resolvedAccount =
        workerAccounts.find((a) => a.assigned_hr_org_id === m.hr_org_id) ||
        workerAccounts.find((a) => a.is_default) ||
        null;
      return {
        id: m.id,
        hr_org_id: m.hr_org_id,
        hr_org_name: orgRow?.name,
        worker_id: m.worker_id,
        worker_name: m.profiles?.full_name || 'Çalışan',
        worker_phone: m.profiles?.phone ?? null,
        worker_email: m.profiles?.email ?? null,
        worker_tc_kimlik_no: shareTc ? (m.profiles?.tc_kimlik_no ?? null) : null,
        worker_bank_name: shareIban
          ? (resolvedAccount?.bank_name ?? m.profiles?.bank_name ?? null)
          : null,
        worker_iban: shareIban ? (resolvedAccount?.iban ?? m.profiles?.iban ?? null) : null,
        assigned_workspace_id: m.assigned_workspace_id,
        assigned_factory_name: fac?.name || null,
        is_currently_active: m.is_currently_active,
        primary_stop_slug: m.primary_stop_id ? stopById.get(m.primary_stop_id)?.slug || null : null,
        secondary_stop_slug: m.secondary_stop_id
          ? stopById.get(m.secondary_stop_id)?.slug || null
          : null,
        custom_stop_text: m.custom_stop_text,
        assigned_shuttle_route_id: m.assigned_shuttle_route_id,
        status: m.status,
        share_sensitive_data: shareTc || shareIban || shareDocuments,
        share_tc: shareTc,
        share_iban: shareIban,
        share_documents: shareDocuments,
        docs_checklist: m.docs_checklist || { kimlik: false, sgk: false, isg: false, saglik: false },
        joined_at: m.joined_at,
      };
    });

    const membershipByWorker = new Map(memberships.map((m) => [m.worker_id, m]));

    const shifts: ShiftInstance[] = rawShifts.map((s) => {
      const pStart = trimTime(s.planned_start_time);
      const pEnd = trimTime(s.planned_end_time);
      return {
        id: s.id,
        workspace_id: s.workspace_id,
        template_id: s.template_id ?? null,
        title: s.title?.trim() || `${pStart}–${pEnd} Vardiyası`,
        shift_date: s.shift_date,
        planned_start_time: pStart,
        planned_end_time: pEnd,
        actual_start_time: trimTimeNullable(s.actual_start_time),
        actual_end_time: trimTimeNullable(s.actual_end_time),
        daily_wage_tl: s.daily_wage_tl !== null ? Number(s.daily_wage_tl) : null,
        overtime_hourly_wage_tl:
          s.overtime_hourly_wage_tl !== null ? Number(s.overtime_hourly_wage_tl) : null,
        schedule_note: s.schedule_note,
        cancel_cutoff_at: s.cancel_cutoff_at,
        quota: s.quota,
        status: s.status,
      };
    });

    const rawAttendanceRows: RawAttendanceRow[] = rawShifts.flatMap(
      (s) => s.attendance_records || [],
    );

    const attendance: AttendanceRecord[] = rawAttendanceRows.map((a) => {
        const mem = membershipByWorker.get(a.worker_id);
        const stopObj = a.override_stop_id
          ? stopById.get(a.override_stop_id)
          : mem?.primary_stop_slug
            ? stops.find((st) => st.slug === mem.primary_stop_slug)
            : undefined;
        return {
          id: a.id,
          shift_instance_id: a.shift_instance_id,
          worker_id: a.worker_id,
          worker_name: mem?.worker_name || 'Çalışan',
          worker_phone: mem?.worker_phone ?? null,
          worker_bank_name: mem?.worker_bank_name ?? null,
          worker_iban: mem?.worker_iban ?? null,
          stop_slug: stopObj?.slug || mem?.primary_stop_slug || null,
          stop_name: stopObj?.canonical_name || null,
          assigned_shuttle_route_id:
            a.assigned_shuttle_route_id ?? mem?.assigned_shuttle_route_id ?? null,
          departure_shuttle_route_id: a.departure_shuttle_route_id ?? null,
          intent_status: a.intent_status,
          intent_reason: a.intent_reason,
          intent_updated_at: a.intent_updated_at,
          actual_status: a.actual_status,
          boarding_status: a.boarding_status || 'pending',
          worked_start_time: trimTimeNullable(a.worked_start_time),
          worked_end_time: trimTimeNullable(a.worked_end_time),
          worked_hours: a.worked_hours !== null ? Number(a.worked_hours) : null,
          overtime_hours: a.overtime_hours !== null ? Number(a.overtime_hours) : 0,
          calculated_wage_tl:
            a.calculated_wage_tl !== null ? Number(a.calculated_wage_tl) : null,
          hr_note: a.hr_note,
        };
      },
    );

    const announcements: Announcement[] = (
      (annRes.data || []) as Array<{
        id: string;
        workspace_id: string;
        title: string;
        body: string;
        is_pinned: boolean;
        created_at: string;
        profiles?: { full_name?: string } | null;
      }>
    ).map((a) => ({
      id: a.id,
      workspace_id: a.workspace_id,
      title: a.title,
      body: a.body,
      is_pinned: a.is_pinned,
      created_by_name: a.profiles?.full_name || 'İK Yöneticisi',
      created_at: a.created_at,
    }));

    const stopRequests: StopRequest[] = (
      (reqRes.data || []) as Array<{
        id: string;
        workspace_id: string;
        requested_by: string;
        proposed_name: string;
        district: string | null;
        description: string | null;
        maps_url?: string | null;
        status: StopRequest['status'];
        created_at: string;
        profiles?: { full_name?: string } | null;
      }>
    ).map((r) => ({
      id: r.id,
      workspace_id: r.workspace_id,
      requested_by: r.requested_by,
      worker_name: r.profiles?.full_name || 'Çalışan',
      proposed_name: r.proposed_name,
      district: r.district || 'Belirsiz',
      description: r.description,
      maps_url: r.maps_url ?? null,
      status: r.status,
      created_at: r.created_at,
    }));

    const corridors = mapCorridors(
      (corridorsRes.data || []) as DbCorridorTemplateRow[],
      (corridorStopsRes.data || []) as DbCorridorTemplateStopRow[],
      stopById,
    );

    const docAllowedWorkerIds = new Set(
      memberships
        .filter((m) => (m.share_documents ?? m.share_sensitive_data ?? true) === true)
        .map((m) => m.worker_id),
    );
    const filteredDocuments = ((docsRes.data || []) as WorkerDocument[]).filter((d) =>
      docAllowedWorkerIds.has(d.worker_id),
    );

    setDb({
      ...createEmptyDb(),
      factories,
      hrOrgs: orgs,
      links,
      stops,
      corridors,
      supportedStopSlugsByWorkspace: supportedMap,
      shuttleRoutes,
      routeTemplates,
      shiftTemplates,
      shiftTrips,
      memberships,
      shifts,
      attendance,
      announcements,
      stopRequests,
      documents: filteredDocuments,
      paymentBatches: ((paymentBatchesRes.data || []) as HrPaymentBatch[]).map((b) => ({
        ...b,
        total_wage_tl: Number(b.total_wage_tl || 0),
      })),
    });
  }, [userId]);

  useEffect(() => {
    refreshRemote();
  }, [refreshRemote]);

  const myMembership = db.hrOrgs
    .flatMap((org) => org.members || [])
    .find((m) => m.profile_id === user?.id || m.email === user?.email);

  const hrOrg =
    db.hrOrgs.find((o) => o.id === myMembership?.hr_org_id) || db.hrOrgs[0] || null;

  const myRole: HrRole = myMembership?.role || 'org_owner';
  const isOrgOwner = myRole === 'org_owner';
  const canLockPeriod = isOrgOwner;
  const canManageSensitive = myRole === 'org_owner' || myRole === 'hr_manager';
  const canManageConfig = myRole === 'org_owner' || myRole === 'hr_manager';

  const workspaces = db.links
    .filter((l) => l.hr_org_id === hrOrg?.id && l.is_active)
    .map((l) => ({
      ...l,
      factory: db.factories.find((f) => f.id === l.factory_id),
    }));

  const [selectedWsId, setSelectedWsId] = useState<string>('');
  const activeWorkspaceId =
    workspaces.find((w) => w.id === selectedWsId)?.id || workspaces[0]?.id || '';
  const activeWorkspaceLink = db.links.find((l) => l.id === activeWorkspaceId);
  const activeFactory = workspaces.find((w) => w.id === activeWorkspaceId)?.factory;

  function commitDemo(updater: (prev: DemoDatabase) => DemoDatabase) {
    setDb((prev) => {
      const next = updater(prev);
      saveDemoDb(next);
      return next;
    });
  }

  const supportedStopSlugs = isSupabaseConfigured
    ? db.supportedStopSlugsByWorkspace[activeWorkspaceId] || []
    : db.supportedStopSlugsByWorkspace[activeWorkspaceId] ||
      db.stops.slice(0, 45).map((s) => s.slug);

  const shuttleRoutes = db.shuttleRoutes.filter((r) => r.workspace_id === activeWorkspaceId);
  const routeTemplates = (db.routeTemplates || []).filter(
    (t) => t.workspace_id === activeWorkspaceId,
  );
  const shiftTemplates = (db.shiftTemplates || []).filter(
    (t) => t.workspace_id === activeWorkspaceId,
  );

  // Demo modda aktif günlük şablonların bugün ve yarınki vardiyasını otomatik oluştur (silinen günleri atla)
  useEffect(() => {
    if (isSupabaseConfigured || !activeWorkspaceId || shiftTemplates.length === 0) return;
    let skipKeys: Set<string>;
    try {
      const raw = window.localStorage.getItem('tp_demo_skipped_tpl_dates');
      skipKeys = new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      skipKeys = new Set();
    }
    const targetDates = [getLocalDateIsoOffset(0), getLocalDateIsoOffset(1)];
    const hasMissing = targetDates.some((dateStr) =>
      shiftTemplates.some(
        (tpl) =>
          tpl.is_active &&
          !skipKeys.has(`${tpl.id}:${dateStr}`) &&
          !db.shifts.some((s) => s.shift_date === dateStr && s.template_id === tpl.id),
      ),
    );
    if (!hasMissing) return;
    commitDemo((prev) => {
      const created: ShiftInstance[] = [];
      for (const dateStr of targetDates) {
        for (const tpl of shiftTemplates) {
          if (!tpl.is_active) continue;
          if (skipKeys.has(`${tpl.id}:${dateStr}`)) continue;
          if (!prev.shifts.some((s) => s.shift_date === dateStr && s.template_id === tpl.id)) {
            created.push(buildDemoShiftFromTemplate(tpl, dateStr));
          }
        }
      }
      if (created.length === 0) return prev;
      return { ...prev, shifts: [...created, ...prev.shifts] };
    });
  }, [activeWorkspaceId, shiftTemplates, db.shifts]);

  const memberships = db.memberships
    .filter((m) => m.hr_org_id === hrOrg?.id)
    .map((m) => {
      const shares = m.share_sensitive_data ?? true;
      const shareTc = canManageSensitive && (m.share_tc ?? shares);
      const shareIban = canManageSensitive && (m.share_iban ?? shares);
      return {
        ...m,
        worker_tc_kimlik_no: shareTc ? m.worker_tc_kimlik_no : null,
        worker_bank_name: shareIban ? m.worker_bank_name ?? null : null,
        worker_iban: shareIban ? m.worker_iban ?? null : null,
      };
    });
  const allowedDocWorkerIds = new Set(
    canManageSensitive
      ? memberships
          .filter(
            (m) =>
              m.status === 'active' && (m.share_documents ?? m.share_sensitive_data ?? true),
          )
          .map((m) => m.worker_id)
      : [],
  );
  const visibleDocuments = db.documents.filter((d) => allowedDocWorkerIds.has(d.worker_id));
  const shifts = db.shifts.filter((s) => s.workspace_id === activeWorkspaceId);
  const shiftIds = new Set(shifts.map((s) => s.id));
  const shiftTrips = (db.shiftTrips || []).filter((t) => shiftIds.has(t.shift_instance_id));
  const memMapForAttendance = new Map(memberships.map((m) => [m.worker_id, m]));
  const attendance = db.attendance
    .filter((a) => shiftIds.has(a.shift_instance_id))
    .map((a) => {
      const mem = memMapForAttendance.get(a.worker_id);
      return {
        ...a,
        worker_bank_name:
          mem?.worker_bank_name ?? (canManageSensitive ? a.worker_bank_name ?? null : null),
        worker_iban: mem?.worker_iban ?? (canManageSensitive ? a.worker_iban ?? null : null),
      };
    });
  const announcements = db.announcements.filter((a) => a.workspace_id === activeWorkspaceId);
  const stopRequests = db.stopRequests.filter((r) => r.workspace_id === activeWorkspaceId);
  const paymentBatches = (db.paymentBatches || []).filter(
    (b) => b.workspace_id === activeWorkspaceId,
  );

  async function regenerateInviteCode() {
    if (!hrOrg) return '';
    const prefix = hrOrg.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'IK';
    const nextCode = `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_organizations')
        .update({ invite_code: nextCode })
        .eq('id', hrOrg.id);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((o) => (o.id === hrOrg.id ? { ...o, invite_code: nextCode } : o)),
      }));
      return nextCode;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) => (o.id === hrOrg.id ? { ...o, invite_code: nextCode } : o)),
    }));
    return nextCode;
  }

  async function updateInviteSettings(payload: {
    inviteCode: string;
    enabled: boolean;
    expiresAt: string | null;
    requireApproval: boolean;
  }) {
    if (!hrOrg) return;
    const cleanCode = payload.inviteCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 4) {
      throw new Error('Davet kodu en az 4 karakter (harf veya rakam) olmalıdır.');
    }

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('hr_update_invite_settings', {
        p_hr_org_id: hrOrg.id,
        p_invite_code: cleanCode,
        p_enabled: payload.enabled,
        p_expires_at: payload.expiresAt,
        p_require_approval: payload.requireApproval,
      });
      if (error) throw new Error(error.message);
      const updated = data as HrOrganization | null;
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((o) =>
          o.id === hrOrg.id
            ? {
                ...o,
                invite_code: updated?.invite_code || cleanCode,
                invite_code_enabled: updated?.invite_code_enabled ?? payload.enabled,
                invite_code_expires_at: updated?.invite_code_expires_at ?? payload.expiresAt,
                require_member_approval:
                  updated?.require_member_approval ?? payload.requireApproval,
              }
            : o,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) =>
        o.id === hrOrg.id
          ? {
              ...o,
              invite_code: cleanCode,
              invite_code_enabled: payload.enabled,
              invite_code_expires_at: payload.expiresAt,
              require_member_approval: payload.requireApproval,
            }
          : o,
      ),
    }));
  }

  async function reviewWorkerMemberships(
    membershipIds: string[],
    action: 'approve' | 'reject',
  ): Promise<number> {
    if (!hrOrg || membershipIds.length === 0) return 0;

    const idSet = new Set(membershipIds);
    const defaultWs = workspaces[0];

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('hr_review_worker_memberships', {
        p_membership_ids: membershipIds,
        p_action: action,
      });
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        memberships: prev.memberships.map((m) => {
          if (!idSet.has(m.id) || m.hr_org_id !== hrOrg.id) return m;
          if (action === 'approve') {
            return {
              ...m,
              status: 'active',
              is_currently_active: true,
              assigned_workspace_id: m.assigned_workspace_id || defaultWs?.id || null,
              assigned_factory_name:
                m.assigned_factory_name || defaultWs?.factory?.name || null,
            };
          }
          return {
            ...m,
            status: 'removed',
            is_currently_active: false,
          };
        }),
      }));
      void triggerPushEvent({
        event: 'membership_reviewed',
        membership_ids: membershipIds,
        action,
      });
      return Number(data || 0);
    }

    let count = 0;
    const approvedWorkerIds = new Set(
      db.memberships
        .filter((m) => idSet.has(m.id) && m.hr_org_id === hrOrg.id && m.status === 'pending_approval')
        .map((m) => m.worker_id),
    );
    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) => {
        if (action === 'approve' && approvedWorkerIds.has(m.worker_id) && !idSet.has(m.id)) {
          return { ...m, is_currently_active: false };
        }
        if (!idSet.has(m.id) || m.hr_org_id !== hrOrg.id || m.status !== 'pending_approval') {
          return m;
        }
        count += 1;
        if (action === 'approve') {
          return {
            ...m,
            status: 'active',
            is_currently_active: true,
            assigned_workspace_id: m.assigned_workspace_id || defaultWs?.id || null,
            assigned_factory_name:
              m.assigned_factory_name || defaultWs?.factory?.name || null,
          };
        }
        return {
          ...m,
          status: 'removed',
          is_currently_active: false,
        };
      }),
    }));
    return count;
  }

  async function updateRequestedDocTypes(docTypes: DocType[]) {
    if (!hrOrg) return;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_organizations')
        .update({ requested_doc_types: docTypes })
        .eq('id', hrOrg.id);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((o) =>
          o.id === hrOrg.id ? { ...o, requested_doc_types: docTypes } : o,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) =>
        o.id === hrOrg.id ? { ...o, requested_doc_types: docTypes } : o,
      ),
    }));
  }

  async function updatePreferredBank(bankName: string | null) {
    if (!hrOrg) return;
    const cleanBank = bankName?.trim() || null;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_organizations')
        .update({ preferred_bank: cleanBank })
        .eq('id', hrOrg.id);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((o) =>
          o.id === hrOrg.id ? { ...o, preferred_bank: cleanBank } : o,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) =>
        o.id === hrOrg.id ? { ...o, preferred_bank: cleanBank } : o,
      ),
    }));
  }

  async function updateFactoryLocation(patch: {
    district: string;
    address: string;
    gate_note: string;
    maps_url: string;
    lat: number | null;
    lng: number | null;
  }) {
    if (!activeWorkspaceId || !activeFactory) {
      throw new Error('Aktif fabrika çalışma alanı bulunamadı.');
    }
    if (!canManageConfig) {
      throw new Error('Fabrika konumunu güncelleme yetkiniz yok.');
    }

    const cleanDistrict = patch.district.trim() || activeFactory.district || 'Gebze';
    const cleanAddress = patch.address.trim() || null;
    const cleanGateNote = patch.gate_note.trim() || null;
    const cleanMapsUrl = assertValidOptionalHttpUrl(patch.maps_url);
    const extracted = extractCoordsFromMapsUrl(cleanMapsUrl);
    const resolvedLat = patch.lat ?? extracted?.lat ?? null;
    const resolvedLng = patch.lng ?? extracted?.lng ?? null;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('hr_update_factory_location', {
        p_workspace_id: activeWorkspaceId,
        p_district: cleanDistrict,
        p_address: cleanAddress,
        p_gate_note: cleanGateNote,
        p_maps_url: cleanMapsUrl,
        p_lat: resolvedLat,
        p_lng: resolvedLng,
      });
      if (error) throw new Error(error.message);
      const updated = data as Factory | null;
      if (updated) {
        setDb((prev) => ({
          ...prev,
          factories: prev.factories.map((f) =>
            f.id === updated.id ? { ...f, ...updated } : f,
          ),
        }));
      }
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      factories: prev.factories.map((f) =>
        f.id === activeFactory.id
          ? {
              ...f,
              district: cleanDistrict,
              address: cleanAddress,
              gate_note: cleanGateNote,
              maps_url: cleanMapsUrl,
              lat: resolvedLat,
              lng: resolvedLng,
            }
          : f,
      ),
    }));
  }

  async function updatePaymentSchedule(schedule: PaymentScheduleConfig | null) {
    if (!hrOrg) return;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_organizations')
        .update({ payment_schedule: schedule })
        .eq('id', hrOrg.id);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((o) =>
          o.id === hrOrg.id ? { ...o, payment_schedule: schedule } : o,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) =>
        o.id === hrOrg.id ? { ...o, payment_schedule: schedule } : o,
      ),
    }));
  }

  async function markPaymentBatch(payload: {
    period_start: string;
    period_end: string;
    expected_pay_date: string | null;
    total_wage_tl: number;
    worker_count: number;
    paid: boolean;
    note?: string;
  }) {
    if (!activeWorkspaceId || !hrOrg) return;
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('hr_mark_payment_batch', {
        p_workspace_id: activeWorkspaceId,
        p_period_start: payload.period_start,
        p_period_end: payload.period_end,
        p_expected_pay_date: payload.expected_pay_date,
        p_total_wage_tl: payload.total_wage_tl,
        p_worker_count: payload.worker_count,
        p_paid: payload.paid,
        p_note: payload.note?.trim() || null,
      });
      if (error) throw new Error(error.message);
      if (!payload.paid) {
        setDb((prev) => ({
          ...prev,
          paymentBatches: (prev.paymentBatches || []).filter(
            (b) =>
              !(
                b.workspace_id === activeWorkspaceId &&
                b.period_start === payload.period_start &&
                b.period_end === payload.period_end
              ),
          ),
        }));
        return;
      }
      const saved = data as HrPaymentBatch;
      const mappedSaved: HrPaymentBatch = {
        ...saved,
        total_wage_tl: Number(saved.total_wage_tl || 0),
      };
      setDb((prev) => ({
        ...prev,
        paymentBatches: [
          mappedSaved,
          ...(prev.paymentBatches || []).filter(
            (b) =>
              !(
                b.workspace_id === activeWorkspaceId &&
                b.period_start === payload.period_start &&
                b.period_end === payload.period_end
              ),
          ),
        ],
      }));
      return;
    }

    commitDemo((prev) => {
      const filtered = (prev.paymentBatches || []).filter(
        (b) =>
          !(
            b.workspace_id === activeWorkspaceId &&
            b.period_start === payload.period_start &&
            b.period_end === payload.period_end
          ),
      );
      if (!payload.paid) {
        return { ...prev, paymentBatches: filtered };
      }
      const batch: HrPaymentBatch = {
        id: `pb-${Date.now()}`,
        hr_org_id: hrOrg.id,
        workspace_id: activeWorkspaceId,
        period_start: payload.period_start,
        period_end: payload.period_end,
        expected_pay_date: payload.expected_pay_date,
        total_wage_tl: payload.total_wage_tl,
        worker_count: payload.worker_count,
        status: 'paid',
        paid_at: new Date().toISOString(),
        paid_by: user?.id || null,
        note: payload.note?.trim() || null,
      };
      return { ...prev, paymentBatches: [batch, ...filtered] };
    });
  }

  async function toggleSupportedStop(stopSlug: string) {
    if (!activeWorkspaceId) return;

    if (isSupabaseConfigured && supabase) {
      const stop = db.stops.find((s) => s.slug === stopSlug);
      if (!stop?.id) throw new Error('Durak veritabanı kaydı bulunamadı.');
      const enabled = supportedStopSlugs.includes(stopSlug);
      if (enabled) {
        const { error } = await supabase
          .from('hr_supported_stops')
          .delete()
          .eq('workspace_id', activeWorkspaceId)
          .eq('master_stop_id', stop.id);
        if (error) throw new Error(error.message);
      } else {
        const { error } = await supabase.from('hr_supported_stops').upsert(
          {
            workspace_id: activeWorkspaceId,
            master_stop_id: stop.id,
            is_enabled: true,
          },
          { onConflict: 'workspace_id,master_stop_id' },
        );
        if (error) throw new Error(error.message);
      }
      setDb((prev) => {
        const current = new Set(prev.supportedStopSlugsByWorkspace[activeWorkspaceId] || []);
        if (enabled) current.delete(stopSlug);
        else current.add(stopSlug);
        return {
          ...prev,
          supportedStopSlugsByWorkspace: {
            ...prev.supportedStopSlugsByWorkspace,
            [activeWorkspaceId]: Array.from(current),
          },
        };
      });
      return;
    }

    const current = new Set(supportedStopSlugs);
    if (current.has(stopSlug)) current.delete(stopSlug);
    else current.add(stopSlug);

    commitDemo((prev) => ({
      ...prev,
      supportedStopSlugsByWorkspace: {
        ...prev.supportedStopSlugsByWorkspace,
        [activeWorkspaceId]: Array.from(current),
      },
    }));
  }

  async function createShuttleRoute(payload: {
    name: string;
    plate_number: string;
    driver_name: string;
    driver_phone: string;
    capacity: number;
    service_districts?: string[];
    corridorSlug?: string;
    stopSlugs?: string[];
  }) {
    if (!activeWorkspaceId) return;
    const corridor = payload.corridorSlug
      ? db.corridors.find((c) => c.slug === payload.corridorSlug)
      : undefined;
    const serviceDistricts = (payload.service_districts || []).filter(Boolean);

    if (isSupabaseConfigured && supabase) {
      const { data: createdRoute, error: routeErr } = await supabase
        .from('shuttle_routes')
        .insert({
          workspace_id: activeWorkspaceId,
          name: payload.name.trim(),
          plate_number: payload.plate_number.trim().toUpperCase() || null,
          driver_name: payload.driver_name.trim() || null,
          driver_phone: payload.driver_phone.trim() || null,
          show_driver_phone_to_workers: true,
          capacity: payload.capacity,
          service_districts: serviceDistricts,
          is_active: true,
        })
        .select('id')
        .single();
      if (routeErr) throw new Error(routeErr.message);

      const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
      const stopRows = corridor
        ? corridor.stops
            .filter((cs) => cs.matched_slug && stopBySlug.get(cs.matched_slug)?.id)
            .map((cs, idx) => ({
              route_id: createdRoute.id as string,
              master_stop_id: stopBySlug.get(cs.matched_slug!)!.id!,
              stop_order: idx + 1,
              pickup_time: cs.pickup_time || null,
            }))
        : (payload.stopSlugs || [])
            .map((slug, idx) => {
              const st = stopBySlug.get(slug);
              if (!st?.id) return null;
              return {
                route_id: createdRoute.id as string,
                master_stop_id: st.id,
                stop_order: idx + 1,
                pickup_time: null,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

      if (stopRows.length > 0) {
        const { error: stopsErr } = await supabase.from('shuttle_route_stops').insert(stopRows);
        if (stopsErr) throw new Error(stopsErr.message);
      }

      await refreshRemote();
      return;
    }

    const routeId = `route-${Date.now()}`;
    const routeStops = corridor
      ? corridor.stops
          .filter((cs) => cs.matched_slug)
          .map((cs, idx) => ({
            id: `rs-${Date.now()}-${idx}`,
            route_id: routeId,
            stop_slug: cs.matched_slug!,
            stop_name:
              db.stops.find((s) => s.slug === cs.matched_slug)?.canonical_name || cs.label,
            stop_order: idx + 1,
            pickup_time: cs.pickup_time,
          }))
      : (payload.stopSlugs || []).map((slug, idx) => ({
          id: `rs-${Date.now()}-${idx}`,
          route_id: routeId,
          stop_slug: slug,
          stop_name: db.stops.find((s) => s.slug === slug)?.canonical_name || slug,
          stop_order: idx + 1,
          pickup_time: null,
        }));

    const newRoute: ShuttleRoute = {
      id: routeId,
      workspace_id: activeWorkspaceId,
      name: payload.name.trim(),
      plate_number: payload.plate_number.trim().toUpperCase() || null,
      driver_name: payload.driver_name.trim() || null,
      driver_phone: payload.driver_phone.trim() || null,
      show_driver_phone_to_workers: true,
      capacity: payload.capacity,
      service_districts: serviceDistricts,
      is_active: true,
      stops: routeStops,
    };

    commitDemo((prev) => ({ ...prev, shuttleRoutes: [newRoute, ...prev.shuttleRoutes] }));
  }

  async function updateShuttleRoute(
    routeId: string,
    payload: {
      name: string;
      plate_number: string;
      driver_name: string;
      driver_phone: string;
      capacity: number;
      service_districts?: string[];
    },
  ) {
    const cleanName = payload.name.trim();
    const cleanPlate = payload.plate_number.trim().toUpperCase() || null;
    const cleanDriver = payload.driver_name.trim() || null;
    const cleanPhone = payload.driver_phone.trim() || null;
    const cleanDistricts = (payload.service_districts || []).filter(Boolean);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('shuttle_routes')
        .update({
          name: cleanName,
          plate_number: cleanPlate,
          driver_name: cleanDriver,
          driver_phone: cleanPhone,
          capacity: payload.capacity,
          service_districts: cleanDistricts,
        })
        .eq('id', routeId);
      if (error) throw new Error(error.message);

      setDb((prev) => ({
        ...prev,
        shuttleRoutes: prev.shuttleRoutes.map((r) =>
          r.id === routeId
            ? {
                ...r,
                name: cleanName,
                plate_number: cleanPlate,
                driver_name: cleanDriver,
                driver_phone: cleanPhone,
                capacity: payload.capacity,
                service_districts: cleanDistricts,
              }
            : r,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      shuttleRoutes: prev.shuttleRoutes.map((r) =>
        r.id === routeId
          ? {
              ...r,
              name: cleanName,
              plate_number: cleanPlate,
              driver_name: cleanDriver,
              driver_phone: cleanPhone,
              capacity: payload.capacity,
              service_districts: cleanDistricts,
            }
          : r,
      ),
    }));
  }

  async function upsertShiftTrip(payload: {
    shift_instance_id: string;
    route_id: string;
    trip_direction?: 'arrival' | 'departure';
    stops: TripStopItem[];
    departure_time?: string | null;
    interval_minutes?: number;
    status?: 'draft' | 'published';
  }) {
    const direction = payload.trip_direction || 'arrival';
    const normalizedStops: TripStopItem[] = payload.stops.map((st, idx) => ({
      ...st,
      stop_order: idx + 1,
      pickup_time: st.pickup_time ? trimTimeNullable(st.pickup_time) : null,
    }));
    const existing = shiftTrips.find(
      (t) =>
        t.shift_instance_id === payload.shift_instance_id &&
        t.route_id === payload.route_id &&
        (t.trip_direction || 'arrival') === direction,
    );
    const status = payload.status || existing?.status || 'draft';
    const departureTime =
      payload.departure_time !== undefined
        ? trimTimeNullable(payload.departure_time)
        : existing?.departure_time ?? null;
    const intervalMinutes =
      payload.interval_minutes !== undefined
        ? payload.interval_minutes
        : existing?.interval_minutes ?? 5;

    if (!activeWorkspaceId) return;
    if (isSupabaseConfigured && supabase) {
      const { data: savedTrip, error } = await supabase
        .from('shift_shuttle_trips')
        .upsert(
          {
            shift_instance_id: payload.shift_instance_id,
            workspace_id: activeWorkspaceId,
            route_id: payload.route_id,
            trip_direction: direction,
            status,
            departure_time: departureTime,
            interval_minutes: intervalMinutes,
            stops: normalizedStops,
            published_at: status === 'published' ? new Date().toISOString() : null,
          },
          { onConflict: 'shift_instance_id,route_id,trip_direction' },
        )
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const mappedTrip: ShiftShuttleTrip = {
        ...(savedTrip as ShiftShuttleTrip),
        trip_direction: (savedTrip as ShiftShuttleTrip).trip_direction || direction,
        departure_time: trimTimeNullable((savedTrip as ShiftShuttleTrip).departure_time),
        interval_minutes: Number.isFinite((savedTrip as ShiftShuttleTrip).interval_minutes)
          ? (savedTrip as ShiftShuttleTrip).interval_minutes
          : 5,
        stops: Array.isArray((savedTrip as ShiftShuttleTrip).stops)
          ? (savedTrip as ShiftShuttleTrip).stops
          : normalizedStops,
      };
      setDb((prev) => {
        const exists = prev.shiftTrips.some((t) => t.id === mappedTrip.id);
        return {
          ...prev,
          shiftTrips: exists
            ? prev.shiftTrips.map((t) => (t.id === mappedTrip.id ? mappedTrip : t))
            : [...prev.shiftTrips, mappedTrip],
        };
      });
      return;
    }

    const nowIso = new Date().toISOString();
    commitDemo((prev) => {
      const found = prev.shiftTrips.find(
        (t) =>
          t.shift_instance_id === payload.shift_instance_id &&
          t.route_id === payload.route_id &&
          (t.trip_direction || 'arrival') === direction,
      );
      if (found) {
        return {
          ...prev,
          shiftTrips: prev.shiftTrips.map((t) =>
            t.id === found.id
              ? {
                  ...t,
                  trip_direction: direction,
                  status,
                  departure_time: departureTime,
                  interval_minutes: intervalMinutes,
                  stops: normalizedStops,
                  published_at: status === 'published' ? nowIso : null,
                }
              : t,
          ),
        };
      }
      const nextTrip: ShiftShuttleTrip = {
        id: `trip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        shift_instance_id: payload.shift_instance_id,
        workspace_id: activeWorkspaceId,
        route_id: payload.route_id,
        trip_direction: direction,
        status,
        departure_time: departureTime,
        interval_minutes: intervalMinutes,
        stops: normalizedStops,
        published_at: status === 'published' ? nowIso : null,
      };
      return { ...prev, shiftTrips: [...prev.shiftTrips, nextTrip] };
    });
  }

  async function updateShiftTrip(
    tripId: string,
    patch: Partial<Pick<ShiftShuttleTrip, 'stops' | 'departure_time' | 'interval_minutes' | 'status'>>,
  ) {
    const normalizedStops = patch.stops
      ? patch.stops.map((st, idx) => ({
          ...st,
          stop_order: idx + 1,
          pickup_time: st.pickup_time ? trimTimeNullable(st.pickup_time) : null,
        }))
      : undefined;

    if (isSupabaseConfigured && supabase) {
      const dbPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (normalizedStops !== undefined) dbPatch.stops = normalizedStops;
      if (patch.departure_time !== undefined) {
        dbPatch.departure_time = trimTimeNullable(patch.departure_time);
      }
      if (patch.interval_minutes !== undefined) dbPatch.interval_minutes = patch.interval_minutes;
      if (patch.status !== undefined) {
        dbPatch.status = patch.status;
        dbPatch.published_at = patch.status === 'published' ? new Date().toISOString() : null;
      }

      const { error } = await supabase
        .from('shift_shuttle_trips')
        .update(dbPatch)
        .eq('id', tripId);
      if (error) throw new Error(error.message);
      const nowIso = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        shiftTrips: prev.shiftTrips.map((t) => {
          if (t.id !== tripId) return t;
          const nextStatus = patch.status ?? t.status;
          return {
            ...t,
            stops: normalizedStops ?? t.stops,
            departure_time:
              patch.departure_time !== undefined
                ? trimTimeNullable(patch.departure_time)
                : t.departure_time,
            interval_minutes: patch.interval_minutes ?? t.interval_minutes,
            status: nextStatus,
            published_at:
              patch.status !== undefined
                ? nextStatus === 'published'
                  ? nowIso
                  : null
                : t.published_at,
          };
        }),
      }));
      return;
    }

    const nowIso = new Date().toISOString();
    commitDemo((prev) => ({
      ...prev,
      shiftTrips: prev.shiftTrips.map((t) => {
        if (t.id !== tripId) return t;
        const nextStatus = patch.status ?? t.status;
        return {
          ...t,
          stops: normalizedStops ?? t.stops,
          departure_time:
            patch.departure_time !== undefined
              ? trimTimeNullable(patch.departure_time)
              : t.departure_time,
          interval_minutes: patch.interval_minutes ?? t.interval_minutes,
          status: nextStatus,
          published_at:
            patch.status !== undefined
              ? nextStatus === 'published'
                ? nowIso
                : null
              : t.published_at,
        };
      }),
    }));
  }

  async function deleteShiftTrip(tripId: string) {
    const trip = shiftTrips.find((t) => t.id === tripId);
    const direction = trip?.trip_direction || 'arrival';
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('shift_shuttle_trips').delete().eq('id', tripId);
      if (error) throw new Error(error.message);
      if (trip) {
        if (direction === 'departure') {
          await supabase
            .from('attendance_records')
            .update({ departure_shuttle_route_id: null })
            .eq('shift_instance_id', trip.shift_instance_id)
            .eq('departure_shuttle_route_id', trip.route_id);
        } else {
          await supabase
            .from('attendance_records')
            .update({ assigned_shuttle_route_id: null })
            .eq('shift_instance_id', trip.shift_instance_id)
            .eq('assigned_shuttle_route_id', trip.route_id);
        }
      }
      setDb((prev) => ({
        ...prev,
        shiftTrips: prev.shiftTrips.filter((t) => t.id !== tripId),
        attendance: trip
          ? prev.attendance.map((a) => {
              if (a.shift_instance_id !== trip.shift_instance_id) return a;
              if (direction === 'departure' && a.departure_shuttle_route_id === trip.route_id) {
                return { ...a, departure_shuttle_route_id: null };
              }
              if (direction !== 'departure' && a.assigned_shuttle_route_id === trip.route_id) {
                return { ...a, assigned_shuttle_route_id: null };
              }
              return a;
            })
          : prev.attendance,
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      shiftTrips: prev.shiftTrips.filter((t) => t.id !== tripId),
      attendance: trip
        ? prev.attendance.map((a) => {
            if (a.shift_instance_id !== trip.shift_instance_id) return a;
            if (direction === 'departure' && a.departure_shuttle_route_id === trip.route_id) {
              return { ...a, departure_shuttle_route_id: null };
            }
            if (direction !== 'departure' && a.assigned_shuttle_route_id === trip.route_id) {
              return { ...a, assigned_shuttle_route_id: null };
            }
            return a;
          })
        : prev.attendance,
    }));
  }

  async function copyTripsFromShift(
    sourceShiftId: string,
    targetShiftId: string,
    tripDirection?: 'arrival' | 'departure',
  ) {
    if (!activeWorkspaceId || !sourceShiftId || !targetShiftId || sourceShiftId === targetShiftId) {
      return;
    }
    const sourceTrips = shiftTrips.filter(
      (t) =>
        t.shift_instance_id === sourceShiftId &&
        (!tripDirection || (t.trip_direction || 'arrival') === tripDirection),
    );
    if (sourceTrips.length === 0) {
      throw new Error('Kaynak vardiyada kopyalanacak araç seferi bulunamadı.');
    }

    if (isSupabaseConfigured && supabase) {
      const rows = sourceTrips.map((t) => ({
        shift_instance_id: targetShiftId,
        workspace_id: activeWorkspaceId,
        route_id: t.route_id,
        trip_direction: t.trip_direction || tripDirection || 'arrival',
        status: 'draft' as const,
        departure_time: t.departure_time,
        interval_minutes: t.interval_minutes,
        stops: t.stops.map((st, idx) => ({ ...st, stop_order: idx + 1 })),
        published_at: null,
      }));
      const { data: savedRows, error } = await supabase
        .from('shift_shuttle_trips')
        .upsert(rows, { onConflict: 'shift_instance_id,route_id,trip_direction' })
        .select('*');
      if (error) throw new Error(error.message);
      const copied = ((savedRows || []) as ShiftShuttleTrip[]).map((t) => ({
        ...t,
        trip_direction: t.trip_direction || tripDirection || 'arrival',
        departure_time: trimTimeNullable(t.departure_time),
        interval_minutes: Number.isFinite(t.interval_minutes) ? t.interval_minutes : 5,
        stops: Array.isArray(t.stops) ? t.stops : [],
      }));
      setDb((prev) => {
        const remaining = prev.shiftTrips.filter(
          (t) =>
            t.shift_instance_id !== targetShiftId ||
            (tripDirection && (t.trip_direction || 'arrival') !== tripDirection),
        );
        return { ...prev, shiftTrips: [...remaining, ...copied] };
      });
      return;
    }

    commitDemo((prev) => {
      const remaining = prev.shiftTrips.filter(
        (t) =>
          t.shift_instance_id !== targetShiftId ||
          (tripDirection && (t.trip_direction || 'arrival') !== tripDirection),
      );
      const copied: ShiftShuttleTrip[] = sourceTrips.map((t, idx) => ({
        id: `trip-${Date.now()}-${idx}`,
        shift_instance_id: targetShiftId,
        workspace_id: activeWorkspaceId,
        route_id: t.route_id,
        trip_direction: t.trip_direction || tripDirection || 'arrival',
        status: 'draft',
        departure_time: t.departure_time,
        interval_minutes: t.interval_minutes,
        stops: t.stops.map((st, sIdx) => ({ ...st, stop_order: sIdx + 1 })),
        published_at: null,
      }));
      return { ...prev, shiftTrips: [...remaining, ...copied] };
    });
  }

  async function saveRouteTemplate(payload: {
    name: string;
    default_route_id: string | null;
    stops: TripStopItem[];
  }) {
    if (!activeWorkspaceId || !payload.name.trim()) return;
    const normalizedStops = payload.stops.map((st, idx) => ({
      ...st,
      stop_order: idx + 1,
      pickup_time: st.pickup_time ? trimTimeNullable(st.pickup_time) : null,
    }));

    if (isSupabaseConfigured && supabase) {
      const { data: savedTpl, error } = await supabase
        .from('hr_route_templates')
        .insert({
          workspace_id: activeWorkspaceId,
          name: payload.name.trim(),
          default_route_id: payload.default_route_id || null,
          stops: normalizedStops,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const mappedTpl: HrRouteTemplate = {
        ...(savedTpl as HrRouteTemplate),
        stops: Array.isArray((savedTpl as HrRouteTemplate).stops)
          ? (savedTpl as HrRouteTemplate).stops
          : normalizedStops,
      };
      setDb((prev) => ({
        ...prev,
        routeTemplates: [mappedTpl, ...(prev.routeTemplates || [])],
      }));
      return;
    }

    const newTemplate: HrRouteTemplate = {
      id: `tpl-${Date.now()}`,
      workspace_id: activeWorkspaceId,
      name: payload.name.trim(),
      default_route_id: payload.default_route_id || null,
      stops: normalizedStops,
      created_at: new Date().toISOString(),
    };
    commitDemo((prev) => ({
      ...prev,
      routeTemplates: [newTemplate, ...(prev.routeTemplates || [])],
    }));
  }

  async function deleteRouteTemplate(templateId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('hr_route_templates').delete().eq('id', templateId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        routeTemplates: (prev.routeTemplates || []).filter((t) => t.id !== templateId),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      routeTemplates: (prev.routeTemplates || []).filter((t) => t.id !== templateId),
    }));
  }

  async function autoAssignShiftPassengers(
    shiftId: string,
    direction: 'arrival' | 'departure' = 'arrival',
    pooledShiftIds?: string[],
  ): Promise<number> {
    const scopeShiftIds =
      direction === 'arrival' && pooledShiftIds && pooledShiftIds.length > 0
        ? new Set(pooledShiftIds)
        : new Set([shiftId]);

    const activeTrips = shiftTrips.filter(
      (t) =>
        t.shift_instance_id === shiftId && (t.trip_direction || 'arrival') === direction,
    );
    if (activeTrips.length === 0) return 0;

    const coming = attendance.filter(
      (a) => scopeShiftIds.has(a.shift_instance_id) && a.intent_status === 'coming',
    );
    if (coming.length === 0) return 0;

    const routeById = new Map(shuttleRoutes.map((r) => [r.id, r]));
    const activeRouteIds = activeTrips
      .map((t) => t.route_id)
      .filter((id) => routeById.has(id));
    if (activeRouteIds.length === 0) return 0;

    const activeRouteSet = new Set(activeRouteIds);
    const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
    const membershipByWorker = new Map(memberships.map((m) => [m.worker_id, m]));

    const getRouteField = (rec: AttendanceRecord) =>
      direction === 'departure' ? rec.departure_shuttle_route_id || null : rec.assigned_shuttle_route_id;

    const counts = new Map<string, number>();
    for (const rid of activeRouteIds) counts.set(rid, 0);

    const assignedRouteByAttendanceId = new Map<string, string>();

    // Pass 1: preserve workers already assigned to a route in this shift's trip plan.
    for (const rec of coming) {
      const currentRouteId = getRouteField(rec);
      if (currentRouteId && activeRouteSet.has(currentRouteId)) {
        assignedRouteByAttendanceId.set(rec.id, currentRouteId);
        counts.set(currentRouteId, (counts.get(currentRouteId) || 0) + 1);
      }
    }

    const hasRoom = (routeId: string) => {
      const route = routeById.get(routeId);
      if (!route) return false;
      return (counts.get(routeId) || 0) < (route.capacity || 999);
    };

    // Pass 2: assign unassigned coming workers (default vehicle -> district match -> available).
    for (const rec of coming) {
      if (assignedRouteByAttendanceId.has(rec.id)) continue;
      const membership = membershipByWorker.get(rec.worker_id);
      const workerStopSlug = rec.stop_slug || membership?.primary_stop_slug || null;
      const stopDistrict = workerStopSlug ? stopBySlug.get(workerStopSlug)?.district : undefined;

      let chosenRouteId: string | undefined;

      const defaultRouteId =
        direction === 'departure'
          ? rec.assigned_shuttle_route_id || membership?.assigned_shuttle_route_id || null
          : membership?.assigned_shuttle_route_id || null;
      if (defaultRouteId && activeRouteSet.has(defaultRouteId) && hasRoom(defaultRouteId)) {
        chosenRouteId = defaultRouteId;
      }

      if (!chosenRouteId && stopDistrict && stopDistrict !== 'Belirsiz') {
        chosenRouteId = activeRouteIds.find((rid) => {
          const r = routeById.get(rid);
          return r?.service_districts?.includes(stopDistrict) && hasRoom(rid);
        });
      }

      if (!chosenRouteId) {
        const stopObj = workerStopSlug ? stopBySlug.get(workerStopSlug) : undefined;
        const candidateRoutes = activeRouteIds.filter((rid) => hasRoom(rid));
        const pool = candidateRoutes.length > 0 ? candidateRoutes : activeRouteIds;
        if (stopObj && pool.length > 1) {
          const workerPt = resolveStopCoords(stopObj);
          let bestDist = Infinity;
          for (const rid of pool) {
            const route = routeById.get(rid);
            const trip = activeTrips.find((t) => t.route_id === rid);
            let routeDist = Infinity;
            if (trip && trip.stops.length > 0) {
              for (const ts of trip.stops) {
                const ms = stopBySlug.get(ts.stop_slug);
                if (!ms) continue;
                const d = haversineKm(workerPt, resolveStopCoords(ms));
                if (d < routeDist) routeDist = d;
              }
            } else if (route?.service_districts && route.service_districts.length > 0) {
              const d = haversineKm(
                workerPt,
                resolveStopCoords({ district: route.service_districts[0], canonical_name: route.name }),
              );
              routeDist = d;
            }
            if (routeDist < bestDist) {
              bestDist = routeDist;
              chosenRouteId = rid;
            }
          }
        }
        if (!chosenRouteId) {
          chosenRouteId = activeRouteIds.find((rid) => {
            const r = routeById.get(rid);
            return (!r?.service_districts || r.service_districts.length === 0) && hasRoom(rid);
          });
        }
      }

      if (!chosenRouteId) {
        chosenRouteId = activeRouteIds.find((rid) => hasRoom(rid));
      }

      if (!chosenRouteId && stopDistrict && stopDistrict !== 'Belirsiz') {
        chosenRouteId = activeRouteIds.find((rid) =>
          routeById.get(rid)?.service_districts?.includes(stopDistrict),
        );
      }

      if (!chosenRouteId) {
        chosenRouteId = activeRouteIds[0];
      }

      assignedRouteByAttendanceId.set(rec.id, chosenRouteId);
      counts.set(chosenRouteId, (counts.get(chosenRouteId) || 0) + 1);
    }

    const attendanceUpdates: Array<{ id: string; routeId: string }> = [];
    const neededStopsByRoute = new Map<string, Set<string>>();

    for (const rec of coming) {
      const targetRouteId = assignedRouteByAttendanceId.get(rec.id);
      if (!targetRouteId) continue;

      if (getRouteField(rec) !== targetRouteId) {
        attendanceUpdates.push({ id: rec.id, routeId: targetRouteId });
      }

      const stopSlug = rec.stop_slug || membershipByWorker.get(rec.worker_id)?.primary_stop_slug;
      if (stopSlug) {
        if (!neededStopsByRoute.has(targetRouteId)) {
          neededStopsByRoute.set(targetRouteId, new Set());
        }
        neededStopsByRoute.get(targetRouteId)!.add(stopSlug);
      }
    }

    const tripStopsUpdates: Array<{ tripId: string; stops: TripStopItem[] }> = [];
    for (const trip of activeTrips) {
      const existingSlugs = new Set(trip.stops.map((s) => s.stop_slug));
      const missingSlugs = Array.from(neededStopsByRoute.get(trip.route_id) || []).filter(
        (slug) => !existingSlugs.has(slug),
      );
      if (missingSlugs.length === 0) continue;

      const sortedMissing = missingSlugs.sort((aSlug, bSlug) => {
        const aStop = stopBySlug.get(aSlug);
        const bStop = stopBySlug.get(bSlug);
        if (aStop && bStop) return compareStopsByDistrict(aStop, bStop);
        return aSlug.localeCompare(bSlug, 'tr');
      });

      const mergedStops: TripStopItem[] = [
        ...trip.stops,
        ...sortedMissing.map((slug) => ({
          stop_slug: slug,
          stop_name: stopBySlug.get(slug)?.canonical_name || slug,
          stop_order: 0,
          pickup_time: null,
        })),
      ].map((st, idx) => ({ ...st, stop_order: idx + 1 }));

      tripStopsUpdates.push({ tripId: trip.id, stops: mergedStops });
    }

    const updateByAttendanceId = new Map(attendanceUpdates.map((u) => [u.id, u.routeId]));
    const stopsByTripId = new Map(tripStopsUpdates.map((u) => [u.tripId, u.stops]));

    if (isSupabaseConfigured && supabase) {
      const sb = supabase;
      await Promise.all([
        ...attendanceUpdates.map(({ id, routeId }) =>
          sb
            .from('attendance_records')
            .update(
              direction === 'departure'
                ? { departure_shuttle_route_id: routeId }
                : { assigned_shuttle_route_id: routeId },
            )
            .eq('id', id),
        ),
        ...tripStopsUpdates.map(({ tripId, stops }) =>
          sb
            .from('shift_shuttle_trips')
            .update({ stops, updated_at: new Date().toISOString() })
            .eq('id', tripId),
        ),
      ]);
      setDb((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) => {
          if (!updateByAttendanceId.has(a.id)) return a;
          const routeId = updateByAttendanceId.get(a.id)!;
          return direction === 'departure'
            ? { ...a, departure_shuttle_route_id: routeId }
            : { ...a, assigned_shuttle_route_id: routeId };
        }),
        shiftTrips: prev.shiftTrips.map((t) =>
          stopsByTripId.has(t.id) ? { ...t, stops: stopsByTripId.get(t.id)! } : t,
        ),
      }));
      return coming.length;
    }

    commitDemo((prev) => ({
      ...prev,
      attendance: prev.attendance.map((a) => {
        if (!updateByAttendanceId.has(a.id)) return a;
        const routeId = updateByAttendanceId.get(a.id)!;
        return direction === 'departure'
          ? { ...a, departure_shuttle_route_id: routeId }
          : { ...a, assigned_shuttle_route_id: routeId };
      }),
      shiftTrips: prev.shiftTrips.map((t) =>
        stopsByTripId.has(t.id) ? { ...t, stops: stopsByTripId.get(t.id)! } : t,
      ),
    }));

    return coming.length;
  }

  function mapSingleShift(s: RawShiftRow): ShiftInstance {
    const pStart = trimTime(s.planned_start_time);
    const pEnd = trimTime(s.planned_end_time);
    return {
      id: s.id,
      workspace_id: s.workspace_id,
      template_id: s.template_id ?? null,
      title: s.title?.trim() || `${pStart}–${pEnd} Vardiyası`,
      shift_date: s.shift_date,
      planned_start_time: pStart,
      planned_end_time: pEnd,
      actual_start_time: trimTimeNullable(s.actual_start_time),
      actual_end_time: trimTimeNullable(s.actual_end_time),
      daily_wage_tl: s.daily_wage_tl !== null ? Number(s.daily_wage_tl) : null,
      overtime_hourly_wage_tl:
        s.overtime_hourly_wage_tl !== null ? Number(s.overtime_hourly_wage_tl) : null,
      schedule_note: s.schedule_note,
      cancel_cutoff_at: s.cancel_cutoff_at,
      quota: s.quota,
      status: s.status,
    };
  }

  async function createShiftTemplate(payload: {
    title: string;
    planned_start_time: string;
    planned_end_time: string;
    daily_wage_tl: number | null;
    overtime_hourly_wage_tl: number | null;
    quota: number | null;
    cancel_cutoff_time: string;
    schedule_note: string;
  }) {
    if (!activeWorkspaceId) return;
    const resolvedOvertime =
      payload.overtime_hourly_wage_tl ??
      calculateHourlyRate(payload.daily_wage_tl, payload.planned_start_time, payload.planned_end_time);
    const targetDates = [getLocalDateIsoOffset(0), getLocalDateIsoOffset(1)];

    if (isSupabaseConfigured && supabase) {
      const { data: tpl, error } = await supabase
        .from('hr_shift_templates')
        .insert({
          workspace_id: activeWorkspaceId,
          title: payload.title.trim(),
          planned_start_time: payload.planned_start_time,
          planned_end_time: payload.planned_end_time,
          daily_wage_tl: payload.daily_wage_tl,
          overtime_hourly_wage_tl: resolvedOvertime,
          quota: payload.quota,
          cancel_cutoff_time: payload.cancel_cutoff_time || '20:30',
          schedule_note: payload.schedule_note.trim() || null,
          is_active: true,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);

      const rawTpl = tpl as HrShiftTemplate;
      const mappedTpl: HrShiftTemplate = {
        ...rawTpl,
        planned_start_time: trimTime(rawTpl.planned_start_time),
        planned_end_time: trimTime(rawTpl.planned_end_time),
        cancel_cutoff_time: trimTime(rawTpl.cancel_cutoff_time || '20:30'),
        daily_wage_tl: rawTpl.daily_wage_tl !== null ? Number(rawTpl.daily_wage_tl) : null,
        overtime_hourly_wage_tl:
          rawTpl.overtime_hourly_wage_tl !== null
            ? Number(rawTpl.overtime_hourly_wage_tl)
            : null,
      };

      const insertPayloads = targetDates.map((dateStr) =>
        buildShiftInsertPayload(mappedTpl, dateStr, user?.id || null),
      );
      const { data: createdShifts, error: shiftErr } = await supabase
        .from('shift_instances')
        .insert(insertPayloads)
        .select('*');
      if (shiftErr) throw new Error(shiftErr.message);

      const mappedShifts = ((createdShifts || []) as RawShiftRow[]).map(mapSingleShift);
      setDb((prev) => ({
        ...prev,
        shiftTemplates: [...(prev.shiftTemplates || []), mappedTpl],
        shifts: [...mappedShifts, ...prev.shifts],
      }));
      return;
    }

    const tplId = `stpl-${Date.now()}`;
    const newTpl: HrShiftTemplate = {
      id: tplId,
      workspace_id: activeWorkspaceId,
      title: payload.title.trim(),
      planned_start_time: payload.planned_start_time,
      planned_end_time: payload.planned_end_time,
      daily_wage_tl: payload.daily_wage_tl,
      overtime_hourly_wage_tl: resolvedOvertime,
      quota: payload.quota,
      cancel_cutoff_time: payload.cancel_cutoff_time || '20:30',
      schedule_note: payload.schedule_note.trim() || null,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    const createdDemoShifts = targetDates.map((dateStr) =>
      buildDemoShiftFromTemplate(newTpl, dateStr),
    );
    commitDemo((prev) => ({
      ...prev,
      shiftTemplates: [...(prev.shiftTemplates || []), newTpl],
      shifts: [...createdDemoShifts, ...prev.shifts],
    }));
  }

  async function toggleShiftTemplateActive(templateId: string, isActive: boolean) {
    const tpl = (db.shiftTemplates || []).find((t) => t.id === templateId);
    const targetDates = [getLocalDateIsoOffset(0), getLocalDateIsoOffset(1)];

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_shift_templates')
        .update({ is_active: isActive })
        .eq('id', templateId);
      if (error) throw new Error(error.message);

      let newShifts: ShiftInstance[] = [];
      if (isActive && tpl) {
        const insertPayloads = targetDates
          .filter(
            (dateStr) =>
              !db.shifts.some((s) => s.shift_date === dateStr && s.template_id === templateId),
          )
          .map((dateStr) => buildShiftInsertPayload(tpl, dateStr, user?.id || null));
        if (insertPayloads.length > 0) {
          const { data: createdShifts, error: shiftErr } = await supabase
            .from('shift_instances')
            .insert(insertPayloads)
            .select('*');
          if (!shiftErr && createdShifts) {
            newShifts = (createdShifts as RawShiftRow[]).map(mapSingleShift);
          }
        }
      }

      setDb((prev) => ({
        ...prev,
        shiftTemplates: (prev.shiftTemplates || []).map((t) =>
          t.id === templateId ? { ...t, is_active: isActive } : t,
        ),
        shifts: newShifts.length > 0 ? [...newShifts, ...prev.shifts] : prev.shifts,
      }));
      return;
    }

    commitDemo((prev) => {
      const targetTpl = (prev.shiftTemplates || []).find((t) => t.id === templateId);
      const createdDemo: ShiftInstance[] =
        isActive && targetTpl
          ? targetDates
              .filter(
                (dateStr) =>
                  !prev.shifts.some((s) => s.shift_date === dateStr && s.template_id === templateId),
              )
              .map((dateStr) => buildDemoShiftFromTemplate(targetTpl, dateStr))
          : [];

      return {
        ...prev,
        shiftTemplates: (prev.shiftTemplates || []).map((t) =>
          t.id === templateId ? { ...t, is_active: isActive } : t,
        ),
        shifts: createdDemo.length > 0 ? [...createdDemo, ...prev.shifts] : prev.shifts,
      };
    });
  }

  async function deleteShiftTemplate(templateId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('hr_shift_templates').delete().eq('id', templateId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        shiftTemplates: (prev.shiftTemplates || []).filter((t) => t.id !== templateId),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      shiftTemplates: (prev.shiftTemplates || []).filter((t) => t.id !== templateId),
    }));
  }

  async function markShiftOffDay(shiftId: string) {
    const existing = shifts.find((s) => s.id === shiftId);
    if (!existing) return;
    await updateShiftScheduleAndWage(shiftId, {
      actual_start_time: existing.actual_start_time,
      actual_end_time: existing.actual_end_time,
      daily_wage_tl: existing.daily_wage_tl,
      overtime_hourly_wage_tl: existing.overtime_hourly_wage_tl,
      schedule_note: 'Bugün iş yok / Vardiya kapalı',
      status: 'closed',
    });
  }

  async function reopenShift(shiftId: string) {
    const existing = shifts.find((s) => s.id === shiftId);
    if (!existing) return;
    await updateShiftScheduleAndWage(shiftId, {
      actual_start_time: existing.actual_start_time,
      actual_end_time: existing.actual_end_time,
      daily_wage_tl: existing.daily_wage_tl,
      overtime_hourly_wage_tl: existing.overtime_hourly_wage_tl,
      schedule_note:
        existing.schedule_note === 'Bugün iş yok / Vardiya kapalı'
          ? null
          : existing.schedule_note,
      status: 'open',
    });
  }

  async function deleteShiftInstance(shiftId: string) {
    const existing = shifts.find((s) => s.id === shiftId);
    if (isSupabaseConfigured && supabase) {
      if (existing?.template_id) {
        await supabase.from('hr_shift_template_skips').upsert(
          {
            workspace_id: existing.workspace_id,
            template_id: existing.template_id,
            skip_date: existing.shift_date,
            created_by: user?.id || null,
          },
          { onConflict: 'template_id,skip_date' },
        );
      }
      const { error } = await supabase.from('shift_instances').delete().eq('id', shiftId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        shifts: prev.shifts.filter((s) => s.id !== shiftId),
        shiftTrips: prev.shiftTrips.filter((t) => t.shift_instance_id !== shiftId),
        attendance: prev.attendance.filter((a) => a.shift_instance_id !== shiftId),
      }));
      return;
    }

    if (existing?.template_id) {
      try {
        const raw = window.localStorage.getItem('tp_demo_skipped_tpl_dates');
        const list = raw ? (JSON.parse(raw) as string[]) : [];
        const key = `${existing.template_id}:${existing.shift_date}`;
        if (!list.includes(key)) {
          window.localStorage.setItem('tp_demo_skipped_tpl_dates', JSON.stringify([...list, key]));
        }
      } catch {
        // ignore storage errors
      }
    }

    commitDemo((prev) => ({
      ...prev,
      shifts: prev.shifts.filter((s) => s.id !== shiftId),
      shiftTrips: prev.shiftTrips.filter((t) => t.shift_instance_id !== shiftId),
      attendance: prev.attendance.filter((a) => a.shift_instance_id !== shiftId),
    }));
  }

  async function createShiftInstance(payload: {
    title: string;
    shift_date: string;
    planned_start_time: string;
    planned_end_time: string;
    daily_wage_tl: number | null;
    overtime_hourly_wage_tl: number | null;
    quota: number | null;
    cancel_cutoff_time: string;
    schedule_note: string;
  }) {
    if (!activeWorkspaceId) return;
    const resolvedOvertime =
      payload.overtime_hourly_wage_tl ??
      calculateHourlyRate(payload.daily_wage_tl, payload.planned_start_time, payload.planned_end_time);

    const cutoffIso = computeCancelCutoffIso(
      payload.shift_date,
      payload.planned_start_time,
      payload.cancel_cutoff_time || '20:30',
    );
    if (isSupabaseConfigured && supabase) {
      const { data: createdShift, error } = await supabase
        .from('shift_instances')
        .insert({
          workspace_id: activeWorkspaceId,
          title: payload.title.trim(),
          shift_date: payload.shift_date,
          planned_start_time: payload.planned_start_time,
          planned_end_time: payload.planned_end_time,
          daily_wage_tl: payload.daily_wage_tl,
          overtime_hourly_wage_tl: resolvedOvertime,
          quota: payload.quota,
          cancel_cutoff_at: cutoffIso,
          schedule_note: payload.schedule_note.trim() || null,
          status: 'open',
          created_by: user?.id || null,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const mappedShift = mapSingleShift(createdShift as RawShiftRow);
      setDb((prev) => ({ ...prev, shifts: [mappedShift, ...prev.shifts] }));
      void triggerPushEvent({
        event: 'shift_created',
        shift_id: mappedShift.id,
      });
      return;
    }

    const newShift: ShiftInstance = {
      id: `si-${Date.now()}`,
      workspace_id: activeWorkspaceId,
      title: payload.title.trim(),
      shift_date: payload.shift_date,
      planned_start_time: payload.planned_start_time,
      planned_end_time: payload.planned_end_time,
      actual_start_time: null,
      actual_end_time: null,
      daily_wage_tl: payload.daily_wage_tl,
      overtime_hourly_wage_tl: resolvedOvertime,
      schedule_note: payload.schedule_note.trim() || null,
      cancel_cutoff_at: cutoffIso,
      quota: payload.quota,
      status: 'open',
    };
    commitDemo((prev) => ({ ...prev, shifts: [newShift, ...prev.shifts] }));
  }

  async function updateShiftScheduleAndWage(
    shiftId: string,
    payload: {
      actual_start_time: string | null;
      actual_end_time: string | null;
      daily_wage_tl: number | null;
      overtime_hourly_wage_tl: number | null;
      schedule_note: string | null;
      status: ShiftStatus;
    },
  ) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('shift_instances')
        .update({
          actual_start_time: payload.actual_start_time || null,
          actual_end_time: payload.actual_end_time || null,
          daily_wage_tl: payload.daily_wage_tl,
          overtime_hourly_wage_tl: payload.overtime_hourly_wage_tl,
          schedule_note: payload.schedule_note,
          status: payload.status,
        })
        .eq('id', shiftId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        shifts: prev.shifts.map((s) => (s.id === shiftId ? { ...s, ...payload } : s)),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      shifts: prev.shifts.map((s) => (s.id === shiftId ? { ...s, ...payload } : s)),
    }));
  }

  async function updateAttendanceRecord(
    recordId: string,
    patch: Partial<
      Pick<
        AttendanceRecord,
        | 'intent_status'
        | 'actual_status'
        | 'worked_start_time'
        | 'worked_end_time'
        | 'worked_hours'
        | 'overtime_hours'
        | 'calculated_wage_tl'
        | 'assigned_shuttle_route_id'
        | 'departure_shuttle_route_id'
        | 'hr_note'
      >
    >,
  ) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('attendance_records')
        .update({ ...patch, updated_by: user?.id || null })
        .eq('id', recordId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) => (a.id === recordId ? { ...a, ...patch } : a)),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      attendance: prev.attendance.map((a) => (a.id === recordId ? { ...a, ...patch } : a)),
    }));
  }

  async function updateWorkerMembership(
    membershipId: string,
    patch: Partial<
      Pick<
        HrWorkerMembership,
        | 'assigned_workspace_id'
        | 'primary_stop_slug'
        | 'assigned_shuttle_route_id'
        | 'status'
        | 'docs_checklist'
      >
    >,
  ) {
    const nextPatch: Partial<HrWorkerMembership> = { ...patch };
    const shouldDeactivate = patch.status === 'blacklisted' || patch.status === 'removed';
    if (shouldDeactivate) {
      nextPatch.is_currently_active = false;
    }

    if (isSupabaseConfigured && supabase) {
      const dbPatch: Record<string, unknown> = {};
      if (patch.assigned_workspace_id !== undefined) {
        dbPatch.assigned_workspace_id = patch.assigned_workspace_id;
      }
      if (patch.primary_stop_slug !== undefined) {
        const stopObj = patch.primary_stop_slug
          ? db.stops.find((s) => s.slug === patch.primary_stop_slug)
          : undefined;
        dbPatch.primary_stop_id = stopObj?.id || null;
      }
      if (patch.assigned_shuttle_route_id !== undefined) {
        dbPatch.assigned_shuttle_route_id = patch.assigned_shuttle_route_id;
      }
      if (patch.status !== undefined) {
        dbPatch.status = patch.status;
      }
      if (shouldDeactivate) {
        dbPatch.is_currently_active = false;
      }
      if (patch.docs_checklist !== undefined) {
        dbPatch.docs_checklist = patch.docs_checklist;
      }

      const { error } = await supabase
        .from('hr_worker_memberships')
        .update(dbPatch)
        .eq('id', membershipId);
      if (error) throw new Error(error.message);

      setDb((prev) => ({
        ...prev,
        memberships: prev.memberships.map((m) => {
          if (m.id !== membershipId) return m;
          const facName =
            patch.assigned_workspace_id === undefined
              ? m.assigned_factory_name
              : patch.assigned_workspace_id
                ? prev.factories.find(
                    (f) =>
                      f.id ===
                      prev.links.find((l) => l.id === patch.assigned_workspace_id)?.factory_id,
                  )?.name || m.assigned_factory_name
                : null;
          return { ...m, ...nextPatch, assigned_factory_name: facName };
        }),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) => {
        if (m.id !== membershipId) return m;
        const facName =
          patch.assigned_workspace_id === undefined
            ? m.assigned_factory_name
            : patch.assigned_workspace_id
              ? prev.factories.find(
                  (f) =>
                    f.id ===
                    prev.links.find((l) => l.id === patch.assigned_workspace_id)?.factory_id,
                )?.name || m.assigned_factory_name
              : null;
        return { ...m, ...nextPatch, assigned_factory_name: facName };
      }),
    }));
  }

  async function createAnnouncement(title: string, body: string, isPinned: boolean) {
    if (!activeWorkspaceId) return;

    if (isSupabaseConfigured && supabase) {
      const { data: createdAnn, error } = await supabase
        .from('announcements')
        .insert({
          workspace_id: activeWorkspaceId,
          title: title.trim(),
          body: body.trim(),
          is_pinned: isPinned,
          created_by: user?.id || null,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const row = createdAnn as {
        id: string;
        workspace_id: string;
        title: string;
        body: string;
        is_pinned: boolean;
        created_at: string;
      };
      const item: Announcement = {
        id: row.id,
        workspace_id: row.workspace_id,
        title: row.title,
        body: row.body,
        is_pinned: row.is_pinned,
        created_by_name: user?.full_name || 'İK Yöneticisi',
        created_at: row.created_at,
      };
      setDb((prev) => ({ ...prev, announcements: [item, ...prev.announcements] }));
      return;
    }

    const item: Announcement = {
      id: `ann-${Date.now()}`,
      workspace_id: activeWorkspaceId,
      title: title.trim(),
      body: body.trim(),
      is_pinned: isPinned,
      created_by_name: user?.full_name || 'İK Yöneticisi',
      created_at: new Date().toISOString(),
    };
    commitDemo((prev) => ({ ...prev, announcements: [item, ...prev.announcements] }));
  }

  async function deleteAnnouncement(id: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('announcements').delete().eq('id', id);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        announcements: prev.announcements.filter((a) => a.id !== id),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      announcements: prev.announcements.filter((a) => a.id !== id),
    }));
  }

  async function resolveStopRequest(
    requestId: string,
    status: 'approved_workspace' | 'rejected',
    override?: {
      canonical_name: string;
      district: string;
      address: string;
      maps_url: string | null;
    },
  ) {
    const safeOverrideMapsUrl =
      override?.maps_url !== undefined ? assertValidOptionalHttpUrl(override.maps_url) : null;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('hr_resolve_stop_request', {
        p_request_id: requestId,
        p_status: status,
        p_proposed_name: override?.canonical_name ?? null,
        p_district: override?.district ?? null,
        p_address: override?.address ?? null,
        p_maps_url: safeOverrideMapsUrl,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    const req = db.stopRequests.find((r) => r.id === requestId);
    commitDemo((prev) => {
      let nextStops = prev.stops;
      let nextSupported = prev.supportedStopSlugsByWorkspace;
      const finalName = override?.canonical_name?.trim() || req?.proposed_name || '';
      const finalDistrict = override?.district?.trim() || req?.district || 'Belirsiz';
      const finalAddress = override?.address?.trim() || req?.description || '';
      const finalMapsUrl = override ? override.maps_url : req?.maps_url ?? null;
      if (status === 'approved_workspace' && req) {
        const slug = `ozel_${Date.now().toString().slice(-5)}`;
        nextStops = [
          {
            slug,
            canonical_name: finalName,
            city: 'Kocaeli',
            district: finalDistrict,
            address: finalAddress,
            maps_url: finalMapsUrl,
            aliases: [finalName.toLowerCase()],
            unique_worker_count: 1,
            stop_type: 'specific_stop',
            confidence: 'verified',
            is_ambiguous: false,
            ambiguity_group: null,
            default_corridor: null,
            notes: `Çalışan talebi ile eklendi (${req.worker_name})`,
          },
          ...prev.stops,
        ];
        const currentList = prev.supportedStopSlugsByWorkspace[req.workspace_id] || [];
        nextSupported = {
          ...prev.supportedStopSlugsByWorkspace,
          [req.workspace_id]: [slug, ...currentList],
        };
      }
      return {
        ...prev,
        stops: nextStops,
        supportedStopSlugsByWorkspace: nextSupported,
        stopRequests: prev.stopRequests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status,
                proposed_name: finalName || r.proposed_name,
                district: finalDistrict,
                description: finalAddress,
                maps_url: finalMapsUrl,
              }
            : r,
        ),
      };
    });
  }

  async function upsertMasterStop(payload: {
    id?: string;
    canonical_name: string;
    district: string;
    address: string;
    maps_url: string | null;
    lat?: number | null;
    lng?: number | null;
    aliases: string[];
    is_ambiguous: boolean;
    enableForWorkspace?: boolean;
  }) {
    const cleanName = payload.canonical_name.trim();
    if (!cleanName) throw new Error('Durak adı boş bırakılamaz.');
    const cleanDistrict = payload.district.trim() || 'Belirsiz';
    const cleanAddress = payload.address.trim();
    const cleanMaps = assertValidOptionalHttpUrl(payload.maps_url);
    const extractedFromUrl = extractCoordsFromMapsUrl(cleanMaps);
    const resolvedLat = payload.lat ?? extractedFromUrl?.lat ?? null;
    const resolvedLng = payload.lng ?? extractedFromUrl?.lng ?? null;
    const cleanAliases = Array.from(
      new Set(
        [cleanName.toLowerCase(), ...payload.aliases.map((a) => a.trim().toLowerCase())].filter(
          Boolean,
        ),
      ),
    );

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('hr_upsert_master_stop', {
        p_stop_id: payload.id || null,
        p_canonical_name: cleanName,
        p_district: cleanDistrict,
        p_address: cleanAddress || null,
        p_maps_url: cleanMaps,
        p_aliases: cleanAliases,
        p_is_ambiguous: payload.is_ambiguous,
        p_workspace_id: payload.enableForWorkspace && activeWorkspaceId ? activeWorkspaceId : null,
        p_lat: resolvedLat,
        p_lng: resolvedLng,
      });
      if (error) throw new Error(error.message);
      const saved = data as MasterStop | null;
      if (saved) {
        setDb((prev) => {
          const exists = prev.stops.some((s) => s.id === saved.id || s.slug === saved.slug);
          const nextStops = exists
            ? prev.stops.map((s) => (s.id === saved.id || s.slug === saved.slug ? saved : s))
            : [saved, ...prev.stops];
          nextStops.sort(compareStopsByDistrict);
          let nextSupported = prev.supportedStopSlugsByWorkspace;
          if (!payload.id && payload.enableForWorkspace && activeWorkspaceId) {
            const cur = prev.supportedStopSlugsByWorkspace[activeWorkspaceId] || [];
            if (!cur.includes(saved.slug)) {
              nextSupported = {
                ...prev.supportedStopSlugsByWorkspace,
                [activeWorkspaceId]: [saved.slug, ...cur],
              };
            }
          }
          return {
            ...prev,
            stops: nextStops,
            supportedStopSlugsByWorkspace: nextSupported,
          };
        });
      }
      return;
    }

    commitDemo((prev) => {
      if (payload.id) {
        return {
          ...prev,
          stops: prev.stops
            .map((s) =>
              s.id === payload.id || s.slug === payload.id
                ? {
                    ...s,
                    canonical_name: cleanName,
                    district: cleanDistrict,
                    address: cleanAddress || null,
                    maps_url: cleanMaps,
                    aliases: cleanAliases,
                    is_ambiguous: payload.is_ambiguous,
                    confidence: (payload.is_ambiguous ? 'uncertain' : 'verified') as MasterStop['confidence'],
                  }
                : s,
            )
            .sort(compareStopsByDistrict),
        };
      }
      const slug = `ozel_${Date.now().toString().slice(-5)}`;
      const created: MasterStop = {
        id: slug,
        slug,
        canonical_name: cleanName,
        city: 'Kocaeli',
        district: cleanDistrict,
        address: cleanAddress || null,
        maps_url: cleanMaps,
        aliases: cleanAliases,
        unique_worker_count: 1,
        stop_type: 'specific_stop',
        confidence: (payload.is_ambiguous ? 'uncertain' : 'verified') as MasterStop['confidence'],
        is_ambiguous: payload.is_ambiguous,
        ambiguity_group: null,
        default_corridor: null,
        notes: 'İK tarafından eklendi',
      };
      const cur = activeWorkspaceId
        ? prev.supportedStopSlugsByWorkspace[activeWorkspaceId] || []
        : [];
      return {
        ...prev,
        stops: [created, ...prev.stops].sort(compareStopsByDistrict),
        supportedStopSlugsByWorkspace:
          activeWorkspaceId && payload.enableForWorkspace
            ? {
                ...prev.supportedStopSlugsByWorkspace,
                [activeWorkspaceId]: [slug, ...cur],
              }
            : prev.supportedStopSlugsByWorkspace,
      };
    });
  }

  async function updateMemberRole(memberId: string, role: HrRole) {
    if (!hrOrg) return;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('hr_members').update({ role }).eq('id', memberId);
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) =>
        org.id !== hrOrg.id
          ? org
          : {
              ...org,
              members: (org.members || []).map((m) => (m.id === memberId ? { ...m, role } : m)),
            },
      ),
    }));
  }

  async function addHrMember(fullName: string, email: string, phone: string, role: HrRole) {
    if (!hrOrg) return;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('add_hr_member_by_contact', {
        p_hr_org_id: hrOrg.id,
        p_email: email.trim().toLowerCase() || null,
        p_phone: phone.trim() || null,
        p_role: role,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    const newMember: HrMember = {
      id: `hm-${Date.now()}`,
      hr_org_id: hrOrg.id,
      profile_id: `hr-prof-${Date.now()}`,
      full_name: fullName.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      role,
      is_active: true,
    };
    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) =>
        org.id !== hrOrg.id ? org : { ...org, members: [...(org.members || []), newMember] },
      ),
    }));
  }

  async function updateWorkspaceChatSettings(chatEnabled: boolean, autoCloseTime: string | null) {
    if (!activeWorkspaceId) return;
    const cleanTime = autoCloseTime?.trim() || null;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('hr_update_workspace_chat_settings', {
        p_workspace_id: activeWorkspaceId,
        p_chat_enabled: chatEnabled,
        p_auto_close_time: cleanTime,
      });
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        links: prev.links.map((l) =>
          l.id === activeWorkspaceId
            ? { ...l, chat_enabled: chatEnabled, chat_auto_close_time: cleanTime }
            : l,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      links: prev.links.map((l) =>
        l.id === activeWorkspaceId
          ? { ...l, chat_enabled: chatEnabled, chat_auto_close_time: cleanTime }
          : l,
      ),
    }));
  }

  async function lockShiftsInRange(
    startDate: string,
    endDate: string,
    lock: boolean,
  ): Promise<number> {
    if (!activeWorkspaceId) return 0;
    const targets = shifts.filter(
      (s) =>
        s.shift_date >= startDate &&
        s.shift_date <= endDate &&
        (lock ? s.status !== 'locked' : s.status === 'locked'),
    );
    if (targets.length === 0) return 0;
    const nextStatus: ShiftStatus = lock ? 'locked' : 'closed';
    const targetIds = targets.map((s) => s.id);
    const targetSet = new Set(targetIds);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('shift_instances')
        .update({ status: nextStatus })
        .in('id', targetIds);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        shifts: prev.shifts.map((s) => (targetSet.has(s.id) ? { ...s, status: nextStatus } : s)),
      }));
      return targetIds.length;
    }

    commitDemo((prev) => ({
      ...prev,
      shifts: prev.shifts.map((s) => (targetSet.has(s.id) ? { ...s, status: nextStatus } : s)),
    }));
    return targetIds.length;
  }

  async function bulkMarkComingFromParser(
    shiftId: string,
    entries: Array<{ workerId: string; stopSlug: string | null }>,
  ): Promise<number> {
    if (!shiftId || entries.length === 0) return 0;
    const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
    const memByWorker = new Map(memberships.map((m) => [m.worker_id, m]));
    const dedup = new Map<string, { workerId: string; stopSlug: string | null }>();
    for (const e of entries) {
      if (e.workerId) dedup.set(e.workerId, e);
    }
    const uniqueEntries = Array.from(dedup.values());
    if (uniqueEntries.length === 0) return 0;

    const nowIso = new Date().toISOString();

    if (isSupabaseConfigured && supabase) {
      const rows = uniqueEntries.map((e) => {
        const stopObj = e.stopSlug ? stopBySlug.get(e.stopSlug) : undefined;
        return {
          shift_instance_id: shiftId,
          worker_id: e.workerId,
          override_stop_id: stopObj?.id || null,
          intent_status: 'coming' as const,
          intent_updated_at: nowIso,
          updated_by: user?.id || null,
        };
      });

      const { data: savedRows, error } = await supabase
        .from('attendance_records')
        .upsert(rows, { onConflict: 'shift_instance_id,worker_id' })
        .select('*');
      if (error) throw new Error(error.message);

      const stopById = new Map(db.stops.filter((s) => s.id).map((s) => [s.id!, s]));
      const mappedRows: AttendanceRecord[] = ((savedRows || []) as RawAttendanceRow[]).map((a) => {
        const mem = memByWorker.get(a.worker_id);
        const stopObj = a.override_stop_id
          ? stopById.get(a.override_stop_id)
          : mem?.primary_stop_slug
            ? stopBySlug.get(mem.primary_stop_slug)
            : undefined;
        return {
          id: a.id,
          shift_instance_id: a.shift_instance_id,
          worker_id: a.worker_id,
          worker_name: mem?.worker_name || 'Çalışan',
          worker_phone: mem?.worker_phone ?? null,
          worker_bank_name: mem?.worker_bank_name ?? null,
          worker_iban: mem?.worker_iban ?? null,
          stop_slug: stopObj?.slug || mem?.primary_stop_slug || null,
          stop_name: stopObj?.canonical_name || null,
          assigned_shuttle_route_id:
            a.assigned_shuttle_route_id ?? mem?.assigned_shuttle_route_id ?? null,
          departure_shuttle_route_id: a.departure_shuttle_route_id ?? null,
          intent_status: a.intent_status,
          intent_reason: a.intent_reason,
          intent_updated_at: a.intent_updated_at,
          actual_status: a.actual_status,
          boarding_status: a.boarding_status || 'pending',
          worked_start_time: trimTimeNullable(a.worked_start_time),
          worked_end_time: trimTimeNullable(a.worked_end_time),
          worked_hours: a.worked_hours !== null ? Number(a.worked_hours) : null,
          overtime_hours: a.overtime_hours !== null ? Number(a.overtime_hours) : 0,
          calculated_wage_tl:
            a.calculated_wage_tl !== null ? Number(a.calculated_wage_tl) : null,
          hr_note: a.hr_note,
        };
      });

      const byId = new Map(mappedRows.map((r) => [r.id, r]));
      setDb((prev) => {
        const updatedExisting = prev.attendance.map((a) => byId.get(a.id) || a);
        const existingSet = new Set(updatedExisting.map((a) => a.id));
        const newlyInserted = mappedRows.filter((r) => !existingSet.has(r.id));
        return { ...prev, attendance: [...updatedExisting, ...newlyInserted] };
      });
      return mappedRows.length;
    }

    commitDemo((prev) => {
      const nextAttendance = [...prev.attendance];
      for (const e of uniqueEntries) {
        const mem = memByWorker.get(e.workerId);
        const stopObj = e.stopSlug ? stopBySlug.get(e.stopSlug) : undefined;
        const idx = nextAttendance.findIndex(
          (a) => a.shift_instance_id === shiftId && a.worker_id === e.workerId,
        );
        if (idx >= 0) {
          nextAttendance[idx] = {
            ...nextAttendance[idx],
            intent_status: 'coming',
            intent_updated_at: nowIso,
            stop_slug: stopObj?.slug || nextAttendance[idx].stop_slug,
            stop_name: stopObj?.canonical_name || nextAttendance[idx].stop_name,
          };
        } else {
          nextAttendance.push({
            id: `att-${Date.now()}-${e.workerId}`,
            shift_instance_id: shiftId,
            worker_id: e.workerId,
            worker_name: mem?.worker_name || 'Çalışan',
            worker_phone: mem?.worker_phone ?? null,
            worker_bank_name: mem?.worker_bank_name ?? null,
            worker_iban: mem?.worker_iban ?? null,
            stop_slug: stopObj?.slug || mem?.primary_stop_slug || null,
            stop_name: stopObj?.canonical_name || null,
            assigned_shuttle_route_id: mem?.assigned_shuttle_route_id ?? null,
            departure_shuttle_route_id: null,
            intent_status: 'coming',
            intent_reason: null,
            intent_updated_at: nowIso,
            actual_status: 'pending',
            worked_start_time: null,
            worked_end_time: null,
            worked_hours: null,
            overtime_hours: 0,
            calculated_wage_tl: null,
            hr_note: null,
          });
        }
      }
      return { ...prev, attendance: nextAttendance };
    });
    return uniqueEntries.length;
  }

  async function copyComingWorkersToShift(
    sourceShiftId: string,
    targetShiftId: string,
  ): Promise<number> {
    if (!sourceShiftId || !targetShiftId || sourceShiftId === targetShiftId) return 0;
    const sourceRecords = db.attendance.filter(
      (a) =>
        a.shift_instance_id === sourceShiftId &&
        (a.actual_status === 'present' ||
          a.actual_status === 'late' ||
          (a.actual_status !== 'absent' && a.intent_status === 'coming')),
    );
    if (sourceRecords.length === 0) return 0;

    const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
    const stopById = new Map(db.stops.filter((s) => s.id).map((s) => [s.id!, s]));
    const memByWorker = new Map(memberships.map((m) => [m.worker_id, m]));
    const dedup = new Map<string, AttendanceRecord>();
    for (const r of sourceRecords) {
      dedup.set(r.worker_id, r);
    }
    const uniqueSources = Array.from(dedup.values());
    const nowIso = new Date().toISOString();

    if (isSupabaseConfigured && supabase) {
      const rows = uniqueSources.map((src) => {
        const mem = memByWorker.get(src.worker_id);
        const stopObj = src.stop_slug
          ? stopBySlug.get(src.stop_slug)
          : mem?.primary_stop_slug
            ? stopBySlug.get(mem.primary_stop_slug)
            : undefined;
        return {
          shift_instance_id: targetShiftId,
          worker_id: src.worker_id,
          override_stop_id: stopObj?.id || null,
          assigned_shuttle_route_id:
            src.assigned_shuttle_route_id ?? mem?.assigned_shuttle_route_id ?? null,
          intent_status: 'coming' as const,
          intent_updated_at: nowIso,
          updated_by: user?.id || null,
        };
      });

      const { data: savedRows, error } = await supabase
        .from('attendance_records')
        .upsert(rows, { onConflict: 'shift_instance_id,worker_id' })
        .select('*');
      if (error) throw new Error(error.message);

      const mappedRows: AttendanceRecord[] = ((savedRows || []) as RawAttendanceRow[]).map((a) => {
        const mem = memByWorker.get(a.worker_id);
        const stopObj = a.override_stop_id
          ? stopById.get(a.override_stop_id)
          : mem?.primary_stop_slug
            ? stopBySlug.get(mem.primary_stop_slug)
            : undefined;
        return {
          id: a.id,
          shift_instance_id: a.shift_instance_id,
          worker_id: a.worker_id,
          worker_name: mem?.worker_name || 'Çalışan',
          worker_phone: mem?.worker_phone ?? null,
          worker_bank_name: mem?.worker_bank_name ?? null,
          worker_iban: mem?.worker_iban ?? null,
          stop_slug: stopObj?.slug || mem?.primary_stop_slug || null,
          stop_name: stopObj?.canonical_name || null,
          assigned_shuttle_route_id:
            a.assigned_shuttle_route_id ?? mem?.assigned_shuttle_route_id ?? null,
          departure_shuttle_route_id: a.departure_shuttle_route_id ?? null,
          intent_status: a.intent_status,
          intent_reason: a.intent_reason,
          intent_updated_at: a.intent_updated_at,
          actual_status: a.actual_status,
          boarding_status: a.boarding_status || 'pending',
          worked_start_time: trimTimeNullable(a.worked_start_time),
          worked_end_time: trimTimeNullable(a.worked_end_time),
          worked_hours: a.worked_hours !== null ? Number(a.worked_hours) : null,
          overtime_hours: a.overtime_hours !== null ? Number(a.overtime_hours) : 0,
          calculated_wage_tl:
            a.calculated_wage_tl !== null ? Number(a.calculated_wage_tl) : null,
          hr_note: a.hr_note,
        };
      });

      const byId = new Map(mappedRows.map((r) => [r.id, r]));
      setDb((prev) => {
        const updatedExisting = prev.attendance.map((a) => byId.get(a.id) || a);
        const existingSet = new Set(updatedExisting.map((a) => a.id));
        const newlyInserted = mappedRows.filter((r) => !existingSet.has(r.id));
        return { ...prev, attendance: [...updatedExisting, ...newlyInserted] };
      });
      return mappedRows.length;
    }

    commitDemo((prev) => {
      const nextAttendance = [...prev.attendance];
      for (const src of uniqueSources) {
        const mem = memByWorker.get(src.worker_id);
        const stopObj = src.stop_slug ? stopBySlug.get(src.stop_slug) : undefined;
        const idx = nextAttendance.findIndex(
          (a) => a.shift_instance_id === targetShiftId && a.worker_id === src.worker_id,
        );
        if (idx >= 0) {
          nextAttendance[idx] = {
            ...nextAttendance[idx],
            intent_status: 'coming',
            intent_updated_at: nowIso,
            stop_slug: stopObj?.slug || nextAttendance[idx].stop_slug,
            stop_name: stopObj?.canonical_name || nextAttendance[idx].stop_name,
            assigned_shuttle_route_id:
              src.assigned_shuttle_route_id ?? nextAttendance[idx].assigned_shuttle_route_id,
          };
        } else {
          nextAttendance.push({
            id: `att-${Date.now()}-${src.worker_id}`,
            shift_instance_id: targetShiftId,
            worker_id: src.worker_id,
            worker_name: mem?.worker_name || src.worker_name,
            worker_phone: mem?.worker_phone ?? src.worker_phone ?? null,
            worker_bank_name: mem?.worker_bank_name ?? src.worker_bank_name ?? null,
            worker_iban: mem?.worker_iban ?? src.worker_iban ?? null,
            stop_slug: stopObj?.slug || src.stop_slug || mem?.primary_stop_slug || null,
            stop_name: stopObj?.canonical_name || src.stop_name || null,
            assigned_shuttle_route_id:
              src.assigned_shuttle_route_id ?? mem?.assigned_shuttle_route_id ?? null,
            departure_shuttle_route_id: null,
            intent_status: 'coming',
            intent_reason: null,
            intent_updated_at: nowIso,
            actual_status: 'pending',
            worked_start_time: null,
            worked_end_time: null,
            worked_hours: null,
            overtime_hours: 0,
            calculated_wage_tl: null,
            hr_note: null,
          });
        }
      }
      return { ...prev, attendance: nextAttendance };
    });
    return uniqueSources.length;
  }

  async function bulkApproveComingAttendance(
    shiftId: string,
    workedHours: number | null,
    dailyWageTl: number | null,
  ): Promise<number> {
    if (!shiftId) return 0;
    const targets = db.attendance.filter(
      (a) =>
        a.shift_instance_id === shiftId &&
        a.intent_status === 'coming' &&
        a.actual_status === 'pending',
    );
    if (targets.length === 0) return 0;
    const targetIds = targets.map((t) => t.id);
    const targetSet = new Set(targetIds);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('attendance_records')
        .update({
          actual_status: 'present',
          worked_hours: workedHours,
          calculated_wage_tl: dailyWageTl,
          updated_by: user?.id || null,
        })
        .in('id', targetIds);
      if (error) throw new Error(error.message);

      setDb((prev) => ({
        ...prev,
        attendance: prev.attendance.map((a) =>
          targetSet.has(a.id)
            ? {
                ...a,
                actual_status: 'present',
                worked_hours: a.worked_hours ?? workedHours,
                calculated_wage_tl: a.calculated_wage_tl ?? dailyWageTl,
              }
            : a,
        ),
      }));
      return targets.length;
    }

    commitDemo((prev) => ({
      ...prev,
      attendance: prev.attendance.map((a) =>
        targetSet.has(a.id)
          ? {
              ...a,
              actual_status: 'present',
              worked_hours: a.worked_hours ?? workedHours,
              calculated_wage_tl: a.calculated_wage_tl ?? dailyWageTl,
            }
          : a,
      ),
    }));
    return targets.length;
  }

  return (
    <HrContext.Provider
      value={{
        hrOrg,
        myRole,
        isOrgOwner,
        canLockPeriod,
        canManageSensitive,
        canManageConfig,
        workspaces,
        activeWorkspaceId,
        setActiveWorkspaceId: setSelectedWsId,
        activeFactory,
        activeWorkspaceLink,
        stops: db.stops,
        corridors: db.corridors,
        supportedStopSlugs,
        shuttleRoutes,
        routeTemplates,
        shiftTemplates,
        shiftTrips,
        memberships,
        shifts,
        attendance,
        announcements,
        stopRequests,
        documents: visibleDocuments,
        paymentBatches,
        regenerateInviteCode,
        updateInviteSettings,
        reviewWorkerMemberships,
        updateRequestedDocTypes,
        updatePreferredBank,
        updatePaymentSchedule,
        updateFactoryLocation,
        markPaymentBatch,
        toggleSupportedStop,
        createShuttleRoute,
        updateShuttleRoute,
        upsertShiftTrip,
        updateShiftTrip,
        deleteShiftTrip,
        copyTripsFromShift,
        saveRouteTemplate,
        deleteRouteTemplate,
        autoAssignShiftPassengers,
        createShiftTemplate,
        toggleShiftTemplateActive,
        deleteShiftTemplate,
        markShiftOffDay,
        reopenShift,
        deleteShiftInstance,
        createShiftInstance,
        updateShiftScheduleAndWage,
        updateAttendanceRecord,
        updateWorkerMembership,
        createAnnouncement,
        deleteAnnouncement,
        resolveStopRequest,
        upsertMasterStop,
        updateMemberRole,
        addHrMember,
        updateWorkspaceChatSettings,
        lockShiftsInRange,
        bulkMarkComingFromParser,
        copyComingWorkersToShift,
        bulkApproveComingAttendance,
      }}
    >
      {children}
    </HrContext.Provider>
  );
}

export function useHr() {
  const ctx = useContext(HrContext);
  if (!ctx) throw new Error('useHr must be used inside HrProvider');
  return ctx;
}

export type { ActualAttendanceStatus, DocsChecklist };
