import stopsPayload from '@/data/masterStops.json';
import type {
  Announcement,
  AttendanceRecord,
  CorridorTemplate,
  Factory,
  FactoryHrLink,
  HrOrganization,
  HrPaymentBatch,
  HrRouteTemplate,
  HrShiftTemplate,
  HrWorkerMembership,
  MasterStop,
  Profile,
  ShiftInstance,
  ShiftShuttleTrip,
  ShuttleRoute,
  StopRequest,
  WorkerAbsence,
  WorkerDocument,
  WorkerSummary,
} from '@/types/database';

const STORAGE_KEY = 'taseron_puantaj_demo_v2';

export interface DemoDatabase {
  users: Array<Profile & { password?: string }>;
  factories: Factory[];
  hrOrgs: HrOrganization[];
  links: FactoryHrLink[];
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  workers: WorkerSummary[];
  supportedStopSlugsByWorkspace: Record<string, string[]>;
  shuttleRoutes: ShuttleRoute[];
  routeTemplates: HrRouteTemplate[];
  shiftTemplates: HrShiftTemplate[];
  shiftTrips: ShiftShuttleTrip[];
  memberships: HrWorkerMembership[];
  shifts: ShiftInstance[];
  attendance: AttendanceRecord[];
  absences: WorkerAbsence[];
  announcements: Announcement[];
  stopRequests: StopRequest[];
  documents: WorkerDocument[];
  paymentBatches?: HrPaymentBatch[];
}

const todayStr = new Date().toISOString().slice(0, 10);
const tomorrowDate = new Date(Date.now() + 86_400_000);
const tomorrowStr = tomorrowDate.toISOString().slice(0, 10);

const seedFactories: Factory[] = [
  {
    id: 'fac-oplog-1',
    code: 'FAB-OPLOG-41',
    name: 'OPLOG Şekerpınar Lojistik Merkezi',
    city: 'Kocaeli',
    district: 'Çayırova',
    address: 'Şekerpınar Mah., Otomotiv Cd., Çayırova/Kocaeli',
    maps_url: 'https://www.google.com/maps/search/?api=1&query=OPLOG+Sekerpinar+Cayirova',
    gate_note: 'A Kapısı (Yevmiyeci Turnikesi)',
    default_cancel_cutoff_time: '20:00',
    is_active: true,
    created_at: new Date().toISOString(),
    shifts: [
      {
        id: 'sh-1',
        factory_id: 'fac-oplog-1',
        name: 'Gündüz Vardiyası (10:00–22:00)',
        start_time: '10:00',
        end_time: '22:00',
        cancel_cutoff_time: '20:00',
        is_active: true,
      },
      {
        id: 'sh-2',
        factory_id: 'fac-oplog-1',
        name: 'Sabah Vardiyası (08:30–18:30)',
        start_time: '08:30',
        end_time: '18:30',
        cancel_cutoff_time: '21:00',
        is_active: true,
      },
    ],
  },
  {
    id: 'fac-zintek-2',
    code: 'FAB-ZINTEK-41',
    name: 'Zintek Üretim Tesisi',
    city: 'Kocaeli',
    district: 'Gebze',
    address: 'Güzeller OSB, Gebze/Kocaeli',
    maps_url: null,
    gate_note: 'Ana Nizamiye',
    default_cancel_cutoff_time: '20:30',
    is_active: true,
    created_at: new Date().toISOString(),
    shifts: [
      {
        id: 'sh-3',
        factory_id: 'fac-zintek-2',
        name: 'Tam Gün (08:30–18:30)',
        start_time: '08:30',
        end_time: '18:30',
        cancel_cutoff_time: '20:30',
        is_active: true,
      },
    ],
  },
];

const seedHrOrgs: HrOrganization[] = [
  {
    id: 'hr-detay-1',
    name: 'Detay İnsan Kaynakları',
    invite_code: 'DETAY-4821',
    requested_doc_types: ['kimlik_on', 'kimlik_arka', 'adli_sicil'],
    status: 'active',
    created_at: new Date().toISOString(),
    members: [
      {
        id: 'hm-1',
        hr_org_id: 'hr-detay-1',
        profile_id: 'demo-hr-1',
        full_name: 'Selçuk Bey (Detay İK)',
        email: 'selcuk@detayik.demo',
        phone: '+905323465573',
        role: 'org_owner',
        is_active: true,
      },
      {
        id: 'hm-1b',
        hr_org_id: 'hr-detay-1',
        profile_id: 'demo-hr-sup-1',
        full_name: 'Adem Usta (Kapı Ekipbaşı)',
        email: 'adem@detayik.demo',
        phone: '+905330001122',
        role: 'field_supervisor',
        is_active: true,
      },
    ],
  },
  {
    id: 'hr-desensan-2',
    name: 'Desensan Taşeron & İK',
    invite_code: 'DESEN-1905',
    requested_doc_types: ['kimlik_on', 'adli_sicil', 'nufus_kayit'],
    status: 'pending',
    created_at: new Date().toISOString(),
    members: [
      {
        id: 'hm-2',
        hr_org_id: 'hr-desensan-2',
        profile_id: 'demo-hr-2',
        full_name: 'Merve Hanım (Desensan)',
        email: 'ik@desensan.demo',
        phone: '+905301112233',
        role: 'org_owner',
        is_active: true,
      },
    ],
  },
];

