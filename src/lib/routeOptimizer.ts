import { trNormalize } from '@/lib/turkishSearch';
import type { Factory, MasterStop, TripStopItem } from '@/types/database';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface OptimizedRouteResult {
  stops: TripStopItem[];
  departureTime: string;
  totalMinutes: number;
  totalKm: number;
  targetArrivalTime: string | null;
  source: 'osrm' | 'estimated';
}

const DISTRICT_CENTERS: Record<string, LatLng> = {
  darica: { lat: 40.7697, lng: 29.3733 },
  gebze: { lat: 40.8027, lng: 29.4307 },
  cayirova: { lat: 40.8247, lng: 29.3736 },
  dilovasi: { lat: 40.7856, lng: 29.5419 },
  tuzla: { lat: 40.8165, lng: 29.3016 },
  pendik: { lat: 40.8781, lng: 29.2335 },
  izmit: { lat: 40.7654, lng: 29.9408 },
  korfez: { lat: 40.7772, lng: 29.7403 },
  sekerpinar: { lat: 40.8648, lng: 29.3834 },
  belirsiz: { lat: 40.8027, lng: 29.4307 },
};

// Gebze / Darıca / Çayırova / Tuzla bölgesi ana mahalle ve kritik durak koordinatları
const AREA_ANCHORS: Array<{ keywords: string[]; coords: LatLng }> = [
  { keywords: ['bayramoglu', 'baliyanoz'], coords: { lat: 40.7865, lng: 29.351 } },
  { keywords: ['emek', 'salman et', 'fatih sultan'], coords: { lat: 40.7885, lng: 29.3658 } },
  { keywords: ['nenehatun', 'lokman hekim', 'cevizi', 'cevizli', 'go petrol'], coords: { lat: 40.7825, lng: 29.3822 } },
  { keywords: ['kazim karabekir', 'osmangazi', 'istasyon', 'eski ptt', 'baglarbasi'], coords: { lat: 40.7755, lng: 29.3885 } },
  { keywords: ['abdi ipekci', 'camlik', 'cinaralt', 'darica merkez', 'farabi'], coords: { lat: 40.7645, lng: 29.3765 } },
  { keywords: ['piri reis', 'yelkenkaya', 'tuzla cd'], coords: { lat: 40.7692, lng: 29.3545 } },
  { keywords: ['gtu', 'gebze teknik', 'marmaray'], coords: { lat: 40.8085, lng: 29.3592 } },
  { keywords: ['yenimahalle', 'mutlukent', 'sekerpinar', 'tosb', 'gosb', 'oplog'], coords: { lat: 40.8625, lng: 29.3855 } },
  { keywords: ['ozgurluk', 'ataturk mh', 'inomu', 'emkay', 'cayırova', 'cayirova'], coords: { lat: 40.8245, lng: 29.3735 } },
  { keywords: ['akse', 'aksekoy', 'turkbey'], coords: { lat: 40.8368, lng: 29.3912 } },
  { keywords: ['adem yavuz', 'cumhuriyet mh', 'mimarsinan', 'beylikbagi'], coords: { lat: 40.8065, lng: 29.3965 } },
  { keywords: ['tatlikuyu', 'gebze istasyon', 'guzeller', 'koseler'], coords: { lat: 40.7932, lng: 29.4192 } },
  { keywords: ['carsi', 'meydan', 'haci halil', 'osman yilmaz', 'eskihisar'], coords: { lat: 40.7985, lng: 29.4318 } },
  { keywords: ['arapcesme', 'mevlana', 'sultan orhan', 'kirazpinar', 'baris'], coords: { lat: 40.8165, lng: 29.4368 } },
  { keywords: ['sifa', 'mimar sinan tuzla', 'aydintepe', 'icmeler'], coords: { lat: 40.8295, lng: 29.3365 } },
];

/**
 * Google Maps linkinden (@lat,lng, !3d..!4d.., q=lat,lng) koordinat çıkarır.
 */
export function extractCoordsFromMapsUrl(url: string | null | undefined): LatLng | null {
  if (!url) return null;
  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lng) <= 180
      ) {
        return { lat, lng };
      }
    }
  }
  return null;
}

