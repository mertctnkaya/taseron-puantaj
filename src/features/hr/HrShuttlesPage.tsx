import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BookmarkPlus,
  Bus,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { useToast } from '@/components/ui/Toast';
import { useHr } from '@/features/hr/HrContext';
import { getShiftTimePhase } from '@/lib/bankUtils';
import { geocodeStopWithGooglePlaces, isGooglePlacesConfigured } from '@/lib/placesApi';
import {
  buildGoogleMapsRouteLegs,
  extractCoordsFromMapsUrl,
  hasExactStopCoords,
  insertStopAtBestPosition,
  optimizeShuttleRoute,
  reverseAndRetimeShuttleRoute,
} from '@/lib/routeOptimizer';
import {
  buildShuttlePassengers,
  exportShuttleExcel,
  formatShuttleWhatsAppText,
} from '@/lib/exportUtils';
import { compareStopsByDistrict, searchMasterStops } from '@/lib/turkishSearch';
import type { MasterStop, ShiftShuttleTrip, ShuttleRoute, TripStopItem } from '@/types/database';

const RouteMapModal = lazy(() =>
  import('@/components/ui/RouteMapModal').then((m) => ({ default: m.RouteMapModal })),
);

function toLocalDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateIso(d);
}

function formatShiftOptionPrefix(iso: string, todayIso: string): string {
  if (iso === todayIso) return 'Bugün';
  if (iso === shiftIsoDate(todayIso, 1)) return 'Yarın';
  if (iso === shiftIsoDate(todayIso, -1)) return 'Dün';
  return iso;
}

