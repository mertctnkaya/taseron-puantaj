import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { extractCoordsFromMapsUrl } from '@/lib/routeOptimizer';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { loadDemoDb, saveDemoDb, type DemoDatabase } from '@/lib/demoStore';
import {
  createEmptyDb,
  mapCorridors,
  trimTime,
  type DbCorridorTemplateRow,
  type DbCorridorTemplateStopRow,
} from '@/lib/supabaseMappers';
import { trNormalize } from '@/lib/turkishSearch';
import { assertValidOptionalHttpUrl } from '@/lib/urlSafety';
import type {
  CorridorTemplate,
  DocType,
  Factory,
  FactoryHrLink,
  FactoryShift,
  HrMember,
  HrOrganization,
  HrOrgStatus,
  HrRole,
  HrWorkerMembership,
  MasterStop,
  Profile,
  WorkerSummary,
} from '@/types/database';

export interface FounderOrgMembershipItem {
  id: string;
  hr_org_id: string;
  worker_id: string;
  worker_name: string;
  worker_phone: string | null;
  assigned_factory_name: string | null;
  is_currently_active: boolean;
  status: string;
}

interface FounderContextValue {
  factories: Factory[];
  hrOrgs: HrOrganization[];
  links: FactoryHrLink[];
  stops: MasterStop[];
  corridors: CorridorTemplate[];
  workers: WorkerSummary[];
  orgMemberships: FounderOrgMembershipItem[];
  loading: boolean;
  addFactory: (payload: {
    name: string;
    code: string;
    city: string;
    district: string;
    address: string;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
    gate_note: string;
    default_cancel_cutoff_time: string;
    shifts: Array<{ name: string; start_time: string; end_time: string }>;
  }) => Promise<void>;
  updateFactoryLocation: (
    factoryId: string,
    patch: {
      district: string;
      address: string;
      gate_note: string;
      maps_url: string;
      lat: number | null;
      lng: number | null;
    },
  ) => Promise<void>;
  toggleFactoryActive: (factoryId: string) => Promise<void>;
  createHrOrg: (payload: { name: string; invite_code: string; status: HrOrgStatus }) => Promise<void>;
  setHrOrgStatus: (hrOrgId: string, status: HrOrgStatus) => Promise<void>;
  linkHrToFactory: (hrOrgId: string, factoryId: string) => Promise<void>;
  unlinkHrFromFactory: (hrOrgId: string, factoryId: string) => Promise<void>;
  updateHrOrgDetails: (
    hrOrgId: string,
    patch: { name: string; invite_code: string; requested_doc_types: DocType[] },
  ) => Promise<void>;
  addHrOrgMember: (
    hrOrgId: string,
    payload: { email: string; phone: string; role: HrRole },
  ) => Promise<void>;
  updateHrOrgMemberRole: (hrOrgId: string, memberId: string, role: HrRole) => Promise<void>;
  removeHrOrgMember: (hrOrgId: string, memberId: string) => Promise<void>;
  toggleWorkerActive: (workerId: string) => Promise<void>;
  addMasterStop: (payload: {
    canonical_name: string;
    district: string;
    address: string;
    maps_url?: string | null;
    aliasesText: string;
    stop_type: 'specific_stop' | 'general_area';
    notes: string;
  }) => Promise<void>;
  updateMasterStop: (
    slug: string,
    patch: {
      canonical_name: string;
      district: string;
      address: string | null;
      maps_url?: string | null;
      aliases: string[];
      stop_type: 'specific_stop' | 'general_area';
      confidence: 'verified' | 'uncertain';
      is_ambiguous: boolean;
      ambiguity_group: string | null;
      notes: string | null;
    },
  ) => Promise<void>;
  archiveMasterStop: (slug: string) => Promise<void>;
}

interface RawHrMemberRow {
  id: string;
  hr_org_id: string;
  profile_id: string;
  role: HrMember['role'];
  is_active: boolean;
  profiles?: { full_name?: string; phone?: string | null; email?: string | null } | null;
}

interface RawMembershipRow {
  id: string;
  worker_id: string;
  hr_org_id: string;
  assigned_workspace_id: string | null;
  primary_stop_id: string | null;
  is_currently_active: boolean;
  status: HrWorkerMembership['status'];
  joined_at: string;
  profiles?: { full_name?: string; phone?: string | null; email?: string | null } | null;
}

const FounderContext = createContext<FounderContextValue | null>(null);