function deterministicJitter(seedText: string): LatLng {
  let hash = 0;
  for (let i = 0; i < seedText.length; i += 1) {
    hash = (hash * 31 + seedText.charCodeAt(i)) | 0;
  }
  const latOff = (((hash & 0xff) / 255) - 0.5) * 0.003;
  const lngOff = ((((hash >> 8) & 0xff) / 255) - 0.5) * 0.003;
  return { lat: latOff, lng: lngOff };
}

export function hasExactStopCoords(stop: {
  lat?: number | null;
  lng?: number | null;
  maps_url?: string | null;
}): boolean {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return Number.isFinite(stop.lat) && Number.isFinite(stop.lng);
  }
  return extractCoordsFromMapsUrl(stop.maps_url) !== null;
}

/**
 * Durak koordinatını (lat/lng -> Maps URL -> mahalle ankrajı -> ilçe merkezi) sırasıyla çözümler.
 */
export function resolveStopCoords(stop: {
  slug?: string;
  canonical_name?: string;
  address?: string | null;
  district?: string | null;
  maps_url?: string | null;
  lat?: number | null;
  lng?: number | null;
}): LatLng {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return { lat: stop.lat, lng: stop.lng };
  }
  const fromUrl = extractCoordsFromMapsUrl(stop.maps_url);
  if (fromUrl) return fromUrl;

  const haystack = trNormalize(`${stop.canonical_name || ''} ${stop.address || ''}`);
  for (const anchor of AREA_ANCHORS) {
    if (anchor.keywords.some((kw) => haystack.includes(kw))) {
      const j = deterministicJitter(stop.slug || stop.canonical_name || 'stop');
      return { lat: anchor.coords.lat + j.lat * 0.45, lng: anchor.coords.lng + j.lng * 0.45 };
    }
  }

  const distKey = trNormalize(stop.district || 'gebze');
  const center = DISTRICT_CENTERS[distKey] || DISTRICT_CENTERS.gebze;
  const j = deterministicJitter(stop.slug || stop.canonical_name || distKey);
  return { lat: center.lat + j.lat, lng: center.lng + j.lng };
}

export function resolveFactoryCoords(
  factory:
    | {
        name?: string;
        address?: string | null;
        district?: string | null;
        maps_url?: string | null;
        lat?: number | null;
        lng?: number | null;
      }
    | undefined,
): LatLng {
  if (!factory) return DISTRICT_CENTERS.sekerpinar;
  return resolveStopCoords({
    canonical_name: factory.name,
    address: factory.address,
    district: factory.district,
    maps_url: factory.maps_url,
    lat: factory.lat,
    lng: factory.lng,
  });
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function addMinutesHHMM(hhmm: string, deltaMinutes: number): string {
  const [hStr, mStr] = (hhmm || '08:30').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm || '08:30';
  const total = (((h * 60 + m + deltaMinutes) % 1440) + 1440) % 1440;
  const nh = String(Math.floor(total / 60)).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

interface DistanceMatrix {
  minutes: number[][];
  km: number[][];
  source: 'osrm' | 'estimated';
}

function buildEstimatedMatrix(points: LatLng[]): DistanceMatrix {
  const n = points.length;
  const minutes: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const km: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const roadFactor = 1.32;
  const avgSpeedKmh = 28;

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue;
      const dist = haversineKm(points[i], points[j]) * roadFactor;
      km[i][j] = dist;
      minutes[i][j] = Math.max(2, (dist / avgSpeedKmh) * 60);
    }
  }
  return { minutes, km, source: 'estimated' };
}

async function fetchRouteMatrix(points: LatLng[]): Promise<DistanceMatrix> {
  if (points.length < 2 || points.length > 45) {
    return buildEstimatedMatrix(points);
  }
  const coordsParam = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://router.project-osrm.org/table/v1/driving/${coordsParam}?annotations=duration,distance`,
      { signal: controller.signal },
    );
    if (!res.ok) return buildEstimatedMatrix(points);
    const json = (await res.json()) as {
      code?: string;
      durations?: Array<Array<number | null>>;
      distances?: Array<Array<number | null>>;
    };
    if (json.code !== 'Ok' || !json.durations || !json.distances) {
      return buildEstimatedMatrix(points);
    }
    const n = points.length;
    const fallback = buildEstimatedMatrix(points);
    const minutes: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => {
        const sec = json.durations?.[i]?.[j];
        return typeof sec === 'number' && sec >= 0 ? sec / 60 : fallback.minutes[i][j];
      }),
    );
    const km: number[][] = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => {
        const m = json.distances?.[i]?.[j];
        return typeof m === 'number' && m >= 0 ? m / 1000 : fallback.km[i][j];
      }),
    );
    return { minutes, km, source: 'osrm' };
  } catch {
    return buildEstimatedMatrix(points);
  } finally {
    window.clearTimeout(timer);
  }
}

