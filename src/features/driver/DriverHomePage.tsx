import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  Bus,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthContext';
import { toLocalDateIso } from '@/lib/bankUtils';
import { loadDemoDb, saveDemoDb } from '@/lib/demoStore';
import { formatLocalPhone } from '@/lib/phoneUtils';
import { triggerPushEvent } from '@/lib/pushNotifications';
import { buildGoogleMapsRouteLegs } from '@/lib/routeOptimizer';
import { normalizeTrPhone } from '@/lib/smsOtp';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { safeExternalUrl } from '@/lib/urlSafety';
import type { BoardingStatus } from '@/types/database';

const RouteMapModal = lazy(() =>
  import('@/components/ui/RouteMapModal').then((m) => ({ default: m.RouteMapModal })),
);

interface DriverRouteSummary {
  id: string;
  workspace_id: string;
  name: string;
  plate_number: string | null;
  capacity: number;
  driver_name: string | null;
  driver_phone: string | null;
  factory_name: string;
  hr_org_name: string;
}

interface DriverStopItem {
  stop_slug: string;
  stop_name: string;
  stop_order: number;
  pickup_time: string | null;
  address?: string | null;
  maps_url?: string | null;
  lat?: number | null;
  lng?: number | null;
}

interface DriverPassengerItem {
  attendance_id: string;
  worker_name: string;
  worker_phone: string | null;
  stop_slug: string | null;
  stop_name: string;
  stop_address?: string | null;
  stop_maps_url?: string | null;
  boarding_status: BoardingStatus;
}

interface DriverTripItem {
  id: string;
  shift_instance_id: string;
  workspace_id: string;
  route_id: string;
  route_name: string;
  plate_number: string | null;
  factory_name: string;
  factory_address?: string | null;
  factory_maps_url?: string | null;
  factory_lat?: number | null;
  factory_lng?: number | null;
  hr_org_name: string;
  shift_title: string;
  shift_date: string;
  planned_start_time: string;
  planned_end_time: string;
  trip_direction: 'arrival' | 'departure';
  departure_time: string | null;
  driver_delay_minutes?: number | null;
  driver_delay_note?: string | null;
  driver_delay_updated_at?: string | null;
  stops: DriverStopItem[];
  passengers: DriverPassengerItem[];
}

