import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, ExternalLink, Loader2, MapPin, Navigation } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import {
  fetchOsrmRoutePolyline,
  hasExactStopCoords,
  resolveFactoryCoords,
  resolveStopCoords,
  type GoogleMapsLeg,
  type LatLng,
} from '@/lib/routeOptimizer';
import type { MasterStop } from '@/types/database';

export interface RouteMapStopItem {
  stop_slug: string;
  stop_name: string;
  pickup_time?: string | null;
  address?: string | null;
  maps_url?: string | null;
  lat?: number | null;
  lng?: number | null;
  passengerCount?: number;
}

interface RouteMapModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  stops: RouteMapStopItem[];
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
  legs: GoogleMapsLeg[];
}

function createPopupContent(
  lines: Array<{ text: string; bold?: boolean; italic?: boolean }>,
): HTMLDivElement {
  const wrapper = document.createElement('div');
  lines.forEach((line, idx) => {
    if (idx > 0) {
      wrapper.appendChild(document.createElement('br'));
    }
    const el = line.bold
      ? document.createElement('strong')
      : line.italic
        ? document.createElement('em')
        : document.createElement('span');
    el.textContent = line.text;
    wrapper.appendChild(el);
  });
  return wrapper;
}

export function RouteMapModal({
  open,
  title,
  onClose,
  stops,
  masterStops = [],
  factory,
  direction,
  legs,
}: RouteMapModalProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersByKeyRef = useRef<Map<string, L.Marker>>(new Map());
  const [loadingLine, setLoadingLine] = useState(false);
  const [isRoadGeometry, setIsRoadGeometry] = useState<boolean>(true);
  const [activePinKey, setActivePinKey] = useState<string | null>(null);

  const resolvedStops = useMemo(() => {
    const stopBySlug = new Map(masterStops.map((s) => [s.slug, s]));
    return stops.map((st, idx) => {
      const m = stopBySlug.get(st.stop_slug);
      const stopMeta = {
        slug: st.stop_slug,
        canonical_name: m?.canonical_name || st.stop_name,
        address: st.address ?? m?.address ?? null,
        district: m?.district ?? null,
        maps_url: st.maps_url ?? m?.maps_url ?? null,
        lat: st.lat ?? m?.lat ?? null,
        lng: st.lng ?? m?.lng ?? null,
      };
      return {
        ...st,
        order: idx + 1,
        key: `${st.stop_slug}-${idx}`,
        coords: resolveStopCoords(stopMeta),
        isExact: hasExactStopCoords(stopMeta),
      };
    });
  }, [stops, masterStops]);

  const factoryCoords = useMemo(() => resolveFactoryCoords(factory), [factory]);
  const factoryIsExact = useMemo(() => hasExactStopCoords(factory || {}), [factory]);
  const estimatedCount = useMemo(
    () => resolvedStops.filter((s) => !s.isExact).length + (factoryIsExact ? 0 : 1),
    [resolvedStops, factoryIsExact],
  );

  const propsRef = useRef({ resolvedStops, factoryCoords, factoryIsExact, factory, direction });
  propsRef.current = { resolvedStops, factoryCoords, factoryIsExact, factory, direction };

  const routeKey = `${open ? '1' : '0'}|${direction}|${factory?.name || ''}|${factory?.lat ?? ''}|${factory?.lng ?? ''}|${stops
    .map((s) => `${s.stop_slug}:${s.pickup_time || ''}`)
    .join(',')}`;

  useEffect(() => {
    const {
      resolvedStops: curStops,
      factoryCoords: curFactoryCoords,
      factoryIsExact: curFactoryIsExact,
      factory: curFactory,
      direction: curDirection,
    } = propsRef.current;
    if (!open || !mapElRef.current || curStops.length === 0) return;

    let cancelled = false;
    markersByKeyRef.current.clear();

    const orderedPoints: LatLng[] =
      curDirection === 'departure'
        ? [curFactoryCoords, ...curStops.map((s) => s.coords)]
        : [...curStops.map((s) => s.coords), curFactoryCoords];

    const map = L.map(mapElRef.current, {
      zoomControl: true,
      attributionControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
    });
    mapInstanceRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const bounds = L.latLngBounds(orderedPoints.map((p) => [p.lat, p.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [36, 36], animate: false });

    for (const st of curStops) {
      const bg = st.isExact ? '#0f172a' : '#b45309';
      const icon = L.divIcon({
        className: 'custom-stop-pin',
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;">${st.order}</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      const marker = L.marker([st.coords.lat, st.coords.lng], { icon }).addTo(map);
      const timePart = st.pickup_time ? ` • ${st.pickup_time}` : '';
      const popupLines: Array<{ text: string; bold?: boolean; italic?: boolean }> = [
        { text: `${st.order}. ${st.stop_name}${timePart}`, bold: true },
      ];
      if (typeof st.passengerCount === 'number') {
        popupLines.push({ text: `Yolcu: ${st.passengerCount}` });
      }
      if (!st.isExact) {
        popupLines.push({ text: '(~Tahmini konum)', italic: true });
      }
      marker.bindPopup(createPopupContent(popupLines));
      markersByKeyRef.current.set(st.key, marker);
    }

    const facIcon = L.divIcon({
      className: 'custom-factory-pin',
      html: `<div style="width:32px;height:32px;border-radius:9999px;background:#047857;color:#fff;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;">F</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    const facMarker = L.marker([curFactoryCoords.lat, curFactoryCoords.lng], { icon: facIcon }).addTo(
      map,
    );
    const facLines: Array<{ text: string; bold?: boolean; italic?: boolean }> = [
      { text: curFactory?.name || 'Fabrika', bold: true },
    ];
    if (!curFactoryIsExact) {
      facLines.push({ text: '(~Tahmini konum)', italic: true });
    }
    facMarker.bindPopup(createPopupContent(facLines));
    markersByKeyRef.current.set('factory', facMarker);

    setLoadingLine(true);
    fetchOsrmRoutePolyline(orderedPoints).then((res) => {
      if (cancelled || !mapInstanceRef.current) return;
      setIsRoadGeometry(res.isRoadGeometry);
      const polyCoords = res.path.map((p) => [p.lat, p.lng] as [number, number]);
      L.polyline(polyCoords, {
        color: '#2563eb',
        weight: 4,
        opacity: 0.85,
        dashArray: res.isRoadGeometry ? undefined : '6, 8',
      }).addTo(mapInstanceRef.current);
      setLoadingLine(false);
    });

    const resizeTimer = window.setTimeout(() => {
      if (!cancelled && mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ animate: false });
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(resizeTimer);
      markersByKeyRef.current.clear();
      try {
        map.stop();
        map.remove();
      } catch {
        // ignore leaflet teardown race
      }
      mapInstanceRef.current = null;
    };
  }, [routeKey, open]);

  function focusMarker(key: string, coords: LatLng) {
    setActivePinKey(key);
    const map = mapInstanceRef.current;
    const marker = markersByKeyRef.current.get(key);
    if (!map) return;
    map.setView([coords.lat, coords.lng], Math.max(map.getZoom(), 15), { animate: false });
    if (marker) {
      marker.openPopup();
    }
  }

  const factoryRow = (
    <button
      key="factory"
      type="button"
      onClick={() => focusMarker('factory', factoryCoords)}
      className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-emerald-50 ${
        activePinKey === 'factory' ? 'bg-emerald-50' : ''
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-[11px] font-bold text-white">
          F
        </span>
        <span className="truncate font-bold text-gray-900">
          {factory?.name || 'Fabrika'} (Varış / Çıkış)
        </span>
      </div>
      {!factoryIsExact ? (
        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
          ~Tahmini
        </span>
      ) : null}
    </button>
  );

  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
          <span>
            Toplam <strong>{stops.length} durak</strong> + {factory?.name || 'Fabrika'}
          </span>
          {loadingLine ? (
            <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Yol çizgisi hesaplanıyor...
            </span>
          ) : (
            <span>{isRoadGeometry ? 'Gerçek yol çizgisi' : 'Kuşbakışı rota çizgisi'}</span>
          )}
        </div>

        {estimatedCount > 0 ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>{estimatedCount} nokta</strong> tahmini konumda gösteriliyor —{' '}
              <em>Desteklenen Duraklar</em> sekmesindeki <strong>Koordinatları Tamamla</strong>{' '}
              butonuyla gerçek konuma çekebilirsiniz.
            </span>
          </div>
        ) : null}

        <div
          ref={mapElRef}
          className="h-80 w-full overflow-hidden rounded-xl border border-gray-300 bg-gray-100 sm:h-96"
        />

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
            <MapPin className="h-3.5 w-3.5" />
            <span>Sıralı Durak Listesi (haritada odaklamak için tıklayın):</span>
          </div>
          <div className="max-h-48 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 bg-white">
            {direction === 'departure' ? factoryRow : null}
            {resolvedStops.map((st) => (
              <button
                key={st.key}
                type="button"
                onClick={() => focusMarker(st.key, st.coords)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-gray-50 ${
                  activePinKey === st.key ? 'bg-slate-50' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${
                      st.isExact ? 'bg-slate-900' : 'bg-amber-700'
                    }`}
                  >
                    {st.order}
                  </span>
                  <span className="truncate font-semibold text-gray-900">{st.stop_name}</span>
                  {!st.isExact ? (
                    <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                      ~Tahmini
                    </span>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-gray-600">
                  {typeof st.passengerCount === 'number' ? (
                    <span>{st.passengerCount} yolcu</span>
                  ) : null}
                  {st.pickup_time ? (
                    <span className="font-mono font-bold text-gray-800">{st.pickup_time}</span>
                  ) : null}
                </div>
              </button>
            ))}
            {direction === 'arrival' ? factoryRow : null}
          </div>
        </div>

        {legs.length > 0 ? (
          <div className="space-y-1.5 border-t border-gray-200 pt-3">
            <div className="text-xs font-bold text-gray-700">
              {legs.length > 1
                ? `Google Maps 10 durak sınırı nedeniyle rota ${legs.length} etaba bölündü (hiçbir durak atlanmaz):`
                : 'Google Maps ile Sıralı Navigasyon:'}
            </div>
            <div className="flex flex-wrap gap-2">
              {legs.map((leg) => (
                <a
                  key={leg.label}
                  href={leg.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  <span>{leg.label}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