function twoOptOpenPath(
  order: number[],
  fixedEndNode: number | null,
  fixedStartNode: number | null,
  cost: number[][],
  lockFirst = false,
): number[] {
  const path = [...order];
  if (path.length < (lockFirst ? 4 : 3)) return path;

  const legCost = (arr: number[]) => {
    let sum = 0;
    for (let k = 0; k < arr.length - 1; k += 1) {
      sum += cost[arr[k]][arr[k + 1]];
    }
    if (fixedStartNode !== null) sum += cost[fixedStartNode][arr[0]];
    if (fixedEndNode !== null) sum += cost[arr[arr.length - 1]][fixedEndNode];
    return sum;
  };

  let bestCost = legCost(path);
  let improved = true;
  let guard = 0;
  const startI = lockFirst ? 1 : 0;
  while (improved && guard < 40) {
    improved = false;
    guard += 1;
    for (let i = startI; i < path.length - 1; i += 1) {
      for (let j = i + 1; j < path.length; j += 1) {
        const candidate = [
          ...path.slice(0, i),
          ...path.slice(i, j + 1).reverse(),
          ...path.slice(j + 1),
        ];
        const candCost = legCost(candidate);
        if (candCost + 0.05 < bestCost) {
          path.splice(0, path.length, ...candidate);
          bestCost = candCost;
          improved = true;
        }
      }
    }
  }
  return path;
}

function solveShortestStopOrder(
  stopCount: number,
  factoryIndex: number,
  direction: 'arrival' | 'departure',
  cost: number[][],
  fixedStartIdx: number | null = null,
): number[] {
  if (stopCount <= 1) return Array.from({ length: stopCount }, (_, i) => i);

  const buildFromStart = (startIdx: number, lockFirst = false): number[] => {
    const visited = new Set<number>([startIdx]);
    const path = [startIdx];
    while (visited.size < stopCount) {
      const last = path[path.length - 1];
      let bestNext = -1;
      let bestScore = Infinity;
      for (let cand = 0; cand < stopCount; cand += 1) {
        if (visited.has(cand)) continue;
        const score = cost[last][cand];
        if (score < bestScore) {
          bestScore = score;
          bestNext = cand;
        }
      }
      if (bestNext < 0) break;
      visited.add(bestNext);
      path.push(bestNext);
    }
    return twoOptOpenPath(
      path,
      direction === 'arrival' ? factoryIndex : null,
      direction === 'departure' ? factoryIndex : null,
      cost,
      lockFirst,
    );
  };

  if (fixedStartIdx !== null && fixedStartIdx >= 0 && fixedStartIdx < stopCount) {
    return buildFromStart(fixedStartIdx, true);
  }

  if (direction === 'departure') {
    // Fabrikadan ilk çıkılacak en yakın duraklardan başla
    const sortedFromFactory = Array.from({ length: stopCount }, (_, i) => i).sort(
      (a, b) => cost[factoryIndex][a] - cost[factoryIndex][b],
    );
    let bestPath = buildFromStart(sortedFromFactory[0]);
    const calcCost = (arr: number[]) => {
      let total = cost[factoryIndex][arr[0]];
      for (let k = 0; k < arr.length - 1; k += 1) total += cost[arr[k]][arr[k + 1]];
      return total;
    };
    let bestVal = calcCost(bestPath);
    for (const s of sortedFromFactory.slice(1, Math.min(4, sortedFromFactory.length))) {
      const p = buildFromStart(s);
      const v = calcCost(p);
      if (v < bestVal) {
        bestVal = v;
        bestPath = p;
      }
    }
    return bestPath;
  }

  // Gelişte: tüm başlangıç adaylarını (<= 18 ise hepsi, değilse en uzak 8'i) deneyip fabrika bitişli en kısa yolu seç
  const sortedFarthest = Array.from({ length: stopCount }, (_, i) => i).sort(
    (a, b) => cost[b][factoryIndex] - cost[a][factoryIndex],
  );
  const candidates = stopCount <= 18 ? sortedFarthest : sortedFarthest.slice(0, 8);
  const calcArrivalCost = (arr: number[]) => {
    let total = cost[arr[arr.length - 1]][factoryIndex];
    for (let k = 0; k < arr.length - 1; k += 1) total += cost[arr[k]][arr[k + 1]];
    return total;
  };
  let bestPath = buildFromStart(candidates[0]);
  let bestVal = calcArrivalCost(bestPath);
  for (const s of candidates.slice(1)) {
    const p = buildFromStart(s);
    const v = calcArrivalCost(p);
    if (v < bestVal) {
      bestVal = v;
      bestPath = p;
    }
  }
  return bestPath;
}

