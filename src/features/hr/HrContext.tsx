import { createContext, useContext, useState, type ReactNode } from 'react';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthContext';
import type {
  ActualAttendanceStatus,
  Announcement,
  AttendanceRecord,
  CorridorTemplate,
  DocType,
  DocsChecklist,
  Factory,
  FactoryHrLink,
  HrMember,
  HrOrganization,
  HrRole,
  HrWorkerMembership,
  MasterStop,
  ShiftInstance,
  ShiftStatus,
  ShuttleRoute,
  StopRequest,
  WorkerDocument,
} from '@/types/database';

interface HrContextValue {
  hrOrg: HrOrganization | null;
  myRole: HrRole;
  canManageSensitive: boolean;
  canManageConfig: boolean;
  workspaces: Array<FactoryHrLink & { factory: Factory | undefined }>;
  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;
  activeFactory: Factory | undefined;
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  supportedStopSlugs: string[];
  shuttleRoutes: ShuttleRoute[];
  memberships: HrWorkerMembership[];
  shifts: ShiftInstance[];
  attendance: AttendanceRecord[];
  announcements: Announcement[];
  stopRequests: StopRequest[];
  documents: WorkerDocument[];
  regenerateInviteCode: () => Promise<string>;
  updateRequestedDocTypes: (docTypes: DocType[]) => Promise<void>;
  toggleSupportedStop: (stopSlug: string) => Promise<void>;
  createShuttleRoute: (payload: {
    name: string;
    plate_number: string;
    driver_name: string;
    driver_phone: string;
    capacity: number;
    corridorSlug?: string;
    stopSlugs?: string[];
  }) => Promise<void>;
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
  resolveStopRequest: (requestId: string, status: 'approved_workspace' | 'rejected') => Promise<void>;
  updateMemberRole: (memberId: string, role: HrRole) => Promise<void>;
  addHrMember: (fullName: string, email: string, phone: string, role: HrRole) => Promise<void>;
}

const HrContext = createContext<HrContextValue | null>(null);

