import stopsPayload from '@/data/masterStops.json';
import type {
  CorridorTemplate,
  Factory,
  FactoryHrLink,
  HrOrganization,
  MasterStop,
  Profile,
  WorkerSummary,
} from '@/types/database';

const STORAGE_KEY = 'taseron_puantaj_demo_v1';

export interface DemoDatabase {
  users: Array<Profile & { password?: string }>;
  factories: Factory[];
  hrOrgs: HrOrganization[];
  links: FactoryHrLink[];
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  workers: WorkerSummary[];
}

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

const seedWorkers: WorkerSummary[] = [
  {
    id: 'w-1',
    full_name: 'Hatice Nur Yılmaz',
    phone: '+905056860528',
    email: 'hatice@demo.local',
    phone_verified: true,
    active_hr_name: 'Detay İnsan Kaynakları',
    active_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    primary_stop_name: 'Gebze Teknik Üniversitesi (GTÜ)',
    is_active: true,
    created_at: new Date().toISOString(),
  },
  {
    id: 'w-2',
    full_name: 'Muhammed Ali Yıldırım',
    phone: '+905511929065',
    email: 'muhammed@demo.local',
    phone_verified: true,
    active_hr_name: 'Detay İnsan Kaynakları',
    active_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    primary_stop_name: 'Barış Mahallesi',
    is_active: true,
    created_at: new Date().toISOString(),
  },
  {
    id: 'w-3',
    full_name: 'Gülşah Topaloğlu',
    phone: '+905015380788',
    email: 'gulsah@demo.local',
    phone_verified: true,
    active_hr_name: 'Detay İnsan Kaynakları',
    active_factory_name: 'OPLOG Şekerpınar Lojistik Merkezi',
    primary_stop_name: 'Darıca İstasyon Shell',
    is_active: true,
    created_at: new Date().toISOString(),
  },
];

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
    tc_kimlik_no: null,
    system_role: 'worker',
    is_active: true,
    kvkk_accepted_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
];

export function loadDemoDb(): DemoDatabase {
  const rawStops = (stopsPayload.stops || []) as MasterStop[];
  const rawCorridors = (stopsPayload.corridors || []) as CorridorTemplate[];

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
  };
}

export function saveDemoDb(db: DemoDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore quota errors
  }
}
