import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Edit3,
  FlaskConical,
  MapPinPlus,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';
import { TR_BANKS, formatTrIbanDisplay } from '@/lib/bankUtils';
import { loadDemoDb, saveDemoDb } from '@/lib/demoStore';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { searchMasterStops, trNormalize } from '@/lib/turkishSearch';
import type { IntentStatus, ShiftInstance } from '@/types/database';

interface SimWorkerRow {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  tc_kimlik_no: string | null;
  bank_name: string | null;
  iban: string | null;
  hr_org_id: string | null;
  assigned_workspace_id: string | null;
  primary_stop_id: string | null;
  primary_stop_slug: string | null;
  share_tc: boolean;
  share_iban: boolean;
  share_documents: boolean;
}

const SAMPLE_FIRST_NAMES = [
  'Ahmet',
  'Mehmet',
  'Mustafa',
  'Hasan',
  'Hüseyin',
  'İbrahim',
  'Yusuf',
  'Osman',
  'Murat',
  'Ömer',
  'Fatma',
  'Ayşe',
  'Emine',
  'Hatice',
  'Zeynep',
  'Elif',
  'Merve',
  'Esra',
  'Kemal',
  'Serkan',
];

const SAMPLE_LAST_NAMES = [
  'Yılmaz',
  'Kaya',
  'Demir',
  'Çelik',
  'Şahin',
  'Yıldız',
  'Yıldırım',
  'Öztürk',
  'Aydın',
  'Özdemir',
  'Arslan',
  'Doğan',
  'Kılıç',
  'Aslan',
  'Çetin',
  'Kara',
  'Koç',
  'Kurt',
  'Özkan',
  'Şimşek',
];

const INTENT_LABELS: Record<IntentStatus, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  coming: { label: 'Geliyorum', tone: 'success' },
  not_coming: { label: 'Gelmiyorum', tone: 'neutral' },
  waitlist: { label: 'Yedek', tone: 'warning' },
  late_cancelled: { label: 'Geç İptal', tone: 'danger' },
  no_response: { label: 'Yanıt Yok', tone: 'neutral' },
};

function generateRandomPhone(): string {
  const prefixes = ['0532', '0535', '0542', '0544', '0552', '0555'];
  const p = prefixes[Math.floor(Math.random() * prefixes.length)];
  const rest = String(Math.floor(1000000 + Math.random() * 8999999));
  return `${p}${rest}`;
}

function generateRandomIban(): string {
  let digits = '';
  for (let i = 0; i < 24; i += 1) {
    digits += String(Math.floor(Math.random() * 10));
  }
  return `TR${digits}`;
}

function generateRandomTc(): string {
  let digits = String(1 + Math.floor(Math.random() * 9));
  for (let i = 0; i < 10; i += 1) {
    digits += String(Math.floor(Math.random() * 10));
  }
  return digits;
}