const seedLinks: FactoryHrLink[] = [
  {
    id: 'ws-detay-oplog',
    factory_id: 'fac-oplog-1',
    hr_org_id: 'hr-detay-1',
    is_active: true,
    chat_enabled: true,
    chat_auto_close_time: '22:00',
    created_at: new Date().toISOString(),
  },
];

const seedShuttleRoutes: ShuttleRoute[] = [
  {
    id: 'route-darica-1',
    workspace_id: 'ws-detay-oplog',
    name: 'Darıca Ana Eksen Aracı',
    plate_number: '41 P 5993',
    driver_name: 'Hasan Şoför',
    driver_phone: '0532 111 22 33',
    show_driver_phone_to_workers: true,
    capacity: 19,
    is_active: true,
    stops: [
      {
        id: 'rs-1',
        route_id: 'route-darica-1',
        stop_slug: 'darica_istasyon_shell',
        stop_name: 'Darıca İstasyon Shell',
        stop_order: 1,
        pickup_time: '09:00',
      },
      {
        id: 'rs-2',
        route_id: 'route-darica-1',
        stop_slug: 'darica_park_avm_yanan_avm',
        stop_name: 'Darıca Park AVM (Yanan AVM)',
        stop_order: 2,
        pickup_time: '09:05',
      },
      {
        id: 'rs-3',
        route_id: 'route-darica-1',
        stop_slug: 'nenehatun_yayla_pastanesi_flormar',
        stop_name: 'Nenehatun Yayla Pastanesi (Flormar)',
        stop_order: 3,
        pickup_time: '09:20',
      },
    ],
  },
  {
    id: 'route-cayirova-2',
    workspace_id: 'ws-detay-oplog',
    name: 'GTÜ & Çayırova Aracı',
    plate_number: '34 PRE 60',
    driver_name: 'İsmail Şoför',
    driver_phone: '0535 444 55 66',
    show_driver_phone_to_workers: true,
    capacity: 27,
    is_active: true,
    stops: [
      {
        id: 'rs-4',
        route_id: 'route-cayirova-2',
        stop_slug: 'gebze_teknik_universitesi_gtu',
        stop_name: 'Gebze Teknik Üniversitesi (GTÜ)',
        stop_order: 1,
        pickup_time: '09:15',
      },
      {
        id: 'rs-5',
        route_id: 'route-cayirova-2',
        stop_slug: 'gebze_gamze_kuruyemis',
        stop_name: 'Gebze Gamze Kuruyemiş',
        stop_order: 2,
        pickup_time: '09:25',
      },
    ],
  },
];