function buildRouteTimetableForOrder(params: {
  stops: TripStopItem[];
  order: number[];
  factoryIndex: number;
  matrix: { minutes: number[][]; km: number[][]; source: 'osrm' | 'estimated' };
  direction: 'arrival' | 'departure';
  shiftStartTime: string;
  shiftEndTime: string;
  earlyArrivalMinutes: number;
  fallbackDepartureTime?: string | null;
}): OptimizedRouteResult {
  const {
    stops,
    order,
    factoryIndex,
    matrix,
    direction,
    shiftStartTime,
    shiftEndTime,
    earlyArrivalMinutes,
    fallbackDepartureTime,
  } = params;

  let totalMinutes = 0;
  let totalKm = 0;
  for (let k = 0; k < order.length - 1; k += 1) {
    totalMinutes += matrix.minutes[order[k]][order[k + 1]];
    totalKm += matrix.km[order[k]][order[k + 1]];
  }
  if (direction === 'arrival') {
    totalMinutes += matrix.minutes[order[order.length - 1]][factoryIndex];
    totalKm += matrix.km[order[order.length - 1]][factoryIndex];
  } else {
    totalMinutes += matrix.minutes[factoryIndex][order[0]];
    totalKm += matrix.km[factoryIndex][order[0]];
  }

  const orderedItems = order.map((idx) => stops[idx]);
  let timedStops: TripStopItem[];
  let departureTime: string;
  let targetArrivalTime: string | null = null;

  if (direction === 'arrival') {
    const safeEarly = Math.max(0, Math.min(120, earlyArrivalMinutes));
    targetArrivalTime = addMinutesHHMM(shiftStartTime || '08:30', -safeEarly);
    const times = Array<string>(orderedItems.length).fill(targetArrivalTime);

    const lastToFactoryMin = Math.max(
      3,
      Math.round(matrix.minutes[order[order.length - 1]][factoryIndex] + 2),
    );
    let cursorTime = addMinutesHHMM(targetArrivalTime, -lastToFactoryMin);
    times[orderedItems.length - 1] = cursorTime;

    for (let k = orderedItems.length - 2; k >= 0; k -= 1) {
      const legMin = Math.max(2, Math.round(matrix.minutes[order[k]][order[k + 1]] + 1));
      cursorTime = addMinutesHHMM(cursorTime, -legMin);
      times[k] = cursorTime;
    }

    departureTime = times[0];
    timedStops = orderedItems.map((st, idx) => ({
      ...st,
      stop_order: idx + 1,
      pickup_time: times[idx],
    }));
  } else {
    const exitTime = addMinutesHHMM(shiftEndTime || fallbackDepartureTime || '18:30', 10);
    departureTime = exitTime;
    let cursorTime = addMinutesHHMM(
      exitTime,
      Math.max(2, Math.round(matrix.minutes[factoryIndex][order[0]] + 1)),
    );
    const times: string[] = [cursorTime];
    for (let k = 0; k < order.length - 1; k += 1) {
      const legMin = Math.max(2, Math.round(matrix.minutes[order[k]][order[k + 1]] + 1));
      cursorTime = addMinutesHHMM(cursorTime, legMin);
      times.push(cursorTime);
    }
    timedStops = orderedItems.map((st, idx) => ({
      ...st,
      stop_order: idx + 1,
      pickup_time: times[idx],
    }));
  }

  return {
    stops: timedStops,
    departureTime,
    totalMinutes: Math.max(1, Math.round(totalMinutes + orderedItems.length)),
    totalKm: Math.round(totalKm * 10) / 10,
    targetArrivalTime,
    source: matrix.source,
  };
}

