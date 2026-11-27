import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import { isValidTcKimlikNo, uploadWorkerDocument } from '@/lib/documentUtils';
import { useAuth } from '@/features/auth/AuthContext';
import type {
  Announcement,
  AttendanceRecord,
  DocType,
  Factory,
  HrOrganization,
  HrWorkerMembership,
  MasterStop,
  ShiftInstance,
  ShuttleRoute,
  WorkerAbsence,
  WorkerDocument,
} from '@/types/database';

const OFFLINE_CACHE_KEY = 'taseron_puantaj_worker_offline_v1';

interface WorkerContextValue {
  isOnline: boolean;
  myMemberships: HrWorkerMembership[];
  activeMembership: HrWorkerMembership | null;
  activeOrg: HrOrganization | null;
  activeFactory: Factory | null;
  supportedStops: MasterStop[];
  allStops: MasterStop[];
  assignedRoute: ShuttleRoute | null;
  shifts: ShiftInstance[];
  myAttendance: AttendanceRecord[];
  myAbsences: WorkerAbsence[];
  announcements: Announcement[];
  myDocuments: WorkerDocument[];
  myTcKimlikNo: string;
  chatEnabled: boolean;
  joinByHrCode: (inviteCode: string) => Promise<void>;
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
  requestCustomStop: (name: string, district: string, description: string) => Promise<void>;
  updateTcKimlik: (tc: string) => Promise<void>;
  uploadMyDocument: (docType: DocType, file: File) => Promise<void>;
}

const WorkerContext = createContext<WorkerContextValue | null>(null);

export function WorkerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [db, setDb] = useState<DemoDatabase>(() => loadDemoDb());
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
    ? db.supportedStopSlugsByWorkspace[workspaceId] || db.stops.slice(0, 45).map((s) => s.slug)
    : [];
  const supportedSet = new Set(supportedSlugs);
  const supportedStops = db.stops.filter((s) => supportedSet.has(s.slug));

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

  const currentUserRecord = db.users.find((u) => u.id === workerId);
  const myTcKimlikNo =
    currentUserRecord?.tc_kimlik_no || activeMembership?.worker_tc_kimlik_no || '';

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

  async function joinByHrCode(inviteCode: string) {
    const clean = inviteCode.trim().toUpperCase();
    const org = db.hrOrgs.find((o) => o.invite_code.toUpperCase() === clean);
    if (!org) {
      throw new Error('Geçersiz İK davet kodu. Lütfen İK yöneticinizden kodu teyit edin.');
    }
    if (org.status === 'suspended') {
      throw new Error('Bu İK firması şu anda askıya alınmıştır.');
    }

    const existing = db.memberships.find((m) => m.hr_org_id === org.id && m.worker_id === workerId);
    if (existing?.status === 'blacklisted') {
      throw new Error('Bu İK firmasına katılım yetkiniz bulunmamaktadır.');
    }

    const defaultLink = db.links.find((l) => l.hr_org_id === org.id && l.is_active);
    const defaultFac = defaultLink
      ? db.factories.find((f) => f.id === defaultLink.factory_id)
      : undefined;

    commitDemo((prev) => {
      // Tek aktif İK kuralı: diğer tüm aktiflikleri false yap
      const deactivated = prev.memberships.map((m) =>
        m.worker_id === workerId ? { ...m, is_currently_active: false } : m,
      );

      if (existing) {
        return {
          ...prev,
          memberships: deactivated.map((m) =>
            m.id === existing.id
              ? {
                  ...m,
                  status: 'active',
                  is_currently_active: true,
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
        is_currently_active: true,
        primary_stop_slug: null,
        secondary_stop_slug: null,
        custom_stop_text: null,
        assigned_shuttle_route_id: null,
        status: 'active',
        docs_checklist: { kimlik: false, sgk: false, isg: false, saglik: false },
        reliability_score: 100,
        late_cancel_count: 0,
        joined_at: new Date().toISOString(),
      };

      return { ...prev, memberships: [created, ...deactivated] };
    });
  }

  async function switchActiveHr(membershipId: string) {
    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) => {
        if (m.worker_id !== workerId) return m;
        return { ...m, is_currently_active: m.id === membershipId };
      }),
    }));
  }

  async function leaveHr(membershipId: string) {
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
      Date.now() > new Date(targetShift.cancel_cutoff_at).getTime()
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
    commitDemo((prev) => ({
      ...prev,
      memberships: prev.memberships.map((m) =>
        m.id === activeMembership.id
          ? { ...m, primary_stop_slug: primarySlug, secondary_stop_slug: secondarySlug }
          : m,
      ),
    }));
  }

  async function requestCustomStop(name: string, district: string, description: string) {
    if (!workspaceId) throw new Error('Aktif fabrika bulunamadı.');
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
    commitDemo((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === workerId ? { ...u, tc_kimlik_no: tc.trim() } : u)),
      memberships: prev.memberships.map((m) =>
        m.worker_id === workerId ? { ...m, worker_tc_kimlik_no: tc.trim() } : m,
      ),
    }));
  }

  async function uploadMyDocument(docType: DocType, file: File) {
    const doc = await uploadWorkerDocument(workerId, docType, file);
    commitDemo((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
    }));
  }

  return (
    <WorkerContext.Provider
      value={{
        isOnline,
        myMemberships,
        activeMembership,
        activeOrg,
        activeFactory,
        supportedStops,
        allStops: db.stops,
        assignedRoute,
        shifts,
        myAttendance,
        myAbsences,
        announcements,
        myDocuments,
        myTcKimlikNo,
        chatEnabled: activeLink?.chat_enabled ?? false,
        joinByHrCode,
        switchActiveHr,
        leaveHr,
        submitIntent,
        reportAbsence,
        updateMyStops,
        requestCustomStop,
        updateTcKimlik,
        uploadMyDocument,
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