function addMinutesToTime(hhmm: string, addMinutes: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const total = ((h * 60 + m + addMinutes) % 1440 + 1440) % 1440;
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

function buildRouteViewForExport(route: ShuttleRoute, trip: ShiftShuttleTrip): ShuttleRoute {
  return {
    ...route,
    stops: trip.stops.map((ts, idx) => ({
      id: `${trip.id}-${idx}`,
      route_id: route.id,
      stop_slug: ts.stop_slug,
      stop_name: ts.stop_name,
      stop_order: idx + 1,
      pickup_time: ts.pickup_time,
    })),
  };
}

export function HrShuttlesPage() {
  const toast = useToast();
  const {
    activeFactory,
    stops,
    supportedStopSlugs,
    shuttleRoutes,
    routeTemplates,
    shiftTrips,
    shifts,
    attendance,
    canManageConfig,
    createShuttleRoute,
    updateShuttleRoute,
    toggleSupportedStop,
    upsertMasterStop,
    upsertShiftTrip,
    updateShiftTrip,
    deleteShiftTrip,
    copyTripsFromShift,
    saveRouteTemplate,
    deleteRouteTemplate,
    autoAssignShiftPassengers,
    updateAttendanceRecord,
  } = useHr();

  const todayIso = toLocalDateIso(new Date());
  const tomorrowIso = shiftIsoDate(todayIso, 1);
  const factoryHasCoords = Boolean(
    (activeFactory?.lat != null && activeFactory?.lng != null) ||
      extractCoordsFromMapsUrl(activeFactory?.maps_url),
  );

  const [tab, setTab] = useState<'trips' | 'fleet' | 'stops'>('trips');
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [showPastShifts, setShowPastShifts] = useState<boolean>(false);
  const [tripDirection, setTripDirection] = useState<'arrival' | 'departure'>('arrival');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [earlyArrivalInput, setEarlyArrivalInput] = useState<string>('15');
  const earlyArrivalMin =
    earlyArrivalInput.trim() === ''
      ? 0
      : Math.max(0, Math.min(120, Number(earlyArrivalInput) || 0));
  const [intervalInputByTrip, setIntervalInputByTrip] = useState<Record<string, string>>({});
  const [startStopByTrip, setStartStopByTrip] = useState<Record<string, string>>({});
  const [routeMetricsByTrip, setRouteMetricsByTrip] = useState<
    Record<
      string,
      {
        totalMinutes: number;
        totalKm: number;
        targetArrivalTime: string | null;
        source: 'osrm' | 'estimated';
      }
    >
  >({});

  // Yeni / düzenle araç modalı
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [routeName, setRouteName] = useState('');
  const [plate, setPlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [capacity, setCapacity] = useState('19');
  const [serviceDistricts, setServiceDistricts] = useState<string[]>([]);

  // Vardiya seferine araç ekleme modalı
  const [addTripOpen, setAddTripOpen] = useState(false);
  const [tripRouteId, setTripRouteId] = useState('');
  const [tripTemplateId, setTripTemplateId] = useState('');
  const [tripDeparture, setTripDeparture] = useState('08:30');
  const [tripInterval, setTripInterval] = useState('5');

  // Şablon olarak kaydet modalı
  const [saveTplTrip, setSaveTplTrip] = useState<ShiftShuttleTrip | null>(null);
  const [tplName, setTplName] = useState('');

  // Önceki vardiyadan kopyalama modalı
  const [copyOpen, setCopyOpen] = useState(false);
  const [copySourceShiftId, setCopySourceShiftId] = useState('');

  // Desteklenen durak arama ve düzenleme
  const [stopQuery, setStopQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('Tümü');
  const [onlyAmbiguousStops, setOnlyAmbiguousStops] = useState(false);
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [editingMasterStop, setEditingMasterStop] = useState<MasterStop | null>(null);
  const [stopNameInput, setStopNameInput] = useState('');
  const [stopDistrictInput, setStopDistrictInput] = useState('Gebze');
  const [stopAddressInput, setStopAddressInput] = useState('');
  const [stopMapsInput, setStopMapsInput] = useState('');
  const [stopLatInput, setStopLatInput] = useState<number | null>(null);
  const [stopLngInput, setStopLngInput] = useState<number | null>(null);
  const [mapModalTrip, setMapModalTrip] = useState<ShiftShuttleTrip | null>(null);
  const [stopAliasesInput, setStopAliasesInput] = useState('');
  const [stopAmbiguousInput, setStopAmbiguousInput] = useState(false);
  const [backfillProgress, setBackfillProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const missingCoordStops = stops.filter((s) => !hasExactStopCoords(s));

  const availableDistricts = Array.from(
    new Set(
      stops
        .map((s) => s.district?.trim())
        .filter((d): d is string => Boolean(d) && d !== 'Belirsiz'),
    ),
  ).sort((a, b) => a.localeCompare(b, 'tr'));

  const isShiftPlanable = (s: (typeof shifts)[number]) =>
    s.status !== 'closed' && s.status !== 'locked' && getShiftTimePhase(s) !== 'ended';

  const upcomingShifts = shifts
    .filter(isShiftPlanable)
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.planned_start_time.localeCompare(b.planned_start_time),
    );
  const pastShifts = shifts
    .filter((s) => !isShiftPlanable(s))
    .sort(
      (a, b) =>
        b.shift_date.localeCompare(a.shift_date) ||
        b.planned_start_time.localeCompare(a.planned_start_time),
    );
  const todayFirstShift = upcomingShifts.find((s) => s.shift_date === todayIso) || null;
  const tomorrowFirstShift = upcomingShifts.find((s) => s.shift_date === tomorrowIso) || null;
  const hasOnlyEndedTodayShifts =
    !todayFirstShift && shifts.some((s) => s.shift_date === todayIso);
  const defaultShift = upcomingShifts[0] || pastShifts[0];
  const activeShift = shifts.find((s) => s.id === selectedShiftId) || defaultShift;
  const activeShiftEndedOrClosed = activeShift ? !isShiftPlanable(activeShift) : false;
  const canEditActiveTrips =
    canManageConfig && Boolean(activeShift) && !activeShiftEndedOrClosed;
  const siblingArrivalShifts = activeShift
    ? shifts.filter(
        (s) =>
          s.shift_date === activeShift.shift_date &&
          s.planned_start_time === activeShift.planned_start_time,
      )
    : [];
  const arrivalPoolShiftIds = siblingArrivalShifts.map((s) => s.id);
  const arrivalPoolSet = new Set(arrivalPoolShiftIds);

  const activeShiftTrips = activeShift
    ? shiftTrips.filter(
        (t) =>
          t.shift_instance_id === activeShift.id &&
          (t.trip_direction || 'arrival') === tripDirection,
      )
    : [];

  const comingRecords = activeShift
    ? attendance.filter((a) => {
        if (a.intent_status !== 'coming') return false;
        return tripDirection === 'arrival'
          ? arrivalPoolSet.has(a.shift_instance_id)
          : a.shift_instance_id === activeShift.id;
      })
    : [];

  const getAssignedRouteId = (rec: (typeof comingRecords)[number]) =>
    tripDirection === 'departure'
      ? rec.departure_shuttle_route_id || null
      : rec.assigned_shuttle_route_id;

  const tripRouteIds = new Set(activeShiftTrips.map((t) => t.route_id));
  const availableRoutesForTrip = shuttleRoutes.filter((r) => !tripRouteIds.has(r.id));
  const unassignedComing = comingRecords.filter((r) => {
    const rid = getAssignedRouteId(r);
    return !rid || !tripRouteIds.has(rid);
  });

  const shiftsWithTrips = [...shifts]
    .filter(
      (s) =>
        s.id !== activeShift?.id &&
        shiftTrips.some(
          (t) =>
            t.shift_instance_id === s.id && (t.trip_direction || 'arrival') === tripDirection,
        ),
    )
    .sort((a, b) => b.shift_date.localeCompare(a.shift_date));

  const morningArrivalTrips = activeShift
    ? shiftTrips.filter(
        (t) =>
          arrivalPoolSet.has(t.shift_instance_id) &&
          (t.trip_direction || 'arrival') === 'arrival',
      )
    : [];

  const step1Done = activeShiftTrips.length > 0;
  const step2Done = step1Done && unassignedComing.length === 0;
  const step3Done = step1Done && activeShiftTrips.every((t) => t.status === 'published');

  const supportedSet = new Set(supportedStopSlugs);
  const filteredStops = searchMasterStops(stops, stopQuery, districtFilter);

  function toggleVehicleDistrict(d: string) {
    setServiceDistricts((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
    );
  }

  function openCreateVehicleModal() {
    setEditingRouteId(null);
    setRouteName('');
    setPlate('');
    setDriverName('');
    setDriverPhone('');
    setCapacity('19');
    setServiceDistricts([]);
    setVehicleOpen(true);
  }

  function openEditVehicleModal(route: ShuttleRoute) {
    setEditingRouteId(route.id);
    setRouteName(route.name);
    setPlate(route.plate_number || '');
    setDriverName(route.driver_name || '');
    setDriverPhone(route.driver_phone || '');
    setCapacity(String(route.capacity || 19));
    setServiceDistricts(route.service_districts || []);
    setVehicleOpen(true);
  }

  async function handleSaveVehicle(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('create-vehicle');
    try {
      if (editingRouteId) {
        await updateShuttleRoute(editingRouteId, {
          name: routeName,
          plate_number: plate,
          driver_name: driverName,
          driver_phone: driverPhone,
          capacity: Number(capacity) || 19,
          service_districts: serviceDistricts,
        });
        toast.success('Araç ve şoför bilgileri güncellendi.');
      } else {
        await createShuttleRoute({
          name: routeName,
          plate_number: plate,
          driver_name: driverName,
          driver_phone: driverPhone,
          capacity: Number(capacity) || 19,
          service_districts: serviceDistricts,
        });
        toast.success('Araç havuzunuza yeni servis eklendi.');
      }
      setVehicleOpen(false);
      setEditingRouteId(null);
      setRouteName('');
      setPlate('');
      setDriverName('');
      setDriverPhone('');
      setCapacity('19');
      setServiceDistricts([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Servis aracı kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddVehicleToShift(e: FormEvent) {
    e.preventDefault();
    if (!activeShift || !tripRouteId || busyAction) return;
    setBusyAction('add-trip');
    try {
      const tpl = tripTemplateId
        ? routeTemplates.find((t) => t.id === tripTemplateId)
        : undefined;

      // Yolcular arasında bu araca atanmış olanların duraklarını topla (şablon yoksa)
      const assignedPassengers = comingRecords.filter(
        (r) => getAssignedRouteId(r) === tripRouteId,
      );
      const passengerStopsMap = new Map<string, TripStopItem>();
      assignedPassengers.forEach((p, idx) => {
        if (!p.stop_slug || passengerStopsMap.has(p.stop_slug)) return;
        passengerStopsMap.set(p.stop_slug, {
          stop_slug: p.stop_slug,
          master_stop_id: stops.find((st) => st.slug === p.stop_slug)?.id || null,
          stop_name: p.stop_name || p.stop_slug,
          stop_order: idx + 1,
          pickup_time: null,
        });
      });

      const initialStops = tpl
        ? tpl.stops.map((st, idx) => ({ ...st, stop_order: idx + 1 }))
        : Array.from(passengerStopsMap.values());

      await upsertShiftTrip({
        shift_instance_id: activeShift.id,
        route_id: tripRouteId,
        trip_direction: tripDirection,
        stops: initialStops,
        departure_time: tripDeparture || null,
        interval_minutes: Number(tripInterval) || 5,
        status: 'draft',
      });
      toast.success('Araç bu vardiyanın taslak sefer planına eklendi.');
      setAddTripOpen(false);
      setTripRouteId('');
      setTripTemplateId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sefer eklenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleQuickAddVehicle(routeId: string) {
    if (!activeShift || !routeId || busyAction) return;
    setBusyAction(`quick-add-${routeId}`);
    try {
      const assignedPassengers = comingRecords.filter((r) => getAssignedRouteId(r) === routeId);
      const stopMap = new Map<string, TripStopItem>();
      assignedPassengers.forEach((p, idx) => {
        if (!p.stop_slug || stopMap.has(p.stop_slug)) return;
        stopMap.set(p.stop_slug, {
          stop_slug: p.stop_slug,
          master_stop_id: stops.find((st) => st.slug === p.stop_slug)?.id || null,
          stop_name: p.stop_name || p.stop_slug,
          stop_order: idx + 1,
          pickup_time: null,
        });
      });

      const defaultTime =
        tripDirection === 'departure'
          ? activeShift.actual_end_time || activeShift.planned_end_time
          : '08:30';

      await upsertShiftTrip({
        shift_instance_id: activeShift.id,
        route_id: routeId,
        trip_direction: tripDirection,
        stops: Array.from(stopMap.values()),
        departure_time: defaultTime,
        interval_minutes: 5,
        status: 'draft',
      });
      toast.success('Araç taslak sefere eklendi. Şimdi yolcuları dağıtabilirsiniz.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Araç sefere eklenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyMorningToDeparture() {
    if (!activeShift || tripDirection !== 'departure' || morningArrivalTrips.length === 0 || busyAction) {
      return;
    }
    setBusyAction('copy-morning');
    try {
      const seenRouteIds = new Set<string>();
      const exitTime = activeShift.actual_end_time || activeShift.planned_end_time;
      for (const mTrip of morningArrivalTrips) {
        if (seenRouteIds.has(mTrip.route_id)) continue;
        seenRouteIds.add(mTrip.route_id);
        await upsertShiftTrip({
          shift_instance_id: activeShift.id,
          route_id: mTrip.route_id,
          trip_direction: 'departure',
          stops: [...mTrip.stops].reverse().map((st, idx) => ({
            ...st,
            stop_order: idx + 1,
            pickup_time: null,
          })),
          departure_time: exitTime,
          interval_minutes: mTrip.interval_minutes || 5,
          status: 'draft',
        });
      }
      toast.success('Sabah geliş araçları dönüş planına taslak olarak eklendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Araçlar kopyalanamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAutoDistribute() {
    if (!activeShift || busyAction) return;
    if (activeShiftTrips.length === 0) {
      toast.warning('Önce vardiyaya çıkacak en az 1 araç ekleyin.');
      return;
    }
    setBusyAction('auto-distribute');
    try {
      const count = await autoAssignShiftPassengers(
        activeShift.id,
        tripDirection,
        tripDirection === 'arrival' ? arrivalPoolShiftIds : undefined,
      );
      toast.success(`${count} çalışan taslak sefer araçlarına yarı-otomatik dağıtıldı.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Otomatik dağıtım başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAssignPassenger(recordId: string, routeId: string, trip?: ShiftShuttleTrip) {
    try {
      await updateAttendanceRecord(
        recordId,
        tripDirection === 'departure'
          ? { departure_shuttle_route_id: routeId || null }
          : { assigned_shuttle_route_id: routeId || null },
      );
      // Yeni atanan yolcunun durağı seferin durak listesinde yoksa en uygun araya yerleştir
      if (routeId && trip) {
        const rec = comingRecords.find((r) => r.id === recordId);
        if (rec?.stop_slug && !trip.stops.some((st) => st.stop_slug === rec.stop_slug)) {
          const stopObj = stops.find((s) => s.slug === rec.stop_slug);
          const { stops: nextStops } = insertStopAtBestPosition({
            existingStops: trip.stops,
            newStop: {
              stop_slug: rec.stop_slug,
              master_stop_id: stopObj?.id || null,
              stop_name: rec.stop_name || stopObj?.canonical_name || rec.stop_slug,
              stop_order: trip.stops.length + 1,
              pickup_time: null,
            },
            masterStops: stops,
            factory: activeFactory,
            direction: trip.trip_direction || 'arrival',
          });
          await updateShiftTrip(trip.id, { stops: nextStops });
        }
      }
      toast.success('Yolcu araç ataması güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Atama yapılamadı.');
    }
  }

  async function handleSyncTripStops(trip: ShiftShuttleTrip) {
    const tripPassengers = comingRecords.filter((r) => getAssignedRouteId(r) === trip.route_id);
    const existingBySlug = new Map(trip.stops.map((st) => [st.stop_slug, st]));
    let nextStops: TripStopItem[] = [...trip.stops];

    const missing = tripPassengers
      .filter((p) => p.stop_slug && !existingBySlug.has(p.stop_slug))
      .map((p) => stops.find((s) => s.slug === p.stop_slug))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .sort(compareStopsByDistrict);

    const addedSlugs = new Set<string>();
    const dir = trip.trip_direction || 'arrival';
    for (const st of missing) {
      if (addedSlugs.has(st.slug)) continue;
      addedSlugs.add(st.slug);
      nextStops = insertStopAtBestPosition({
        existingStops: nextStops,
        newStop: {
          stop_slug: st.slug,
          master_stop_id: st.id || null,
          stop_name: st.canonical_name,
          stop_order: nextStops.length + 1,
          pickup_time: null,
        },
        masterStops: stops,
        factory: activeFactory,
        direction: dir,
      }).stops;
    }

    const reindexed = nextStops.map((s, i) => ({ ...s, stop_order: i + 1 }));
    await updateShiftTrip(trip.id, { stops: reindexed });
    toast.success('Bu araçtaki yolcuların durakları mevcut sırayı bozmadan araya eklendi.');
  }

  async function handleMoveStop(trip: ShiftShuttleTrip, idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= trip.stops.length) return;
    const copy = [...trip.stops];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    const reindexed = copy.map((s, i) => ({ ...s, stop_order: i + 1 }));
    await updateShiftTrip(trip.id, { stops: reindexed });
  }

  async function handleFillTimes(trip: ShiftShuttleTrip, start: string, interval: number) {
    if (!start) {
      toast.warning('Lütfen önce kalkış saati girin.');
      return;
    }
    const step = Math.max(1, interval || 5);
    const updatedStops = trip.stops.map((st, idx) => ({
      ...st,
      stop_order: idx + 1,
      pickup_time: addMinutesToTime(start, idx * step),
    }));
    await updateShiftTrip(trip.id, {
      departure_time: start,
      interval_minutes: step,
      stops: updatedStops,
    });
    toast.success('Durak saatleri başlangıç saatine göre otomatik dolduruldu.');
  }

  async function handleStopTimeChange(trip: ShiftShuttleTrip, slug: string, time: string) {
    const updated = trip.stops.map((st) =>
      st.stop_slug === slug ? { ...st, pickup_time: time || null } : st,
    );
    await updateShiftTrip(trip.id, { stops: updated });
  }

  async function handleRemoveStopFromTrip(trip: ShiftShuttleTrip, slug: string) {
    const updated = trip.stops
      .filter((st) => st.stop_slug !== slug)
      .map((st, idx) => ({ ...st, stop_order: idx + 1 }));
    await updateShiftTrip(trip.id, { stops: updated });
  }

  async function handleSaveTemplate(e: FormEvent) {
    e.preventDefault();
    if (!saveTplTrip || !tplName.trim() || busyAction) return;
    setBusyAction('save-tpl');
    try {
      await saveRouteTemplate({
        name: tplName.trim(),
        default_route_id: saveTplTrip.route_id,
        stops: saveTplTrip.stops,
      });
      toast.success(`"${tplName.trim()}" şablonlarınıza kaydedildi.`);
      setSaveTplTrip(null);
      setTplName('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Şablon kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyShiftTrips(e: FormEvent) {
    e.preventDefault();
    if (!activeShift || !copySourceShiftId || busyAction) return;
    setBusyAction('copy-trips');
    try {
      await copyTripsFromShift(copySourceShiftId, activeShift.id, tripDirection);
      toast.success('Seçilen vardiyanın seferleri taslak olarak kopyalandı.');
      setCopyOpen(false);
      setCopySourceShiftId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kopyalama başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleCopyWhatsApp(routeId: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(routeId);
    toast.success('WhatsApp servis listesi kopyalandı.');
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleBackfillStopCoords() {
    if (busyAction || missingCoordStops.length === 0) return;
    if (!isGooglePlacesConfigured()) {
      toast.error('Google Places API anahtarı bulunamadı.');
      return;
    }

    const targets = [...missingCoordStops];
    setBusyAction('backfill-coords');
    setBackfillProgress({ done: 0, total: targets.length });

    let updatedCount = 0;
    let resolvedAmbiguousCount = 0;

    try {
      for (let i = 0; i < targets.length; i += 3) {
        const batch = targets.slice(i, i + 3);
        const hits = await Promise.all(
          batch.map(async (stop) => ({
            stop,
            hit: await geocodeStopWithGooglePlaces(stop),
          })),
        );

        for (const { stop, hit } of hits) {
          if (!hit) continue;
          const nextAmbiguous = hit.shouldResolveAmbiguous ? false : stop.is_ambiguous;
          await upsertMasterStop({
            id: stop.id,
            canonical_name: stop.canonical_name,
            district: stop.district,
            address: stop.address || hit.address || '',
            maps_url: hit.mapsUrl,
            lat: hit.lat,
            lng: hit.lng,
            aliases: stop.aliases,
            is_ambiguous: nextAmbiguous,
          });
          updatedCount += 1;
          if (stop.is_ambiguous && !nextAmbiguous) {
            resolvedAmbiguousCount += 1;
          }
        }

        setBackfillProgress({
          done: Math.min(i + batch.length, targets.length),
          total: targets.length,
        });
      }

      if (updatedCount === 0) {
        toast.warning('Google Maps üzerinden eşleşen yeni koordinat bulunamadı.');
      } else {
        toast.success(
          `${updatedCount} durağın gerçek koordinatı güncellendi${
            resolvedAmbiguousCount > 0
              ? `, ${resolvedAmbiguousCount} belirsiz durak netleştirildi`
              : ''
          }.`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Koordinatlar tamamlanamadı.');
    } finally {
      setBackfillProgress(null);
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Servis Planlama, Araçlar &amp; Duraklar</h1>
          <p className="mt-1 text-sm text-gray-600">
            Kendi araç havuzunuzu tanımlayın, her vardiya için taslak rotanızı yarı-otomatik
            oluşturup kontrol ettikten sonra yayınlayın.
          </p>
        </div>
        {tab === 'fleet' && canManageConfig ? (
          <Button type="button" onClick={openCreateVehicleModal}>
            <Plus className="h-5 w-5" />
            <span>Yeni Araç Ekle</span>
          </Button>
        ) : null}
        {tab === 'trips' && canEditActiveTrips ? (
          <Button
            type="button"
            onClick={() => {
              const firstAvailable =
                shuttleRoutes.find((r) => !tripRouteIds.has(r.id))?.id ||
                shuttleRoutes[0]?.id ||
                '';
              setTripRouteId(firstAvailable);
              setAddTripOpen(true);
            }}
          >
            <Plus className="h-5 w-5" />
            <span>Sefere Araç Ekle</span>
          </Button>
        ) : null}
      </div>

      {!factoryHasCoords && activeFactory ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
          <span>
            <strong>{activeFactory.name}</strong> konumu henüz tanımlı değil; rota optimizasyonu ve
            harita varsayılan Gebze merkezini kullanıyor.
          </span>
          {canManageConfig ? (
            <Link
              to="/hr/settings"
              className="inline-flex min-h-9 items-center rounded-lg border border-amber-400 bg-white px-3 font-semibold text-amber-950 hover:bg-amber-100"
            >
              Ayarlar&apos;dan Fabrika Konumunu Ayarla
            </Link>
          ) : null}
        </div>
      ) : null}

      {/* Sekmeler */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('trips')}
          className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
            tab === 'trips'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Günlük Sefer Planı ({activeShiftTrips.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('fleet')}
          className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
            tab === 'fleet'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Araç Havuzu &amp; Şablonlarım ({shuttleRoutes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('stops')}
          className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
            tab === 'stops'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Desteklenen Duraklar ({supportedStopSlugs.length} / {stops.length})
        </button>
      </div>

      {/* SEKME 1: GÜNLÜK SEFER PLANLAYICI */}
      {tab === 'trips' ? (
        <div className="space-y-4">
          {shifts.length === 0 ? (
            <EmptyState
              title="Henüz açık vardiya yok"
              description="Vardiya & Puantaj ekranından bir vardiya açtıktan sonra sefer planı hazırlayabilirsiniz."
            />
          ) : (
            <>
              {/* 3 Adımlı Hızlı Rehber (yalnızca planlanabilir aktif vardiyalarda) */}
              {!activeShiftEndedOrClosed ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {[
                    {
                      step: 1,
                      title: '1. Araçları Ekle',
                      desc: step1Done
                        ? `${activeShiftTrips.length} araç eklendi`
                        : 'Bu sefere çıkacak araçları seçin',
                      done: step1Done,
                      active: !step1Done,
                    },
                    {
                      step: 2,
                      title: '2. Yolcuları Dağıt & Saatler',
                      desc: step2Done
                        ? 'Tüm yolcular araçlara yerleştirildi'
                        : `${unassignedComing.length} yolcu araç bekliyor`,
                      done: step2Done,
                      active: step1Done && !step2Done,
                    },
                    {
                      step: 3,
                      title: '3. Rotayı Yayınla',
                      desc: step3Done
                        ? 'Çalışanlar Servisim ekranında görebilir'
                        : 'Kontrol edip "Rotayı Yayınla"ya basın',
                      done: step3Done,
                      active: step2Done && !step3Done,
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs ${
                        item.done
                          ? 'border-green-200 bg-green-50 text-green-900'
                          : item.active
                            ? 'border-slate-800 bg-slate-900 text-white'
                            : 'border-gray-200 bg-white text-gray-500'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          item.done
                            ? 'bg-green-700 text-white'
                            : item.active
                              ? 'bg-white text-slate-900'
                              : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {item.done ? '✓' : item.step}
                      </span>
                      <div>
                        <div className="font-bold">{item.title}</div>
                        <div className={item.active ? 'text-slate-300' : 'opacity-80'}>
                          {item.desc}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              <Card>
                <div className="mb-3 border-b border-gray-100 pb-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setTripDirection('arrival')}
                      className={`min-h-10 cursor-pointer rounded-lg border px-3.5 text-sm font-semibold ${
                        tripDirection === 'arrival'
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      Sabah Geliş (Ortak Havuz)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTripDirection('departure');
                        if (activeShift) {
                          setTripDeparture(
                            activeShift.actual_end_time || activeShift.planned_end_time,
                          );
                        }
                      }}
                      className={`min-h-10 cursor-pointer rounded-lg border px-3.5 text-sm font-semibold ${
                        tripDirection === 'departure'
                          ? 'border-slate-800 bg-slate-800 text-white'
                          : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      Akşam Dönüş (Çıkış Saatine Göre)
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-gray-500">
                    {tripDirection === 'arrival'
                      ? `Sabah ${activeShift?.planned_start_time} girişine gelecek tüm çalışanlar için servis planı.`
                      : `Akşam ${activeShift?.actual_end_time || activeShift?.planned_end_time} çıkışında eve dönecek çalışanlar için dönüş planı.`}
                  </p>
                </div>

                {tripDirection === 'arrival' && siblingArrivalShifts.length > 1 ? (
                  <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800">
                    <strong>{activeShift?.planned_start_time}</strong> giriş saatine sahip{' '}
                    {siblingArrivalShifts.length} vardiya (
                    {siblingArrivalShifts.map((s) => s.title).join(' + ')}) sabah geliş servisinde
                    ortak havuzda birleştirildi.
                  </div>
                ) : null}

                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-gray-700">Planlanan Vardiya:</span>

                    {todayFirstShift ? (
                      <button
                        type="button"
                        onClick={() => setSelectedShiftId(todayFirstShift.id)}
                        className={`min-h-10 cursor-pointer rounded-lg border px-3 text-xs font-semibold ${
                          activeShift?.shift_date === todayIso
                            ? 'border-slate-800 bg-slate-800 text-white'
                            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        Bugün
                      </button>
                    ) : null}

                    {tomorrowFirstShift ? (
                      <button
                        type="button"
                        onClick={() => setSelectedShiftId(tomorrowFirstShift.id)}
                        className={`min-h-10 cursor-pointer rounded-lg border px-3 text-xs font-semibold ${
                          activeShift?.shift_date === tomorrowIso
                            ? 'border-slate-800 bg-slate-800 text-white'
                            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        Yarın
                      </button>
                    ) : null}

                    {hasOnlyEndedTodayShifts ? (
                      <Badge tone="neutral">Bugünkü vardiyalar bitti</Badge>
                    ) : null}

                    <select
                      value={activeShift?.id || ''}
                      onChange={(e) => setSelectedShiftId(e.target.value)}
                      className="min-h-10.5 max-w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900"
                    >
                      {upcomingShifts.length > 0 && !showPastShifts ? (
                        upcomingShifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {formatShiftOptionPrefix(s.shift_date, todayIso)} • {s.title} (
                            {s.planned_start_time}–{s.actual_end_time || s.planned_end_time})
                          </option>
                        ))
                      ) : (
                        <>
                          {upcomingShifts.length > 0 ? (
                            <optgroup label="Bugün & Yaklaşan">
                              {upcomingShifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {formatShiftOptionPrefix(s.shift_date, todayIso)} • {s.title} (
                                  {s.planned_start_time}–{s.actual_end_time || s.planned_end_time})
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                          {pastShifts.length > 0 ? (
                            <optgroup label="Geçmiş Vardiyalar">
                              {pastShifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {formatShiftOptionPrefix(s.shift_date, todayIso)} • {s.title} (
                                  {s.planned_start_time}–{s.actual_end_time || s.planned_end_time})
                                </option>
                              ))}
                            </optgroup>
                          ) : null}
                        </>
                      )}
                    </select>

                    <Badge tone="neutral">{comingRecords.length} Geliyorum</Badge>

                    {pastShifts.length > 0 && upcomingShifts.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (showPastShifts && activeShift && !isShiftPlanable(activeShift)) {
                            setSelectedShiftId(upcomingShifts[0].id);
                          }
                          setShowPastShifts((prev) => !prev);
                        }}
                        className="min-h-9.5 cursor-pointer rounded-lg border border-gray-200 bg-gray-50 px-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-100"
                      >
                        {showPastShifts ? 'Geçmişi Gizle' : `Geçmiş (${pastShifts.length})`}
                      </button>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canEditActiveTrips && shiftsWithTrips.length > 0 ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setCopySourceShiftId(shiftsWithTrips[0]?.id || '');
                          setCopyOpen(true);
                        }}
                      >
                        <Copy className="h-4 w-4" />
                        <span>Önceki Vardiyadan Kopyala</span>
                      </Button>
                    ) : null}
                    {canEditActiveTrips && activeShiftTrips.length > 0 ? (
                      <Button
                        type="button"
                        variant={unassignedComing.length > 0 ? 'primary' : 'secondary'}
                        disabled={busyAction !== null}
                        onClick={handleAutoDistribute}
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>
                          {busyAction === 'auto-distribute'
                            ? 'Dağıtılıyor...'
                            : 'Yolcuları Araçlara Dağıt'}
                        </span>
                      </Button>
                    ) : null}
                  </div>
                </div>

                {activeShiftEndedOrClosed ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    <span>
                      Bu vardiyanın süresi dolduğu veya kapalı olduğu için sefer planı salt
                      okunurdur; yeni araç veya sefer eklenemez.
                    </span>
                    {upcomingShifts.length > 0 ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setSelectedShiftId(upcomingShifts[0].id);
                          setShowPastShifts(false);
                        }}
                      >
                        Yaklaşan Vardiyaya Geç
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </Card>

              {/* Atanmamış Geliyorum Yolcuları */}
              {!activeShiftEndedOrClosed && unassignedComing.length > 0 ? (
                <Card>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5 text-amber-700" />
                      <h2 className="text-base font-bold text-gray-900">
                        Henüz Araca Atanmamış Yolcular ({unassignedComing.length})
                      </h2>
                    </div>
                    <Badge tone="warning">Sefer Ataması Bekliyor</Badge>
                  </div>

                  <div className="max-h-60 divide-y divide-gray-200 overflow-y-auto pr-2">
                    {unassignedComing.map((rec) => {
                      const stopDistrict =
                        stops.find((s) => s.slug === rec.stop_slug)?.district || '';
                      return (
                        <div
                          key={rec.id}
                          className="flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center"
                        >
                          <div className="text-sm">
                            <span className="font-bold text-gray-900">{rec.worker_name}</span>
                            <span className="ml-2 text-xs text-gray-600">
                              {rec.stop_name || 'Durak belirtilmedi'}
                              {stopDistrict ? ` (${stopDistrict})` : ''}
                            </span>
                          </div>
                          {activeShiftTrips.length === 0 ? (
                            <span className="rounded-md bg-gray-100 px-2.5 py-1.5 text-xs font-medium text-gray-500">
                              Önce aşağıdan araç ekleyin
                            </span>
                          ) : (
                            <select
                              value=""
                              onChange={(e) => {
                                const rId = e.target.value;
                                const trip = activeShiftTrips.find((t) => t.route_id === rId);
                                handleAssignPassenger(rec.id, rId, trip);
                              }}
                              className="min-h-9.5 rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-medium text-gray-900"
                            >
                              <option value="">Araca Ata...</option>
                              {activeShiftTrips.map((tr) => {
                                const rt = shuttleRoutes.find((r) => r.id === tr.route_id);
                                if (!rt) return null;
                                return (
                                  <option key={rt.id} value={rt.id}>
                                    {rt.name} {rt.plate_number ? `(${rt.plate_number})` : ''}
                                  </option>
                                );
                              })}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              ) : null}

              {/* Sefer Kartları veya Etkileşimli Hızlı Başlat Kartı */}
              {activeShiftTrips.length === 0 ? (
                activeShiftEndedOrClosed ? (
                  <EmptyState
                    title="Bu vardiya için kayıtlı sefer yok"
                    description="Süresi dolan veya kapalı vardiyalara yeni sefer eklenemez."
                  />
                ) : (
                <Card className="border-dashed border-slate-300 bg-slate-50/60">
                  <div className="mb-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h2 className="text-base font-bold text-gray-900">
                        Bu Sefer İçin Çıkacak Araçları Ekleyin
                      </h2>
                      <p className="mt-0.5 text-xs text-gray-600">
                        Havuzunuzdaki araçlardan birini tek tıkla bu sefere ekleyin; ardından
                        yolcuları otomatik dağıtıp saatleri yayınlayın.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {tripDirection === 'departure' && morningArrivalTrips.length > 0 ? (
                        <Button
                          type="button"
                          variant="primary"
                          disabled={busyAction !== null}
                          onClick={handleCopyMorningToDeparture}
                        >
                          <Copy className="h-4 w-4" />
                          <span>
                            {busyAction === 'copy-morning'
                              ? 'Getiriliyor...'
                              : 'Sabahki Araçları Dönüşe Getir'}
                          </span>
                        </Button>
                      ) : null}
                      {shuttleRoutes.length > 0 ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setTripRouteId(shuttleRoutes[0]?.id || '');
                            setAddTripOpen(true);
                          }}
                        >
                          <Plus className="h-4 w-4" />
                          <span>Şablonla / Detaylı Ekle</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {shuttleRoutes.length === 0 ? (
                    <div className="rounded-lg border border-gray-200 bg-white p-5 text-center">
                      <Bus className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                      <p className="text-sm font-bold text-gray-900">
                        Henüz kayıtlı servis aracınız yok
                      </p>
                      <p className="mt-1 text-xs text-gray-600">
                        Başlamak için aracınızın adını, plakasını ve kapasitesini tanımlayın.
                      </p>
                      {canManageConfig ? (
                        <div className="mt-3 flex justify-center">
                          <Button type="button" onClick={openCreateVehicleModal}>
                            <Plus className="h-4 w-4" />
                            <span>İlk Servis Aracını Ekle</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {shuttleRoutes.map((rt) => (
                        <div
                          key={rt.id}
                          className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3.5 py-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <Bus className="h-4 w-4 shrink-0 text-slate-700" />
                              <span className="font-bold text-gray-900">{rt.name}</span>
                              {rt.plate_number ? (
                                <Badge tone="neutral">{rt.plate_number}</Badge>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-xs text-gray-500">
                              {rt.capacity} kişi
                              {rt.driver_name ? ` • Şoför: ${rt.driver_name}` : ''}
                              {rt.service_districts && rt.service_districts.length > 0
                                ? ` • ${rt.service_districts.join(', ')}`
                                : ''}
                            </p>
                          </div>
                          {canManageConfig ? (
                            <Button
                              type="button"
                              variant="primary"
                              disabled={busyAction !== null}
                              onClick={() => handleQuickAddVehicle(rt.id)}
                            >
                              <Plus className="h-4 w-4" />
                              <span>
                                {busyAction === `quick-add-${rt.id}`
                                  ? 'Ekleniyor...'
                                  : 'Bu Sefere Ekle'}
                              </span>
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
                )
              ) : (
                <div className="space-y-4">
                  {activeShiftTrips.map((trip) => {
                    const route = shuttleRoutes.find((r) => r.id === trip.route_id);
                    if (!route) return null;

                    const exportRoute = buildRouteViewForExport(route, trip);
                    const tripPassengers = comingRecords.filter(
                      (r) => getAssignedRouteId(r) === trip.route_id,
                    );
                    const passengersForExport = buildShuttlePassengers(
                      exportRoute,
                      tripPassengers.map((p) => ({
                        ...p,
                        assigned_shuttle_route_id: trip.route_id,
                      })),
                    );
                    const overCapacity = tripPassengers.length > route.capacity;
                    const waText = formatShuttleWhatsAppText(
                      activeFactory?.name || 'Fabrika',
                      activeShift,
                      exportRoute,
                      passengersForExport,
                    );
                    const tripMetrics = routeMetricsByTrip[trip.id];
                    const googleMapsLegs = buildGoogleMapsRouteLegs({
                      stops: trip.stops,
                      masterStops: stops,
                      factory: activeFactory,
                      direction: trip.trip_direction || 'arrival',
                    });

                    return (
                      <Card key={trip.id}>
                        {/* Kart Başlığı */}
                        <div className="flex flex-col justify-between gap-3 border-b border-gray-100 pb-3 lg:flex-row lg:items-center">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Bus className="h-5 w-5 text-slate-700" />
                              <h2 className="text-lg font-bold text-gray-900">{route.name}</h2>
                              {route.plate_number ? (
                                <Badge tone="neutral">{route.plate_number}</Badge>
                              ) : null}
                              <Badge tone={overCapacity ? 'danger' : 'success'}>
                                {tripPassengers.length} / {route.capacity} kişi
                              </Badge>
                              <Badge tone={trip.status === 'published' ? 'success' : 'warning'}>
                                {trip.status === 'published' ? 'Yayınlandı' : 'Taslak'}
                              </Badge>
                              {tripMetrics ? (
                                <Badge tone="neutral">
                                  ~{tripMetrics.totalMinutes} dk • {tripMetrics.totalKm} km
                                  {tripMetrics.targetArrivalTime
                                    ? ` • ${tripMetrics.targetArrivalTime} varış`
                                    : ''}
                                </Badge>
                              ) : null}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                              <span>Şoför: {route.driver_name || 'Belirtilmedi'}</span>
                              {route.driver_phone ? <PhoneLink phone={route.driver_phone} /> : null}
                              {route.service_districts && route.service_districts.length > 0
                                ? `• Bölge: ${route.service_districts.join(', ')}`
                                : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant={trip.status === 'published' ? 'secondary' : 'success'}
                              disabled={busyAction !== null}
                              onClick={async () => {
                                if (busyAction) return;
                                setBusyAction(`pub-${trip.id}`);
                                try {
                                  const nextStatus =
                                    trip.status === 'published' ? 'draft' : 'published';
                                  await updateShiftTrip(trip.id, { status: nextStatus });
                                  toast.success(
                                    nextStatus === 'published'
                                      ? `${route.name} rotası yayınlandı; çalışanlar Servisim ekranında görebilir.`
                                      : `${route.name} taslağa çekildi.`,
                                  );
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : 'Rota durumu güncellenemedi.',
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                            >
                              <Send className="h-4 w-4" />
                              <span>
                                {busyAction === `pub-${trip.id}`
                                  ? 'Kaydediliyor...'
                                  : trip.status === 'published'
                                    ? 'Taslağa Çek'
                                    : 'Rotayı Yayınla'}
                              </span>
                            </Button>

                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyAction !== null}
                              onClick={() => {
                                setSaveTplTrip(trip);
                                setTplName(`${route.name} Şablonu`);
                              }}
                            >
                              <BookmarkPlus className="h-4 w-4" />
                              <span>Şablon Kaydet</span>
                            </Button>

                            <Button
                              type="button"
                              variant="danger"
                              disabled={busyAction !== null}
                              onClick={async () => {
                                if (busyAction) return;
                                setBusyAction(`del-trip-${trip.id}`);
                                try {
                                  await deleteShiftTrip(trip.id);
                                  toast.success(`${route.name} seferden çıkarıldı.`);
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : 'Sefer çıkarılamadı.',
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                              title="Seferden Çıkar"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>

                        {/* Hızlı Kalkış Saati + Aralık Hesaplama Barı */}
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-50 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Clock className="h-4 w-4 text-slate-600" />
                            <label className="text-xs font-semibold text-gray-700">Kalkış:</label>
                            <input
                              type="time"
                              value={trip.departure_time || '08:30'}
                              onChange={(e) =>
                                updateShiftTrip(trip.id, { departure_time: e.target.value || null })
                              }
                              className="min-h-9 rounded border border-gray-300 bg-white px-2 text-xs font-semibold"
                            />
                            <label className="ml-1 text-xs font-semibold text-gray-700">
                              Durak Aralığı (dk):
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={intervalInputByTrip[trip.id] ?? String(trip.interval_minutes)}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => {
                                const raw = e.target.value.replace(/\D/g, '').slice(0, 2);
                                setIntervalInputByTrip((prev) => ({ ...prev, [trip.id]: raw }));
                                if (raw !== '' && Number(raw) >= 1) {
                                  const clamped = Math.max(1, Math.min(60, Number(raw)));
                                  void updateShiftTrip(trip.id, { interval_minutes: clamped });
                                }
                              }}
                              onBlur={() => {
                                const raw = intervalInputByTrip[trip.id];
                                if (raw === undefined) return;
                                const committed = Math.max(1, Math.min(60, Number(raw) || 5));
                                setIntervalInputByTrip((prev) => {
                                  const next = { ...prev };
                                  delete next[trip.id];
                                  return next;
                                });
                                if (committed !== trip.interval_minutes) {
                                  void updateShiftTrip(trip.id, { interval_minutes: committed });
                                }
                              }}
                              className="min-h-9 w-14 rounded border border-gray-300 bg-white px-2 text-center text-xs font-semibold"
                            />
                            <Button
                              type="button"
                              variant="secondary"
                              className="min-h-9 px-3 py-1 text-xs"
                              onClick={() =>
                                handleFillTimes(
                                  trip,
                                  trip.departure_time || '08:30',
                                  trip.interval_minutes,
                                )
                              }
                            >
                              Saatleri Doldur
                            </Button>
                            {tripDirection === 'arrival' ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <label className="text-xs font-semibold text-gray-700">
                                  Erken Varış (dk):
                                </label>
                                <div className="inline-flex items-center overflow-hidden rounded-lg border border-gray-300 bg-white">
                                  <button
                                    type="button"
                                    aria-label="5 dakika azalt"
                                    onClick={() =>
                                      setEarlyArrivalInput(String(Math.max(0, earlyArrivalMin - 5)))
                                    }
                                    className="flex min-h-9 w-8 cursor-pointer items-center justify-center border-r border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-100"
                                  >
                                    −
                                  </button>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={earlyArrivalInput}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => {
                                      const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
                                      setEarlyArrivalInput(digits);
                                    }}
                                    onBlur={() => {
                                      const clamped =
                                        earlyArrivalInput.trim() === ''
                                          ? 0
                                          : Math.max(0, Math.min(120, Number(earlyArrivalInput) || 0));
                                      setEarlyArrivalInput(String(clamped));
                                    }}
                                    placeholder="0"
                                    className="min-h-9 w-12 bg-white px-1 text-center text-xs font-bold text-gray-900 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    aria-label="5 dakika artır"
                                    onClick={() =>
                                      setEarlyArrivalInput(
                                        String(Math.min(120, earlyArrivalMin + 5)),
                                      )
                                    }
                                    className="flex min-h-9 w-8 cursor-pointer items-center justify-center border-l border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-100"
                                  >
                                    +
                                  </button>
                                </div>
                                <div className="flex items-center gap-1">
                                  {[10, 15, 20, 30].map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => setEarlyArrivalInput(String(preset))}
                                      className={`min-h-8 cursor-pointer rounded-md border px-2 text-[11px] font-bold transition-colors ${
                                        earlyArrivalMin === preset && earlyArrivalInput !== ''
                                          ? 'border-slate-800 bg-slate-800 text-white'
                                          : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                                      }`}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <span className="text-[11px] font-semibold text-emerald-800">
                                  →{' '}
                                  {addMinutesToTime(
                                    activeShift.actual_start_time || activeShift.planned_start_time,
                                    -earlyArrivalMin,
                                  )}{' '}
                                  varış
                                </span>
                              </div>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {trip.stops.length > 1 ? (
                              <select
                                value={startStopByTrip[trip.id] || ''}
                                onChange={(e) =>
                                  setStartStopByTrip((prev) => ({
                                    ...prev,
                                    [trip.id]: e.target.value,
                                  }))
                                }
                                title="Başlangıç Durağını Seç"
                                className="min-h-9 max-w-[190px] rounded border border-gray-300 bg-white px-2 text-xs font-semibold text-gray-800"
                              >
                                <option value="">Başlangıç: Otomatik</option>
                                {trip.stops.map((st) => (
                                  <option key={st.stop_slug} value={st.stop_slug}>
                                    İlk: {st.stop_name}
                                  </option>
                                ))}
                              </select>
                            ) : null}
                            <Button
                              type="button"
                              variant="primary"
                              className="min-h-9 px-3 py-1 text-xs"
                              disabled={busyAction !== null || trip.stops.length === 0}
                              onClick={async () => {
                                if (busyAction || !activeShift) return;
                                setBusyAction(`optimize-${trip.id}`);
                                try {
                                  const res = await optimizeShuttleRoute({
                                    stops: trip.stops,
                                    masterStops: stops,
                                    factory: activeFactory,
                                    direction: trip.trip_direction || 'arrival',
                                    shiftStartTime:
                                      activeShift.actual_start_time ||
                                      activeShift.planned_start_time,
                                    shiftEndTime:
                                      activeShift.actual_end_time ||
                                      activeShift.planned_end_time,
                                    earlyArrivalMinutes: earlyArrivalMin,
                                    fallbackDepartureTime: trip.departure_time,
                                    startStopSlug: startStopByTrip[trip.id] || null,
                                  });
                                  await updateShiftTrip(trip.id, {
                                    stops: res.stops,
                                    departure_time: res.departureTime,
                                  });
                                  setRouteMetricsByTrip((prev) => ({
                                    ...prev,
                                    [trip.id]: {
                                      totalMinutes: res.totalMinutes,
                                      totalKm: res.totalKm,
                                      targetArrivalTime: res.targetArrivalTime,
                                      source: res.source,
                                    },
                                  }));
                                  toast.success(
                                    `${route.name} optimize edildi (~${res.totalMinutes} dk, ${res.totalKm} km, ${
                                      res.source === 'osrm' ? 'gerçek yol verisi' : 'tahmini rota'
                                    }).`,
                                  );
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error
                                      ? err.message
                                      : 'Rota optimize edilemedi.',
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                            >
                              <Navigation className="h-3.5 w-3.5" />
                              <span>
                                {busyAction === `optimize-${trip.id}`
                                  ? 'Optimize Ediliyor...'
                                  : 'Rotayı Optimize Et'}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              className="min-h-9 px-3 py-1 text-xs"
                              disabled={busyAction !== null || trip.stops.length < 2}
                              onClick={async () => {
                                if (busyAction || !activeShift) return;
                                setBusyAction(`reverse-${trip.id}`);
                                try {
                                  const res = await reverseAndRetimeShuttleRoute({
                                    stops: trip.stops,
                                    masterStops: stops,
                                    factory: activeFactory,
                                    direction: trip.trip_direction || 'arrival',
                                    shiftStartTime:
                                      activeShift.actual_start_time ||
                                      activeShift.planned_start_time,
                                    shiftEndTime:
                                      activeShift.actual_end_time ||
                                      activeShift.planned_end_time,
                                    earlyArrivalMinutes: earlyArrivalMin,
                                    fallbackDepartureTime: trip.departure_time,
                                  });
                                  await updateShiftTrip(trip.id, {
                                    stops: res.stops,
                                    departure_time: res.departureTime,
                                  });
                                  setRouteMetricsByTrip((prev) => ({
                                    ...prev,
                                    [trip.id]: {
                                      totalMinutes: res.totalMinutes,
                                      totalKm: res.totalKm,
                                      targetArrivalTime: res.targetArrivalTime,
                                      source: res.source,
                                    },
                                  }));
                                  toast.success(`${route.name} rotası ters çevrildi ve saatler güncellendi.`);
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error
                                      ? err.message
                                      : 'Rota ters çevrilemedi.',
                                  );
                                } finally {
                                  setBusyAction(null);
                                }
                              }}
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              <span>
                                {busyAction === `reverse-${trip.id}`
                                  ? 'Çevriliyor...'
                                  : 'Yönü Ters Çevir'}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              className="min-h-9 px-3 py-1 text-xs"
                              onClick={() => handleSyncTripStops(trip)}
                            >
                              Yolcu Duraklarını Güncelle
                            </Button>
                          </div>
                        </div>

                        {/* Duraklar & Yolcular */}
                        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                          <div>
                            <h3 className="mb-2 text-xs font-bold uppercase text-gray-500">
                              Durak Sırası &amp; Saatler ({trip.stops.length} durak)
                            </h3>
                            {trip.stops.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-gray-300 p-3 text-xs text-gray-500">
                                Bu araca yolcu atayın veya yukarıdan &quot;Yolcu Duraklarını
                                Güncelle&quot;ye basın.
                              </p>
                            ) : (
                              <div className="max-h-65 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
                                {trip.stops.map((st, idx) => {
                                  const stopCount = tripPassengers.filter(
                                    (p) => p.stop_slug === st.stop_slug,
                                  ).length;
                                  return (
                                    <div
                                      key={`${st.stop_slug}-${idx}`}
                                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <span className="font-bold text-gray-900">
                                          {idx + 1}. {st.stop_name}
                                        </span>
                                        <span className="ml-2 text-gray-500">
                                          ({stopCount} yolcu)
                                        </span>
                                      </div>

                                      <div className="flex shrink-0 items-center gap-1">
                                        <input
                                          type="time"
                                          value={st.pickup_time || ''}
                                          onChange={(e) =>
                                            handleStopTimeChange(trip, st.stop_slug, e.target.value)
                                          }
                                          className="min-h-8 rounded border border-gray-300 bg-white px-1.5 text-xs font-semibold"
                                        />
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => handleMoveStop(trip, idx, -1)}
                                          aria-label="Yukarı taşı"
                                          className="flex h-8 w-8 items-center justify-center rounded border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-30"
                                        >
                                          <ArrowUp className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === trip.stops.length - 1}
                                          onClick={() => handleMoveStop(trip, idx, 1)}
                                          aria-label="Aşağı taşı"
                                          className="flex h-8 w-8 items-center justify-center rounded border border-gray-200 text-gray-700 hover:bg-gray-100 disabled:opacity-30"
                                        >
                                          <ArrowDown className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleRemoveStopFromTrip(trip, st.stop_slug)
                                          }
                                          aria-label="Durağı çıkar"
                                          className="flex h-8 w-8 items-center justify-center rounded border border-gray-200 text-red-700 hover:bg-red-50"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div>
                            <h3 className="mb-2 text-xs font-bold uppercase text-gray-500">
                              Araçtaki Yolcular ({tripPassengers.length})
                            </h3>
                            {tripPassengers.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-gray-300 p-3 text-xs text-gray-500">
                                Bu araca henüz yolcu atanmadı.
                              </p>
                            ) : (
                              <div className="max-h-65 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
                                {tripPassengers.map((p) => (
                                  <div
                                    key={p.id}
                                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                                  >
                                    <div>
                                      <div className="font-bold text-gray-900">{p.worker_name}</div>
                                      <div className="text-gray-500">{p.stop_name || '—'}</div>
                                    </div>
                                    <select
                                      value={getAssignedRouteId(p) || ''}
                                      onChange={(e) => {
                                        const nextRId = e.target.value;
                                        const targetTrip = activeShiftTrips.find(
                                          (t) => t.route_id === nextRId,
                                        );
                                        handleAssignPassenger(p.id, nextRId, targetTrip);
                                      }}
                                      className="min-h-8.5 rounded border border-gray-300 bg-white px-2 text-xs"
                                    >
                                      <option value="">Havuzda (Atanmamış)</option>
                                      {activeShiftTrips.map((tr) => {
                                        const rt = shuttleRoutes.find((r) => r.id === tr.route_id);
                                        if (!rt) return null;
                                        return (
                                          <option key={rt.id} value={rt.id}>
                                            {rt.name}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Çıktı Butonları */}
                        <div className="mt-4 flex flex-wrap gap-2 border-t border-gray-100 pt-3">
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                              exportShuttleExcel(
                                activeFactory?.name || 'Fabrika',
                                activeShift?.shift_date || todayIso,
                                exportRoute,
                                passengersForExport,
                              );
                              toast.success('Şoför Excel listesi indirildi.');
                            }}
                          >
                            <Download className="h-4 w-4" />
                            <span>Şoför Excel (.xlsx)</span>
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            onClick={() => handleCopyWhatsApp(route.id, waText)}
                          >
                            {copiedId === route.id ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                            <span>
                              {copiedId === route.id
                                ? 'Metin Kopyalandı'
                                : 'WhatsApp Metni Kopyala'}
                            </span>
                          </Button>
                          {trip.stops.length > 0 ? (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => setMapModalTrip(trip)}
                            >
                              <MapPin className="h-4 w-4 text-slate-700" />
                              <span>Haritada Tüm Rotayı Gör ({trip.stops.length} Durak)</span>
                            </Button>
                          ) : null}
                          {googleMapsLegs.map((leg) => (
                            <a
                              key={leg.label}
                              href={leg.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3.5 text-xs font-semibold text-gray-800 hover:bg-gray-50"
                            >
                              <Navigation className="h-4 w-4 text-emerald-700" />
                              <span>{leg.label}</span>
                              <ExternalLink className="h-3.5 w-3.5 text-gray-500" />
                            </a>
                          ))}
                        </div>
                      </Card>
                    );
                  })}

                  {canEditActiveTrips && availableRoutesForTrip.length > 0 ? (
                    <Card className="border-dashed border-slate-300 bg-slate-50/60">
                      <div className="mb-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                        <div>
                          <h2 className="text-base font-bold text-gray-900">
                            Sefere Eklenebilecek Diğer Araçlar ({availableRoutesForTrip.length})
                          </h2>
                          <p className="mt-0.5 text-xs text-gray-600">
                            Havuzunuzdaki diğer araçlardan birini tek tıkla bu sefere ekleyin;
                            ardından yolcuları otomatik dağıtıp saatleri yayınlayın.
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setTripRouteId(availableRoutesForTrip[0]?.id || '');
                            setAddTripOpen(true);
                          }}
                        >
                          <Plus className="h-4 w-4" />
                          <span>Şablonla / Detaylı Ekle</span>
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        {availableRoutesForTrip.map((rt) => (
                          <div
                            key={rt.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3.5 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Bus className="h-4 w-4 shrink-0 text-slate-700" />
                                <span className="font-bold text-gray-900">{rt.name}</span>
                                {rt.plate_number ? (
                                  <Badge tone="neutral">{rt.plate_number}</Badge>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-gray-500">
                                {rt.capacity} kişi
                                {rt.driver_name ? ` • Şoför: ${rt.driver_name}` : ''}
                                {rt.service_districts && rt.service_districts.length > 0
                                  ? ` • ${rt.service_districts.join(', ')}`
                                  : ''}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="primary"
                              disabled={busyAction !== null}
                              onClick={() => handleQuickAddVehicle(rt.id)}
                            >
                              <Plus className="h-4 w-4" />
                              <span>
                                {busyAction === `quick-add-${rt.id}`
                                  ? 'Ekleniyor...'
                                  : 'Bu Sefere Ekle'}
                              </span>
                            </Button>
                          </div>
                        ))}
                      </div>
                    </Card>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {/* SEKME 2: İK ARAÇ HAVUZU & KENDİ ŞABLONLARIM */}
      {tab === 'fleet' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {shuttleRoutes.length === 0 ? (
              <div className="lg:col-span-2">
                <EmptyState
                  icon={<Bus className="h-10 w-10" />}
                  title="Henüz kayıtlı servis aracınız yok"
                  description="Sağ üstten kendi plaka ve şoför bilgilerinizi ekleyerek araç havuzunuzu oluşturun."
                />
              </div>
            ) : (
              shuttleRoutes.map((route) => (
                <Card key={route.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Bus className="h-5 w-5 text-slate-700" />
                        <h2 className="text-lg font-bold text-gray-900">{route.name}</h2>
                        {route.plate_number ? (
                          <Badge tone="neutral">{route.plate_number}</Badge>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
                        <span>Şoför: {route.driver_name || 'Belirtilmedi'}</span>
                        {route.driver_phone ? <PhoneLink phone={route.driver_phone} /> : null}
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        Kapasite: <strong>{route.capacity} kişi</strong> • Hizmet Bölgesi:{' '}
                        <strong>
                          {route.service_districts && route.service_districts.length > 0
                            ? route.service_districts.join(', ')
                            : 'Tüm İlçeler'}
                        </strong>
                      </p>
                    </div>
                    {canManageConfig ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => openEditVehicleModal(route)}
                      >
                        <Edit3 className="h-4 w-4" />
                        <span>Düzenle</span>
                      </Button>
                    ) : null}
                  </div>
                </Card>
              ))
            )}
          </div>

          <Card>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  Kayıtlı Rota Şablonlarım ({routeTemplates.length})
                </h2>
                <p className="text-xs text-gray-600">
                  Günlük sefer planından kaydettiğiniz durak sırası ve saat şablonları sadece sizin
                  İK hesabınıza özeldir.
                </p>
              </div>
            </div>

            {routeTemplates.length === 0 ? (
              <p className="text-sm text-gray-500">
                Henüz kaydedilmiş şablonunuz yok. Günlük Sefer Planı içinden herhangi bir aracın
                yanındaki &quot;Şablon Kaydet&quot; düğmesiyle oluşturabilirsiniz.
              </p>
            ) : (
              <div className="divide-y divide-gray-200">
                {routeTemplates.map((tpl) => {
                  const defaultRt = shuttleRoutes.find((r) => r.id === tpl.default_route_id);
                  return (
                    <div
                      key={tpl.id}
                      className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                    >
                      <div>
                        <div className="font-bold text-gray-900">{tpl.name}</div>
                        <div className="text-xs text-gray-500">
                          {tpl.stops.length} durak
                          {defaultRt ? ` • Varsayılan Araç: ${defaultRt.name}` : ''}
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="danger"
                        onClick={async () => {
                          await deleteRouteTemplate(tpl.id);
                          toast.success('Şablon silindi.');
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Sil</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* SEKME 3: DESTEKLENEN DURAKLAR */}
      {tab === 'stops' ? (
        <Card>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
              <input
                type="search"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                placeholder="Durak ara (örn. aveme, gtü, cevzili, Shell...)"
                className="min-h-12 w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base"
              />
            </div>
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="min-h-12 rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {['Tümü', ...availableDistricts].map((d) => (
                <option key={d} value={d}>
                  {d === 'Tümü' ? 'Tüm İlçeler' : d}
                </option>
              ))}
            </select>
            {stops.some((s) => s.is_ambiguous) ? (
              <Button
                type="button"
                variant={onlyAmbiguousStops ? 'danger' : 'secondary'}
                onClick={() => setOnlyAmbiguousStops((v) => !v)}
              >
                <AlertTriangle className="h-4 w-4" />
                <span>
                  Belirsizler ({stops.filter((s) => s.is_ambiguous).length})
                </span>
              </Button>
            ) : null}
            {canManageConfig && isGooglePlacesConfigured() && missingCoordStops.length > 0 ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => void handleBackfillStopCoords()}
              >
                {busyAction === 'backfill-coords' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MapPin className="h-4 w-4" />
                )}
                <span>
                  {backfillProgress
                    ? `Tamamlanıyor (${backfillProgress.done}/${backfillProgress.total})...`
                    : `Koordinatları Tamamla (${missingCoordStops.length})`}
                </span>
              </Button>
            ) : null}
            {canManageConfig ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setEditingMasterStop(null);
                  setStopNameInput('');
                  setStopDistrictInput('Gebze');
                  setStopAddressInput('');
                  setStopMapsInput('');
                  setStopLatInput(null);
                  setStopLngInput(null);
                  setStopAliasesInput('');
                  setStopAmbiguousInput(false);
                  setStopModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                <span>Yeni Durak Ekle</span>
              </Button>
            ) : null}
          </div>

          <p className="mb-3 text-xs text-gray-500">
            Buradan kapattığınız duraklar genel havuzdan silinmez; sadece çalışanlarınızın seçim
            listesinden gizlenir. "Düzenle" ile belirsiz veya hatalı durak adını/adresini genel
            havuzda netleştirebilirsiniz.
          </p>

          <div className="max-h-115 divide-y divide-gray-100 overflow-y-auto pr-2">
            {(onlyAmbiguousStops
              ? filteredStops.filter((s) => s.is_ambiguous)
              : filteredStops
            ).map((stop) => {
              const enabled = supportedSet.has(stop.slug);
              return (
                <div key={stop.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <MapPin className="h-4 w-4 shrink-0 text-gray-400" />
                      <span className="font-semibold text-gray-900">{stop.canonical_name}</span>
                      <Badge tone="neutral">{stop.district}</Badge>
                      {stop.is_ambiguous ? <Badge tone="warning">Belirsiz</Badge> : null}
                    </div>
                    {stop.address ? (
                      <p className="mt-0.5 pl-6 text-xs text-gray-500">{stop.address}</p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {canManageConfig ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setEditingMasterStop(stop);
                          setStopNameInput(stop.canonical_name);
                          setStopDistrictInput(stop.district || 'Gebze');
                          setStopAddressInput(stop.address || '');
                          setStopMapsInput(stop.maps_url || '');
                          setStopLatInput(stop.lat ?? null);
                          setStopLngInput(stop.lng ?? null);
                          setStopAliasesInput((stop.aliases || []).join(', '));
                          setStopAmbiguousInput(Boolean(stop.is_ambiguous));
                          setStopModalOpen(true);
                        }}
                      >
                        <Edit3 className="h-4 w-4" />
                        <span>Düzenle</span>
                      </Button>
                    ) : null}
                    <button
                      type="button"
                      disabled={!canManageConfig}
                      onClick={async () => {
                        try {
                          await toggleSupportedStop(stop.slug);
                          toast.success(
                            enabled
                              ? `${stop.canonical_name} desteklenen duraklardan kaldırıldı.`
                              : `${stop.canonical_name} desteklenen duraklara eklendi.`,
                          );
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Durak güncellenemedi.');
                        }
                      }}
                      className={`min-h-10 shrink-0 rounded-lg border px-3.5 text-sm font-semibold ${
                        enabled
                          ? 'border-green-700 bg-green-50 text-green-800'
                          : 'border-gray-300 bg-white text-gray-600'
                      }`}
                    >
                      {enabled ? 'Destekleniyor' : 'Kapalı'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Modal: Araç Havuzuna Yeni Araç Ekle / Düzenle */}
      <Modal
        open={vehicleOpen}
        title={
          editingRouteId
            ? 'Servis Aracı & Şoför Bilgilerini Düzenle'
            : 'Araç Havuzuna Yeni Servis Aracı Ekle'
        }
        onClose={() => {
          setEditingRouteId(null);
          setVehicleOpen(false);
        }}
      >
        <form onSubmit={handleSaveVehicle} className="space-y-4">
          <Input
            label="Araç / Hat Adı"
            placeholder="Örn. Darıca 1. Araç"
            value={routeName}
            onChange={(e) => setRouteName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Plaka"
              placeholder="41 P ..."
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
            />
            <Input
              label="Kapasite (Kişi)"
              type="number"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Şoför Adı"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
              />
              <Input
                label="Şoför Telefonu"
                placeholder="05XX XXX XX XX"
                value={driverPhone}
                onChange={(e) => setDriverPhone(e.target.value)}
              />
            </div>
            <p className="text-xs text-gray-500">
              Şoför bu telefon numarasıyla kayıt olduğunda kendi Şoför Panelinde bu aracın
              seferlerini otomatik görür.
            </p>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-800">
              Hizmet Verdiği İlçeler (Yarı-Otomatik Dağıtım İçin)
            </label>
            <div className="flex flex-wrap gap-2">
              {availableDistricts.map((d) => {
                const selected = serviceDistricts.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleVehicleDistrict(d)}
                    className={`min-h-9.5 rounded-lg border px-3 text-xs font-semibold ${
                      selected
                        ? 'border-green-700 bg-green-50 text-green-800'
                        : 'border-gray-300 bg-white text-gray-700'
                    }`}
                  >
                    {selected ? '✓ ' : ''}
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
          <Button type="submit" fullWidth disabled={busyAction === 'create-vehicle'}>
            {busyAction === 'create-vehicle'
              ? 'Kaydediliyor...'
              : editingRouteId
                ? 'Değişiklikleri Kaydet'
                : 'Aracı Havuza Kaydet'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Vardiyaya Sefer Aracı Ekle */}
      <Modal
        open={addTripOpen}
        title="Vardiyaya Sefer Aracı Ekle"
        onClose={() => setAddTripOpen(false)}
      >
        <form onSubmit={handleAddVehicleToShift} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Araç Seçin</label>
            <select
              value={tripRouteId}
              onChange={(e) => setTripRouteId(e.target.value)}
              required
              className="min-h-12 rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="">Araç seçin...</option>
              {shuttleRoutes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.plate_number ? `(${r.plate_number})` : ''} — {r.capacity} kişi
                </option>
              ))}
            </select>
          </div>

          {routeTemplates.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-gray-800">
                Kendi Şablonumdan Yükle (Opsiyonel)
              </label>
              <select
                value={tripTemplateId}
                onChange={(e) => setTripTemplateId(e.target.value)}
                className="min-h-12 rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                <option value="">Şablon kullanma (Yolcu duraklarından oluştur)</option>
                {routeTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.stops.length} durak)
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="İlk Durak Kalkış Saati"
              type="time"
              value={tripDeparture}
              onChange={(e) => setTripDeparture(e.target.value)}
            />
            <Input
              label="Duraklar Arası Süre (dk)"
              type="number"
              min={1}
              value={tripInterval}
              onChange={(e) => setTripInterval(e.target.value)}
            />
          </div>
          <Button type="submit" fullWidth disabled={!tripRouteId || busyAction === 'add-trip'}>
            {busyAction === 'add-trip' ? 'Ekleniyor...' : 'Taslak Sefere Ekle'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Önceki Vardiyadan Kopyala */}
      <Modal
        open={copyOpen}
        title="Önceki Vardiyadan Sefer Kopyala"
        onClose={() => setCopyOpen(false)}
      >
        <form onSubmit={handleCopyShiftTrips} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Kaynak Vardiya</label>
            <select
              value={copySourceShiftId}
              onChange={(e) => setCopySourceShiftId(e.target.value)}
              required
              className="min-h-12 rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {shiftsWithTrips.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shift_date} • {s.title}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-gray-600">
            Seçili vardiyadaki tüm araçlar, durak sırası ve saatleri bu vardiyaya Taslak olarak
            kopyalanır.
          </p>
          <Button type="submit" fullWidth disabled={busyAction === 'copy-trips'}>
            {busyAction === 'copy-trips' ? 'Kopyalanıyor...' : 'Taslak Olarak Kopyala'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Şablonum Olarak Kaydet */}
      <Modal
        open={Boolean(saveTplTrip)}
        title="Rotayı Kendi Şablonum Olarak Kaydet"
        onClose={() => setSaveTplTrip(null)}
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <Input
            label="Şablon Adı"
            placeholder="Örn. Darıca Sabah Standart Rotası"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            required
          />
          <Button type="submit" fullWidth disabled={busyAction === 'save-tpl'}>
            {busyAction === 'save-tpl' ? 'Kaydediliyor...' : 'Şablonu Kaydet'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Global Durak Havuzunu Düzenle / Yeni Durak Ekle */}
      <Modal
        open={stopModalOpen}
        title={
          editingMasterStop
            ? 'Global Durak Bilgilerini Düzenle'
            : 'Global Havuza Yeni Durak Ekle'
        }
        onClose={() => {
          setStopModalOpen(false);
          setEditingMasterStop(null);
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busyAction === 'save-stop') return;
            setBusyAction('save-stop');
            try {
              await upsertMasterStop({
                id: editingMasterStop?.id || editingMasterStop?.slug,
                canonical_name: stopNameInput,
                district: stopDistrictInput,
                address: stopAddressInput,
                maps_url: stopMapsInput || null,
                lat: stopLatInput,
                lng: stopLngInput,
                aliases: stopAliasesInput
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
                is_ambiguous: stopAmbiguousInput,
                enableForWorkspace: !editingMasterStop,
              });
              toast.success(
                editingMasterStop
                  ? 'Durak bilgileri genel havuzda güncellendi.'
                  : 'Yeni durak genel havuza ve desteklenenlere eklendi.',
              );
              setStopModalOpen(false);
              setEditingMasterStop(null);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Durak kaydedilemedi.');
            } finally {
              setBusyAction(null);
            }
          }}
          className="space-y-4"
        >
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Buradan yapılan değişiklikler global durak havuzunu günceller; aynı
            durağı kullanan diğer İK firmaları ve çalışanlar da güncel adı/adresi görür.
          </div>
          <PlaceSearchInput
            label="Haritadan Yer / Cadde / İşletme Ara"
            onSelectPlace={(place) => {
              setStopNameInput(place.name);
              setStopDistrictInput(place.district);
              setStopAddressInput(place.address);
              setStopMapsInput(place.mapsUrl);
              setStopLatInput(place.lat);
              setStopLngInput(place.lng);
            }}
          />
          <Input
            label="Durak Adı"
            placeholder="Örn. Kültür Merkezi (Çayırova Özgürlük Şb.)"
            value={stopNameInput}
            onChange={(e) => setStopNameInput(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">İlçe</label>
            <select
              value={stopDistrictInput}
              onChange={(e) => setStopDistrictInput(e.target.value)}
              className="min-h-12 rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {['Gebze', 'Darıca', 'Çayırova', 'Dilovası', 'Tuzla', 'Pendik', 'İzmit', 'Belirsiz'].map(
                (d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ),
              )}
            </select>
          </div>
          <Input
            label="Açık Adres / Tarif"
            placeholder="Mahalle, cadde ve şube tarifi..."
            value={stopAddressInput}
            onChange={(e) => setStopAddressInput(e.target.value)}
          />
          <Input
            label="Google Maps Linki (Opsiyonel)"
            placeholder="https://maps.google.com/..."
            value={stopMapsInput}
            onChange={(e) => setStopMapsInput(e.target.value)}
          />
          <Input
            label="Arama Takma Adları (Virgülle)"
            placeholder="örn. kultur merkezi, cayirova kultur"
            value={stopAliasesInput}
            onChange={(e) => setStopAliasesInput(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
            <input
              type="checkbox"
              checked={stopAmbiguousInput}
              onChange={(e) => setStopAmbiguousInput(e.target.checked)}
              className="h-5 w-5 rounded border-gray-300"
            />
            <span>Belirsiz / şube kontrolü gerektiriyor olarak işaretle</span>
          </label>
          <Button type="submit" fullWidth disabled={busyAction === 'save-stop' || !stopNameInput.trim()}>
            {busyAction === 'save-stop'
              ? 'Kaydediliyor...'
              : editingMasterStop
                ? 'Genel Havuzda Güncelle'
                : 'Havuza ve Fabrikaya Ekle'}
          </Button>
        </form>
      </Modal>

      {/* Modal: Sınırsız Rota Önizleme Haritası */}
      {mapModalTrip ? (
        <Suspense fallback={null}>
          {(() => {
            const modalRoute = shuttleRoutes.find((r) => r.id === mapModalTrip.route_id);
            const modalDir = mapModalTrip.trip_direction || 'arrival';
            const modalPassengers = comingRecords.filter(
              (r) => getAssignedRouteId(r) === mapModalTrip.route_id,
            );
            return (
              <RouteMapModal
                open={Boolean(mapModalTrip)}
                title={`${modalRoute?.name || 'Servis'} — Tüm Rota Haritası`}
                onClose={() => setMapModalTrip(null)}
                stops={mapModalTrip.stops.map((st) => ({
                  stop_slug: st.stop_slug,
                  stop_name: st.stop_name,
                  pickup_time: st.pickup_time,
                  passengerCount: modalPassengers.filter((p) => p.stop_slug === st.stop_slug).length,
                }))}
                masterStops={stops}
                factory={activeFactory}
                direction={modalDir}
                legs={buildGoogleMapsRouteLegs({
                  stops: mapModalTrip.stops,
                  masterStops: stops,
                  factory: activeFactory,
                  direction: modalDir,
                })}
              />
            );
          })()}
        </Suspense>
      ) : null}
    </div>
  );
}