/**
 * Verilen durak listesini OSRM gerçek yol süresi / koordinat matrisi ile en kısa rotaya dizer
 * ve vardiya saatine göre tüm durak biniş/bırakış saatlerini otomatik doldurur.
 */
export async function optimizeShuttleRoute(params: {
  stops: TripStopItem[];
  masterStops: MasterStop[];
  factory: Factory | undefined;
  direction: 'arrival' | 'departure';
  shiftStartTime: string;
  shiftEndTime: string;
  earlyArrivalMinutes: number;
  fallbackDepartureTime?: string | null;
  startStopSlug?: string | null;
}): Promise<OptimizedRouteResult> {
  const {
    stops,
    masterStops,
    factory,
    direction,
    shiftStartTime,
    shiftEndTime,
    earlyArrivalMinutes,
    fallbackDepartureTime,
    startStopSlug,
  } = params;

  if (stops.length === 0) {
    return {
      stops: [],
      departureTime: fallbackDepartureTime || '08:30',
      totalMinutes: 0,
      totalKm: 0,
      targetArrivalTime: null,
      source: 'estimated',
    };
  }

  const stopBySlug = new Map(masterStops.map((s) => [s.slug, s]));
  const stopCoords: LatLng[] = stops.map((item) => {
    const m = stopBySlug.get(item.stop_slug);
    return resolveStopCoords({
      slug: item.stop_slug,
      canonical_name: m?.canonical_name || item.stop_name,
      address: m?.address ?? null,
      district: m?.district ?? null,
      maps_url: m?.maps_url ?? null,
      lat: m?.lat ?? null,
      lng: m?.lng ?? null,
    });
  });
  const factoryCoord = resolveFactoryCoords(factory);
  const allPoints = [...stopCoords, factoryCoord];
  const factoryIndex = allPoints.length - 1;

  const matrix = await fetchRouteMatrix(allPoints);
  const fixedStartIdx = startStopSlug
    ? stops.findIndex((s) => s.stop_slug === startStopSlug)
    : -1;
  const order = solveShortestStopOrder(
    stops.length,
    factoryIndex,
    direction,
    matrix.minutes,
    fixedStartIdx >= 0 ? fixedStartIdx : null,
  );

  return buildRouteTimetableForOrder({
    stops,
    order,
    factoryIndex,
    matrix,
    direction,
    shiftStartTime,
    shiftEndTime,
    earlyArrivalMinutes,
    fallbackDepartureTime,
  });
}

/**
 * Mevcut durak sırasını tersine çevirir ve saatleri fabrika varış/çıkış yönüne göre yeniden hesaplar.
 */
export async function reverseAndRetimeShuttleRoute(params: {
  stops: TripStopItem[];
  masterStops: MasterStop[];
  factory: Factory | undefined;
  direction: 'arrival' | 'departure';
  shiftStartTime: string;
  shiftEndTime: string;
  earlyArrivalMinutes: number;
  fallbackDepartureTime?: string | null;
}): Promise<OptimizedRouteResult> {
  const {
    stops,
    masterStops,
    factory,
    direction,
    shiftStartTime,
    shiftEndTime,
    earlyArrivalMinutes,
    fallbackDepartureTime,
  } = params;

  if (stops.length === 0) {
    return {
      stops: [],
      departureTime: fallbackDepartureTime || '08:30',
      totalMinutes: 0,
      totalKm: 0,
      targetArrivalTime: null,
      source: 'estimated',
    };
  }

  const reversed = [...stops].reverse();
  const stopBySlug = new Map(masterStops.map((s) => [s.slug, s]));
  const stopCoords: LatLng[] = reversed.map((item) => {
    const m = stopBySlug.get(item.stop_slug);
    return resolveStopCoords({
      slug: item.stop_slug,
      canonical_name: m?.canonical_name || item.stop_name,
      address: m?.address ?? null,
      district: m?.district ?? null,
      maps_url: m?.maps_url ?? null,
      lat: m?.lat ?? null,
      lng: m?.lng ?? null,
    });
  });
  const factoryCoord = resolveFactoryCoords(factory);
  const allPoints = [...stopCoords, factoryCoord];
  const factoryIndex = allPoints.length - 1;

  const matrix = await fetchRouteMatrix(allPoints);
  const order = Array.from({ length: reversed.length }, (_, i) => i);

  return buildRouteTimetableForOrder({
    stops: reversed,
    order,
    factoryIndex,
    matrix,
    direction,
    shiftStartTime,
    shiftEndTime,
    earlyArrivalMinutes,
    fallbackDepartureTime,
  });
}