export function DevLabPage() {
  const toast = useToast();
  const { hrOrgs, factories, links, stops } = useFounder();
  const toastRef = useRef(toast);
  const stopsRef = useRef(stops);
  toastRef.current = toast;
  stopsRef.current = stops;

  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('');
  const [workspaceShifts, setWorkspaceShifts] = useState<ShiftInstance[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [intentByWorker, setIntentByWorker] = useState<Record<string, IntentStatus>>({});
  const [simWorkers, setSimWorkers] = useState<SimWorkerRow[]>([]);
  const [loadingLab, setLoadingLab] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Ekle / Düzenle Modalı
  const [workerModalOpen, setWorkerModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<SimWorkerRow | null>(null);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fTc, setFTc] = useState('');
  const [fBank, setFBank] = useState(TR_BANKS[0]);
  const [fIban, setFIban] = useState('');
  const [fOrgId, setFOrgId] = useState('');
  const [fWsId, setFWsId] = useState('');
  const [fStopId, setFStopId] = useState('');
  const [fStopQuery, setFStopQuery] = useState('');
  const [fShareTc, setFShareTc] = useState(true);
  const [fShareIban, setFShareIban] = useState(true);
  const [fShareDocs, setFShareDocs] = useState(true);

  // İşçi Adına Talep / Sohbet Modalı
  const [actWorker, setActWorker] = useState<SimWorkerRow | null>(null);
  const [actTab, setActTab] = useState<'stop' | 'chat'>('stop');
  const [reqStopName, setReqStopName] = useState('');
  const [reqDistrict, setReqDistrict] = useState('Gebze');
  const [reqDesc, setReqDesc] = useState('');
  const [reqMaps, setReqMaps] = useState('');
  const [chatMsg, setChatMsg] = useState('');

  // Toplu Temizleme Onayı & Veri Temizlik Merkezi
  const [devTab, setDevTab] = useState<'sim' | 'cleanup'>('sim');
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);
  const [cleanupScope, setCleanupScope] = useState<'all' | 'workspace'>('all');
  const [dataCounts, setDataCounts] = useState<Record<string, number>>({});
  const [countsLoading, setCountsLoading] = useState(false);
  const [pendingPurge, setPendingPurge] = useState<{
    target: string;
    title: string;
    description: string;
    count: number;
  } | null>(null);

  // Varsayılan İK ve Fabrika seçimlerini oturt
  useEffect(() => {
    if (!selectedOrgId && hrOrgs.length > 0) {
      setSelectedOrgId(hrOrgs[0].id);
    }
  }, [hrOrgs, selectedOrgId]);

  const orgLinks = links.filter((l) => !selectedOrgId || l.hr_org_id === selectedOrgId);

  useEffect(() => {
    const validLinks = links.filter((l) => !selectedOrgId || l.hr_org_id === selectedOrgId);
    if (validLinks.length === 0) {
      if (selectedWorkspaceId !== '') setSelectedWorkspaceId('');
      return;
    }
    if (!validLinks.some((l) => l.id === selectedWorkspaceId)) {
      setSelectedWorkspaceId(validLinks[0].id);
    }
  }, [selectedOrgId, links, selectedWorkspaceId]);

  const loadLabData = useCallback(async () => {
    setLoadingLab(true);
    try {
      if (isSupabaseConfigured && supabase) {
        const [profRes, memRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, phone, email, tc_kimlik_no, bank_name, iban')
            .eq('is_test_user', true)
            .order('created_at', { ascending: false }),
          supabase
            .from('hr_worker_memberships')
            .select(
              'worker_id, hr_org_id, assigned_workspace_id, primary_stop_id, is_currently_active, share_tc, share_iban, share_documents',
            )
            .eq('is_currently_active', true),
        ]);

        if (profRes.error) throw new Error(profRes.error.message);

        const stopById = new Map(stopsRef.current.filter((s) => s.id).map((s) => [s.id!, s]));
        const memByWorker = new Map<
          string,
          {
            hr_org_id: string;
            assigned_workspace_id: string | null;
            primary_stop_id: string | null;
            share_tc: boolean;
            share_iban: boolean;
            share_documents: boolean;
          }
        >();
        for (const m of (memRes.data || []) as Array<{
          worker_id: string;
          hr_org_id: string;
          assigned_workspace_id: string | null;
          primary_stop_id: string | null;
          share_tc: boolean | null;
          share_iban: boolean | null;
          share_documents: boolean | null;
        }>) {
          memByWorker.set(m.worker_id, {
            hr_org_id: m.hr_org_id,
            assigned_workspace_id: m.assigned_workspace_id,
            primary_stop_id: m.primary_stop_id,
            share_tc: m.share_tc ?? true,
            share_iban: m.share_iban ?? true,
            share_documents: m.share_documents ?? true,
          });
        }

        const rows: SimWorkerRow[] = (
          (profRes.data || []) as Array<{
            id: string;
            full_name: string;
            phone: string | null;
            email: string | null;
            tc_kimlik_no: string | null;
            bank_name: string | null;
            iban: string | null;
          }>
        ).map((p) => {
          const mem = memByWorker.get(p.id);
          const stopObj = mem?.primary_stop_id ? stopById.get(mem.primary_stop_id) : undefined;
          return {
            id: p.id,
            full_name: p.full_name,
            phone: p.phone,
            email: p.email,
            tc_kimlik_no: p.tc_kimlik_no,
            bank_name: p.bank_name,
            iban: p.iban,
            hr_org_id: mem?.hr_org_id ?? null,
            assigned_workspace_id: mem?.assigned_workspace_id ?? null,
            primary_stop_id: mem?.primary_stop_id ?? null,
            primary_stop_slug: stopObj?.slug ?? null,
            share_tc: mem?.share_tc ?? true,
            share_iban: mem?.share_iban ?? true,
            share_documents: mem?.share_documents ?? true,
          };
        });
        setSimWorkers(rows);
        return;
      }

      // Demo mod
      const demo = loadDemoDb();
      const testMems = demo.memberships.filter((m) => m.worker_id.startsWith('sim-'));
      const rows: SimWorkerRow[] = testMems.map((m) => ({
        id: m.worker_id,
        full_name: m.worker_name,
        phone: m.worker_phone,
        email: null,
        tc_kimlik_no: m.worker_tc_kimlik_no ?? null,
        bank_name: m.worker_bank_name ?? null,
        iban: m.worker_iban ?? null,
        hr_org_id: m.hr_org_id,
        assigned_workspace_id: m.assigned_workspace_id,
        primary_stop_id: m.primary_stop_slug,
        primary_stop_slug: m.primary_stop_slug,
        share_tc: m.share_tc ?? true,
        share_iban: m.share_iban ?? true,
        share_documents: m.share_documents ?? true,
      }));
      setSimWorkers(rows);
    } catch (err) {
      toastRef.current.error(err instanceof Error ? err.message : 'Test verileri yüklenemedi.');
    } finally {
      setLoadingLab(false);
    }
  }, []);

  useEffect(() => {
    loadLabData();
  }, [loadLabData]);

  const loadDataCounts = useCallback(async () => {
    setCountsLoading(true);
    try {
      const wsId = cleanupScope === 'workspace' && selectedWorkspaceId ? selectedWorkspaceId : null;
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('founder_dev_data_counts', {
          p_workspace_id: wsId,
        });
        if (error) throw new Error(error.message);
        setDataCounts((data as Record<string, number>) || {});
        return;
      }
      const demo = loadDemoDb();
      const wsFilter = <T extends { workspace_id?: string | null }>(arr: T[]) =>
        wsId ? arr.filter((x) => x.workspace_id === wsId) : arr;
      const wsShifts = wsFilter(demo.shifts);
      const wsShiftIds = new Set(wsShifts.map((s) => s.id));
      const wsAttCount = demo.attendance.filter((a) => wsShiftIds.has(a.shift_instance_id)).length;
      setDataCounts({
        test_users: demo.memberships.filter((m) => m.worker_id.startsWith('sim-')).length,
        real_workers: demo.memberships.filter((m) => !m.worker_id.startsWith('sim-')).length,
        shifts_and_attendance: wsShifts.length + wsAttCount,
        shifts: wsShifts.length,
        attendance: wsAttCount,
        shift_templates: wsFilter(demo.shiftTemplates || []).length,
        shuttles_and_templates:
          wsFilter(demo.shuttleRoutes).length +
          wsFilter(demo.routeTemplates || []).length +
          (demo.shiftTrips || []).filter((t) => wsShiftIds.has(t.shift_instance_id)).length,
        stop_requests: wsFilter(demo.stopRequests).length,
        chat_and_announcements: wsFilter(demo.announcements).length,
        payment_batches: wsFilter(demo.paymentBatches || []).length,
        absences_and_docs: demo.absences.length + demo.documents.length,
        custom_stops: demo.stops.filter((s) => s.slug.startsWith('ozel_')).length,
        logs: 0,
      });
    } catch (err) {
      toastRef.current.error(err instanceof Error ? err.message : 'Veri sayıları alınamadı.');
    } finally {
      setCountsLoading(false);
    }
  }, [cleanupScope, selectedWorkspaceId]);

  useEffect(() => {
    if (devTab === 'cleanup') {
      loadDataCounts();
    }
  }, [devTab, loadDataCounts]);

  // Fabrika değiştiğinde vardiyaları yükle
  useEffect(() => {
    let cancelled = false;
    async function loadShifts() {
      if (!selectedWorkspaceId) {
        setWorkspaceShifts([]);
        setSelectedShiftId('');
        return;
      }
      if (isSupabaseConfigured && supabase) {
        const { data: shiftRows } = await supabase
          .from('shift_instances')
          .select('*')
          .eq('workspace_id', selectedWorkspaceId)
          .order('shift_date', { ascending: false })
          .limit(20);
        if (cancelled) return;
        const mappedShifts = ((shiftRows || []) as ShiftInstance[]) || [];
        setWorkspaceShifts(mappedShifts);
        setSelectedShiftId((prev) => {
          if (mappedShifts.length === 0) return '';
          if (mappedShifts.some((s) => s.id === prev)) return prev;
          const openOne = mappedShifts.find((s) => s.status === 'open') || mappedShifts[0];
          return openOne.id;
        });
        return;
      }
      const demo = loadDemoDb();
      const wsShifts = demo.shifts
        .filter((s) => s.workspace_id === selectedWorkspaceId)
        .sort((a, b) => b.shift_date.localeCompare(a.shift_date));
      if (cancelled) return;
      setWorkspaceShifts(wsShifts);
      setSelectedShiftId((prev) => {
        if (wsShifts.length === 0) return '';
        return wsShifts.some((s) => s.id === prev) ? prev : wsShifts[0].id;
      });
    }
    loadShifts();
    return () => {
      cancelled = true;
    };
  }, [selectedWorkspaceId]);

  // Seçili vardiyadaki beyan durumlarını yükle
  const loadShiftIntents = useCallback(async () => {
    if (!selectedShiftId) {
      setIntentByWorker({});
      return;
    }
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase
        .from('attendance_records')
        .select('worker_id, intent_status')
        .eq('shift_instance_id', selectedShiftId);
      const map: Record<string, IntentStatus> = {};
      for (const row of (data || []) as Array<{ worker_id: string; intent_status: IntentStatus }>) {
        map[row.worker_id] = row.intent_status;
      }
      setIntentByWorker(map);
      return;
    }
    const demo = loadDemoDb();
    const map: Record<string, IntentStatus> = {};
    for (const a of demo.attendance) {
      if (a.shift_instance_id === selectedShiftId) {
        map[a.worker_id] = a.intent_status;
      }
    }
    setIntentByWorker(map);
  }, [selectedShiftId]);

  useEffect(() => {
    loadShiftIntents();
  }, [loadShiftIntents]);

  function openCreateModal() {
    setEditingWorker(null);
    const fn = SAMPLE_FIRST_NAMES[Math.floor(Math.random() * SAMPLE_FIRST_NAMES.length)];
    const ln = SAMPLE_LAST_NAMES[Math.floor(Math.random() * SAMPLE_LAST_NAMES.length)];
    setFName(`${fn} ${ln}`);
    setFPhone(generateRandomPhone());
    setFEmail('');
    setFTc(generateRandomTc());
    setFBank(TR_BANKS[Math.floor(Math.random() * 5)]);
    setFIban(generateRandomIban());
    setFOrgId(selectedOrgId || hrOrgs[0]?.id || '');
    setFWsId(selectedWorkspaceId || orgLinks[0]?.id || '');
    const defaultStop = stops[0];
    setFStopId(defaultStop?.id || defaultStop?.slug || '');
    setFStopQuery('');
    setFShareTc(true);
    setFShareIban(true);
    setFShareDocs(true);
    setWorkerModalOpen(true);
  }

  function openEditModal(w: SimWorkerRow) {
    setEditingWorker(w);
    setFName(w.full_name);
    setFPhone(w.phone || '');
    setFEmail(w.email || '');
    setFTc(w.tc_kimlik_no || '');
    setFBank(w.bank_name || TR_BANKS[0]);
    setFIban(w.iban || '');
    setFOrgId(w.hr_org_id || selectedOrgId || '');
    setFWsId(w.assigned_workspace_id || selectedWorkspaceId || '');
    setFStopId(w.primary_stop_id || w.primary_stop_slug || '');
    setFStopQuery('');
    setFShareTc(w.share_tc);
    setFShareIban(w.share_iban);
    setFShareDocs(w.share_documents);
    setWorkerModalOpen(true);
  }

  async function handleSaveWorker(e: FormEvent) {
    e.preventDefault();
    if (busyAction || !fName.trim()) return;
    setBusyAction('save-worker');
    try {
      const cleanStopId = fStopId || null;
      if (isSupabaseConfigured && supabase) {
        if (editingWorker) {
          const { error } = await supabase.rpc('founder_sim_update_worker', {
            p_worker_id: editingWorker.id,
            p_full_name: fName.trim(),
            p_phone: fPhone.trim() || null,
            p_email: fEmail.trim() || null,
            p_tc_kimlik_no: fTc.trim() || null,
            p_bank_name: fBank || null,
            p_iban: fIban.trim() || null,
            p_hr_org_id: fOrgId || null,
            p_workspace_id: fWsId || null,
            p_stop_id: cleanStopId,
            p_share_tc: fShareTc,
            p_share_iban: fShareIban,
            p_share_documents: fShareDocs,
          });
          if (error) throw new Error(error.message);
          toast.success('Test işçisi güncellendi.');
        } else {
          const { error } = await supabase.rpc('founder_sim_create_worker', {
            p_full_name: fName.trim(),
            p_phone: fPhone.trim() || null,
            p_email: fEmail.trim() || null,
            p_tc_kimlik_no: fTc.trim() || null,
            p_bank_name: fBank || null,
            p_iban: fIban.trim() || null,
            p_hr_org_id: fOrgId || null,
            p_workspace_id: fWsId || null,
            p_stop_id: cleanStopId,
            p_share_tc: fShareTc,
            p_share_iban: fShareIban,
            p_share_documents: fShareDocs,
          });
          if (error) throw new Error(error.message);
          toast.success('Yeni test işçisi oluşturuldu.');
        }
      } else {
        const db = loadDemoDb();
        const stopObj = stops.find((s) => (s.id || s.slug) === cleanStopId);
        if (editingWorker) {
          db.memberships = db.memberships.map((m) =>
            m.worker_id !== editingWorker.id
              ? m
              : {
                  ...m,
                  hr_org_id: fOrgId || m.hr_org_id,
                  assigned_workspace_id: fWsId || null,
                  primary_stop_slug: stopObj?.slug || m.primary_stop_slug,
                  worker_name: fName.trim(),
                  worker_phone: fPhone.trim() || null,
                  worker_tc_kimlik_no: fTc.trim() || null,
                  worker_bank_name: fBank || null,
                  worker_iban: fIban.trim() || null,
                  share_sensitive_data: fShareTc || fShareIban || fShareDocs,
                  share_tc: fShareTc,
                  share_iban: fShareIban,
                  share_documents: fShareDocs,
                },
          );
          saveDemoDb(db);
          toast.success('Demo test işçisi güncellendi.');
        } else {
          const simId = `sim-${Date.now()}`;
          db.memberships.unshift({
            id: `mem-${simId}`,
            hr_org_id: fOrgId || hrOrgs[0]?.id || '',
            worker_id: simId,
            worker_name: fName.trim(),
            worker_phone: fPhone.trim() || null,
            worker_email: fEmail.trim() || null,
            worker_tc_kimlik_no: fTc.trim() || null,
            worker_bank_name: fBank || null,
            worker_iban: fIban.trim() || null,
            assigned_workspace_id: fWsId || null,
            is_currently_active: true,
            primary_stop_slug: stopObj?.slug || null,
            secondary_stop_slug: null,
            custom_stop_text: null,
            assigned_shuttle_route_id: null,
            status: 'active',
            share_sensitive_data: fShareTc || fShareIban || fShareDocs,
            share_tc: fShareTc,
            share_iban: fShareIban,
            share_documents: fShareDocs,
            docs_checklist: { kimlik: true, sgk: true, isg: false, saglik: false },
            reliability_score: 100,
            late_cancel_count: 0,
            joined_at: new Date().toISOString(),
          });
          saveDemoDb(db);
          toast.success('Demo test işçisi oluşturuldu.');
        }
      }
      setWorkerModalOpen(false);
      await loadLabData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Test işçisi kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handleGenerateBatch(count: number) {
    if (busyAction) return;
    if (!selectedOrgId) {
      toast.error('Önce yukarıdan bir İK firması seçin.');
      return;
    }
    setBusyAction(`batch-${count}`);
    try {
      const usableStops = stops.filter((s) => Boolean(s.id || s.slug));
      if (isSupabaseConfigured && supabase) {
        for (let i = 0; i < count; i += 1) {
          const fn = SAMPLE_FIRST_NAMES[Math.floor(Math.random() * SAMPLE_FIRST_NAMES.length)];
          const ln = SAMPLE_LAST_NAMES[Math.floor(Math.random() * SAMPLE_LAST_NAMES.length)];
          const randStop =
            usableStops.length > 0
              ? usableStops[Math.floor(Math.random() * usableStops.length)]
              : null;
          const { error } = await supabase.rpc('founder_sim_create_worker', {
            p_full_name: `${fn} ${ln} (Test)`,
            p_phone: generateRandomPhone(),
            p_email: null,
            p_tc_kimlik_no: generateRandomTc(),
            p_bank_name: TR_BANKS[Math.floor(Math.random() * 6)],
            p_iban: generateRandomIban(),
            p_hr_org_id: selectedOrgId,
            p_workspace_id: selectedWorkspaceId || null,
            p_stop_id: randStop?.id || null,
            p_share_tc: true,
            p_share_iban: true,
            p_share_documents: true,
          });
          if (error) throw new Error(error.message);
        }
      } else {
        const db = loadDemoDb();
        for (let i = 0; i < count; i += 1) {
          const fn = SAMPLE_FIRST_NAMES[Math.floor(Math.random() * SAMPLE_FIRST_NAMES.length)];
          const ln = SAMPLE_LAST_NAMES[Math.floor(Math.random() * SAMPLE_LAST_NAMES.length)];
          const randStop =
            usableStops.length > 0
              ? usableStops[Math.floor(Math.random() * usableStops.length)]
              : null;
          const simId = `sim-${Date.now()}-${i}`;
          db.memberships.unshift({
            id: `mem-${simId}`,
            hr_org_id: selectedOrgId,
            worker_id: simId,
            worker_name: `${fn} ${ln} (Test)`,
            worker_phone: generateRandomPhone(),
            worker_email: null,
            worker_tc_kimlik_no: generateRandomTc(),
            worker_bank_name: TR_BANKS[Math.floor(Math.random() * 6)],
            worker_iban: generateRandomIban(),
            assigned_workspace_id: selectedWorkspaceId || null,
            is_currently_active: true,
            primary_stop_slug: randStop?.slug || null,
            secondary_stop_slug: null,
            custom_stop_text: null,
            assigned_shuttle_route_id: null,
            status: 'active',
            share_sensitive_data: true,
            share_tc: true,
            share_iban: true,
            share_documents: true,
            docs_checklist: { kimlik: true, sgk: true, isg: true, saglik: false },
            reliability_score: 100,
            late_cancel_count: 0,
            joined_at: new Date().toISOString(),
          });
        }
        saveDemoDb(db);
      }
      toast.success(`${count} adet rastgele test işçisi oluşturuldu.`);
      await loadLabData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Toplu oluşturma başarısız.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handleSetIntent(worker: SimWorkerRow, status: IntentStatus) {
    if (!selectedShiftId) {
      toast.error('Önce yukarıdan hedef vardiyayı seçin.');
      return;
    }
    if (busyAction) return;
    setBusyAction(`intent-${worker.id}`);
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('founder_sim_set_attendance', {
          p_worker_id: worker.id,
          p_shift_id: selectedShiftId,
          p_intent_status: status,
          p_intent_reason:
            status === 'late_cancelled' || status === 'not_coming'
              ? 'Dev Lab simülasyonu'
              : null,
          p_override_stop_id: worker.primary_stop_id || null,
        });
        if (error) throw new Error(error.message);
      } else {
        const db = loadDemoDb();
        const stopObj = stops.find((s) => s.slug === worker.primary_stop_slug);
        const idx = db.attendance.findIndex(
          (a) => a.shift_instance_id === selectedShiftId && a.worker_id === worker.id,
        );
        const nowIso = new Date().toISOString();
        if (idx >= 0) {
          db.attendance[idx] = {
            ...db.attendance[idx],
            intent_status: status,
            intent_updated_at: nowIso,
          };
        } else {
          db.attendance.push({
            id: `att-${Date.now()}-${worker.id}`,
            shift_instance_id: selectedShiftId,
            worker_id: worker.id,
            worker_name: worker.full_name,
            worker_phone: worker.phone,
            worker_bank_name: worker.bank_name,
            worker_iban: worker.iban,
            stop_slug: worker.primary_stop_slug,
            stop_name: stopObj?.canonical_name || null,
            assigned_shuttle_route_id: null,
            departure_shuttle_route_id: null,
            intent_status: status,
            intent_reason:
              status === 'late_cancelled' || status === 'not_coming'
                ? 'Dev Lab simülasyonu'
                : null,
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
        saveDemoDb(db);
      }
      setIntentByWorker((prev) => ({ ...prev, [worker.id]: status }));
      toast.success(`${worker.full_name} → ${INTENT_LABELS[status].label}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bildirim gönderilemedi.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handleBulkComing() {
    if (!selectedShiftId || filteredWorkers.length === 0 || busyAction) return;
    setBusyAction('bulk-coming');
    try {
      for (const w of filteredWorkers) {
        if (isSupabaseConfigured && supabase) {
          const { error } = await supabase.rpc('founder_sim_set_attendance', {
            p_worker_id: w.id,
            p_shift_id: selectedShiftId,
            p_intent_status: 'coming',
            p_intent_reason: null,
            p_override_stop_id: w.primary_stop_id || null,
          });
          if (error) throw new Error(error.message);
        }
      }
      if (!isSupabaseConfigured) {
        const db = loadDemoDb();
        const nowIso = new Date().toISOString();
        for (const w of filteredWorkers) {
          const stopObj = stops.find((s) => s.slug === w.primary_stop_slug);
          const idx = db.attendance.findIndex(
            (a) => a.shift_instance_id === selectedShiftId && a.worker_id === w.id,
          );
          if (idx >= 0) {
            db.attendance[idx] = { ...db.attendance[idx], intent_status: 'coming' };
          } else {
            db.attendance.push({
              id: `att-${Date.now()}-${w.id}`,
              shift_instance_id: selectedShiftId,
              worker_id: w.id,
              worker_name: w.full_name,
              worker_phone: w.phone,
              worker_bank_name: w.bank_name,
              worker_iban: w.iban,
              stop_slug: w.primary_stop_slug,
              stop_name: stopObj?.canonical_name || null,
              assigned_shuttle_route_id: null,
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
        saveDemoDb(db);
      }
      toast.success(`${filteredWorkers.length} test işçisi Geliyorum olarak işaretlendi.`);
      await loadShiftIntents();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Toplu bildirim başarısız.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handleActSubmit(e: FormEvent) {
    e.preventDefault();
    if (!actWorker || busyAction) return;
    const targetWs = actWorker.assigned_workspace_id || selectedWorkspaceId;
    if (!targetWs) {
      toast.error('Önce test işçisine veya yukarıdan bir fabrika seçin.');
      return;
    }
    setBusyAction('act-submit');
    try {
      if (actTab === 'stop') {
        if (!reqStopName.trim()) throw new Error('Durak adı boş bırakılamaz.');
        if (isSupabaseConfigured && supabase) {
          const { error } = await supabase.rpc('founder_sim_submit_stop_request', {
            p_worker_id: actWorker.id,
            p_workspace_id: targetWs,
            p_proposed_name: reqStopName.trim(),
            p_district: reqDistrict,
            p_description: reqDesc.trim() || null,
            p_maps_url: reqMaps.trim() || null,
          });
          if (error) throw new Error(error.message);
        } else {
          const db = loadDemoDb();
          db.stopRequests.unshift({
            id: `sr-${Date.now()}`,
            workspace_id: targetWs,
            requested_by: actWorker.id,
            worker_name: actWorker.full_name,
            proposed_name: reqStopName.trim(),
            district: reqDistrict,
            description: reqDesc.trim(),
            maps_url: reqMaps.trim() || null,
            status: 'pending_hr',
            created_at: new Date().toISOString(),
          });
          saveDemoDb(db);
        }
        toast.success(`${actWorker.full_name} adına özel durak talebi İK'ya gönderildi.`);
        setReqStopName('');
        setReqDesc('');
        setReqMaps('');
      } else {
        if (!chatMsg.trim()) throw new Error('Mesaj metni boş bırakılamaz.');
        if (isSupabaseConfigured && supabase) {
          const { error } = await supabase.rpc('founder_sim_send_chat_message', {
            p_worker_id: actWorker.id,
            p_workspace_id: targetWs,
            p_body: chatMsg.trim(),
          });
          if (error) throw new Error(error.message);
          toast.success(`${actWorker.full_name} adına sohbet mesajı gönderildi.`);
        } else {
          toast.info('Demo modda sohbet mesajları yalnızca yerel oturumda simüle edilir.');
        }
        setChatMsg('');
      }
      setActWorker(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İşlem başarısız.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handleDeleteSingle(worker: SimWorkerRow) {
    if (busyAction) return;
    setBusyAction(`del-${worker.id}`);
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('founder_sim_delete_worker', {
          p_worker_id: worker.id,
        });
        if (error) throw new Error(error.message);
      } else {
        const db = loadDemoDb();
        db.memberships = db.memberships.filter((m) => m.worker_id !== worker.id);
        db.attendance = db.attendance.filter((a) => a.worker_id !== worker.id);
        saveDemoDb(db);
      }
      toast.success(`${worker.full_name} silindi.`);
      await loadLabData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Silme başarısız.');
    } finally {
      setBusyAction(null);
    }
  }


  async function handlePurgeAll() {
    if (busyAction) return;
    setBusyAction('purge-all');
    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('founder_sim_purge_all');
        if (error) throw new Error(error.message);
        toast.success(`${data ?? simWorkers.length} test işçisi ve tüm kayıtları temizlendi.`);
      } else {
        const db = loadDemoDb();
        db.memberships = db.memberships.filter((m) => !m.worker_id.startsWith('sim-'));
        db.attendance = db.attendance.filter((a) => !a.worker_id.startsWith('sim-'));
        db.stopRequests = db.stopRequests.filter((r) => !r.requested_by.startsWith('sim-'));
        saveDemoDb(db);
        toast.success('Tüm demo test işçileri temizlendi.');
      }
      setPurgeConfirmOpen(false);
      await loadLabData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Temizleme başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmPurgeTarget() {
    if (!pendingPurge || busyAction) return;
    setBusyAction(`purge-${pendingPurge.target}`);
    const wsId = cleanupScope === 'workspace' && selectedWorkspaceId ? selectedWorkspaceId : null;
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('founder_dev_purge_data', {
          p_target: pendingPurge.target,
          p_workspace_id: wsId,
        });
        if (error) throw new Error(error.message);
      } else {
        const demo = loadDemoDb();
        const inWs = (itemWsId?: string | null) => !wsId || itemWsId === wsId;
        const target = pendingPurge.target;
        if (target === 'test_users') {
          demo.memberships = demo.memberships.filter((m) => !m.worker_id.startsWith('sim-'));
          demo.attendance = demo.attendance.filter((a) => !a.worker_id.startsWith('sim-'));
        } else if (target === 'real_workers') {
          demo.memberships = demo.memberships.filter((m) => m.worker_id.startsWith('sim-'));
          demo.attendance = demo.attendance.filter((a) => a.worker_id.startsWith('sim-'));
        } else if (target === 'shifts_and_attendance') {
          const removedIds = new Set(demo.shifts.filter((s) => inWs(s.workspace_id)).map((s) => s.id));
          demo.shifts = demo.shifts.filter((s) => !removedIds.has(s.id));
          demo.attendance = demo.attendance.filter((a) => !removedIds.has(a.shift_instance_id));
          demo.shiftTrips = (demo.shiftTrips || []).filter(
            (t) => !removedIds.has(t.shift_instance_id),
          );
        } else if (target === 'shift_templates') {
          demo.shiftTemplates = (demo.shiftTemplates || []).filter((t) => !inWs(t.workspace_id));
        } else if (target === 'shuttles_and_templates') {
          const wsShiftIds = new Set(demo.shifts.filter((s) => inWs(s.workspace_id)).map((s) => s.id));
          demo.shuttleRoutes = demo.shuttleRoutes.filter((r) => !inWs(r.workspace_id));
          demo.routeTemplates = (demo.routeTemplates || []).filter((t) => !inWs(t.workspace_id));
          demo.shiftTrips = (demo.shiftTrips || []).filter(
            (t) => !wsShiftIds.has(t.shift_instance_id),
          );
        } else if (target === 'stop_requests') {
          demo.stopRequests = demo.stopRequests.filter((r) => !inWs(r.workspace_id));
        } else if (target === 'chat_and_announcements') {
          demo.announcements = demo.announcements.filter((a) => !inWs(a.workspace_id));
        } else if (target === 'payment_batches') {
          demo.paymentBatches = (demo.paymentBatches || []).filter((b) => !inWs(b.workspace_id));
        } else if (target === 'absences_and_docs') {
          demo.absences = [];
          demo.documents = [];
        } else if (target === 'custom_stops') {
          demo.stops = demo.stops.filter((s) => !s.slug.startsWith('ozel_'));
        } else if (target === 'full_operational_reset') {
          const wsShiftIds = new Set(demo.shifts.filter((s) => inWs(s.workspace_id)).map((s) => s.id));
          demo.shifts = demo.shifts.filter((s) => !wsShiftIds.has(s.id));
          demo.attendance = demo.attendance.filter((a) => !wsShiftIds.has(a.shift_instance_id));
          demo.shiftTrips = (demo.shiftTrips || []).filter(
            (t) => !wsShiftIds.has(t.shift_instance_id),
          );
          demo.shiftTemplates = (demo.shiftTemplates || []).filter((t) => !inWs(t.workspace_id));
          demo.shuttleRoutes = demo.shuttleRoutes.filter((r) => !inWs(r.workspace_id));
          demo.routeTemplates = (demo.routeTemplates || []).filter((t) => !inWs(t.workspace_id));
          demo.stopRequests = demo.stopRequests.filter((r) => !inWs(r.workspace_id));
          demo.announcements = demo.announcements.filter((a) => !inWs(a.workspace_id));
          demo.paymentBatches = (demo.paymentBatches || []).filter((b) => !inWs(b.workspace_id));
          if (!wsId) {
            demo.memberships = [];
            demo.absences = [];
            demo.documents = [];
            demo.stops = demo.stops.filter((s) => !s.slug.startsWith('ozel_'));
          }
        }
        saveDemoDb(demo);
      }

      toast.success(`"${pendingPurge.title}" temizliği tamamlandı.`);
      setPendingPurge(null);
      await Promise.all([loadLabData(), loadDataCounts(), loadShiftIntents()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Temizleme işlemi başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  const normQ = trNormalize(searchQuery);
  const filteredWorkers = simWorkers.filter((w) => {
    if (!normQ) return true;
    const stopName =
      stops.find((s) => s.id === w.primary_stop_id || s.slug === w.primary_stop_slug)
        ?.canonical_name || '';
    return trNormalize(`${w.full_name} ${w.phone || ''} ${w.email || ''} ${stopName}`).includes(
      normQ,
    );
  });

  const comingCount = filteredWorkers.filter((w) => intentByWorker[w.id] === 'coming').length;
  const modalFilteredStops = searchMasterStops(stops, fStopQuery).slice(0, 60);
  const modalOrgLinks = links.filter((l) => !fOrgId || l.hr_org_id === fOrgId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="h-6 w-6 text-slate-800" />
            <h1 className="text-2xl font-bold text-gray-900">Kurucu Test / Dev Lab</h1>
            <Badge tone="warning">Simülasyon Ortamı</Badge>
          </div>
          <p className="mt-1 text-sm text-gray-600">
            Gerçek kişilere hesap açmadan sahte yevmiyeciler oluşturun; durak, IBAN, gizlilik,
            vardiya beyanı, durak talebi ve sohbet akışlarını tek panelden test edin.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={openCreateModal} disabled={busyAction !== null}>
            <Plus className="h-4 w-4" />
            <span>Yeni Test İşçisi</span>
          </Button>
          {simWorkers.length > 0 ? (
            <Button
              type="button"
              variant="danger"
              disabled={busyAction !== null}
              onClick={() => setPurgeConfirmOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              <span>Tüm Testleri Temizle ({simWorkers.length})</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Sekme Seçici */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setDevTab('sim')}
          className={`min-h-[44px] cursor-pointer rounded-lg border px-4 text-sm font-semibold ${
            devTab === 'sim'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Test İşçileri &amp; Simülasyon ({simWorkers.length})
        </button>
        <button
          type="button"
          onClick={() => setDevTab('cleanup')}
          className={`min-h-[44px] inline-flex cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold ${
            devTab === 'cleanup'
              ? 'border-red-700 bg-red-700 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Veritabanı Temizlik &amp; Sıfırlama</span>
        </button>
      </div>

      {devTab === 'cleanup' ? (
        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Tek Tıkla Veri &amp; Kalıntı Temizleme Merkezi
                </h2>
                <p className="mt-0.5 text-xs text-gray-600">
                  Kurucu hesabı, İK yöneticileri, fabrikalar ve 112 temel durak her zaman korunur.
                  Test sonrası biriken verileri kategori bazında veya topluca silebilirsiniz.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCleanupScope('all')}
                  className={`min-h-[38px] cursor-pointer rounded-lg border px-3 text-xs font-semibold ${
                    cleanupScope === 'all'
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-gray-300 bg-white text-gray-700'
                  }`}
                >
                  Tüm Sistem
                </button>
                <button
                  type="button"
                  disabled={!selectedWorkspaceId}
                  onClick={() => setCleanupScope('workspace')}
                  className={`min-h-[38px] cursor-pointer rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${
                    cleanupScope === 'workspace'
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-gray-300 bg-white text-gray-700'
                  }`}
                >
                  Sadece Seçili Fabrika
                </button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={countsLoading}
                  onClick={loadDataCounts}
                >
                  <RefreshCw className={`h-4 w-4 ${countsLoading ? 'animate-spin' : ''}`} />
                  <span>Yenile</span>
                </Button>
              </div>
            </div>

            {cleanupScope === 'workspace' && selectedWorkspaceId ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                Kapsam:{' '}
                <strong>
                  {factories.find(
                    (f) => f.id === links.find((l) => l.id === selectedWorkspaceId)?.factory_id,
                  )?.name || selectedWorkspaceId}
                </strong>{' '}
                (Not: Hesaplar, izin/belgeler ve özel duraklar sistem genelindedir.)
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  target: 'test_users',
                  title: 'Sahte Test İşçileri',
                  desc: 'Yalnızca is_test_user = true işaretli simülasyon hesapları ve üyelikleri.',
                  count: dataCounts.test_users ?? 0,
                  danger: false,
                },
                {
                  target: 'real_workers',
                  title: 'Gerçek İşçi & Şoför Hesapları',
                  desc: 'worker ve driver rolündeki normal test hesapları (İK ve Kurucu korunur).',
                  count: dataCounts.real_workers ?? 0,
                  danger: true,
                },
                {
                  target: 'shifts_and_attendance',
                  title: 'Vardiyalar, Yoklama & Puantaj',
                  desc: 'Açılmış tüm günlük vardiyalar, katılım beyanları, yoklama ve şablon atlamaları.',
                  count: dataCounts.shifts_and_attendance ?? 0,
                  danger: false,
                },
                {
                  target: 'shift_templates',
                  title: 'Sabit Vardiya Şablonları',
                  desc: 'Her gün otomatik vardiya açan tekrarlı şablon tanımları.',
                  count: dataCounts.shift_templates ?? 0,
                  danger: false,
                },
                {
                  target: 'shuttles_and_templates',
                  title: 'Servis Araçları & Sefer Planları',
                  desc: 'Servis araç havuzu, günlük araç seferleri ve kayıtlı rota şablonları.',
                  count: dataCounts.shuttles_and_templates ?? 0,
                  danger: false,
                },
                {
                  target: 'stop_requests',
                  title: 'Özel Durak Talepleri',
                  desc: 'Çalışanların "Durağım Listede Yok" üzerinden gönderdiği tüm talepler.',
                  count: dataCounts.stop_requests ?? 0,
                  danger: false,
                },
                {
                  target: 'chat_and_announcements',
                  title: 'Sohbet Mesajları & Duyurular',
                  desc: 'Fabrika sohbet geçmişi ve yayınlanan duyuru panosu kayıtları.',
                  count: dataCounts.chat_and_announcements ?? 0,
                  danger: false,
                },
                {
                  target: 'payment_batches',
                  title: 'Ödeme Dönemi ("Ödendi") Kayıtları',
                  desc: 'Muhasebe sekmesinde "Ödendi" işaretlenmiş hakediş dönemleri.',
                  count: dataCounts.payment_batches ?? 0,
                  danger: false,
                },
                {
                  target: 'absences_and_docs',
                  title: 'İzin/Yokum & Yüklenen Belgeler',
                  desc: 'Çalışan izin aralıkları ve kimlik/İSG/adli sicil belge kayıtları.',
                  count: dataCounts.absences_and_docs ?? 0,
                  danger: false,
                },
                {
                  target: 'custom_stops',
                  title: 'Sonradan Eklenen Özel Duraklar',
                  desc: 'ozel_* ile eklenen duraklar (112 ana envanter durağı korunur).',
                  count: dataCounts.custom_stops ?? 0,
                  danger: false,
                },
                {
                  target: 'logs',
                  title: 'Bildirim & Denetim Logları',
                  desc: 'Eski push bildirim logları ve audit kalıntıları.',
                  count: dataCounts.logs ?? 0,
                  danger: false,
                },
              ].map((item) => (
                <div
                  key={item.target}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-gray-900">{item.title}</span>
                      <Badge tone={item.count > 0 ? (item.danger ? 'danger' : 'warning') : 'neutral'}>
                        {item.count} kayıt
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-600">{item.desc}</p>
                  </div>
                  <Button
                    type="button"
                    variant={item.danger ? 'danger' : 'secondary'}
                    disabled={busyAction !== null || item.count === 0}
                    onClick={() =>
                      setPendingPurge({
                        target: item.target,
                        title: item.title,
                        description: item.desc,
                        count: item.count,
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>
                      {item.count === 0 ? 'Kayıt Yok' : `${item.title} Sil`}
                    </span>
                  </Button>
                </div>
              ))}

              {/* Tam Operasyonel Sıfırlama */}
              <div className="flex flex-col justify-between gap-3 rounded-xl border-2 border-red-300 bg-red-50 p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-red-900">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span className="text-sm font-bold">Tam Operasyonel Sıfırlama</span>
                  </div>
                  <p className="text-xs text-red-800">
                    Tüm vardiyaları, şablonları, araçları, sohbeti, ödemeleri, özel durakları ve
                    {cleanupScope === 'all' ? ' tüm işçi/şoför/test hesaplarını' : ' fabrika verilerini'}{' '}
                    temizler. Kurucu, İK, Fabrikalar ve 112 durak kalır.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  disabled={busyAction !== null}
                  onClick={() =>
                    setPendingPurge({
                      target: 'full_operational_reset',
                      title: 'Tam Operasyonel Sıfırlama',
                      description:
                        'Kurucu, İK firmaları, fabrikalar ve 112 orijinal durak dışındaki tüm test/operasyon verileri silinecektir.',
                      count:
                        (dataCounts.shifts_and_attendance ?? 0) +
                        (dataCounts.test_users ?? 0) +
                        (dataCounts.shuttles_and_templates ?? 0),
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Sistemi Sıfırla</span>
                </Button>
              </div>
            </div>
          </Card>
        </div>
      ) : (
        <>

      {/* Hedef Ortam & Hızlı Simülasyon Çubuğu */}
      <Card className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold uppercase text-gray-500">Hedef İK Firması</label>
            <select
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold"
            >
              {hrOrgs.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.invite_code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold uppercase text-gray-500">Hedef Fabrika</label>
            <select
              value={selectedWorkspaceId}
              onChange={(e) => setSelectedWorkspaceId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold"
            >
              {orgLinks.length === 0 ? <option value="">Bağlı fabrika yok</option> : null}
              {orgLinks.map((l) => {
                const fac = factories.find((f) => f.id === l.factory_id);
                return (
                  <option key={l.id} value={l.id}>
                    {fac?.name || l.factory_id}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-bold uppercase text-gray-500">
              Simülasyon Vardiyası
            </label>
            <select
              value={selectedShiftId}
              onChange={(e) => setSelectedShiftId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold"
            >
              {workspaceShifts.length === 0 ? <option value="">Açık vardiya yok</option> : null}
              {workspaceShifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shift_date} • {s.title} ({s.planned_start_time}–{s.planned_end_time})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => handleGenerateBatch(5)}
            >
              <Sparkles className="h-4 w-4" />
              <span>{busyAction === 'batch-5' ? 'Ekleniyor...' : '+5 Rastgele İşçi'}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => handleGenerateBatch(10)}
            >
              <Users className="h-4 w-4" />
              <span>{busyAction === 'batch-10' ? 'Ekleniyor...' : '+10 Rastgele İşçi'}</span>
            </Button>
            {filteredWorkers.length > 0 && selectedShiftId ? (
              <Button
                type="button"
                variant="success"
                disabled={busyAction !== null}
                onClick={handleBulkComing}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {busyAction === 'bulk-coming'
                    ? 'İşaretleniyor...'
                    : `Tümünü 'Geliyorum' Yap (${filteredWorkers.length})`}
                </span>
              </Button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Badge tone="neutral">Test İşçisi: {simWorkers.length}</Badge>
            {selectedShiftId ? (
              <Badge tone="success">Seçili Vardiyada Geliyorum: {comingCount}</Badge>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Test İşçileri Listesi */}
      <Card>
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Test işçisi adı, telefon, e-posta veya durak ara..."
            className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base"
          />
        </div>

        {loadingLab && simWorkers.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">Test işçileri yükleniyor...</p>
        ) : filteredWorkers.length === 0 ? (
          <EmptyState
            title="Henüz sahte test işçisi yok"
            description="Yukarıdaki '+5 Rastgele İşçi' veya 'Yeni Test İşçisi' butonlarıyla saniyeler içinde sahte çalışanlar oluşturup İK/Şoför panellerini canlı test edebilirsiniz."
          />
        ) : (
          <div className="space-y-3">
            {filteredWorkers.map((w) => {
              const orgName = hrOrgs.find((o) => o.id === w.hr_org_id)?.name || 'İK Atanmadı';
              const linkObj = links.find((l) => l.id === w.assigned_workspace_id);
              const facName = linkObj
                ? factories.find((f) => f.id === linkObj.factory_id)?.name || 'Fabrika'
                : 'Fabrika Yok';
              const stopObj = stops.find(
                (s) => s.id === w.primary_stop_id || s.slug === w.primary_stop_slug,
              );
              const curIntent = intentByWorker[w.id];
              const intentMeta = curIntent ? INTENT_LABELS[curIntent] : null;

              return (
                <div
                  key={w.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4"
                >
                  <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-gray-900">{w.full_name}</span>
                        <Badge tone="warning">TEST</Badge>
                        {intentMeta ? (
                          <Badge tone={intentMeta.tone}>Vardiya: {intentMeta.label}</Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
                        <PhoneLink phone={w.phone} />
                        {w.email ? <span>• {w.email}</span> : null}
                        {w.bank_name || w.iban ? (
                          <span>
                            • {w.bank_name || 'Banka'} {w.iban ? formatTrIbanDisplay(w.iban) : ''}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-700">
                        <span>
                          <strong>İK:</strong> {orgName} ({facName})
                        </span>
                        <span>•</span>
                        <span>
                          <strong>Durak:</strong> {stopObj?.canonical_name || 'Seçilmedi'}
                        </span>
                        <span>•</span>
                        <span>
                          Paylaşım: {w.share_tc ? 'TC✓' : 'TC✗'} / {w.share_iban ? 'IBAN✓' : 'IBAN✗'}{' '}
                          / {w.share_documents ? 'Belge✓' : 'Belge✗'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyAction !== null}
                        onClick={() => openEditModal(w)}
                      >
                        <Edit3 className="h-4 w-4" />
                        <span>Düzenle</span>
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyAction !== null}
                        onClick={() => {
                          setActWorker(w);
                          setActTab('stop');
                          setReqStopName('');
                          setReqDistrict('Gebze');
                          setReqDesc('');
                          setReqMaps('');
                          setChatMsg('');
                        }}
                      >
                        <MessageSquare className="h-4 w-4" />
                        <span>Talep / Sohbet</span>
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        disabled={busyAction !== null}
                        onClick={() => handleDeleteSingle(w)}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Sil</span>
                      </Button>
                    </div>
                  </div>

                  {/* Onun Yerine Vardiya Bildirimi */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-2.5">
                    <span className="text-xs font-semibold text-gray-600">
                      Onun Yerine Bildir:
                    </span>
                    {(
                      [
                        {
                          st: 'coming',
                          lbl: 'Geliyorum',
                          activeCls: 'border-green-700 bg-green-700 text-white hover:bg-green-800',
                        },
                        {
                          st: 'not_coming',
                          lbl: 'Gelmiyorum',
                          activeCls: 'border-slate-800 bg-slate-800 text-white hover:bg-slate-900',
                        },
                        {
                          st: 'late_cancelled',
                          lbl: 'Geç İptal',
                          activeCls: 'border-red-700 bg-red-700 text-white hover:bg-red-800',
                        },
                        {
                          st: 'waitlist',
                          lbl: 'Yedek',
                          activeCls: 'border-amber-600 bg-amber-500 text-white hover:bg-amber-600',
                        },
                      ] as const
                    ).map((btn) => {
                      const isActive = curIntent === btn.st;
                      return (
                        <button
                          key={btn.st}
                          type="button"
                          disabled={!selectedShiftId || busyAction !== null}
                          onClick={() => handleSetIntent(w, btn.st)}
                          className={`min-h-[42px] cursor-pointer rounded-lg border px-3.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                            isActive
                              ? btn.activeCls
                              : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-100'
                          }`}
                        >
                          {btn.lbl}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
        </>
      )}

      {/* Modal: Test İşçisi Oluştur / Düzenle */}
      <Modal
        open={workerModalOpen}
        title={editingWorker ? `${editingWorker.full_name} — Düzenle` : 'Yeni Test İşçisi Oluştur'}
        onClose={() => setWorkerModalOpen(false)}
      >
        <form onSubmit={handleSaveWorker} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Ad Soyad"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              required
            />
            <Input
              label="Telefon"
              value={fPhone}
              onChange={(e) => setFPhone(e.target.value)}
              placeholder="05XXXXXXXXX"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="E-posta (Opsiyonel)"
              value={fEmail}
              onChange={(e) => setFEmail(e.target.value)}
              placeholder="Boşsa otomatik @sim.taseron.local"
            />
            <Input
              label="T.C. Kimlik No"
              value={fTc}
              onChange={(e) => setFTc(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-semibold text-gray-800">Banka</label>
              <select
                value={fBank}
                onChange={(e) => setFBank(e.target.value)}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                {TR_BANKS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="IBAN"
              value={fIban}
              onChange={(e) => setFIban(e.target.value)}
              placeholder="TR..."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-semibold text-gray-800">Bağlı İK Firması</label>
              <select
                value={fOrgId}
                onChange={(e) => {
                  setFOrgId(e.target.value);
                  const firstWs = links.find((l) => l.hr_org_id === e.target.value);
                  setFWsId(firstWs?.id || '');
                }}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                <option value="">Seçilmedi</option>
                {hrOrgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-sm font-semibold text-gray-800">Fabrika Ataması</label>
              <select
                value={fWsId}
                onChange={(e) => setFWsId(e.target.value)}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                <option value="">Atanmadı</option>
                {modalOrgLinks.map((l) => {
                  const fac = factories.find((f) => f.id === l.factory_id);
                  return (
                    <option key={l.id} value={l.id}>
                      {fac?.name || l.factory_id}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-gray-800">Biniş Durağı</label>
            <input
              type="search"
              placeholder="Durak filtrele (örn. cevzili, aveme...)"
              value={fStopQuery}
              onChange={(e) => setFStopQuery(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-3 text-sm"
            />
            <select
              value={fStopId}
              onChange={(e) => setFStopId(e.target.value)}
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="">Durak seçilmedi</option>
              {modalFilteredStops.map((s) => (
                <option key={s.slug} value={s.id || s.slug}>
                  {s.canonical_name} ({s.district})
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
            <div className="mb-2 text-xs font-bold uppercase text-gray-600">
              İK İle Veri Paylaşımı (Gizlilik Ayarları)
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={fShareTc}
                  onChange={(e) => setFShareTc(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>T.C. Kimlik Paylaş</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={fShareIban}
                  onChange={(e) => setFShareIban(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>Banka / IBAN Paylaş</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={fShareDocs}
                  onChange={(e) => setFShareDocs(e.target.checked)}
                  className="h-4 w-4"
                />
                <span>Belgeleri Paylaş</span>
              </label>
            </div>
          </div>

          <Button type="submit" fullWidth disabled={busyAction === 'save-worker' || !fName.trim()}>
            {busyAction === 'save-worker'
              ? 'Kaydediliyor...'
              : editingWorker
                ? 'Test İşçisini Güncelle'
                : 'Test İşçisini Oluştur'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Test İşçisi Adına Durak Talebi veya Sohbet Mesajı */}
      <Modal
        open={Boolean(actWorker)}
        title={actWorker ? `${actWorker.full_name} Adına İşlem Yap` : ''}
        onClose={() => setActWorker(null)}
      >
        {actWorker ? (
          <form onSubmit={handleActSubmit} className="space-y-4">
            <div className="flex gap-2">
              <Button
                type="button"
                variant={actTab === 'stop' ? 'primary' : 'secondary'}
                onClick={() => setActTab('stop')}
              >
                <MapPinPlus className="h-4 w-4" />
                <span>Özel Durak Talebi</span>
              </Button>
              <Button
                type="button"
                variant={actTab === 'chat' ? 'primary' : 'secondary'}
                onClick={() => setActTab('chat')}
              >
                <MessageSquare className="h-4 w-4" />
                <span>Sohbet Mesajı</span>
              </Button>
            </div>

            {actTab === 'stop' ? (
              <div className="space-y-3">
                <Input
                  label="Talep Edilen Durak Adı"
                  placeholder="Örn. Yenimahalle Merkez Cami Önü"
                  value={reqStopName}
                  onChange={(e) => setReqStopName(e.target.value)}
                  required
                />
                <div className="flex flex-col gap-1">
                  <label className="text-sm font-semibold text-gray-800">İlçe</label>
                  <select
                    value={reqDistrict}
                    onChange={(e) => setReqDistrict(e.target.value)}
                    className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
                  >
                    {['Gebze', 'Darıca', 'Çayırova', 'Dilovası', 'Tuzla', 'İzmit', 'Belirsiz'].map(
                      (d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <Input
                  label="Tarif / Açıklama"
                  placeholder="Örn. BİM marketin karşısı"
                  value={reqDesc}
                  onChange={(e) => setReqDesc(e.target.value)}
                />
                <Input
                  label="Google Maps Linki (Opsiyonel)"
                  placeholder="https://maps.google.com/..."
                  value={reqMaps}
                  onChange={(e) => setReqMaps(e.target.value)}
                />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-semibold text-gray-800">Sohbet Mesajı</label>
                <textarea
                  rows={3}
                  value={chatMsg}
                  onChange={(e) => setChatMsg(e.target.value)}
                  placeholder="Örn. Servis aracı Darıca köprüsünü geçti mi?"
                  className="rounded-lg border border-gray-300 bg-white p-3 text-base text-gray-900"
                  required
                />
              </div>
            )}

            <Button type="submit" fullWidth disabled={busyAction === 'act-submit'}>
              {busyAction === 'act-submit'
                ? 'Gönderiliyor...'
                : actTab === 'stop'
                  ? 'İK Panelinden Durak Talebi Gönder'
                  : 'Fabrika Sohbetine Mesaj Gönder'}
            </Button>
          </form>
        ) : null}
      </Modal>

      {/* Modal: Tüm Testleri Temizle Onayı */}
      <Modal
        open={purgeConfirmOpen}
        title="Tüm Test İşçilerini Silmeyi Onayla"
        onClose={() => setPurgeConfirmOpen(false)}
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
            <strong>{simWorkers.length} adet test işçisi</strong> (`is_test_user = true`) ve bunlara
            ait tüm vardiya, durak talebi ve sohbet kayıtları kalıcı olarak silinecektir. Gerçek
            kullanıcı hesaplarına dokunulmaz.
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled={busyAction === 'purge-all'}
              onClick={() => setPurgeConfirmOpen(false)}
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              variant="danger"
              fullWidth
              disabled={busyAction === 'purge-all'}
              onClick={handlePurgeAll}
            >
              <Trash2 className="h-4 w-4" />
              <span>{busyAction === 'purge-all' ? 'Temizleniyor...' : 'Evet, Tümünü Sil'}</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Seçili Veritabanı Kategorisini Temizle Onayı */}
      <Modal
        open={Boolean(pendingPurge)}
        title={pendingPurge ? `${pendingPurge.title} — Silme Onayı` : ''}
        onClose={() => setPendingPurge(null)}
      >
        {pendingPurge ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
              <div className="font-bold">
                Kapsam: {cleanupScope === 'workspace' ? 'Yalnızca Seçili Fabrika' : 'Tüm Sistem'}
              </div>
              <p className="mt-1 text-xs">{pendingPurge.description}</p>
              <p className="mt-1.5 text-xs font-semibold">
                Bu işlem geri alınamaz! ({pendingPurge.count} kayıt etkilenecek)
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={busyAction !== null}
                onClick={() => setPendingPurge(null)}
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                variant="danger"
                fullWidth
                disabled={busyAction !== null}
                onClick={handleConfirmPurgeTarget}
              >
                <Trash2 className="h-4 w-4" />
                <span>{busyAction ? 'Siliniyor...' : 'Evet, Kalıcı Olarak Sil'}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
