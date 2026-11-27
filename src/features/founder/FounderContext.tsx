import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import { trNormalize } from '@/lib/turkishSearch';
import type {
  CorridorTemplate,
  Factory,
  FactoryHrLink,
  FactoryShift,
  HrOrganization,
  HrOrgStatus,
  MasterStop,
  WorkerSummary,
} from '@/types/database';

interface FounderContextValue {
  factories: Factory[];
  hrOrgs: HrOrganization[];
  links: FactoryHrLink[];
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  workers: WorkerSummary[];
  loading: boolean;
  addFactory: (payload: {
    name: string;
    code: string;
    city: string;
    district: string;
    address: string;
    gate_note: string;
    default_cancel_cutoff_time: string;
    shifts: Array<{ name: string; start_time: string; end_time: string }>;
  }) => Promise<void>;
  toggleFactoryActive: (factoryId: string) => Promise<void>;
  createHrOrg: (payload: { name: string; invite_code: string; status: HrOrgStatus }) => Promise<void>;
  setHrOrgStatus: (hrOrgId: string, status: HrOrgStatus) => Promise<void>;
  linkHrToFactory: (hrOrgId: string, factoryId: string) => Promise<void>;
  unlinkHrFromFactory: (hrOrgId: string, factoryId: string) => Promise<void>;
  toggleWorkerActive: (workerId: string) => Promise<void>;
  addMasterStop: (payload: {
    canonical_name: string;
    district: string;
    address: string;
    aliasesText: string;
    stop_type: 'specific_stop' | 'general_area';
    notes: string;
  }) => Promise<void>;
}

const FounderContext = createContext<FounderContextValue | null>(null);