/**
 * Mevcut durak sırasını bozmadan yeni durağı toplam mesafeyi en az uzatan araya yerleştirir.
 */
export function insertStopAtBestPosition(params: {
  existingStops: TripStopItem[];
  newStop: TripStopItem;
  masterStops: MasterStop[];
  factory: Factory | undefined;
  direction: 'arrival' | 'departure';
}): { stops: TripStopItem[]; insertedIndex: number } {
  const { existingStops, newStop, masterStops, factory, direction } = params;
  if (existingStops.length === 0) {
    return { stops: [{ ...newStop, stop_order: 1 }], insertedIndex: 0 };
  }

  const stopBySlug = new Map(masterStops.map((s) => [s.slug, s]));
  const getCoords = (item: TripStopItem): LatLng => {
    const m = stopBySlug.get(item.stop_slug);
    return resolveStopCoords({
      slug: item.stop_slug,
      canonical_name: m?.canonical_name || item.stop_name,
      address: m?.address ?? null,
      district: m?.district ?? null,
      maps_url: m?.maps_url ?? null,
      lat: m?.lat ?? null,
      lng: m?.lng ?? null,
    });
  };

  const existingCoords = existingStops.map(getCoords);
  const newCoord = getCoords(newStop);
  const factoryCoord = resolveFactoryCoords(factory);

  let bestPos = existingStops.length;
  let bestKm = Infinity;

  for (let pos = 0; pos <= existingStops.length; pos += 1) {
    const candidate = [
      ...existingCoords.slice(0, pos),
      newCoord,
      ...existingCoords.slice(pos),
    ];
    const chain =
      direction === 'departure' ? [factoryCoord, ...candidate] : [...candidate, factoryCoord];
    let total = 0;
    for (let k = 0; k < chain.length - 1; k += 1) {
      total += haversineKm(chain[k], chain[k + 1]);
    }
    if (total < bestKm) {
      bestKm = total;
      bestPos = pos;
    }
  }

  const merged = [
    ...existingStops.slice(0, bestPos),
    newStop,
    ...existingStops.slice(bestPos),
  ].map((st, idx) => ({
    ...st,
    stop_order: idx + 1,
  }));

  return { stops: merged, insertedIndex: bestPos };
}

export interface GoogleMapsLeg {
  label: string;
  url: string;
  fromLabel: string;
  toLabel: string;
}

/**
 * 10 noktadan fazla olan rotalarda hiçbir durağı atlamamak için rotayı
 * kesintisiz, birbiriyle örtüşen etaplara böler (örn. Etap 1: Durak 1–9, Etap 2: Durak 9–15 → Fabrika).
 */
