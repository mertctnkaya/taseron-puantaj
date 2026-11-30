import { searchMasterStops, trNormalize } from '@/lib/turkishSearch';
import type { HrWorkerMembership, MasterStop } from '@/types/database';

export type ParsedStopMatchStatus = 'matched' | 'ambiguous' | 'unmatched';

export interface ParsedWhatsAppRow {
  id: string;
  rawLine: string;
  rawName: string;
  rawStop: string;
  matchedStopSlug: string | null;
  matchedStopName: string | null;
  status: ParsedStopMatchStatus;
  matchedWorkerId: string | null;
  matchedWorkerName: string | null;
}

const NOISE_WORDS = new Set([
  'geliyorum',
  'geliyor',
  'varim',
  'tamam',
  'evet',
  'ok',
  'sabah',
  'aksam',
  'vardiya',
]);

function stripLinePrefix(line: string): string {
  return line
    .replace(/^\[?\d{1,2}[:.]\d{2}(?:,\s*\d{1,2}[./]\d{1,2}[./]\d{2,4})?\]?\s*/i, '')
    .replace(/^\d{1,3}[).:\-/\s]+/, '')
    .replace(/^[•*-]+\s*/, '')
    .trim();
}

function splitNameAndStop(cleanLine: string, stops: MasterStop[]): { rawName: string; rawStop: string } {
  // 1) Parantez içi durak: "Ahmet Yılmaz (Cevizli Fırın)"
  const parenMatch = cleanLine.match(/^(.+?)\(([^()]+)\)\s*$/);
  if (parenMatch) {
    return { rawName: parenMatch[1].trim(), rawStop: parenMatch[2].trim() };
  }

  // 2) Ayraç karakteri (-, –, /, :, |, ,) ile bölme
  const parts = cleanLine
    .split(/\s*[-–/:|,]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !NOISE_WORDS.has(trNormalize(p)));

  if (parts.length >= 2) {
    return {
      rawName: parts[0],
      rawStop: parts.slice(1).join(' '),
    };
  }

  // 3) Ayraç yoksa sondan 1..3 kelimeyi durak sözlüğünde ara
  const words = cleanLine
    .split(/\s+/)
    .filter((w) => !NOISE_WORDS.has(trNormalize(w)));

  for (let take = Math.min(3, words.length - 1); take >= 1; take -= 1) {
    const candidateStop = words.slice(words.length - take).join(' ');
    const found = searchMasterStops(stops, candidateStop);
    if (found.length > 0) {
      return {
        rawName: words.slice(0, words.length - take).join(' '),
        rawStop: candidateStop,
      };
    }
  }

  return { rawName: cleanLine, rawStop: '' };
}

function findMatchingWorker(
  rawName: string,
  memberships: HrWorkerMembership[],
): HrWorkerMembership | undefined {
  const normName = trNormalize(rawName);
  if (!normName || normName.length < 3) return undefined;

  const exact = memberships.find(
    (m) => m.status === 'active' && trNormalize(m.worker_name) === normName,
  );
  if (exact) return exact;

  return memberships.find((m) => {
    if (m.status !== 'active') return false;
    const candidate = trNormalize(m.worker_name);
    return candidate.includes(normName) || normName.includes(candidate);
  });
}

export function parseWhatsAppList(
  rawText: string,
  stops: MasterStop[],
  memberships: HrWorkerMembership[],
): ParsedWhatsAppRow[] {
  const lines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 1);

  return lines.map((rawLine, idx) => {
    const clean = stripLinePrefix(rawLine);
    const { rawName, rawStop } = splitNameAndStop(clean, stops);
    const matches = rawStop ? searchMasterStops(stops, rawStop) : [];
    const topMatch = matches[0] || null;
    const matchedWorker = findMatchingWorker(rawName, memberships);

    let status: ParsedStopMatchStatus = 'unmatched';
    if (topMatch) {
      status = topMatch.is_ambiguous ? 'ambiguous' : 'matched';
    } else if (matchedWorker?.primary_stop_slug) {
      const fallbackStop = stops.find((s) => s.slug === matchedWorker.primary_stop_slug) || null;
      if (fallbackStop) {
        return {
          id: `wa-${idx}-${Date.now()}`,
          rawLine,
          rawName: rawName || matchedWorker.worker_name,
          rawStop: rawStop || fallbackStop.canonical_name,
          matchedStopSlug: fallbackStop.slug,
          matchedStopName: fallbackStop.canonical_name,
          status: 'matched',
          matchedWorkerId: matchedWorker.worker_id,
          matchedWorkerName: matchedWorker.worker_name,
        };
      }
    }

    return {
      id: `wa-${idx}-${Date.now()}`,
      rawLine,
      rawName: rawName || clean,
      rawStop,
      matchedStopSlug: topMatch?.slug || null,
      matchedStopName: topMatch?.canonical_name || null,
      status,
      matchedWorkerId: matchedWorker?.worker_id || null,
      matchedWorkerName: matchedWorker?.worker_name || null,
    };
  });
}

export function formatCleanWhatsAppList(rows: ParsedWhatsAppRow[]): string {
  if (rows.length === 0) return '';
  return rows
    .map((r, idx) => {
      const stopLabel = r.matchedStopName || r.rawStop || 'Durak Belirsiz';
      const workerLabel = r.matchedWorkerName || r.rawName;
      const flag = r.status === 'matched' ? '' : ' [Kontrol Et]';
      return `${idx + 1}. [${stopLabel}] ${workerLabel}${flag}`;
    })
    .join('\n');
}