function parseLocalDateTimeMs(dateIso: string, hhmm: string | null | undefined): number | null {
  if (!dateIso || !hhmm) return null;
  const dateParts = dateIso.split('-').map(Number);
  const timeParts = hhmm.split(':').map(Number);
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [y, m, d] = dateParts;
  const [hh, mm] = timeParts;
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function isDriverTripExpired(trip: DriverTripItem, nowMs: number): boolean {
  if (trip.trip_direction === 'arrival') {
    const startMs = parseLocalDateTimeMs(
      trip.shift_date,
      trip.planned_start_time || trip.departure_time,
    );
    if (startMs !== null) {
      return nowMs > startMs + 60 * 60 * 1000;
    }
  } else {
    const startMs = parseLocalDateTimeMs(trip.shift_date, trip.planned_start_time);
    let endMs = parseLocalDateTimeMs(
      trip.shift_date,
      trip.planned_end_time || trip.departure_time,
    );
    if (endMs !== null) {
      if (startMs !== null && endMs <= startMs) {
        endMs += 24 * 60 * 60 * 1000;
      }
      return nowMs > endMs + 2 * 60 * 60 * 1000;
    }
  }
  return trip.shift_date < toLocalDateIso(new Date(nowMs));
}

export function DriverHomePage() {
  const { user } = useAuth();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [routes, setRoutes] = useState<DriverRouteSummary[]>([]);
  const [trips, setTrips] = useState<DriverTripItem[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string>('');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [delayMinutesInput, setDelayMinutesInput] = useState<string>('');
  const [delayNoteInput, setDelayNoteInput] = useState<string>('');
  const [savingDelay, setSavingDelay] = useState<boolean>(false);
  const [routeMapOpen, setRouteMapOpen] = useState(false);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (!user) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('driver_get_my_dashboard');
        if (error) throw new Error(error.message);
        const payload = (data || {}) as {
          routes?: DriverRouteSummary[];
          trips?: DriverTripItem[];
        };
        setRoutes(payload.routes || []);
        setTrips(payload.trips || []);
        return;
      }

      // Demo mod
      const db = loadDemoDb();
      const myNorm = user.phone ? normalizeTrPhone(user.phone) : '';
      const matchedRoutes = db.shuttleRoutes.filter(
        (sr) =>
          sr.is_active &&
          (sr.driver_profile_id === user.id ||
            (myNorm && sr.driver_phone && normalizeTrPhone(sr.driver_phone) === myNorm)),
      );
      const routeIds = new Set(matchedRoutes.map((r) => r.id));
      const linkById = new Map(db.links.map((l) => [l.id, l]));
      const factoryById = new Map(db.factories.map((f) => [f.id, f]));
      const orgById = new Map(db.hrOrgs.map((o) => [o.id, o]));
      const stopBySlug = new Map(db.stops.map((s) => [s.slug, s]));
      const routeById = new Map(matchedRoutes.map((r) => [r.id, r]));

      const demoRoutes: DriverRouteSummary[] = matchedRoutes.map((sr) => {
        const ws = linkById.get(sr.workspace_id);
        const fac = ws ? factoryById.get(ws.factory_id) : undefined;
        const org = ws ? orgById.get(ws.hr_org_id) : undefined;
        return {
          id: sr.id,
          workspace_id: sr.workspace_id,
          name: sr.name,
          plate_number: sr.plate_number,
          capacity: sr.capacity,
          driver_name: sr.driver_name,
          driver_phone: sr.driver_phone,
          factory_name: fac?.name || 'Fabrika',
          hr_org_name: org?.name || 'İK',
        };
      });

      const demoTrips: DriverTripItem[] = (db.shiftTrips || [])
        .filter((t) => t.status === 'published' && routeIds.has(t.route_id))
        .map((t) => {
          const sr = routeById.get(t.route_id)!;
          const ws = linkById.get(t.workspace_id);
          const fac = ws ? factoryById.get(ws.factory_id) : undefined;
          const org = ws ? orgById.get(ws.hr_org_id) : undefined;
          const si = db.shifts.find((s) => s.id === t.shift_instance_id);
          const dir = t.trip_direction || 'arrival';

          const poolShiftIds = new Set(
            dir === 'arrival' && si
              ? db.shifts
                  .filter(
                    (s) =>
                      s.workspace_id === si.workspace_id &&
                      s.shift_date === si.shift_date &&
                      s.planned_start_time === si.planned_start_time,
                  )
                  .map((s) => s.id)
              : [t.shift_instance_id],
          );

          const passengers: DriverPassengerItem[] = db.attendance
            .filter((a) => {
              if (!poolShiftIds.has(a.shift_instance_id) || a.intent_status !== 'coming') {
                return false;
              }
              if (dir === 'departure') return a.departure_shuttle_route_id === t.route_id;
              return a.assigned_shuttle_route_id === t.route_id;
            })
            .map((a) => {
              const st = a.stop_slug ? stopBySlug.get(a.stop_slug) : undefined;
              return {
                attendance_id: a.id,
                worker_name: a.worker_name,
                worker_phone: a.worker_phone,
                stop_slug: a.stop_slug,
                stop_name: st?.canonical_name || a.stop_name || 'Durak Belirtilmedi',
                stop_address: st?.address ?? null,
                stop_maps_url: st?.maps_url ?? null,
                boarding_status: a.boarding_status || 'pending',
              };
            });

          return {
            id: t.id,
            shift_instance_id: t.shift_instance_id,
            workspace_id: t.workspace_id,
            route_id: t.route_id,
            route_name: sr.name,
            plate_number: sr.plate_number,
            factory_name: fac?.name || 'Fabrika',
            factory_address: fac?.address ?? null,
            factory_maps_url: fac?.maps_url ?? null,
            factory_lat: fac?.lat ?? null,
            factory_lng: fac?.lng ?? null,
            hr_org_name: org?.name || 'İK',
            shift_title: si?.title || 'Vardiya',
            shift_date: si?.shift_date || toLocalDateIso(new Date()),
            planned_start_time: si?.planned_start_time || '',
            planned_end_time: si?.actual_end_time || si?.planned_end_time || '',
            trip_direction: dir,
            departure_time: t.departure_time,
            driver_delay_minutes: t.driver_delay_minutes ?? 0,
            driver_delay_note: t.driver_delay_note ?? null,
            driver_delay_updated_at: t.driver_delay_updated_at ?? null,
            stops: t.stops.map((st) => {
              const master = stopBySlug.get(st.stop_slug);
              return {
                stop_slug: st.stop_slug,
                stop_name: master?.canonical_name || st.stop_name,
                stop_order: st.stop_order,
                pickup_time: st.pickup_time,
                address: master?.address ?? null,
                maps_url: master?.maps_url ?? null,
                lat: master?.lat ?? null,
                lng: master?.lng ?? null,
              };
            }),
            passengers,
          };
        })
        .sort(
          (a, b) =>
            a.shift_date.localeCompare(b.shift_date) ||
            a.planned_start_time.localeCompare(b.planned_start_time),
        );

      setRoutes(demoRoutes);
      setTrips(demoTrips);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sefer bilgileri yüklenemedi.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, toast]);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  const todayIso = toLocalDateIso(new Date());
  const nowMs = Date.now();
  const visibleTrips = trips.filter((t) => !isDriverTripExpired(t, nowMs));
  const defaultTrip = visibleTrips[0] || null;
  const activeTrip = visibleTrips.find((t) => t.id === selectedTripId) || defaultTrip;

  useEffect(() => {
    if (!activeTrip) return;
    setDelayMinutesInput(
      activeTrip.driver_delay_minutes && activeTrip.driver_delay_minutes > 0
        ? String(activeTrip.driver_delay_minutes)
        : '',
    );
    setDelayNoteInput(activeTrip.driver_delay_note || '');
  }, [activeTrip?.id, activeTrip?.driver_delay_minutes, activeTrip?.driver_delay_note]);

  async function handleReportDelay(minutes: number, noteText: string) {
    if (savingDelay || !activeTrip) return;
    const clamped = Math.max(0, Math.min(180, Math.round(minutes || 0)));
    const cleanNote = clamped === 0 ? null : noteText.trim() || null;

    setSavingDelay(true);
    try {
      let updatedAt = clamped === 0 ? null : new Date().toISOString();
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('driver_report_trip_delay', {
          p_trip_id: activeTrip.id,
          p_delay_minutes: clamped,
          p_note: cleanNote,
        });
        if (error) throw new Error(error.message);
        const resObj = (data || {}) as { driver_delay_updated_at?: string | null };
        if (resObj.driver_delay_updated_at !== undefined) {
          updatedAt = resObj.driver_delay_updated_at;
        }
      } else {
        const db = loadDemoDb();
        db.shiftTrips = db.shiftTrips.map((tr) =>
          tr.id === activeTrip.id
            ? {
                ...tr,
                driver_delay_minutes: clamped,
                driver_delay_note: cleanNote,
                driver_delay_updated_at: updatedAt,
              }
            : tr,
        );
        saveDemoDb(db);
      }

      setTrips((prev) =>
        prev.map((tr) =>
          tr.id === activeTrip.id
            ? {
                ...tr,
                driver_delay_minutes: clamped,
                driver_delay_note: cleanNote,
                driver_delay_updated_at: updatedAt,
              }
            : tr,
        ),
      );
      setDelayMinutesInput(clamped > 0 ? String(clamped) : '');
      setDelayNoteInput(cleanNote || '');

      if (isSupabaseConfigured && clamped > 0) {
        void triggerPushEvent({
          event: 'driver_delay',
          trip_id: activeTrip.id,
          delay_minutes: clamped,
          note: cleanNote,
        });
      }

      toast.success(
        clamped > 0
          ? `Yolculara +${clamped} dk gecikme duyurusu gönderildi.`
          : 'Gecikme duyurusu temizlendi.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Duyuru gönderilemedi.');
    } finally {
      setSavingDelay(false);
    }
  }

  async function handleMarkBoarding(attendanceId: string, targetStatus: BoardingStatus) {
    if (busyRowId || !activeTrip) return;
    const current = activeTrip.passengers.find((p) => p.attendance_id === attendanceId);
    const nextStatus: BoardingStatus =
      current?.boarding_status === targetStatus ? 'pending' : targetStatus;

    setBusyRowId(attendanceId);
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('driver_mark_boarding', {
          p_attendance_id: attendanceId,
          p_boarding_status: nextStatus,
        });
        if (error) throw new Error(error.message);
      } else {
        const db = loadDemoDb();
        db.attendance = db.attendance.map((a) =>
          a.id === attendanceId ? { ...a, boarding_status: nextStatus } : a,
        );
        saveDemoDb(db);
      }

      setTrips((prev) =>
        prev.map((tr) =>
          tr.id === activeTrip.id
            ? {
                ...tr,
                passengers: tr.passengers.map((p) =>
                  p.attendance_id === attendanceId ? { ...p, boarding_status: nextStatus } : p,
                ),
              }
            : tr,
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Biniş durumu güncellenemedi.');
    } finally {
      setBusyRowId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[240px] items-center justify-center text-base font-semibold text-gray-600">
        Seferler yükleniyor...
      </div>
    );
  }

  const boardedCount = activeTrip
    ? activeTrip.passengers.filter((p) => p.boarding_status === 'boarded').length
    : 0;
  const noShowCount = activeTrip
    ? activeTrip.passengers.filter((p) => p.boarding_status === 'no_show').length
    : 0;
  const pendingCount = activeTrip
    ? activeTrip.passengers.length - boardedCount - noShowCount
    : 0;

  // Yolcuları durak sırasına göre grupla
  const stopGroups: Array<{
    key: string;
    stopName: string;
    pickupTime: string | null;
    address: string | null;
    mapsUrl: string | null;
    passengers: DriverPassengerItem[];
  }> = [];

  if (activeTrip) {
    const usedPassengerIds = new Set<string>();
    const orderedStops = [...activeTrip.stops].sort((a, b) => a.stop_order - b.stop_order);
    for (const st of orderedStops) {
      const matched = activeTrip.passengers.filter((p) => p.stop_slug === st.stop_slug);
      if (matched.length === 0) continue;
      for (const p of matched) usedPassengerIds.add(p.attendance_id);
      stopGroups.push({
        key: `${st.stop_order}-${st.stop_slug}`,
        stopName: st.stop_name,
        pickupTime: st.pickup_time,
        address: st.address || matched[0]?.stop_address || null,
        mapsUrl: st.maps_url || matched[0]?.stop_maps_url || null,
        passengers: matched,
      });
    }

    const leftover = activeTrip.passengers.filter((p) => !usedPassengerIds.has(p.attendance_id));
    if (leftover.length > 0) {
      const extraByStop = new Map<string, DriverPassengerItem[]>();
      for (const p of leftover) {
        const k = p.stop_name || 'Durak Belirtilmedi';
        const list = extraByStop.get(k) || [];
        list.push(p);
        extraByStop.set(k, list);
      }
      for (const [stopName, list] of extraByStop.entries()) {
        stopGroups.push({
          key: `extra-${stopName}`,
          stopName,
          pickupTime: null,
          address: list[0]?.stop_address || null,
          mapsUrl: list[0]?.stop_maps_url || null,
          passengers: list,
        });
      }
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Şoför Sefer Paneli</h1>
          <p className="mt-1 text-sm text-gray-600">
            Adınıza tanımlı araçların durak sırasını, yolcu listesini ve biniş durumunu yönetin.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={refreshing}
          onClick={() => loadDashboard(true)}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Yenileniyor...' : 'Yenile'}</span>
        </Button>
      </div>

      {routes.length === 0 ? (
        <EmptyState
          icon={<Bus className="h-10 w-10" />}
          title="Henüz Adınıza Tanımlı Araç Bulunamadı"
          description={`İK yöneticiniz servis aracı eklerken Şoför Telefonu alanına ${
            formatLocalPhone(user?.phone) || 'kayıtlı telefon numaranızı'
          } yazdığında araçlarınız ve seferleriniz otomatik burada görünür.`}
        />
      ) : (
        <>
          {/* Tanımlı Araçlar Özeti */}
          <div className="flex flex-wrap gap-2">
            {routes.map((rt) => (
              <div
                key={rt.id}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm"
              >
                <Bus className="h-4 w-4 text-slate-700" />
                <span className="font-bold text-gray-900">{rt.name}</span>
                {rt.plate_number ? (
                  <span className="font-mono text-xs font-bold text-gray-700">
                    ({rt.plate_number})
                  </span>
                ) : null}
                <Badge tone="neutral">{rt.factory_name}</Badge>
              </div>
            ))}
          </div>

          {visibleTrips.length === 0 ? (
            <EmptyState
              icon={<Bus className="h-10 w-10" />}
              title="Yayınlanmış Aktif Sefer Yok"
              description="İK yöneticiniz bugünkü veya yarınki vardiyanın servis rotasını yayınladığında yolcu listeniz ve durak saatleriniz burada açılır."
            />
          ) : (
            <>
              {/* Sefer Seçici */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {visibleTrips.map((tr) => {
                  const isSelected = activeTrip?.id === tr.id;
                  const dirLabel = tr.trip_direction === 'departure' ? 'Akşam Dönüş' : 'Sabah Geliş';
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => setSelectedTripId(tr.id)}
                      className={`flex min-h-[56px] cursor-pointer flex-col justify-center rounded-xl border px-4 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold">
                          {tr.shift_date === todayIso ? 'Bugün' : tr.shift_date} • {dirLabel}
                        </span>
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-xs font-bold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {tr.passengers.length} yolcu
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 truncate text-xs ${isSelected ? 'text-slate-200' : 'text-gray-600'}`}
                      >
                        {tr.route_name}
                        {tr.plate_number ? ` (${tr.plate_number})` : ''} • Kalkış:{' '}
                        {tr.departure_time || tr.planned_start_time}
                      </div>
                    </button>
                  );
                })}
              </div>

              {activeTrip ? (
                <>
                  {/* Sefer Özeti & Sayaçlar */}
                  <Card className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-bold text-gray-900">
                            {activeTrip.factory_name} — {activeTrip.route_name}
                          </h2>
                          {activeTrip.plate_number ? (
                            <Badge tone="neutral">{activeTrip.plate_number}</Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-gray-600">
                          {activeTrip.shift_date} • {activeTrip.shift_title} •{' '}
                          {activeTrip.trip_direction === 'departure'
                            ? `Çıkış: ${activeTrip.departure_time || activeTrip.planned_end_time}`
                            : `Kalkış: ${activeTrip.departure_time || activeTrip.planned_start_time}`}
                        </p>
                      </div>
                      {(() => {
                        const legs = buildGoogleMapsRouteLegs({
                          stops: activeTrip.stops,
                          factory: {
                            name: activeTrip.factory_name,
                            address: activeTrip.factory_address,
                            maps_url: activeTrip.factory_maps_url,
                            lat: activeTrip.factory_lat,
                            lng: activeTrip.factory_lng,
                          },
                          direction: activeTrip.trip_direction,
                        });
                        if (activeTrip.stops.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => setRouteMapOpen(true)}
                            >
                              <MapPin className="h-4 w-4 text-slate-700" />
                              <span>Haritada Rotayı Gör ({activeTrip.stops.length} Durak)</span>
                            </Button>
                            {legs.map((leg) => (
                              <a
                                key={leg.label}
                                href={leg.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800"
                              >
                                <Navigation className="h-4 w-4" />
                                <span>{leg.label}</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ))}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2.5">
                        <div className="text-2xl font-extrabold text-green-700">{boardedCount}</div>
                        <div className="text-xs font-bold text-green-900">Alındı</div>
                      </div>
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5">
                        <div className="text-2xl font-extrabold text-red-700">{noShowCount}</div>
                        <div className="text-xs font-bold text-red-900">Binmedi</div>
                      </div>
                      <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
                        <div className="text-2xl font-extrabold text-gray-900">{pendingCount}</div>
                        <div className="text-xs font-bold text-gray-600">Bekleyen</div>
                      </div>
                    </div>

                    {/* Şoför Gecikme Duyurusu */}
                    <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-amber-950">
                          <Clock className="h-4 w-4 text-amber-800" />
                          <span>Geç Kalma Duyurusu (Yolcuların Ekranına Gider)</span>
                        </div>
                        {(activeTrip.driver_delay_minutes ?? 0) > 0 ? (
                          <Badge tone="warning">
                            Yayında: +{activeTrip.driver_delay_minutes} dk gecikme
                          </Badge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {[5, 10, 15, 20].map((m) => (
                          <button
                            key={m}
                            type="button"
                            disabled={savingDelay}
                            onClick={() => void handleReportDelay(m, delayNoteInput)}
                            className="min-h-10 cursor-pointer rounded-lg border border-amber-300 bg-white px-3 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                          >
                            +{m} dk
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          max={180}
                          value={delayMinutesInput}
                          onChange={(e) => setDelayMinutesInput(e.target.value)}
                          placeholder="Dakika (örn. 12)"
                          className="min-h-10 w-32 rounded-lg border border-amber-300 bg-white px-2.5 text-sm font-semibold text-gray-900"
                        />
                        <input
                          type="text"
                          value={delayNoteInput}
                          onChange={(e) => setDelayNoteInput(e.target.value)}
                          placeholder="Kısa not (opsiyonel, örn. trafik var)"
                          className="min-h-10 min-w-[200px] flex-1 rounded-lg border border-amber-300 bg-white px-2.5 text-sm text-gray-900"
                        />
                        <Button
                          type="button"
                          variant="primary"
                          disabled={savingDelay}
                          onClick={() =>
                            void handleReportDelay(Number(delayMinutesInput || 0), delayNoteInput)
                          }
                        >
                          {savingDelay ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                          <span>{savingDelay ? 'Gönderiliyor...' : 'Duyuru Gönder'}</span>
                        </Button>
                        {(activeTrip.driver_delay_minutes ?? 0) > 0 ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={savingDelay}
                            onClick={() => void handleReportDelay(0, '')}
                          >
                            Temizle
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </Card>

                  {/* Durak & Yolcu Listesi */}
                  {stopGroups.length === 0 ? (
                    <Card>
                      <div className="flex items-center gap-2 text-sm text-gray-600">
                        <Users className="h-4 w-4" />
                        <span>Bu sefere henüz atanmış yolcu bulunmuyor.</span>
                      </div>
                    </Card>
                  ) : (
                    <div className="space-y-3">
                      {stopGroups.map((group) => (
                        <Card key={group.key} className="space-y-3 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-200 pb-2.5">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                {group.pickupTime ? (
                                  <span className="rounded-md bg-slate-800 px-2.5 py-1 text-sm font-extrabold text-white">
                                    {group.pickupTime}
                                  </span>
                                ) : null}
                                <h3 className="text-base font-bold text-gray-900">
                                  {group.stopName}
                                </h3>
                              </div>
                              {group.address ? (
                                <p className="mt-1 text-xs text-gray-600">{group.address}</p>
                              ) : null}
                            </div>
                            {safeExternalUrl(group.mapsUrl) ? (
                              <a
                                href={safeExternalUrl(group.mapsUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-bold text-gray-800 hover:bg-gray-50"
                              >
                                <MapPin className="h-3.5 w-3.5" />
                                <span>Harita</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                          </div>

                          <div className="divide-y divide-gray-100">
                            {group.passengers.map((p) => {
                              const isBoarded = p.boarding_status === 'boarded';
                              const isNoShow = p.boarding_status === 'no_show';
                              const rowBusy = busyRowId === p.attendance_id;
                              return (
                                <div
                                  key={p.attendance_id}
                                  className="flex flex-col justify-between gap-3 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center"
                                >
                                  <div>
                                    <div className="text-base font-bold text-gray-900">
                                      {p.worker_name}
                                    </div>
                                    <div className="mt-1">
                                      <PhoneLink phone={p.worker_phone} />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => handleMarkBoarding(p.attendance_id, 'boarded')}
                                      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-bold transition-colors disabled:opacity-50 ${
                                        isBoarded
                                          ? 'border-green-700 bg-green-700 text-white'
                                          : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
                                      }`}
                                    >
                                      <CheckCircle2 className="h-4 w-4" />
                                      <span>Aldım</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => handleMarkBoarding(p.attendance_id, 'no_show')}
                                      className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-bold transition-colors disabled:opacity-50 ${
                                        isNoShow
                                          ? 'border-red-700 bg-red-700 text-white'
                                          : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
                                      }`}
                                    >
                                      <XCircle className="h-4 w-4" />
                                      <span>Binmedi</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </Card>
                      ))}
                    </div>
                  )}
                </>
              ) : null}
            </>
          )}
        </>
      )}

      {routeMapOpen && activeTrip ? (
        <Suspense fallback={null}>
          <RouteMapModal
            open={routeMapOpen}
            title={`${activeTrip.factory_name} — ${activeTrip.route_name}`}
            onClose={() => setRouteMapOpen(false)}
            stops={activeTrip.stops.map((st) => ({
              stop_slug: st.stop_slug,
              stop_name: st.stop_name,
              pickup_time: st.pickup_time,
              address: st.address,
              maps_url: st.maps_url,
              lat: st.lat,
              lng: st.lng,
              passengerCount: activeTrip.passengers.filter((p) => p.stop_slug === st.stop_slug)
                .length,
            }))}
            factory={{
              name: activeTrip.factory_name,
              address: activeTrip.factory_address,
              maps_url: activeTrip.factory_maps_url,
              lat: activeTrip.factory_lat,
              lng: activeTrip.factory_lng,
            }}
            direction={activeTrip.trip_direction}
            legs={buildGoogleMapsRouteLegs({
              stops: activeTrip.stops,
              factory: {
                name: activeTrip.factory_name,
                address: activeTrip.factory_address,
                maps_url: activeTrip.factory_maps_url,
                lat: activeTrip.factory_lat,
                lng: activeTrip.factory_lng,
              },
              direction: activeTrip.trip_direction,
            })}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