export function FounderProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DemoDatabase>(() => loadDemoDb());
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    async function fetchRemote() {
      const sb = supabase!;
      const [facRes, shiftRes, orgRes, linkRes, stopRes] = await Promise.all([
        sb.from('factories').select('*').order('created_at', { ascending: false }),
        sb.from('factory_shifts').select('*'),
        sb.from('hr_organizations').select('*').order('created_at', { ascending: false }),
        sb.from('factory_hr_links').select('*'),
        sb.from('master_stops').select('*').eq('is_archived', false).order('unique_worker_count', { ascending: false }),
      ]);

      if (!active) return;
      const shifts = (shiftRes.data || []) as FactoryShift[];
      const factories = ((facRes.data || []) as Factory[]).map((f) => ({
        ...f,
        shifts: shifts.filter((s) => s.factory_id === f.id),
      }));

      setDb((prev) => ({
        ...prev,
        factories: factories.length > 0 ? factories : prev.factories,
        hrOrgs: (orgRes.data as HrOrganization[]) || prev.hrOrgs,
        links: (linkRes.data as FactoryHrLink[]) || prev.links,
        stops: stopRes.data && stopRes.data.length > 0 ? (stopRes.data as MasterStop[]) : prev.stops,
      }));
      setLoading(false);
    }

    fetchRemote();
    return () => {
      active = false;
    };
  }, []);

  function commitDemo(updater: (prev: DemoDatabase) => DemoDatabase) {
    setDb((prev) => {
      const next = updater(prev);
      saveDemoDb(next);
      return next;
    });
  }

  async function addFactory(payload: {
    name: string;
    code: string;
    city: string;
    district: string;
    address: string;
    gate_note: string;
    default_cancel_cutoff_time: string;
    shifts: Array<{ name: string; start_time: string; end_time: string }>;
  }) {
    const cleanCode = payload.code.trim().toUpperCase();
    if (isSupabaseConfigured && supabase) {
      const { data: fac, error } = await supabase
        .from('factories')
        .insert({
          name: payload.name.trim(),
          code: cleanCode,
          city: payload.city.trim(),
          district: payload.district.trim(),
          address: payload.address.trim() || null,
          gate_note: payload.gate_note.trim() || null,
          default_cancel_cutoff_time: payload.default_cancel_cutoff_time,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);

      if (payload.shifts.length > 0) {
        await supabase.from('factory_shifts').insert(
          payload.shifts.map((s) => ({
            factory_id: fac.id,
            name: s.name,
            start_time: s.start_time,
            end_time: s.end_time,
          })),
        );
      }
      const createdFactory: Factory = { ...(fac as Factory), shifts: [] };
      setDb((prev) => ({ ...prev, factories: [createdFactory, ...prev.factories] }));
      return;
    }

    const factoryId = `fac-${Date.now()}`;
    const newFactory: Factory = {
      id: factoryId,
      code: cleanCode,
      name: payload.name.trim(),
      city: payload.city.trim(),
      district: payload.district.trim(),
      address: payload.address.trim() || null,
      maps_url: null,
      gate_note: payload.gate_note.trim() || null,
      default_cancel_cutoff_time: payload.default_cancel_cutoff_time,
      is_active: true,
      created_at: new Date().toISOString(),
      shifts: payload.shifts.map((s, idx) => ({
        id: `sh-${Date.now()}-${idx}`,
        factory_id: factoryId,
        name: s.name,
        start_time: s.start_time,
        end_time: s.end_time,
        cancel_cutoff_time: payload.default_cancel_cutoff_time,
        is_active: true,
      })),
    };
    commitDemo((prev) => ({ ...prev, factories: [newFactory, ...prev.factories] }));
  }

  async function toggleFactoryActive(factoryId: string) {
    const target = db.factories.find((f) => f.id === factoryId);
    if (!target) return;
    const nextVal = !target.is_active;

    if (isSupabaseConfigured && supabase) {
      await supabase.from('factories').update({ is_active: nextVal }).eq('id', factoryId);
    }
    commitDemo((prev) => ({
      ...prev,
      factories: prev.factories.map((f) => (f.id === factoryId ? { ...f, is_active: nextVal } : f)),
    }));
  }

  async function createHrOrg(payload: { name: string; invite_code: string; status: HrOrgStatus }) {
    const cleanCode = payload.invite_code.trim().toUpperCase();
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('hr_organizations')
        .insert({ name: payload.name.trim(), invite_code: cleanCode, status: payload.status })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      setDb((prev) => ({ ...prev, hrOrgs: [data as HrOrganization, ...prev.hrOrgs] }));
      return;
    }

    const newOrg: HrOrganization = {
      id: `hr-org-${Date.now()}`,
      name: payload.name.trim(),
      invite_code: cleanCode,
      requested_doc_types: ['kimlik_on', 'adli_sicil'],
      status: payload.status,
      created_at: new Date().toISOString(),
      members: [],
    };
    commitDemo((prev) => ({ ...prev, hrOrgs: [newOrg, ...prev.hrOrgs] }));
  }

  async function setHrOrgStatus(hrOrgId: string, status: HrOrgStatus) {
    if (isSupabaseConfigured && supabase) {
      await supabase.from('hr_organizations').update({ status }).eq('id', hrOrgId);
    }
    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) => (org.id === hrOrgId ? { ...org, status } : org)),
    }));
  }

  async function linkHrToFactory(hrOrgId: string, factoryId: string) {
    const existing = db.links.find((l) => l.hr_org_id === hrOrgId && l.factory_id === factoryId);
    if (existing && existing.is_active) return;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('factory_hr_links')
        .upsert(
          { factory_id: factoryId, hr_org_id: hrOrgId, is_active: true },
          { onConflict: 'factory_id,hr_org_id' },
        )
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      await supabase.from('hr_organizations').update({ status: 'active' }).eq('id', hrOrgId);
      setDb((prev) => ({
        ...prev,
        links: [
          ...prev.links.filter((l) => !(l.hr_org_id === hrOrgId && l.factory_id === factoryId)),
          data as FactoryHrLink,
        ],
        hrOrgs: prev.hrOrgs.map((o) => (o.id === hrOrgId ? { ...o, status: 'active' } : o)),
      }));
      return;
    }

    const newLink: FactoryHrLink = {
      id: `ws-${Date.now()}`,
      factory_id: factoryId,
      hr_org_id: hrOrgId,
      is_active: true,
      chat_enabled: true,
      chat_auto_close_time: '22:00',
      created_at: new Date().toISOString(),
    };
    commitDemo((prev) => ({
      ...prev,
      links: [
        ...prev.links.filter((l) => !(l.hr_org_id === hrOrgId && l.factory_id === factoryId)),
        newLink,
      ],
      hrOrgs: prev.hrOrgs.map((o) => (o.id === hrOrgId ? { ...o, status: 'active' } : o)),
    }));
  }

  async function unlinkHrFromFactory(hrOrgId: string, factoryId: string) {
    if (isSupabaseConfigured && supabase) {
      await supabase
        .from('factory_hr_links')
        .update({ is_active: false })
        .eq('hr_org_id', hrOrgId)
        .eq('factory_id', factoryId);
    }
    commitDemo((prev) => ({
      ...prev,
      links: prev.links.map((l) =>
        l.hr_org_id === hrOrgId && l.factory_id === factoryId ? { ...l, is_active: false } : l,
      ),
    }));
  }

  async function toggleWorkerActive(workerId: string) {
    const target = db.workers.find((w) => w.id === workerId);
    if (!target) return;
    const nextVal = !target.is_active;
    if (isSupabaseConfigured && supabase) {
      await supabase.from('profiles').update({ is_active: nextVal }).eq('id', workerId);
    }
    commitDemo((prev) => ({
      ...prev,
      workers: prev.workers.map((w) => (w.id === workerId ? { ...w, is_active: nextVal } : w)),
    }));
  }

  async function addMasterStop(payload: {
    canonical_name: string;
    district: string;
    address: string;
    aliasesText: string;
    stop_type: 'specific_stop' | 'general_area';
    notes: string;
  }) {
    const aliases = payload.aliasesText
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const norm = trNormalize(payload.canonical_name);
    if (norm && !aliases.includes(norm)) aliases.push(norm);
    const slug = `${norm.replace(/\s+/g, '_')}_${Date.now().toString().slice(-4)}`;

    const newStop: MasterStop = {
      slug,
      canonical_name: payload.canonical_name.trim(),
      city: 'Kocaeli',
      district: payload.district,
      address: payload.address.trim() || null,
      maps_url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(payload.canonical_name + ' ' + payload.district)}`,
      aliases,
      unique_worker_count: 0,
      stop_type: payload.stop_type,
      confidence: 'verified',
      is_ambiguous: payload.stop_type === 'general_area',
      ambiguity_group: payload.stop_type === 'general_area' ? 'Genel Bölge' : null,
      default_corridor: null,
      notes: payload.notes.trim() || null,
    };

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.from('master_stops').insert(newStop).select('*').single();
      if (error) throw new Error(error.message);
      setDb((prev) => ({ ...prev, stops: [data as MasterStop, ...prev.stops] }));
      return;
    }

    commitDemo((prev) => ({ ...prev, stops: [newStop, ...prev.stops] }));
  }

  return (
    <FounderContext.Provider
      value={{
        factories: db.factories,
        hrOrgs: db.hrOrgs,
        links: db.links,
        stops: db.stops,
        corridors: db.corridors,
        workers: db.workers,
        loading,
        addFactory,
        toggleFactoryActive,
        createHrOrg,
        setHrOrgStatus,
        linkHrToFactory,
        unlinkHrFromFactory,
        toggleWorkerActive,
        addMasterStop,
      }}
    >
      {children}
    </FounderContext.Provider>
  );
}

export function useFounder() {
  const ctx = useContext(FounderContext);
  if (!ctx) throw new Error('useFounder must be used inside FounderProvider');
  return ctx;
}
