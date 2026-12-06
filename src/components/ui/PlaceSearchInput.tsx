import { useEffect, useRef, useState } from 'react';
import { Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import { trNormalize } from '@/lib/turkishSearch';

export interface PlaceSearchResult {
  name: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  mapsUrl: string;
  category?: string;
}

type DropdownSuggestion =
  | {
      kind: 'google';
      id: string;
      placeId: string;
      name: string;
      district: string;
      address: string;
    }
  | {
      kind: 'osm';
      id: string;
      name: string;
      district: string;
      address: string;
      place: PlaceSearchResult;
    };

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

const KNOWN_DISTRICTS = [
  'Darıca',
  'Gebze',
  'Çayırova',
  'Dilovası',
  'Tuzla',
  'Pendik',
  'İzmit',
  'Körfez',
];

function createSessionToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

function detectDistrictFromText(rawParts: Array<string | undefined | null>): string {
  const cleanParts = rawParts
    .map((p) => (p || '').trim())
    .filter(Boolean);
  const joined = trNormalize(cleanParts.join(' '));
  for (const d of KNOWN_DISTRICTS) {
    if (joined.includes(trNormalize(d))) {
      return d;
    }
  }
  for (const part of cleanParts) {
    const slashMatch = part.match(/([^,/]+)\s*\/\s*[^,/]+/);
    if (slashMatch?.[1]?.trim()) {
      return slashMatch[1].trim();
    }
  }
  return 'Belirsiz';
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    locality?: string;
    suburb?: string;
    city?: string;
    county?: string;
    state?: string;
    osm_value?: string;
    osm_key?: string;
  };
}

interface NominatimItem {
  display_name?: string;
  name?: string;
  lat?: string;
  lon?: string;
  type?: string;
  address?: {
    road?: string;
    house_number?: string;
    neighbourhood?: string;
    suburb?: string;
    quarter?: string;
    town?: string;
    city_district?: string;
    county?: string;
    city?: string;
    province?: string;
  };
}

function buildMapsSearchUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

interface GoogleAutocompleteResponse {
  suggestions?: Array<{
    placePrediction?: {
      placeId?: string;
      text?: { text?: string };
      structuredFormat?: {
        mainText?: { text?: string };
        secondaryText?: { text?: string };
      };
    };
  }>;
}

interface GooglePlaceDetailsResponse {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  googleMapsUri?: string;
  addressComponents?: Array<{
    longText?: string;
    shortText?: string;
    types?: string[];
  }>;
}

async function queryGoogleAutocomplete(
  query: string,
  sessionToken: string,
  center: { lat: number; lng: number },
  radiusMeters: number,
  signal: AbortSignal,
): Promise<DropdownSuggestion[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask':
        'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.text',
    },
    body: JSON.stringify({
      input: query,
      sessionToken,
      languageCode: 'tr',
      includedRegionCodes: ['tr'],
      origin: {
        latitude: center.lat,
        longitude: center.lng,
      },
      locationBias: {
        circle: {
          center: { latitude: center.lat, longitude: center.lng },
          radius: radiusMeters,
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Google Places autocomplete error: ${res.status}`);
  }

  const data = (await res.json()) as GoogleAutocompleteResponse;
  const results: DropdownSuggestion[] = [];

  for (const s of data.suggestions || []) {
    const pred = s.placePrediction;
    const placeId = pred?.placeId?.trim();
    if (!placeId) continue;

    const mainText = pred?.structuredFormat?.mainText?.text?.trim();
    const secondaryText = pred?.structuredFormat?.secondaryText?.text?.trim();
    const fullText = pred?.text?.text?.trim();

    const name = mainText || fullText || 'Seçili Konum';
    const address = secondaryText || fullText || '';
    const district = detectDistrictFromText([address, fullText]);

    results.push({
      kind: 'google',
      id: `google:${placeId}`,
      placeId,
      name,
      district,
      address,
    });
  }

  return results;
}

async function fetchGooglePlaceDetails(
  placeId: string,
  sessionToken: string,
  fallbackName: string,
  fallbackAddress: string,
): Promise<PlaceSearchResult> {
  const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(
    placeId,
  )}?languageCode=tr&sessionToken=${encodeURIComponent(sessionToken)}`;

  const res = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask':
        'id,displayName,formattedAddress,location,addressComponents,googleMapsUri',
    },
  });

  if (!res.ok) {
    throw new Error(`Google Place details error: ${res.status}`);
  }

  const data = (await res.json()) as GooglePlaceDetailsResponse;
  const lat = Number(data.location?.latitude);
  const lng = Number(data.location?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new Error('Google Place details missing coordinates');
  }

  const name = data.displayName?.text?.trim() || fallbackName;
  const address = data.formattedAddress?.trim() || fallbackAddress;

  const districtComponentTexts = (data.addressComponents || [])
    .filter((c) =>
      c.types?.some((t) =>
        ['administrative_area_level_2', 'administrative_area_level_3', 'sublocality_level_1', 'locality'].includes(t),
      ),
    )
    .flatMap((c) => [c.longText, c.shortText]);

  const district = detectDistrictFromText([...districtComponentTexts, address]);
  const mapsUrl = data.googleMapsUri?.trim() || buildMapsSearchUrl(lat, lng);

  return {
    name,
    district,
    address: address || `${district} / Kocaeli`,
    lat,
    lng,
    mapsUrl,
  };
}