const seedMemberships: HrWorkerMembership[] = [
  {
    id: 'mem-1',
    hr_org_id: 'hr-detay-1',
    hr_org_name: 'Detay İnsan Kaynakları',
    worker_id: 'demo-worker-1',
    worker_name: 'Hatice Nur Yılmaz',
    worker_phone: '+905056860528',
    worker_email: 'hatice@demo.local',
    worker_tc_kimlik_no: '10000000146',
    assigned_workspace_id: 'ws-detay-oplog',
    assigned_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    is_currently_active: true,
    primary_stop_slug: 'gebze_teknik_universitesi_gtu',
    secondary_stop_slug: null,
    custom_stop_text: null,
    assigned_shuttle_route_id: 'route-cayirova-2',
    status: 'active',
    docs_checklist: { kimlik: true, sgk: true, isg: true, saglik: false },
    reliability_score: 96,
    late_cancel_count: 0,
    joined_at: new Date().toISOString(),
  },
  {
    id: 'mem-2',
    hr_org_id: 'hr-detay-1',
    hr_org_name: 'Detay İnsan Kaynakları',
    worker_id: 'w-2',
    worker_name: 'Muhammed Ali Yıldırım',
    worker_phone: '+905511929065',
    worker_email: 'muhammed@demo.local',
    worker_tc_kimlik_no: null,
    assigned_workspace_id: 'ws-detay-oplog',
    assigned_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    is_currently_active: true,
    primary_stop_slug: 'gebze_gamze_kuruyemis',
    secondary_stop_slug: null,
    custom_stop_text: null,
    assigned_shuttle_route_id: 'route-cayirova-2',
    status: 'active',
    docs_checklist: { kimlik: true, sgk: true, isg: false, saglik: false },
    reliability_score: 88,
    late_cancel_count: 1,
    joined_at: new Date().toISOString(),
  },
  {
    id: 'mem-3',
    hr_org_id: 'hr-detay-1',
    hr_org_name: 'Detay İnsan Kaynakları',
    worker_id: 'w-3',
    worker_name: 'Gülşah Topaloğlu',
    worker_phone: '+905015380788',
    worker_email: 'gulsah@demo.local',
    worker_tc_kimlik_no: null,
    assigned_workspace_id: 'ws-detay-oplog',
    assigned_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    is_currently_active: true,
    primary_stop_slug: 'darica_istasyon_shell',
    secondary_stop_slug: 'darica_park_avm_yanan_avm',
    custom_stop_text: null,
    assigned_shuttle_route_id: 'route-darica-1',
    status: 'active',
    docs_checklist: { kimlik: true, sgk: false, isg: true, saglik: true },
    reliability_score: 100,
    late_cancel_count: 0,
    joined_at: new Date().toISOString(),
  },
];

const seedShifts: ShiftInstance[] = [
  {
    id: 'si-today',
    workspace_id: 'ws-detay-oplog',
    title: 'Gündüz Vardiyası (Bugün)',
    shift_date: todayStr,
    planned_start_time: '10:00',
    planned_end_time: '22:00',
    actual_start_time: '10:00',
    actual_end_time: '18:30',
    daily_wage_tl: 1350,
    overtime_hourly_wage_tl: 180,
    schedule_note: 'Bugün sevkiyat erken bittiği için 18:30 erken çıkış uygulanacaktır.',
    cancel_cutoff_at: `${todayStr}T08:00:00`,
    quota: 25,
    status: 'open',
  },
  {
    id: 'si-tomorrow',
    workspace_id: 'ws-detay-oplog',
    title: 'Gündüz Vardiyası (Yarın)',
    shift_date: tomorrowStr,
    planned_start_time: '10:00',
    planned_end_time: '22:00',
    actual_start_time: null,
    actual_end_time: null,
    daily_wage_tl: 1500,
    overtime_hourly_wage_tl: 200,
    schedule_note: null,
    cancel_cutoff_at: `${todayStr}T21:00:00`,
    quota: 25,
    status: 'open',
  },
];

const seedAttendance: AttendanceRecord[] = [
  {
    id: 'att-1',
    shift_instance_id: 'si-today',
    worker_id: 'demo-worker-1',
    worker_name: 'Hatice Nur Yılmaz',
    worker_phone: '+905056860528',
    stop_slug: 'gebze_teknik_universitesi_gtu',
    stop_name: 'Gebze Teknik Üniversitesi (GTÜ)',
    assigned_shuttle_route_id: 'route-cayirova-2',
    intent_status: 'coming',
    intent_reason: null,
    intent_updated_at: new Date().toISOString(),
    actual_status: 'present',
    worked_start_time: '10:00',
    worked_end_time: '18:30',
    worked_hours: 8.5,
    overtime_hours: 0,
    calculated_wage_tl: 1350,
    hr_note: 'Erken çıkış tam yevmiye',
  },
  {
    id: 'att-2',
    shift_instance_id: 'si-today',
    worker_id: 'w-2',
    worker_name: 'Muhammed Ali Yıldırım',
    worker_phone: '+905511929065',
    stop_slug: 'gebze_gamze_kuruyemis',
    stop_name: 'Gebze Gamze Kuruyemiş',
    assigned_shuttle_route_id: 'route-cayirova-2',
    intent_status: 'coming',
    intent_reason: null,
    intent_updated_at: new Date().toISOString(),
    actual_status: 'present',
    worked_start_time: '10:00',
    worked_end_time: '18:30',
    worked_hours: 8.5,
    overtime_hours: 0,
    calculated_wage_tl: 1350,
    hr_note: null,
  },
  {
    id: 'att-3',
    shift_instance_id: 'si-tomorrow',
    worker_id: 'w-3',
    worker_name: 'Gülşah Topaloğlu',
    worker_phone: '+905015380788',
    stop_slug: 'darica_istasyon_shell',
    stop_name: 'Darıca İstasyon Shell',
    assigned_shuttle_route_id: 'route-darica-1',
    intent_status: 'coming',
    intent_reason: null,
    intent_updated_at: new Date().toISOString(),
    actual_status: 'pending',
    worked_start_time: null,
    worked_end_time: null,
    worked_hours: null,
    overtime_hours: 0,
    calculated_wage_tl: null,
    hr_note: null,
  },
];

