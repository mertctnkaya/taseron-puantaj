import type { MasterStop } from '@/types/database';

/**
 * Türkçe karakterleri ve noktalama işaretlerini sadeleştirir.
 * Örn: "Darıca Çiğdem Pastanesi" -> "darica cigdem pastanesi"
 */
export function trNormalize(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function similarityScore(queryNorm: string, targetNorm: string): number {
  if (!queryNorm || !targetNorm) return 0;
  if (targetNorm === queryNorm) return 1;
  if (targetNorm.includes(queryNorm)) return 0.92;
  const tokens = targetNorm.split(' ');
  let best = 0;
  for (const token of tokens) {
    if (token.startsWith(queryNorm)) {
      best = Math.max(best, 0.88);
    } else if (Math.abs(token.length - queryNorm.length) <= 2 && queryNorm.length >= 3) {
      const dist = levenshtein(queryNorm, token);
      const maxLen = Math.max(queryNorm.length, token.length);
      best = Math.max(best, 1 - dist / maxLen);
    }
  }
  return best;
}

export function compareStopsByDistrict(a: MasterStop, b: MasterStop): number {
  const aMissing = !a.district || a.district === 'Belirsiz';
  const bMissing = !b.district || b.district === 'Belirsiz';
  if (aMissing !== bMissing) return aMissing ? 1 : -1;

  const districtCmp = a.district.localeCompare(b.district, 'tr');
  if (districtCmp !== 0) return districtCmp;
  return a.canonical_name.localeCompare(b.canonical_name, 'tr');
}

export function searchMasterStops(
  stops: MasterStop[],
  query: string,
  districtFilter = 'Tümü',
): MasterStop[] {
  const normQuery = trNormalize(query);
  const filteredByDistrict =
    districtFilter === 'Tümü'
      ? stops
      : stops.filter((s) => s.district.toLowerCase().includes(districtFilter.toLowerCase()));

  if (!normQuery) {
    return [...filteredByDistrict].sort(compareStopsByDistrict);
  }

  const scored = filteredByDistrict
    .map((stop) => {
      const nameScore = similarityScore(normQuery, trNormalize(stop.canonical_name));
      const addressScore = similarityScore(normQuery, trNormalize(stop.address || '')) * 0.85;
      let aliasScore = 0;
      for (const alias of stop.aliases || []) {
        aliasScore = Math.max(aliasScore, similarityScore(normQuery, trNormalize(alias)));
      }
      const score = Math.max(nameScore, addressScore, aliasScore);
      return { stop, score };
    })
    .filter((item) => item.score >= 0.6)
    .sort((a, b) => b.score - a.score || compareStopsByDistrict(a.stop, b.stop));

  return scored.map((item) => item.stop);
}
