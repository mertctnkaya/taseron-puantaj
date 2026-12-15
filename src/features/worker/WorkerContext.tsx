import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import { getEffectiveCancelCutoffMs, isValidTrIban, normalizeTrIban } from '@/lib/bankUtils';
import {
  deleteWorkerDocument,
  isValidTcKimlikNo,
  uploadWorkerDocument,
} from '@/lib/documentUtils';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { createEmptyDb, trimTime, trimTimeNullable } from '@/lib/supabaseMappers';
import { assertValidOptionalHttpUrl } from '@/lib/urlSafety';
import { useAuth } from '@/features/auth/AuthContext';
import type {
  ActualAttendanceStatus,
  Announcement,
  AttendanceRecord,
  DocType,
  DocsChecklist,
  Factory,
  FactoryHrLink,
  HrOrganization,
  HrPaymentBatch,
  HrWorkerMembership,
  MasterStop,
  Profile,
  ShiftInstance,
  ShiftShuttleTrip,
  ShiftStatus,
  ShuttleRoute,
  TripStopItem,
  WorkerAbsence,
  WorkerBankAccount,
  WorkerDocument,
} from '@/types/database';

const OFFLINE_CACHE_KEY = 'taseron_puantaj_worker_offline_v1';

interface WorkerContextValue {
  isOnline: boolean;
  myMemberships: HrWorkerMembership[];
  pendingMemberships: HrWorkerMembership[];
  activeMembership: HrWorkerMembership | null;
  activeOrg: HrOrganization | null;
  activeFactory: Factory | null;
  supportedStops: MasterStop[];
  allStops: MasterStop[];
  shuttleRoutes: ShuttleRoute[];
  publishedTrips: ShiftShuttleTrip[];
  assignedRoute: ShuttleRoute | null;
  shifts: ShiftInstance[];
  myAttendance: AttendanceRecord[];
  myAbsences: WorkerAbsence[];
  announcements: Announcement[];
  myDocuments: WorkerDocument[];
  myBankAccounts: WorkerBankAccount[];
  paymentBatches: HrPaymentBatch[];
  myTcKimlikNo: string;
  myBankName: string;
  myIban: string;
  defaultShareSensitiveWithHr: boolean;
  activeWorkspaceId: string;
  chatEnabled: boolean;
  chatAutoCloseTime: string | null;
  joinByHrCode: (
    inviteCode: string,
  ) => Promise<{ status: 'active' | 'pending_approval'; hrOrgName?: string }>;
  switchActiveHr: (membershipId: string) => Promise<void>;
  leaveHr: (membershipId: string) => Promise<void>;
  submitIntent: (
    shiftId: string,
    intent: 'coming' | 'not_coming',
    reason?: string,
  ) => Promise<'coming' | 'not_coming' | 'waitlist' | 'late_cancelled'>;
  reportAbsence: (
    startDate: string,
    endDate: string,
    category: string,
    note: string,
  ) => Promise<void>;
  updateMyStops: (primarySlug: string, secondarySlug: string | null) => Promise<void>;
  requestCustomStop: (
    name: string,
    district: string,
    description: string,
    mapsUrl?: string,
  ) => Promise<void>;
  updateTcKimlik: (tc: string) => Promise<void>;
  updateBankInfo: (bankName: string, iban: string) => Promise<void>;
  addBankAccount: (
    bankName: string,
    iban: string,
    assignment?: string,
  ) => Promise<WorkerBankAccount>;
  setBankAccountAssignment: (accountId: string, assignment: string) => Promise<void>;
  deleteBankAccount: (accountId: string) => Promise<void>;
  uploadMyDocument: (docType: DocType, file: File) => Promise<void>;
  deleteMyDocument: (docId: string) => Promise<void>;
  updateDefaultShareSensitive: (share: boolean) => Promise<void>;
  updateHrShareSensitive: (membershipId: string, share: boolean) => Promise<void>;
  updateHrSharePrefs: (
    membershipId: string,
    patch: Partial<{ share_tc: boolean; share_iban: boolean; share_documents: boolean }>,
  ) => Promise<void>;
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
  worked_start_time: string | null;
  worked_end_time: string | null;
  worked_hours: number | null;
  overtime_hours: number | null;
  calculated_wage_tl: number | null;
  hr_note: string | null;
}

const WorkerContext = createContext<WorkerContextValue | null>(null);