async function queryPhotonPlaces(
  query: string,
  center: { lat: number; lng: number },
  signal: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${center.lat.toFixed(
    5,
  )}&lon=${center.lng.toFixed(5)}&limit=7`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const features = data.features || [];

  const results: PlaceSearchResult[] = [];
  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const p = f.properties || {};
    const streetLine = [p.street, p.housenumber].filter(Boolean).join(' ').trim();
    const areaLine = [p.suburb || p.locality || p.district, p.county || p.city || p.state]
      .filter(Boolean)
      .join(', ');
    const primaryName =
      p.name?.trim() || streetLine || p.suburb || p.district || p.county || 'Seçili Konum';
    const fullAddress = [streetLine, areaLine].filter(Boolean).join(', ');
    const district = detectDistrictFromText([
      p.district,
      p.suburb,
      p.county,
      p.city,
      fullAddress,
    ]);

    results.push({
      name: primaryName,
      district,
      address: fullAddress || `${district} / Kocaeli`,
      lat,
      lng,
      mapsUrl: buildMapsSearchUrl(lat, lng),
      category: p.osm_value || p.osm_key,
    });
  }
  return results;
}

async function queryNominatimPlaces(
  query: string,
  signal: AbortSignal,
): Promise<PlaceSearchResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=tr&limit=6&viewbox=29.20,40.92,29.65,40.72&q=${encodeURIComponent(
    query,
  )}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const items = (await res.json()) as NominatimItem[];
  const results: PlaceSearchResult[] = [];

  for (const item of items) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const addr = item.address || {};
    const roadLine = [addr.road, addr.house_number].filter(Boolean).join(' ').trim();
    const hood = addr.neighbourhood || addr.quarter || addr.suburb || '';
    const primaryName =
      item.name?.trim() || roadLine || hood || item.display_name?.split(',')[0]?.trim() || 'Konum';
    const district = detectDistrictFromText([
      addr.town,
      addr.city_district,
      addr.county,
      addr.suburb,
      addr.city,
      item.display_name,
    ]);
    const shortAddr = [roadLine, hood, district, addr.province || addr.city]
      .filter(Boolean)
      .join(', ');
    results.push({
      name: primaryName,
      district,
      address: shortAddr || item.display_name || `${district} / Kocaeli`,
      lat,
      lng,
      mapsUrl: buildMapsSearchUrl(lat, lng),
      category: item.type,
    });
  }
  return results;
}

interface PlaceSearchInputProps {
  label?: string;
  placeholder?: string;
  biasCenter?: { lat: number; lng: number } | null;
  onSelectPlace: (place: PlaceSearchResult) => void;
}

const DEFAULT_BIAS_CENTER = { lat: 40.795, lng: 29.405 };

export function PlaceSearchInput({
  label = 'Haritadan Yer / Cadde / Dükkan Ara',
  placeholder = 'Örn. Darıca Shell, Cevizli Fırın, Osmangazi Cami, Akse...',
  biasCenter = null,
  onSelectPlace,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [gpsCenter, setGpsCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [results, setResults] = useState<DropdownSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sessionTokenRef = useRef<string>(createSessionToken());
  const skipNextSearchRef = useRef(false);
  const minLen = GOOGLE_MAPS_API_KEY ? 2 : 3;
  const activeCenter = gpsCenter ?? biasCenter ?? DEFAULT_BIAS_CENTER;
  const activeRadiusMeters = gpsCenter ? 5000 : 10000;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function handleRequestGps() {
    if (gpsCenter) {
      skipNextSearchRef.current = false;
      setGpsCenter(null);
      setGpsError(null);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Tarayıcı konum iznini desteklemiyor.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        skipNextSearchRef.current = false;
        setGpsCenter({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsLoading(false);
      },
      () => {
        setGpsError('Konum izni alınamadı. Tarayıcı konum iznini kontrol edin.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length === 0) {
      sessionTokenRef.current = createSessionToken();
    }
    if (trimmed.length < minLen) {
      setResults([]);
      setHasSearched(false);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setSelectError(null);
      try {
        let items: DropdownSuggestion[] = [];
        let searchedGoogle = false;

        if (GOOGLE_MAPS_API_KEY) {
          try {
            items = await queryGoogleAutocomplete(
              trimmed,
              sessionTokenRef.current,
              activeCenter,
              activeRadiusMeters,
              controller.signal,
            );
            searchedGoogle = true;
          } catch (err) {
            if (!controller.signal.aborted) {
              console.warn('Google Places araması başarısız, OSM yedeğine geçiliyor:', err);
            }
          }
        }

        if (!searchedGoogle && !controller.signal.aborted) {
          let found = await queryPhotonPlaces(trimmed, activeCenter, controller.signal);
          if (found.length === 0) {
            found = await queryNominatimPlaces(trimmed, controller.signal);
          }
          items = found.map((place, idx) => ({
            kind: 'osm' as const,
            id: `osm:${place.lat}-${place.lng}-${idx}`,
            name: place.name,
            district: place.district,
            address: place.address,
            place,
          }));
        }

        if (!controller.signal.aborted) {
          setResults(items);
          setHasSearched(true);
          setOpen(true);
        }
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, minLen, activeCenter.lat, activeCenter.lng, activeRadiusMeters]);

  async function handleSelect(item: DropdownSuggestion) {
    if (selectingId) return;
    setSelectError(null);

    if (item.kind === 'osm') {
      skipNextSearchRef.current = true;
      onSelectPlace(item.place);
      setQuery(item.place.name);
      setOpen(false);
      return;
    }

    setSelectingId(item.id);
    try {
      const place = await fetchGooglePlaceDetails(
        item.placeId,
        sessionTokenRef.current,
        item.name,
        item.address,
      );
      sessionTokenRef.current = createSessionToken();
      skipNextSearchRef.current = true;
      onSelectPlace(place);
      setQuery(place.name);
      setOpen(false);
    } catch {
      setSelectError('Konum detayı alınamadı, tekrar deneyin.');
    } finally {
      setSelectingId(null);
    }
  }

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block text-sm font-semibold text-gray-800">{label}</label>
        <button
          type="button"
          disabled={gpsLoading}
          onClick={handleRequestGps}
          className={`inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors ${
            gpsCenter
              ? 'border-emerald-700 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          {gpsLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5" />
          )}
          <span>
            {gpsLoading ? 'Konum alınıyor...' : gpsCenter ? 'GPS Aktif ×' : 'Konumumu Kullan'}
          </span>
        </button>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-gray-400" />
        <input
          type="search"
          value={query}
          onFocus={() => {
            if (results.length > 0 || (hasSearched && query.trim().length >= minLen)) {
              setOpen(true);
            }
          }}
          onChange={(e) => {
            setSelectError(null);
            setQuery(e.target.value);
          }}
          placeholder={placeholder}
          className="min-h-11 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-9 text-sm text-gray-900 focus:border-slate-700 focus:outline-none"
        />
        {loading ? (
          <Loader2 className="absolute right-3 top-3.5 h-4 w-4 animate-spin text-slate-600" />
        ) : null}
      </div>
      <p className="text-[11px] text-gray-500">
        {GOOGLE_MAPS_API_KEY
          ? gpsCenter
            ? 'GPS aktif (5 km yakın öncelik) — seçtiğinizde durak adı, ilçe, açık adres, koordinat ve Google Maps linki doldurulur.'
            : 'Google Maps (10 km Darıca/Gebze/Çayırova önceliği) — seçtiğinizde bilgiler ve koordinat otomatik doldurulur.'
          : 'Seçtiğinizde durak adı, ilçe, açık adres, koordinat ve Google Maps linki otomatik doldurulur.'}
      </p>
      {gpsError ? <p className="text-xs font-medium text-amber-700">{gpsError}</p> : null}
      {selectError ? <p className="text-xs font-medium text-red-600">{selectError}</p> : null}

      {open && results.length > 0 ? (
        <div className="absolute z-50 mt-1 max-h-60 w-full divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-300 bg-white shadow-lg">
          {results.map((item) => {
            const isSelecting = selectingId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={Boolean(selectingId)}
                onClick={() => void handleSelect(item)}
                className="flex min-h-11 w-full cursor-pointer items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50 disabled:cursor-wait disabled:opacity-70"
              >
                {isSelecting ? (
                  <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-emerald-700" />
                ) : (
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-gray-900">{item.name}</span>
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-700">
                      {item.district}
                    </span>
                  </div>
                  <div className="truncate text-xs text-gray-600">{item.address}</div>
                </div>
              </button>
            );
          })}
        </div>
      ) : open && !loading && hasSearched && results.length === 0 && query.trim().length >= minLen ? (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-sm text-gray-500 shadow-lg">
          Eşleşen yer bulunamadı.
        </div>
      ) : null}
    </div>
  );
}