export function HrProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [db, setDb] = useState<DemoDatabase>(() => loadDemoDb());

  const myMembership = db.hrOrgs
    .flatMap((org) => org.members || [])
    .find((m) => m.profile_id === user?.id || m.email === user?.email);

  const hrOrg =
    db.hrOrgs.find((o) => o.id === myMembership?.hr_org_id) || db.hrOrgs[0] || null;

  const myRole: HrRole = myMembership?.role || 'org_owner';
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
  const activeFactory = workspaces.find((w) => w.id === activeWorkspaceId)?.factory;

  function commitDemo(updater: (prev: DemoDatabase) => DemoDatabase) {
    setDb((prev) => {
      const next = updater(prev);
      saveDemoDb(next);
      return next;
    });
  }

  const supportedStopSlugs =
    db.supportedStopSlugsByWorkspace[activeWorkspaceId] ||
    db.stops.slice(0, 45).map((s) => s.slug);

  const shuttleRoutes = db.shuttleRoutes.filter((r) => r.workspace_id === activeWorkspaceId);
  const memberships = db.memberships.filter((m) => m.hr_org_id === hrOrg?.id);
  const shifts = db.shifts.filter((s) => s.workspace_id === activeWorkspaceId);
  const shiftIds = new Set(shifts.map((s) => s.id));
  const attendance = db.attendance.filter((a) => shiftIds.has(a.shift_instance_id));
  const announcements = db.announcements.filter((a) => a.workspace_id === activeWorkspaceId);
  const stopRequests = db.stopRequests.filter((r) => r.workspace_id === activeWorkspaceId);

  async function regenerateInviteCode() {
    if (!hrOrg) return '';
    const prefix = hrOrg.name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'IK';
    const nextCode = `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
    if (isSupabaseConfigured && supabase) {
      await supabase.from('hr_organizations').update({ invite_code: nextCode }).eq('id', hrOrg.id);
    }
    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) => (o.id === hrOrg.id ? { ...o, invite_code: nextCode } : o)),
    }));
    return nextCode;
  }

  async function updateRequestedDocTypes(docTypes: DocType[]) {
    if (!hrOrg) return;
    if (isSupabaseConfigured && supabase) {
      await supabase
        .from('hr_organizations')
        .update({ requested_doc_types: docTypes })
        .eq('id', hrOrg.id);
    }
    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((o) =>
        o.id === hrOrg.id ? { ...o, requested_doc_types: docTypes } : o,
      ),
    }));
  }

  async function toggleSupportedStop(stopSlug: string) {
    if (!activeWorkspaceId) return;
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
    corridorSlug?: string;
    stopSlugs?: string[];
  }) {
    if (!activeWorkspaceId) return;
    const routeId = `route-${Date.now()}`;
    const corridor = payload.corridorSlug
      ? db.corridors.find((c) => c.slug === payload.corridorSlug)
      : undefined;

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
      is_active: true,
      stops: routeStops,
    };

    commitDemo((prev) => ({ ...prev, shuttleRoutes: [newRoute, ...prev.shuttleRoutes] }));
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
      overtime_hourly_wage_tl: payload.overtime_hourly_wage_tl,
      schedule_note: payload.schedule_note.trim() || null,
      cancel_cutoff_at: `${payload.shift_date}T${payload.cancel_cutoff_time}:00`,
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
        | 'hr_note'
      >
    >,
  ) {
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
    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) => {
        if (m.id !== membershipId) return m;
        const facName = patch.assigned_workspace_id
          ? prev.factories.find(
              (f) => f.id === prev.links.find((l) => l.id === patch.assigned_workspace_id)?.factory_id,
            )?.name || m.assigned_factory_name
          : m.assigned_factory_name;
        return { ...m, ...patch, assigned_factory_name: facName };
      }),
    }));
  }

  async function createAnnouncement(title: string, body: string, isPinned: boolean) {
    if (!activeWorkspaceId) return;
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
    commitDemo((prev) => ({
      ...prev,
      announcements: prev.announcements.filter((a) => a.id !== id),
    }));
  }

  async function resolveStopRequest(
    requestId: string,
    status: 'approved_workspace' | 'rejected',
  ) {
    const req = db.stopRequests.find((r) => r.id === requestId);
    commitDemo((prev) => {
      let nextStops = prev.stops;
      let nextSupported = prev.supportedStopSlugsByWorkspace;
      if (status === 'approved_workspace' && req) {
        const slug = `ozel_${Date.now().toString().slice(-5)}`;
        nextStops = [
          {
            slug,
            canonical_name: req.proposed_name,
            city: 'Kocaeli',
            district: req.district || 'Belirsiz',
            address: req.description,
            maps_url: null,
            aliases: [req.proposed_name.toLowerCase()],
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
        stopRequests: prev.stopRequests.map((r) => (r.id === requestId ? { ...r, status } : r)),
      };
    });
  }

  async function updateMemberRole(memberId: string, role: HrRole) {
    if (!hrOrg) return;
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

  return (
    <HrContext.Provider
      value={{
        hrOrg,
        myRole,
        canManageSensitive,
        canManageConfig,
        workspaces,
        activeWorkspaceId,
        setActiveWorkspaceId: setSelectedWsId,
        activeFactory,
        stops: db.stops,
        corridors: db.corridors,
        supportedStopSlugs,
        shuttleRoutes,
        memberships,
        shifts,
        attendance,
        announcements,
        stopRequests,
        documents: db.documents,
        regenerateInviteCode,
        updateRequestedDocTypes,
        toggleSupportedStop,
        createShuttleRoute,
        createShiftInstance,
        updateShiftScheduleAndWage,
        updateAttendanceRecord,
        updateWorkerMembership,
        createAnnouncement,
        deleteAnnouncement,
        resolveStopRequest,
        updateMemberRole,
        addHrMember,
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