const seedAnnouncements: Announcement[] = [
  {
    id: 'ann-1',
    workspace_id: 'ws-detay-oplog',
    title: 'Servis Saatleri ve İptal Kuralı',
    body: 'Yarınki 10:00–22:00 vardiyası için katılım bildirimlerini en geç akşam 21:00’e kadar işaretleyiniz. Geç iptaller sistemde İK yöneticisine bildirilir.',
    is_pinned: true,
    created_by_name: 'Selçuk Bey (Detay İK)',
    created_at: new Date().toISOString(),
  },
];

const seedWorkers: WorkerSummary[] = seedMemberships.map((m) => ({
  id: m.worker_id,
  full_name: m.worker_name,
  phone: m.worker_phone,
  email: m.worker_email,
  phone_verified: true,
  active_hr_name: m.hr_org_name || null,
  active_factory_name: m.assigned_factory_name || null,
  primary_stop_name: m.primary_stop_slug,
  is_active: true,
  created_at: m.joined_at,
}));

const seedUsers: Array<Profile & { password?: string }> = [
  {
    id: 'founder-1',
    full_name: 'Kurucu Yönetici',
    email: 'm3rt7132@gmail.com',
    phone: '+905000000001',
    phone_verified_at: new Date().toISOString(),
    tc_kimlik_no: null,
    system_role: 'super_admin',
    is_active: true,
    kvkk_accepted_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 'demo-hr-1',
    full_name: 'Selçuk Bey (Detay İK)',
    email: 'selcuk@detayik.demo',
    phone: '+905323465573',
    phone_verified_at: new Date().toISOString(),
    tc_kimlik_no: null,
    system_role: 'hr',
    is_active: true,
    kvkk_accepted_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
  {
    id: 'demo-worker-1',
    full_name: 'Hatice Nur Yılmaz',
    email: 'hatice@demo.local',
    phone: '+905056860528',
    phone_verified_at: new Date().toISOString(),
    tc_kimlik_no: '10000000146',
    system_role: 'worker',
    is_active: true,
    kvkk_accepted_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
];

export function loadDemoDb(): DemoDatabase {
  const rawStops = (stopsPayload.stops || []) as MasterStop[];
  const rawCorridors = (stopsPayload.corridors || []) as CorridorTemplate[];
  const defaultSupported = rawStops.slice(0, 45).map((s) => s.slug);

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<DemoDatabase>;
      return {
        users: parsed.users || seedUsers,
        factories: parsed.factories || seedFactories,
        hrOrgs: parsed.hrOrgs || seedHrOrgs,
        links: parsed.links || seedLinks,
        stops: parsed.stops && parsed.stops.length > 0 ? parsed.stops : rawStops,
        corridors: parsed.corridors || rawCorridors,
        workers: parsed.workers || seedWorkers,
        supportedStopSlugsByWorkspace: parsed.supportedStopSlugsByWorkspace || {
          'ws-detay-oplog': defaultSupported,
        },
        shuttleRoutes: parsed.shuttleRoutes || seedShuttleRoutes,
        routeTemplates: parsed.routeTemplates || [],
        shiftTemplates: parsed.shiftTemplates || [],
        shiftTrips: parsed.shiftTrips || [],
        memberships: parsed.memberships || seedMemberships,
        shifts: parsed.shifts || seedShifts,
        attendance: parsed.attendance || seedAttendance,
        absences: parsed.absences || [],
        announcements: parsed.announcements || seedAnnouncements,
        stopRequests: parsed.stopRequests || [],
        documents: parsed.documents || [],
      };
    }
  } catch {
    // localStorage erişilemezse seed döndür
  }

  return {
    users: seedUsers,
    factories: seedFactories,
    hrOrgs: seedHrOrgs,
    links: seedLinks,
    stops: rawStops,
    corridors: rawCorridors,
    workers: seedWorkers,
    supportedStopSlugsByWorkspace: { 'ws-detay-oplog': defaultSupported },
    shuttleRoutes: seedShuttleRoutes,
    routeTemplates: [],
    shiftTemplates: [],
    shiftTrips: [],
    memberships: seedMemberships,
    shifts: seedShifts,
    attendance: seedAttendance,
    absences: [],
    announcements: seedAnnouncements,
    stopRequests: [],
    documents: [],
  };
}

export function saveDemoDb(db: DemoDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore quota errors
  }
}