export function WorkerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [db, setDb] = useState<DemoDatabase>(() =>
    isSupabaseConfigured ? createEmptyDb() : loadDemoDb(),
  );
  const [remoteTcKimlikNo, setRemoteTcKimlikNo] = useState<string>(user?.tc_kimlik_no || '');
  const [remoteBankName, setRemoteBankName] = useState<string>(user?.bank_name || '');
  const [remoteIban, setRemoteIban] = useState<string>(user?.iban || '');
  const [remoteBankAccounts, setRemoteBankAccounts] = useState<WorkerBankAccount[]>([]);
  const [demoBankAccounts, setDemoBankAccounts] = useState<WorkerBankAccount[]>(() => {
    if (isSupabaseConfigured || !user?.iban) return [];
    return [
      {
        id: `ba-demo-${user.id}`,
        worker_id: user.id,
        bank_name: user.bank_name || 'Diğer',
        iban: user.iban,
        is_default: true,
        assigned_hr_org_id: null,
        created_at: user.created_at,
      },
    ];
  });
  const [remoteDefaultShare, setRemoteDefaultShare] = useState<boolean>(
    user?.default_share_sensitive_with_hr ?? true,
  );
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const userId = user?.id;

  const refreshRemote = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase || !userId) return;
    const sb = supabase;

    const [profileRes, memRes, stopsRes, docsRes, absRes, attRes, bankAccountsRes] = await Promise.all([
      sb.from('profiles').select('*').eq('id', userId).single(),
      sb
        .from('hr_worker_memberships')
        .select('*')
        .eq('worker_id', userId)
        .in('status', ['active', 'pending_approval'])
        .order('joined_at', { ascending: false }),
      sb
        .from('master_stops')
        .select('*')
        .eq('is_archived', false)
        .order('unique_worker_count', { ascending: false }),
      sb
        .from('worker_documents')
        .select('*')
        .eq('worker_id', userId)
        .order('uploaded_at', { ascending: false }),
      sb
        .from('worker_absences')
        .select('*')
        .eq('worker_id', userId)
        .order('created_at', { ascending: false }),
      sb.from('attendance_records').select('*').eq('worker_id', userId),
      sb
        .from('worker_bank_accounts')
        .select('id, worker_id, bank_name, iban, is_default, assigned_hr_org_id, created_at')
        .eq('worker_id', userId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    const bankRows = (bankAccountsRes.data || []) as WorkerBankAccount[];
    setRemoteBankAccounts(bankRows);

    const profile = profileRes.data as Profile | null;
    if (profile) {
      setRemoteTcKimlikNo(profile.tc_kimlik_no || '');
      setRemoteBankName(profile.bank_name || '');
      setRemoteIban(profile.iban || '');
      setRemoteDefaultShare(profile.default_share_sensitive_with_hr ?? true);
    }

    const stops = (stopsRes.data || []) as MasterStop[];
    const stopById = new Map<string, MasterStop>();
    for (const s of stops) {
      if (s.id) stopById.set(s.id, s);
    }

    const rawMemberships = (memRes.data || []) as RawMembershipRow[];
    const orgIds = Array.from(new Set(rawMemberships.map((m) => m.hr_org_id)));
    const assignedWsIds = Array.from(
      new Set(
        rawMemberships
          .map((m) => m.assigned_workspace_id)
          .filter((x): x is string => Boolean(x)),
      ),
    );
    const activeRawMem = rawMemberships.find((m) => m.is_currently_active) || null;
    const activeWsId = activeRawMem?.assigned_workspace_id || '';

    const [
      orgsRes,
      linksRes,
      supStopsRes,
      routesRes,
      shiftsRes,
      annRes,
      tripsRes,
      paymentBatchesRes,
    ] = await Promise.all([
      orgIds.length > 0
        ? sb.from('hr_organizations').select('*').in('id', orgIds)
        : Promise.resolve({ data: [] }),
      assignedWsIds.length > 0
        ? sb.from('factory_hr_links').select('*, factories(*)').in('id', assignedWsIds)
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('hr_supported_stops')
            .select('workspace_id, master_stop_id')
            .eq('workspace_id', activeWsId)
            .eq('is_enabled', true)
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('shuttle_routes')
            .select('*, shuttle_route_stops(*)')
            .eq('workspace_id', activeWsId)
            .eq('is_active', true)
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('shift_instances')
            .select('*')
            .eq('workspace_id', activeWsId)
            .order('shift_date', { ascending: true })
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('announcements')
            .select('*, profiles:created_by(full_name)')
            .eq('workspace_id', activeWsId)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('shift_shuttle_trips')
            .select('*')
            .eq('workspace_id', activeWsId)
            .eq('status', 'published')
        : Promise.resolve({ data: [] }),
      activeWsId
        ? sb
            .from('hr_payment_batches')
            .select('*')
            .eq('workspace_id', activeWsId)
            .order('period_start', { ascending: false })
        : Promise.resolve({ data: [] }),
    ]);

    const hrOrgs = (orgsRes.data || []) as HrOrganization[];
    type RawLinkWithFactory = FactoryHrLink & { factories?: Factory | Factory[] | null };
    const factoryMap = new Map<string, Factory>();
    const links: FactoryHrLink[] = ((linksRes.data || []) as RawLinkWithFactory[]).map((row) => {
      const { factories: embeddedFac, ...linkOnly } = row;
      const facObj = Array.isArray(embeddedFac) ? embeddedFac[0] : embeddedFac;
      if (facObj && facObj.id) {
        factoryMap.set(facObj.id, facObj);
      }
      return linkOnly;
    });
    const factories = Array.from(factoryMap.values());

    const orgById = new Map(hrOrgs.map((o) => [o.id, o]));
    const linkById = new Map(links.map((l) => [l.id, l]));
    const factoryById = new Map(factories.map((f) => [f.id, f]));

    const rawShifts = (shiftsRes.data || []) as RawShiftRow[];
    const shiftIdSet = new Set(rawShifts.map((s) => s.id));
    const filteredAttendanceRows = ((attRes.data || []) as RawAttendanceRow[]).filter((a) =>
      shiftIdSet.has(a.shift_instance_id),
    );

    const supportedMap: Record<string, string[]> = {};
    if (activeWsId) {
      supportedMap[activeWsId] = (
        (supStopsRes.data || []) as Array<{ master_stop_id: string }>
      )
        .map((r) => stopById.get(r.master_stop_id)?.slug)
        .filter((s): s is string => Boolean(s));
    }

    type RawRouteWithStops = Omit<ShuttleRoute, 'stops'> & {
      shuttle_route_stops?: RawRouteStopRow[] | null;
    };
    const shuttleRoutes: ShuttleRoute[] = (
      (routesRes.data || []) as RawRouteWithStops[]
    ).map((row) => {
      const { shuttle_route_stops: embeddedStops, ...r } = row;
      return {
        ...r,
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

    const memberships: HrWorkerMembership[] = rawMemberships.map((m) => {
      const org = orgById.get(m.hr_org_id);
      const ws = m.assigned_workspace_id ? linkById.get(m.assigned_workspace_id) : undefined;
      const fac = ws ? factoryById.get(ws.factory_id) : undefined;
      return {
        id: m.id,
        hr_org_id: m.hr_org_id,
        hr_org_name: org?.name,
        worker_id: m.worker_id,
        worker_name: profile?.full_name || user?.full_name || 'Çalışan',
        worker_phone: profile?.phone ?? user?.phone ?? null,
        worker_email: profile?.email ?? user?.email ?? null,
        worker_tc_kimlik_no: profile?.tc_kimlik_no ?? null,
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
        share_sensitive_data: m.share_sensitive_data ?? true,
        share_tc: m.share_tc ?? (m.share_sensitive_data ?? true),
        share_iban: m.share_iban ?? (m.share_sensitive_data ?? true),
        share_documents: m.share_documents ?? (m.share_sensitive_data ?? true),
        docs_checklist: m.docs_checklist || { kimlik: false, sgk: false, isg: false, saglik: false },
        joined_at: m.joined_at,
      };
    });

    const shifts: ShiftInstance[] = rawShifts.map((s) => {
      const pStart = trimTime(s.planned_start_time);
      const pEnd = trimTime(s.planned_end_time);
      return {
        id: s.id,
        workspace_id: s.workspace_id,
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

    const activeMem = memberships.find((m) => m.is_currently_active) || null;
    const attendance: AttendanceRecord[] = filteredAttendanceRows.map((a) => {
      const stopObj = a.override_stop_id
        ? stopById.get(a.override_stop_id)
        : activeMem?.primary_stop_slug
          ? stops.find((st) => st.slug === activeMem.primary_stop_slug)
          : undefined;
      return {
        id: a.id,
        shift_instance_id: a.shift_instance_id,
        worker_id: a.worker_id,
        worker_name: profile?.full_name || user?.full_name || 'Çalışan',
        worker_phone: profile?.phone ?? user?.phone ?? null,
        stop_slug: stopObj?.slug || activeMem?.primary_stop_slug || null,
        stop_name: stopObj?.canonical_name || null,
        assigned_shuttle_route_id:
          a.assigned_shuttle_route_id ?? activeMem?.assigned_shuttle_route_id ?? null,
        departure_shuttle_route_id: a.departure_shuttle_route_id ?? null,
        intent_status: a.intent_status,
        intent_reason: a.intent_reason,
        intent_updated_at: a.intent_updated_at,
        actual_status: a.actual_status,
        worked_start_time: trimTimeNullable(a.worked_start_time),
        worked_end_time: trimTimeNullable(a.worked_end_time),
        worked_hours: a.worked_hours !== null ? Number(a.worked_hours) : null,
        overtime_hours: a.overtime_hours !== null ? Number(a.overtime_hours) : 0,
        calculated_wage_tl:
          a.calculated_wage_tl !== null ? Number(a.calculated_wage_tl) : null,
        hr_note: a.hr_note,
      };
    });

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

    const publishedTrips: ShiftShuttleTrip[] = (
      (tripsRes.data || []) as Array<{
        id: string;
        shift_instance_id: string;
        workspace_id: string;
        route_id: string;
        trip_direction?: 'arrival' | 'departure';
        status: 'draft' | 'published';
        stops: TripStopItem[] | null;
        departure_time: string | null;
        interval_minutes: number | null;
        published_at: string | null;
        driver_delay_minutes?: number | null;
        driver_delay_note?: string | null;
        driver_delay_updated_at?: string | null;
      }>
    ).map((t) => ({
      id: t.id,
      shift_instance_id: t.shift_instance_id,
      workspace_id: t.workspace_id,
      route_id: t.route_id,
      trip_direction: t.trip_direction || 'arrival',
      status: t.status,
      stops: Array.isArray(t.stops) ? t.stops : [],
      departure_time: trimTimeNullable(t.departure_time),
      interval_minutes: t.interval_minutes ?? 5,
      published_at: t.published_at,
      driver_delay_minutes: t.driver_delay_minutes ?? 0,
      driver_delay_note: t.driver_delay_note ?? null,
      driver_delay_updated_at: t.driver_delay_updated_at ?? null,
    }));

    setDb({
      ...createEmptyDb(),
      factories,
      hrOrgs,
      links,
      stops,
      supportedStopSlugsByWorkspace: supportedMap,
      shuttleRoutes,
      shiftTrips: publishedTrips,
      memberships,
      shifts,
      attendance,
      absences: (absRes.data || []) as WorkerAbsence[],
      announcements,
      documents: (docsRes.data || []) as WorkerDocument[],
      paymentBatches: ((paymentBatchesRes.data || []) as HrPaymentBatch[]).map((b) => ({
        ...b,
        total_wage_tl: Number(b.total_wage_tl || 0),
      })),
    });
  }, [userId]);

  useEffect(() => {
    refreshRemote();
  }, [refreshRemote]);

  function commitDemo(updater: (prev: DemoDatabase) => DemoDatabase) {
    setDb((prev) => {
      const next = updater(prev);
      saveDemoDb(next);
      return next;
    });
  }

  const workerId = user?.id || '';
  const myMemberships = db.memberships.filter(
    (m) => m.worker_id === workerId && m.status === 'active',
  );
  const pendingMemberships = db.memberships.filter(
    (m) => m.worker_id === workerId && m.status === 'pending_approval',
  );
  const activeMembership = myMemberships.find((m) => m.is_currently_active) || null;

  const activeOrg = activeMembership
    ? db.hrOrgs.find((o) => o.id === activeMembership.hr_org_id) || null
    : null;

  const activeLink = activeMembership?.assigned_workspace_id
    ? db.links.find((l) => l.id === activeMembership.assigned_workspace_id) || null
    : null;

  const activeFactory = activeLink
    ? db.factories.find((f) => f.id === activeLink.factory_id) || null
    : null;

  const workspaceId = activeLink?.id || '';
  const supportedSlugs = workspaceId
    ? isSupabaseConfigured
      ? db.supportedStopSlugsByWorkspace[workspaceId] || []
      : db.supportedStopSlugsByWorkspace[workspaceId] || db.stops.slice(0, 45).map((s) => s.slug)
    : [];
  const supportedSet = new Set(supportedSlugs);
  const supportedStops = db.stops.filter((s) => supportedSet.has(s.slug));

  const shuttleRoutes = workspaceId
    ? db.shuttleRoutes.filter((r) => r.workspace_id === workspaceId)
    : [];
  const publishedTrips = workspaceId
    ? db.shiftTrips.filter((t) => t.workspace_id === workspaceId && t.status === 'published')
    : [];
  const assignedRoute = activeMembership?.assigned_shuttle_route_id
    ? db.shuttleRoutes.find((r) => r.id === activeMembership.assigned_shuttle_route_id) || null
    : null;

  const shifts = workspaceId
    ? db.shifts.filter((s) => s.workspace_id === workspaceId)
    : [];
  const myAttendance = db.attendance.filter((a) => a.worker_id === workerId);
  const myAbsences = db.absences.filter(
    (ab) => ab.worker_id === workerId && (!workspaceId || ab.workspace_id === workspaceId),
  );
  const announcements = workspaceId
    ? db.announcements.filter((a) => a.workspace_id === workspaceId)
    : [];
  const myDocuments = db.documents.filter((d) => d.worker_id === workerId);
  const paymentBatches = workspaceId
    ? (db.paymentBatches || []).filter((b) => b.workspace_id === workspaceId)
    : [];

  const currentUserRecord = db.users.find((u) => u.id === workerId);
  const myTcKimlikNo = isSupabaseConfigured
    ? remoteTcKimlikNo || activeMembership?.worker_tc_kimlik_no || ''
    : currentUserRecord?.tc_kimlik_no || activeMembership?.worker_tc_kimlik_no || '';
  const myBankAccounts = isSupabaseConfigured ? remoteBankAccounts : demoBankAccounts;
  const primaryBankAccount =
    myBankAccounts.find((b) => b.is_default) || myBankAccounts[0] || null;
  const myBankName =
    primaryBankAccount?.bank_name ||
    (isSupabaseConfigured
      ? remoteBankName || activeMembership?.worker_bank_name || ''
      : currentUserRecord?.bank_name || activeMembership?.worker_bank_name || '');
  const myIban =
    primaryBankAccount?.iban ||
    (isSupabaseConfigured
      ? remoteIban || activeMembership?.worker_iban || ''
      : currentUserRecord?.iban || activeMembership?.worker_iban || '');
  const defaultShareSensitiveWithHr = isSupabaseConfigured
    ? remoteDefaultShare
    : currentUserRecord?.default_share_sensitive_with_hr ?? true;

  // Offline önbellek kaydı
  useEffect(() => {
    if (!activeMembership) return;
    try {
      localStorage.setItem(
        OFFLINE_CACHE_KEY,
        JSON.stringify({
          cachedAt: new Date().toISOString(),
          factoryName: activeFactory?.name || null,
          routeName: assignedRoute?.name || null,
          plate: assignedRoute?.plate_number || null,
          primaryStop: activeMembership.primary_stop_slug,
        }),
      );
    } catch {
      // ignore
    }
  }, [activeMembership, activeFactory, assignedRoute]);

  async function joinByHrCode(
    inviteCode: string,
  ): Promise<{ status: 'active' | 'pending_approval'; hrOrgName?: string }> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('join_hr_by_code', {
        p_invite_code: inviteCode.trim(),
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      const res = data as { status?: string; hr_org_name?: string } | null;
      return {
        status: res?.status === 'pending_approval' ? 'pending_approval' : 'active',
        hrOrgName: res?.hr_org_name,
      };
    }

    const clean = inviteCode.trim().toUpperCase();
    const org = db.hrOrgs.find((o) => o.invite_code.toUpperCase() === clean);
    if (!org) {
      throw new Error('Geçersiz İK davet kodu. Lütfen İK yöneticinizden kodu teyit edin.');
    }
    if (org.status === 'suspended') {
      throw new Error('Bu İK firması şu anda askıya alınmıştır.');
    }
    if (org.invite_code_enabled === false) {
      throw new Error('Bu İK firması şu anda davet koduyla yeni alım kabul etmiyor.');
    }
    if (
      org.invite_code_expires_at &&
      new Date(org.invite_code_expires_at).getTime() < Date.now()
    ) {
      throw new Error('Bu davet kodunun geçerlilik süresi dolmuştur.');
    }

    const existing = db.memberships.find((m) => m.hr_org_id === org.id && m.worker_id === workerId);
    if (existing?.status === 'blacklisted') {
      throw new Error('Bu İK firmasına katılım yetkiniz bulunmamaktadır.');
    }
    if (existing?.status === 'pending_approval') {
      return { status: 'pending_approval', hrOrgName: org.name };
    }

    const requiresApproval = Boolean(org.require_member_approval);
    const targetStatus: 'active' | 'pending_approval' =
      requiresApproval && existing?.status !== 'active' ? 'pending_approval' : 'active';

    const defaultLink = db.links.find((l) => l.hr_org_id === org.id && l.is_active);
    const defaultFac = defaultLink
      ? db.factories.find((f) => f.id === defaultLink.factory_id)
      : undefined;

    commitDemo((prev) => {
      // Tek aktif İK kuralı: yalnızca doğrudan aktif oluyorsa diğer aktiflikleri kapat
      const baseList =
        targetStatus === 'active'
          ? prev.memberships.map((m) =>
              m.worker_id === workerId ? { ...m, is_currently_active: false } : m,
            )
          : prev.memberships;

      if (existing) {
        return {
          ...prev,
          memberships: baseList.map((m) =>
            m.id === existing.id
              ? {
                  ...m,
                  status: targetStatus,
                  is_currently_active: targetStatus === 'active',
                  assigned_workspace_id: m.assigned_workspace_id || defaultLink?.id || null,
                  assigned_factory_name:
                    m.assigned_factory_name || defaultFac?.name || null,
                }
              : m,
          ),
        };
      }

      const created: HrWorkerMembership = {
        id: `mem-${Date.now()}`,
        hr_org_id: org.id,
        hr_org_name: org.name,
        worker_id: workerId,
        worker_name: user?.full_name || 'Çalışan',
        worker_phone: user?.phone || null,
        worker_email: user?.email || null,
        worker_tc_kimlik_no: myTcKimlikNo || null,
        assigned_workspace_id: defaultLink?.id || null,
        assigned_factory_name: defaultFac?.name || null,
        is_currently_active: targetStatus === 'active',
        primary_stop_slug: null,
        secondary_stop_slug: null,
        custom_stop_text: null,
        assigned_shuttle_route_id: null,
        status: targetStatus,
        share_sensitive_data: defaultShareSensitiveWithHr,
        docs_checklist: { kimlik: false, sgk: false, isg: false, saglik: false },
        reliability_score: 100,
        late_cancel_count: 0,
        joined_at: new Date().toISOString(),
      };

      return { ...prev, memberships: [created, ...baseList] };
    });

    return { status: targetStatus, hrOrgName: org.name };
  }

  async function switchActiveHr(membershipId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('switch_active_hr_membership', {
        p_membership_id: membershipId,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) => {
        if (m.worker_id !== workerId) return m;
        return { ...m, is_currently_active: m.id === membershipId };
      }),
    }));
  }

  async function leaveHr(membershipId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('leave_hr_membership', {
        p_membership_id: membershipId,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) =>
        m.id === membershipId ? { ...m, status: 'left', is_currently_active: false } : m,
      ),
    }));
  }

  async function submitIntent(
    shiftId: string,
    intent: 'coming' | 'not_coming',
    reason?: string,
  ): Promise<'coming' | 'not_coming' | 'waitlist' | 'late_cancelled'> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('submit_attendance_intent', {
        p_shift_id: shiftId,
        p_intent: intent,
        p_reason: reason?.trim() || null,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return (data as { intent_status: 'coming' | 'not_coming' | 'waitlist' | 'late_cancelled' })
        .intent_status;
    }

    const targetShift = db.shifts.find((s) => s.id === shiftId);
    if (!targetShift) throw new Error('Vardiya bulunamadı.');
    if (targetShift.status === 'closed' || targetShift.status === 'locked') {
      throw new Error('Bu vardiya kapatılmış veya kilitlenmiştir.');
    }

    const existing = db.attendance.find(
      (a) => a.shift_instance_id === shiftId && a.worker_id === workerId,
    );

    let finalIntent: 'coming' | 'not_coming' | 'waitlist' | 'late_cancelled' = intent;

    if (intent === 'coming') {
      // Vardiya saat çakışma kontrolü
      const tStart = targetShift.actual_start_time || targetShift.planned_start_time;
      const tEnd = targetShift.actual_end_time || targetShift.planned_end_time;
      const hasConflict = db.attendance.some((a) => {
        if (a.worker_id !== workerId || a.shift_instance_id === shiftId || a.intent_status !== 'coming') {
          return false;
        }
        const other = db.shifts.find((s) => s.id === a.shift_instance_id);
        if (!other || other.shift_date !== targetShift.shift_date) return false;
        const oStart = other.actual_start_time || other.planned_start_time;
        const oEnd = other.actual_end_time || other.planned_end_time;
        return oStart < tEnd && oEnd > tStart;
      });
      if (hasConflict) {
        throw new Error('Aynı gün saatleri çakışan başka bir vardiyada katılım kaydınız var.');
      }

      if (targetShift.quota !== null) {
        const comingOthers = db.attendance.filter(
          (a) =>
            a.shift_instance_id === shiftId &&
            a.intent_status === 'coming' &&
            a.worker_id !== workerId,
        ).length;
        if (comingOthers >= targetShift.quota) {
          finalIntent = 'waitlist';
        }
      }
    } else if (
      existing?.intent_status === 'coming' &&
      Date.now() > getEffectiveCancelCutoffMs(targetShift)
    ) {
      finalIntent = 'late_cancelled';
    }

    const stopObj = activeMembership?.primary_stop_slug
      ? db.stops.find((s) => s.slug === activeMembership.primary_stop_slug)
      : undefined;

    commitDemo((prev) => {
      let nextAtt = prev.attendance;
      if (existing) {
        nextAtt = nextAtt.map((a) =>
          a.id === existing.id
            ? {
                ...a,
                intent_status: finalIntent,
                intent_reason: reason?.trim() || null,
                intent_updated_at: new Date().toISOString(),
              }
            : a,
        );
      } else {
        const newRec: AttendanceRecord = {
          id: `att-${Date.now()}`,
          shift_instance_id: shiftId,
          worker_id: workerId,
          worker_name: user?.full_name || 'Çalışan',
          worker_phone: user?.phone || null,
          stop_slug: activeMembership?.primary_stop_slug || null,
          stop_name: stopObj?.canonical_name || null,
          assigned_shuttle_route_id: activeMembership?.assigned_shuttle_route_id || null,
          intent_status: finalIntent,
          intent_reason: reason?.trim() || null,
          intent_updated_at: new Date().toISOString(),
          actual_status: 'pending',
          worked_start_time: null,
          worked_end_time: null,
          worked_hours: null,
          overtime_hours: 0,
          calculated_wage_tl: null,
          hr_note: null,
        };
        nextAtt = [newRec, ...nextAtt];
      }

      // İptal sonrası bekleyen ilk yedek kişiyi otomatik içeri al
      if ((finalIntent === 'not_coming' || finalIntent === 'late_cancelled') && targetShift.quota) {
        const nextWaiter = nextAtt.find(
          (a) => a.shift_instance_id === shiftId && a.intent_status === 'waitlist',
        );
        if (nextWaiter) {
          nextAtt = nextAtt.map((a) =>
            a.id === nextWaiter.id ? { ...a, intent_status: 'coming' } : a,
          );
        }
      }

      return { ...prev, attendance: nextAtt };
    });

    return finalIntent;
  }

  async function reportAbsence(
    startDate: string,
    endDate: string,
    category: string,
    note: string,
  ) {
    if (!workspaceId) throw new Error('Önce bir İK ve fabrikaya bağlı olmalısınız.');

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('worker_absences').insert({
        workspace_id: workspaceId,
        worker_id: workerId,
        start_date: startDate,
        end_date: endDate,
        reason_category: category,
        reason_note: note.trim() || null,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    const item: WorkerAbsence = {
      id: `abs-${Date.now()}`,
      workspace_id: workspaceId,
      worker_id: workerId,
      start_date: startDate,
      end_date: endDate,
      reason_category: category,
      reason_note: note.trim() || null,
      created_at: new Date().toISOString(),
    };
    commitDemo((prev) => ({ ...prev, absences: [item, ...prev.absences] }));
  }

  async function updateMyStops(primarySlug: string, secondarySlug: string | null) {
    if (!activeMembership) return;

    if (isSupabaseConfigured && supabase) {
      const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
      const primaryId = stopBySlug.get(primarySlug)?.id || null;
      const secondaryId = secondarySlug ? stopBySlug.get(secondarySlug)?.id || null : null;
      const { error } = await supabase
        .from('hr_worker_memberships')
        .update({
          primary_stop_id: primaryId,
          secondary_stop_id: secondaryId,
        })
        .eq('id', activeMembership.id);
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) =>
        m.id === activeMembership.id
          ? { ...m, primary_stop_slug: primarySlug, secondary_stop_slug: secondarySlug }
          : m,
      ),
    }));
  }

  async function requestCustomStop(
    name: string,
    district: string,
    description: string,
    mapsUrl?: string,
  ) {
    if (!workspaceId) throw new Error('Aktif fabrika bulunamadı.');
    const cleanMapsUrl = assertValidOptionalHttpUrl(mapsUrl);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('stop_requests').insert({
        workspace_id: workspaceId,
        requested_by: workerId,
        proposed_name: name.trim(),
        district,
        description: description.trim() || null,
        maps_url: cleanMapsUrl,
        status: 'pending_hr',
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      stopRequests: [
        {
          id: `sr-${Date.now()}`,
          workspace_id: workspaceId,
          requested_by: workerId,
          worker_name: user?.full_name || 'Çalışan',
          proposed_name: name.trim(),
          district,
          description: description.trim() || null,
          maps_url: cleanMapsUrl,
          status: 'pending_hr',
          created_at: new Date().toISOString(),
        },
        ...prev.stopRequests,
      ],
    }));
  }

  async function updateTcKimlik(tc: string) {
    if (!isValidTcKimlikNo(tc)) {
      throw new Error('Geçerli 11 haneli bir T.C. Kimlik Numarası girin.');
    }

    if (isSupabaseConfigured && supabase) {
      const cleanTc = tc.trim();
      const { error } = await supabase
        .from('profiles')
        .update({ tc_kimlik_no: cleanTc })
        .eq('id', workerId);
      if (error) throw new Error(error.message);
      setRemoteTcKimlikNo(cleanTc);
      setDb((prev) => ({
        ...prev,
        memberships: prev.memberships.map((m) =>
          m.worker_id === workerId ? { ...m, worker_tc_kimlik_no: cleanTc } : m,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === workerId ? { ...u, tc_kimlik_no: tc.trim() } : u)),
      memberships: prev.memberships.map((m) =>
        m.worker_id === workerId ? { ...m, worker_tc_kimlik_no: tc.trim() } : m,
      ),
    }));
  }

  async function addBankAccount(
    bankName: string,
    iban: string,
    assignment = 'default',
  ): Promise<WorkerBankAccount> {
    const cleanBank = bankName.trim();
    const normIban = normalizeTrIban(iban);
    if (!cleanBank) {
      throw new Error('Lütfen banka adını seçin.');
    }
    if (!isValidTrIban(normIban)) {
      throw new Error('Geçerli bir TR IBAN numarası girin (TR ile başlayan 26 karakter).');
    }

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('worker_add_bank_account', {
        p_bank_name: cleanBank,
        p_iban: normIban,
        p_assignment: assignment,
      });
      if (error) throw new Error(error.message);
      const created = data as WorkerBankAccount;
      setRemoteBankAccounts((prev) => {
        const next = prev.map((b) => ({
          ...b,
          is_default: created.is_default ? false : b.is_default,
          assigned_hr_org_id:
            created.assigned_hr_org_id && b.assigned_hr_org_id === created.assigned_hr_org_id
              ? null
              : b.assigned_hr_org_id,
        }));
        return [created, ...next];
      });
      if (created.is_default || !remoteIban) {
        setRemoteBankName(created.bank_name);
        setRemoteIban(created.iban);
      }
      return created;
    }

    if (demoBankAccounts.length >= 5) {
      throw new Error('En fazla 5 banka hesabı (IBAN) ekleyebilirsiniz.');
    }
    if (demoBankAccounts.some((b) => b.iban === normIban)) {
      throw new Error('Bu IBAN numarası hesabınızda zaten kayıtlı.');
    }
    const isDefault = assignment === 'default';
    const hrOrgId = assignment.startsWith('hr:') ? assignment.slice(3) : null;
    const created: WorkerBankAccount = {
      id: `ba-demo-${Date.now()}`,
      worker_id: workerId,
      bank_name: cleanBank,
      iban: normIban,
      is_default: isDefault,
      assigned_hr_org_id: hrOrgId,
      created_at: new Date().toISOString(),
    };
    setDemoBankAccounts((prev) => [
      created,
      ...prev.map((b) => ({
        ...b,
        is_default: isDefault ? false : b.is_default,
        assigned_hr_org_id: hrOrgId && b.assigned_hr_org_id === hrOrgId ? null : b.assigned_hr_org_id,
      })),
    ]);
    return created;
  }

  async function setBankAccountAssignment(accountId: string, assignment: string) {
    const isDefault = assignment === 'default';
    const hrOrgId = assignment.startsWith('hr:') ? assignment.slice(3) : null;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('worker_set_bank_account_assignment', {
        p_account_id: accountId,
        p_assignment: assignment,
      });
      if (error) throw new Error(error.message);
      setRemoteBankAccounts((prev) =>
        prev.map((b) => {
          if (b.id === accountId) {
            return { ...b, is_default: isDefault, assigned_hr_org_id: hrOrgId };
          }
          return {
            ...b,
            is_default: isDefault ? false : b.is_default,
            assigned_hr_org_id: hrOrgId && b.assigned_hr_org_id === hrOrgId ? null : b.assigned_hr_org_id,
          };
        }),
      );
      return;
    }

    setDemoBankAccounts((prev) =>
      prev.map((b) => {
        if (b.id === accountId) {
          return { ...b, is_default: isDefault, assigned_hr_org_id: hrOrgId };
        }
        return {
          ...b,
          is_default: isDefault ? false : b.is_default,
          assigned_hr_org_id: hrOrgId && b.assigned_hr_org_id === hrOrgId ? null : b.assigned_hr_org_id,
        };
      }),
    );
  }

  async function deleteBankAccount(accountId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('worker_delete_bank_account', {
        p_account_id: accountId,
      });
      if (error) throw new Error(error.message);
      setRemoteBankAccounts((prev) => {
        const target = prev.find((b) => b.id === accountId);
        const remaining = prev.filter((b) => b.id !== accountId);
        if (target?.is_default && !remaining.some((b) => b.is_default)) {
          const promoteIdx = remaining.findIndex((b) => !b.assigned_hr_org_id);
          if (promoteIdx >= 0) {
            remaining[promoteIdx] = { ...remaining[promoteIdx], is_default: true };
          }
        }
        return remaining;
      });
      return;
    }

    setDemoBankAccounts((prev) => prev.filter((b) => b.id !== accountId));
  }

  async function updateBankInfo(bankName: string, iban: string) {
    await addBankAccount(bankName, iban, 'default');
  }

  async function uploadMyDocument(docType: DocType, file: File) {
    if (myDocuments.some((d) => d.doc_type === docType)) {
      throw new Error('Bu belge türü zaten yüklü. Yenisini yüklemek için önce mevcut belgeyi silin.');
    }
    const doc = await uploadWorkerDocument(workerId, docType, file);

    if (isSupabaseConfigured && supabase) {
      setDb((prev) => ({
        ...prev,
        documents: [doc, ...prev.documents],
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
    }));
  }

  async function deleteMyDocument(docId: string) {
    const target = myDocuments.find((d) => d.id === docId);
    if (!target) return;

    await deleteWorkerDocument(target);

    if (isSupabaseConfigured && supabase) {
      setDb((prev) => ({
        ...prev,
        documents: prev.documents.filter((d) => d.id !== docId),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      documents: prev.documents.filter((d) => d.id !== docId),
    }));
  }

  async function updateDefaultShareSensitive(share: boolean) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('profiles')
        .update({ default_share_sensitive_with_hr: share })
        .eq('id', workerId);
      if (error) throw new Error(error.message);
      setRemoteDefaultShare(share);
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === workerId ? { ...u, default_share_sensitive_with_hr: share } : u,
      ),
    }));
  }

  async function updateHrSharePrefs(
    membershipId: string,
    patch: Partial<{ share_tc: boolean; share_iban: boolean; share_documents: boolean }>,
  ) {
    const existing = db.memberships.find((m) => m.id === membershipId);
    const fallback = existing?.share_sensitive_data ?? true;
    const nextTc = patch.share_tc ?? existing?.share_tc ?? fallback;
    const nextIban = patch.share_iban ?? existing?.share_iban ?? fallback;
    const nextDocs = patch.share_documents ?? existing?.share_documents ?? fallback;
    const nextAny = nextTc || nextIban || nextDocs;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_worker_memberships')
        .update({
          share_tc: nextTc,
          share_iban: nextIban,
          share_documents: nextDocs,
          share_sensitive_data: nextAny,
        })
        .eq('id', membershipId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        memberships: prev.memberships.map((m) =>
          m.id === membershipId
            ? {
                ...m,
                share_tc: nextTc,
                share_iban: nextIban,
                share_documents: nextDocs,
                share_sensitive_data: nextAny,
              }
            : m,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) =>
        m.id === membershipId
          ? {
              ...m,
              share_tc: nextTc,
              share_iban: nextIban,
              share_documents: nextDocs,
              share_sensitive_data: nextAny,
            }
          : m,
      ),
    }));
  }

  async function updateHrShareSensitive(membershipId: string, share: boolean) {
    await updateHrSharePrefs(membershipId, {
      share_tc: share,
      share_iban: share,
      share_documents: share,
    });
  }

  return (
    <WorkerContext.Provider
      value={{
        isOnline,
        myMemberships,
        pendingMemberships,
        activeMembership,
        activeOrg,
        activeFactory,
        supportedStops,
        allStops: db.stops,
        shuttleRoutes,
        publishedTrips,
        assignedRoute,
        shifts,
        myAttendance,
        myAbsences,
        announcements,
        myDocuments,
        myBankAccounts,
        paymentBatches,
        myTcKimlikNo,
        myBankName,
        myIban,
        defaultShareSensitiveWithHr,
        activeWorkspaceId: workspaceId,
        chatEnabled: activeLink?.chat_enabled ?? false,
        chatAutoCloseTime: activeLink?.chat_auto_close_time ?? null,
        joinByHrCode,
        switchActiveHr,
        leaveHr,
        submitIntent,
        reportAbsence,
        updateMyStops,
        requestCustomStop,
        updateTcKimlik,
        updateBankInfo,
        addBankAccount,
        setBankAccountAssignment,
        deleteBankAccount,
        uploadMyDocument,
        deleteMyDocument,
        updateDefaultShareSensitive,
        updateHrShareSensitive,
        updateHrSharePrefs,
      }}
    >
      {children}
    </WorkerContext.Provider>
  );
}

export function useWorker() {
  const ctx = useContext(WorkerContext);
  if (!ctx) throw new Error('useWorker must be used inside WorkerProvider');
  return ctx;
}
