import { trNormalize } from '@/lib/turkishSearch';

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

const DISTRICT_CENTERS: Array<{ key: string; lat: number; lng: number }> = [
  { key: 'darica', lat: 40.775, lng: 29.38 },
  { key: 'gebze', lat: 40.802, lng: 29.43 },
  { key: 'cayirova', lat: 40.825, lng: 29.374 },
  { key: 'dilovasi', lat: 40.786, lng: 29.542 },
  { key: 'tuzla', lat: 40.822, lng: 29.315 },
  { key: 'pendik', lat: 40.878, lng: 29.234 },
  { key: 'izmit', lat: 40.765, lng: 29.941 },
  { key: 'korfez', lat: 40.777, lng: 29.74 },
];

export function isGooglePlacesConfigured(): boolean {
  return Boolean(GOOGLE_MAPS_API_KEY);
}

function getDistrictCenter(district: string | null | undefined): { lat: number; lng: number } {
  const norm = trNormalize(district || '');
  const hit = DISTRICT_CENTERS.find((d) => norm.includes(d.key));
  return hit ? { lat: hit.lat, lng: hit.lng } : { lat: 40.795, lng: 29.405 };
}

function isInServiceBoundingBox(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 40.65 &&
    lat <= 41.05 &&
    lng >= 29.15 &&
    lng <= 30.15
  );
}

function cleanQueryName(name: string): string {
  return name
    .replace(/\([^)]*(belirsiz|muhtemelen|genel|tahmini|bölge dışı|bolge disi)[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericPlaceholderStop(name: string): boolean {
  const norm = trNormalize(name);
  return (
    norm.includes('sube belirsiz') ||
    norm.includes('genel merkez') ||
    norm.includes('bolge disi')
  );
}

export interface GeocodedStopResult {
  lat: number;
  lng: number;
  mapsUrl: string;
  address: string | null;
  shouldResolveAmbiguous: boolean;
}

export async function geocodeStopWithGooglePlaces(stop: {
  canonical_name: string;
  district?: string | null;
  address?: string | null;
  maps_url?: string | null;
  is_ambiguous?: boolean;
}): Promise<GeocodedStopResult | null> {
  if (!GOOGLE_MAPS_API_KEY) return null;

  let hit: { lat: number; lng: number; mapsUrl: string | null; address: string | null } | null = null;

  const pidMatch = String(stop.maps_url || '').match(/19s(ChIJ[A-Za-z0-9_-]+)/);
  if (pidMatch?.[1]) {
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(pidMatch[1])}?languageCode=tr`,
      {
        headers: {
          'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask': 'id,displayName,formattedAddress,location,googleMapsUri',
        },
      },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        location?: { latitude?: number; longitude?: number };
        googleMapsUri?: string;
        formattedAddress?: string;
      };
      const lat = Number(data.location?.latitude);
      const lng = Number(data.location?.longitude);
      if (isInServiceBoundingBox(lat, lng)) {
        hit = {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          mapsUrl: data.googleMapsUri?.trim() || null,
          address: data.formattedAddress?.trim() || null,
        };
      }
    }
  }

  if (!hit) {
    const cleanName = cleanQueryName(stop.canonical_name);
    const district = String(stop.district || '').trim();
    const normDist = trNormalize(district);
    const province =
      normDist.includes('tuzla') || normDist.includes('pendik') ? 'İstanbul' : 'Kocaeli';
    const textQuery = [cleanName, stop.address || '', district, province].filter(Boolean).join(', ');
    const center = getDistrictCenter(district);

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri',
      },
      body: JSON.stringify({
        textQuery,
        languageCode: 'tr',
        regionCode: 'TR',
        maxResultCount: 1,
        locationBias: {
          circle: {
            center: { latitude: center.lat, longitude: center.lng },
            radius: 10000,
          },
        },
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        places?: Array<{
          location?: { latitude?: number; longitude?: number };
          googleMapsUri?: string;
          formattedAddress?: string;
        }>;
      };
      const first = data.places?.[0];
      if (first) {
        const lat = Number(first.location?.latitude);
        const lng = Number(first.location?.longitude);
        if (isInServiceBoundingBox(lat, lng)) {
          hit = {
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            mapsUrl: first.googleMapsUri?.trim() || null,
            address: first.formattedAddress?.trim() || null,
          };
        }
      }
    }
  }

  if (!hit) return null;

  const normDist = trNormalize(stop.district || '');
  const normAddr = trNormalize(hit.address || '');
  const distWord = normDist.split(' ')[0];
  const shouldResolveAmbiguous = Boolean(
    stop.is_ambiguous &&
      !isGenericPlaceholderStop(stop.canonical_name) &&
      distWord &&
      distWord !== 'belirsiz' &&
      normAddr.includes(distWord),
  );

  return {
    lat: hit.lat,
    lng: hit.lng,
    mapsUrl:
      hit.mapsUrl ||
      stop.maps_url ||
      `https://www.google.com/maps/search/?api=1&query=${hit.lat.toFixed(6)},${hit.lng.toFixed(6)}`,
    address: hit.address,
    shouldResolveAmbiguous,
  };
}