export function buildGoogleMapsRouteLegs(params: {
  stops: Array<{
    stop_slug: string;
    stop_name: string;
    address?: string | null;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
  }>;
  masterStops?: MasterStop[];
  factory?: {
    name?: string;
    address?: string | null;
    district?: string | null;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
  };
  direction: 'arrival' | 'departure';
}): GoogleMapsLeg[] {
  const { stops, masterStops = [], factory, direction } = params;
  if (stops.length === 0) return [];

  const stopBySlug = new Map(masterStops.map((s) => [s.slug, s]));
  const stopPoints = stops.map((st, idx) => {
    const m = stopBySlug.get(st.stop_slug);
    const c = resolveStopCoords({
      slug: st.stop_slug,
      canonical_name: m?.canonical_name || st.stop_name,
      address: st.address ?? m?.address ?? null,
      district: m?.district ?? null,
      maps_url: st.maps_url ?? m?.maps_url ?? null,
      lat: st.lat ?? m?.lat ?? null,
      lng: st.lng ?? m?.lng ?? null,
    });
    return {
      coord: `${c.lat.toFixed(6)},${c.lng.toFixed(6)}`,
      label: `Durak ${idx + 1}`,
    };
  });

  const fc = resolveFactoryCoords(factory);
  const factoryNode = {
    coord: `${fc.lat.toFixed(6)},${fc.lng.toFixed(6)}`,
    label: factory?.name || 'Fabrika',
  };

  const fullChain =
    direction === 'departure' ? [factoryNode, ...stopPoints] : [...stopPoints, factoryNode];
  if (fullChain.length < 2) return [];

  const buildUrlForSlice = (slice: typeof fullChain) => {
    const origin = slice[0].coord;
    const destination = slice[slice.length - 1].coord;
    const middle = slice.slice(1, -1).map((x) => x.coord);
    const qs = new URLSearchParams({
      api: '1',
      origin,
      destination,
      travelmode: 'driving',
    });
    if (middle.length > 0) {
      qs.set('waypoints', middle.join('|'));
    }
    return `https://www.google.com/maps/dir/?${qs.toString()}`;
  };

  if (fullChain.length <= 10) {
    return [
      {
        label: 'Google Maps Navigasyonu',
        url: buildUrlForSlice(fullChain),
        fromLabel: fullChain[0].label,
        toLabel: fullChain[fullChain.length - 1].label,
      },
    ];
  }

  const legs: GoogleMapsLeg[] = [];
  let startIdx = 0;
  let legNum = 1;
  while (startIdx < fullChain.length - 1) {
    const endIdx = Math.min(startIdx + 9, fullChain.length - 1);
    const slice = fullChain.slice(startIdx, endIdx + 1);
    const fromLabel = slice[0].label;
    const toLabel = slice[slice.length - 1].label;
    legs.push({
      label: `Etap ${legNum} (${fromLabel} → ${toLabel})`,
      url: buildUrlForSlice(slice),
      fromLabel,
      toLabel,
    });
    if (endIdx >= fullChain.length - 1) break;
    startIdx = endIdx;
    legNum += 1;
  }
  return legs;
}

/**
 * İlk Google Maps navigasyon etabı URL'sini döndürür.
 */
export function buildGoogleMapsRouteUrl(params: {
  stops: Array<{
    stop_slug: string;
    stop_name: string;
    address?: string | null;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
  }>;
  masterStops?: MasterStop[];
  factory?: {
    name?: string;
    address?: string | null;
    district?: string | null;
    maps_url?: string | null;
    lat?: number | null;
    lng?: number | null;
  };
  direction: 'arrival' | 'departure';
}): string | null {
  return buildGoogleMapsRouteLegs(params)[0]?.url ?? null;
}

/**
 * OSRM üzerinden tüm duraklar + fabrika arasındaki gerçek karayolu çizgisini (polyline) çeker.
 */
export async function fetchOsrmRoutePolyline(points: LatLng[]): Promise<{
  path: LatLng[];
  isRoadGeometry: boolean;
}> {
  if (points.length < 2) {
    return { path: points, isRoadGeometry: false };
  }
  const coordsParam = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`,
      { signal: controller.signal },
    );
    if (!res.ok) return { path: points, isRoadGeometry: false };
    const json = (await res.json()) as {
      code?: string;
      routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
    };
    const rawCoords = json.routes?.[0]?.geometry?.coordinates;
    if (json.code !== 'Ok' || !rawCoords || rawCoords.length < 2) {
      return { path: points, isRoadGeometry: false };
    }
    return {
      path: rawCoords.map(([lng, lat]) => ({ lat, lng })),
      isRoadGeometry: true,
    };
  } catch {
    return { path: points, isRoadGeometry: false };
  } finally {
    window.clearTimeout(timer);
  }
}