export function FounderProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DemoDatabase>(() =>
    isSupabaseConfigured ? createEmptyDb() : loadDemoDb(),
  );
  const [loading, setLoading] = useState(isSupabaseConfigured);

  const refreshRemote = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    const sb = supabase;
    const [
      facRes,
      shiftRes,
      orgRes,
      hrMemberRes,
      linkRes,
      stopRes,
      corridorRes,
      corridorStopRes,
      workerProfRes,
      workerMemRes,
    ] = await Promise.all([
      sb.from('factories').select('*').order('created_at', { ascending: false }),
      sb.from('factory_shifts').select('*'),
      sb.from('hr_organizations').select('*').order('created_at', { ascending: false }),
      sb
        .from('hr_members')
        .select('id, hr_org_id, profile_id, role, is_active, profiles(full_name, phone, email)'),
      sb.from('factory_hr_links').select('*'),
      sb
        .from('master_stops')
        .select('*')
        .eq('is_archived', false)
        .order('canonical_name', { ascending: true }),
      sb.from('corridor_templates').select('*'),
      sb.from('corridor_template_stops').select('*').order('stop_order', { ascending: true }),
      sb
        .from('profiles')
        .select('*')
        .eq('system_role', 'worker')
        .order('created_at', { ascending: false }),
      sb
        .from('hr_worker_memberships')
        .select(
          'id, worker_id, hr_org_id, assigned_workspace_id, primary_stop_id, is_currently_active, status, joined_at, profiles(full_name, phone, email)',
        )
        .eq('status', 'active'),
    ]);

    const stops = (stopRes.data || []) as MasterStop[];
    const stopById = new Map<string, MasterStop>();
    for (const s of stops) {
      if (s.id) stopById.set(s.id, s);
    }

    const rawShifts = (shiftRes.data || []) as FactoryShift[];
    const factories = ((facRes.data || []) as Factory[]).map((f) => ({
      ...f,
      default_cancel_cutoff_time: trimTime(f.default_cancel_cutoff_time),
      shifts: rawShifts
        .filter((s) => s.factory_id === f.id)
        .map((s) => ({
          ...s,
          start_time: trimTime(s.start_time),
          end_time: trimTime(s.end_time),
          cancel_cutoff_time: s.cancel_cutoff_time ? trimTime(s.cancel_cutoff_time) : null,
        })),
    }));

    const rawMembers = (hrMemberRes.data || []) as RawHrMemberRow[];
    const hrOrgs = ((orgRes.data || []) as HrOrganization[]).map((org) => ({
      ...org,
      members: rawMembers
        .filter((m) => m.hr_org_id === org.id)
        .map((m) => ({
          id: m.id,
          hr_org_id: m.hr_org_id,
          profile_id: m.profile_id,
          role: m.role,
          is_active: m.is_active,
          full_name: m.profiles?.full_name,
          phone: m.profiles?.phone ?? null,
          email: m.profiles?.email ?? null,
        })),
    }));

    const links = (linkRes.data || []) as FactoryHrLink[];
    const corridors = mapCorridors(
      (corridorRes.data || []) as DbCorridorTemplateRow[],
      (corridorStopRes.data || []) as DbCorridorTemplateStopRow[],
      stopById,
    );

    const rawMemberships = (workerMemRes.data || []) as RawMembershipRow[];
    const orgById = new Map(hrOrgs.map((o) => [o.id, o]));
    const linkById = new Map(links.map((l) => [l.id, l]));
    const facById = new Map(factories.map((f) => [f.id, f]));

    const mappedMemberships: HrWorkerMembership[] = rawMemberships.map((m) => {
      const org = orgById.get(m.hr_org_id);
      const ws = m.assigned_workspace_id ? linkById.get(m.assigned_workspace_id) : undefined;
      const fac = ws ? facById.get(ws.factory_id) : undefined;
      return {
        id: m.id,
        hr_org_id: m.hr_org_id,
        hr_org_name: org?.name,
        worker_id: m.worker_id,
        worker_name: m.profiles?.full_name || 'Çalışan',
        worker_phone: m.profiles?.phone ?? null,
        worker_email: m.profiles?.email ?? null,
        assigned_workspace_id: m.assigned_workspace_id,
        assigned_factory_name: fac?.name || null,
        is_currently_active: m.is_currently_active,
        primary_stop_slug: m.primary_stop_id ? stopById.get(m.primary_stop_id)?.slug || null : null,
        secondary_stop_slug: null,
        custom_stop_text: null,
        assigned_shuttle_route_id: null,
        status: m.status,
        docs_checklist: { kimlik: false, sgk: false, isg: false, saglik: false },
        joined_at: m.joined_at,
      };
    });

    const workers: WorkerSummary[] = ((workerProfRes.data || []) as Profile[]).map((p) => {
      const activeMem =
        rawMemberships.find((m) => m.worker_id === p.id && m.is_currently_active) ||
        rawMemberships.find((m) => m.worker_id === p.id);
      const org = activeMem ? orgById.get(activeMem.hr_org_id) : undefined;
      const ws = activeMem?.assigned_workspace_id
        ? linkById.get(activeMem.assigned_workspace_id)
        : undefined;
      const fac = ws ? facById.get(ws.factory_id) : undefined;
      const stop = activeMem?.primary_stop_id
        ? stopById.get(activeMem.primary_stop_id)
        : undefined;

      return {
        id: p.id,
        full_name: p.full_name,
        phone: p.phone,
        email: p.email,
        bank_name: p.bank_name ?? null,
        iban: p.iban ?? null,
        phone_verified: Boolean(p.phone_verified_at),
        active_hr_name: org?.name || null,
        active_factory_name: fac?.name || null,
        primary_stop_name: stop?.canonical_name || null,
        is_active: p.is_active,
        created_at: p.created_at,
      };
    });

    setDb((prev) => ({
      ...prev,
      factories,
      hrOrgs,
      links,
      stops,
      corridors,
      memberships: mappedMemberships,
      workers,
    }));
    setLoading(false);
  }, []);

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

  async function addFactory(payload: {
    name: string;
    code: string;
    city: string;
    district: string;
    address: string;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
    gate_note: string;
    default_cancel_cutoff_time: string;
    shifts: Array<{ name: string; start_time: string; end_time: string }>;
  }) {
    const cleanCode = payload.code.trim().toUpperCase();
    const cleanMapsUrl = assertValidOptionalHttpUrl(payload.maps_url);
    const extracted = extractCoordsFromMapsUrl(cleanMapsUrl);
    const resolvedLat = payload.lat ?? extracted?.lat ?? null;
    const resolvedLng = payload.lng ?? extracted?.lng ?? null;

    if (isSupabaseConfigured && supabase) {
      const { data: fac, error } = await supabase
        .from('factories')
        .insert({
          name: payload.name.trim(),
          code: cleanCode,
          city: payload.city.trim(),
          district: payload.district.trim(),
          address: payload.address.trim() || null,
          maps_url: cleanMapsUrl,
          lat: resolvedLat,
          lng: resolvedLng,
          gate_note: payload.gate_note.trim() || null,
          default_cancel_cutoff_time: payload.default_cancel_cutoff_time,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);

      let insertedShifts: FactoryShift[] = [];
      if (payload.shifts.length > 0) {
        const { data: shiftRows, error: shiftErr } = await supabase
          .from('factory_shifts')
          .insert(
            payload.shifts.map((s) => ({
              factory_id: fac.id,
              name: s.name,
              start_time: s.start_time,
              end_time: s.end_time,
            })),
          )
          .select('*');
        if (shiftErr) throw new Error(shiftErr.message);
        insertedShifts = ((shiftRows || []) as FactoryShift[]).map((s) => ({
          ...s,
          start_time: trimTime(s.start_time),
          end_time: trimTime(s.end_time),
          cancel_cutoff_time: s.cancel_cutoff_time ? trimTime(s.cancel_cutoff_time) : null,
        }));
      }
      const createdFactory: Factory = {
        ...(fac as Factory),
        default_cancel_cutoff_time: trimTime((fac as Factory).default_cancel_cutoff_time),
        shifts: insertedShifts,
      };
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
      maps_url: cleanMapsUrl,
      lat: resolvedLat,
      lng: resolvedLng,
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

  async function updateFactoryLocation(
    factoryId: string,
    patch: {
      district: string;
      address: string;
      gate_note: string;
      maps_url: string;
      lat: number | null;
      lng: number | null;
    },
  ) {
    const cleanMapsUrl = assertValidOptionalHttpUrl(patch.maps_url);
    const extracted = extractCoordsFromMapsUrl(cleanMapsUrl);
    const resolvedLat = patch.lat ?? extracted?.lat ?? null;
    const resolvedLng = patch.lng ?? extracted?.lng ?? null;
    const cleanDistrict = patch.district.trim() || 'Gebze';
    const cleanAddress = patch.address.trim() || null;
    const cleanGateNote = patch.gate_note.trim() || null;

    if (isSupabaseConfigured && supabase) {
      const { data: fac, error } = await supabase
        .from('factories')
        .update({
          district: cleanDistrict,
          address: cleanAddress,
          gate_note: cleanGateNote,
          maps_url: cleanMapsUrl,
          lat: resolvedLat,
          lng: resolvedLng,
        })
        .eq('id', factoryId)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const updated = fac as Factory;
      setDb((prev) => ({
        ...prev,
        factories: prev.factories.map((f) =>
          f.id === factoryId
            ? {
                ...f,
                ...updated,
                default_cancel_cutoff_time: trimTime(updated.default_cancel_cutoff_time),
              }
            : f,
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      factories: prev.factories.map((f) =>
        f.id === factoryId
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

  async function toggleFactoryActive(factoryId: string) {
    const target = db.factories.find((f) => f.id === factoryId);
    if (!target) return;
    const nextVal = !target.is_active;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('factories')
        .update({ is_active: nextVal })
        .eq('id', factoryId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        factories: prev.factories.map((f) => (f.id === factoryId ? { ...f, is_active: nextVal } : f)),
      }));
      return;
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
      const createdOrg: HrOrganization = { ...(data as HrOrganization), members: [] };
      setDb((prev) => ({ ...prev, hrOrgs: [createdOrg, ...prev.hrOrgs] }));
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
      const { error } = await supabase
        .from('hr_organizations')
        .update({ status })
        .eq('id', hrOrgId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((org) => (org.id === hrOrgId ? { ...org, status } : org)),
      }));
      return;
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
      const { error: orgErr } = await supabase
        .from('hr_organizations')
        .update({ status: 'active' })
        .eq('id', hrOrgId);
      if (orgErr) throw new Error(orgErr.message);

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
      const { error } = await supabase
        .from('factory_hr_links')
        .update({ is_active: false })
        .eq('hr_org_id', hrOrgId)
        .eq('factory_id', factoryId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        links: prev.links.map((l) =>
          l.hr_org_id === hrOrgId && l.factory_id === factoryId ? { ...l, is_active: false } : l,
        ),
      }));
      return;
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
      const { error } = await supabase
        .from('profiles')
        .update({ is_active: nextVal })
        .eq('id', workerId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        workers: prev.workers.map((w) => (w.id === workerId ? { ...w, is_active: nextVal } : w)),
      }));
      return;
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
    maps_url?: string | null;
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
    const cleanName = payload.canonical_name.trim();
    const customMapsUrl = assertValidOptionalHttpUrl(payload.maps_url);
    const cleanMapsUrl =
      customMapsUrl ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName + ' ' + payload.district)}`;

    const newStop: MasterStop = {
      slug,
      canonical_name: cleanName,
      city: 'Kocaeli',
      district: payload.district,
      address: payload.address.trim() || null,
      maps_url: cleanMapsUrl,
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

  async function updateMasterStop(
    slug: string,
    patch: {
      canonical_name: string;
      district: string;
      address: string | null;
      maps_url?: string | null;
      aliases: string[];
      stop_type: 'specific_stop' | 'general_area';
      confidence: 'verified' | 'uncertain';
      is_ambiguous: boolean;
      ambiguity_group: string | null;
      notes: string | null;
    },
  ) {
    const existing = db.stops.find((s) => s.slug === slug);
    const customMapsUrl = assertValidOptionalHttpUrl(patch.maps_url);
    const cleanMapsUrl =
      customMapsUrl ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(patch.canonical_name + ' ' + patch.district)}`;
    const updatedFields = {
      canonical_name: patch.canonical_name,
      district: patch.district,
      address: patch.address,
      aliases: patch.aliases,
      stop_type: patch.stop_type,
      confidence: patch.confidence,
      is_ambiguous: patch.is_ambiguous,
      ambiguity_group: patch.ambiguity_group,
      notes: patch.notes,
      maps_url: cleanMapsUrl,
    };

    if (isSupabaseConfigured && supabase) {
      const query = supabase.from('master_stops').update(updatedFields);
      const { data, error } = await (existing?.id
        ? query.eq('id', existing.id)
        : query.eq('slug', slug)
      )
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        stops: prev.stops.map((s) => (s.slug === slug ? (data as MasterStop) : s)),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      stops: prev.stops.map((s) => (s.slug === slug ? { ...s, ...updatedFields } : s)),
    }));
  }

  async function archiveMasterStop(slug: string) {
    const existing = db.stops.find((s) => s.slug === slug);

    if (isSupabaseConfigured && supabase) {
      const query = supabase.from('master_stops').update({ is_archived: true });
      const { error } = await (existing?.id ? query.eq('id', existing.id) : query.eq('slug', slug));
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        stops: prev.stops.filter((s) => s.slug !== slug),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      stops: prev.stops.filter((s) => s.slug !== slug),
    }));
  }

  async function updateHrOrgDetails(
    hrOrgId: string,
    patch: { name: string; invite_code: string; requested_doc_types: DocType[] },
  ) {
    const cleanPatch = {
      name: patch.name.trim(),
      invite_code: patch.invite_code.trim().toUpperCase(),
      requested_doc_types: patch.requested_doc_types,
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('hr_organizations')
        .update(cleanPatch)
        .eq('id', hrOrgId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((org) => (org.id === hrOrgId ? { ...org, ...cleanPatch } : org)),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) => (org.id === hrOrgId ? { ...org, ...cleanPatch } : org)),
    }));
  }

  async function addHrOrgMember(
    hrOrgId: string,
    payload: { email: string; phone: string; role: HrRole },
  ) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.rpc('add_hr_member_by_contact', {
        p_hr_org_id: hrOrgId,
        p_email: payload.email.trim().toLowerCase() || null,
        p_phone: payload.phone.trim() || null,
        p_role: payload.role,
      });
      if (error) throw new Error(error.message);
      await refreshRemote();
      return;
    }

    const cleanEmail = payload.email.trim().toLowerCase();
    const matchedUser = db.users.find(
      (u) =>
        (cleanEmail && u.email?.toLowerCase() === cleanEmail) ||
        (payload.phone.trim() && u.phone === payload.phone.trim()),
    );
    const newMember: HrMember = {
      id: `hm-${Date.now()}`,
      hr_org_id: hrOrgId,
      profile_id: matchedUser?.id || `hr-prof-${Date.now()}`,
      full_name: matchedUser?.full_name || cleanEmail || payload.phone,
      email: matchedUser?.email || cleanEmail || null,
      phone: matchedUser?.phone || payload.phone.trim() || null,
      role: payload.role,
      is_active: true,
    };
    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) =>
        org.id === hrOrgId ? { ...org, members: [...(org.members || []), newMember] } : org,
      ),
    }));
  }

  async function updateHrOrgMemberRole(hrOrgId: string, memberId: string, role: HrRole) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('hr_members').update({ role }).eq('id', memberId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((org) =>
          org.id !== hrOrgId
            ? org
            : {
                ...org,
                members: (org.members || []).map((m) => (m.id === memberId ? { ...m, role } : m)),
              },
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) =>
        org.id !== hrOrgId
          ? org
          : {
              ...org,
              members: (org.members || []).map((m) => (m.id === memberId ? { ...m, role } : m)),
            },
      ),
    }));
  }

  async function removeHrOrgMember(hrOrgId: string, memberId: string) {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('hr_members').delete().eq('id', memberId);
      if (error) throw new Error(error.message);
      setDb((prev) => ({
        ...prev,
        hrOrgs: prev.hrOrgs.map((org) =>
          org.id !== hrOrgId
            ? org
            : { ...org, members: (org.members || []).filter((m) => m.id !== memberId) },
        ),
      }));
      return;
    }

    commitDemo((prev) => ({
      ...prev,
      hrOrgs: prev.hrOrgs.map((org) =>
        org.id !== hrOrgId
          ? org
          : { ...org, members: (org.members || []).filter((m) => m.id !== memberId) },
      ),
    }));
  }

  const orgMemberships: FounderOrgMembershipItem[] = db.memberships.map((m) => ({
    id: m.id,
    hr_org_id: m.hr_org_id,
    worker_id: m.worker_id,
    worker_name: m.worker_name,
    worker_phone: m.worker_phone,
    assigned_factory_name: m.assigned_factory_name || null,
    is_currently_active: m.is_currently_active,
    status: m.status,
  }));

  return (
    <FounderContext.Provider
      value={{
        factories: db.factories,
        hrOrgs: db.hrOrgs,
        links: db.links,
        stops: db.stops,
        corridors: db.corridors,
        workers: db.workers,
        orgMemberships,
        loading,
        addFactory,
        updateFactoryLocation,
        toggleFactoryActive,
        createHrOrg,
        setHrOrgStatus,
        linkHrToFactory,
        unlinkHrFromFactory,
        updateHrOrgDetails,
        addHrOrgMember,
        updateHrOrgMemberRole,
        removeHrOrgMember,
        toggleWorkerActive,
        addMasterStop,
        updateMasterStop,
        archiveMasterStop,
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
