export const TR_BANKS: readonly string[] = [
  'Ziraat Bankası',
  'Garanti BBVA',
  'Türkiye İş Bankası',
  'Yapı Kredi',
  'Akbank',
  'VakıfBank',
  'Halkbank',
  'QNB Finansbank',
  'DenizBank',
  'TEB',
  'Enpara.com',
  'Kuveyt Türk',
  'Albaraka Türk',
  'Türkiye Finans',
  'ING',
  'Şekerbank',
  'Fibabanka',
  'Papara',
  'Diğer',
];

/**
 * IBAN metnini boşluksuz büyük harf TR formatına sadeleştirir.
 */
export function normalizeTrIban(raw: string): string {
  const cleaned = (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (/^\d{24}$/.test(cleaned)) return `TR${cleaned}`;
  return cleaned.slice(0, 26);
}

/**
 * IBAN'ı 4'erli bloklar halinde okunabilir gösterir.
 */
export function formatTrIbanDisplay(iban: string | null | undefined): string {
  const norm = normalizeTrIban(iban || '');
  if (!norm) return '';
  return norm.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * Opsiyonel IBAN doğrulaması: boşsa geçerli, doluysa TR + 24 rakam olmalı.
 */
export function isValidTrIban(iban: string): boolean {
  const norm = normalizeTrIban(iban);
  if (!norm) return true;
  return /^TR\d{24}$/.test(norm);
}

/**
 * Başlangıç ve bitiş (HH:MM) saatleri arasındaki vardiya süresini saat cinsinden hesaplar.
 * Gece vardiyası devirlerini (örn. 22:00 - 06:00 = 8 saat) destekler.
 */
export function calculateShiftHours(startHHMM: string, endHHMM: string): number {
  const [sh, sm] = (startHHMM || '').split(':').map(Number);
  const [eh, em] = (endHHMM || '').split(':').map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em) ||
    sh < 0 ||
    sh > 23 ||
    eh < 0 ||
    eh > 23
  ) {
    return 0;
  }
  const startMin = sh * 60 + sm;
  let endMin = eh * 60 + em;
  if (endMin <= startMin) endMin += 24 * 60;
  return Math.round(((endMin - startMin) / 60) * 100) / 100;
}

/**
 * Günlük yevmiye ve vardiya süresine göre otomatik saatlik ücreti hesaplar.
 */
export function calculateHourlyRate(
  dailyWage: number | null | undefined,
  startHHMM: string,
  endHHMM: string,
): number | null {
  if (!dailyWage || dailyWage <= 0) return null;
  const hours = calculateShiftHours(startHHMM, endHHMM);
  if (hours <= 0) return null;
  return Math.round((dailyWage / hours) * 100) / 100;
}

export function toLocalDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export type ShiftTimePhase = 'upcoming' | 'in_progress' | 'ended';

/**
 * Vardiyanın başlangıç/bitiş saatini mevcut yerel zamanla karşılaştırarak durumunu döndürür.
 */
export function getShiftTimePhase(
  shift: {
    shift_date: string;
    planned_start_time: string;
    planned_end_time: string;
    actual_start_time: string | null;
    actual_end_time: string | null;
  },
  nowMs: number = Date.now(),
): ShiftTimePhase {
  const startStr = shift.actual_start_time || shift.planned_start_time;
  const endStr = shift.actual_end_time || shift.planned_end_time;
  const startDate = new Date(`${shift.shift_date}T${startStr}:00`);
  const endDate = new Date(`${shift.shift_date}T${endStr}:00`);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return shift.shift_date < toLocalDateIso(new Date(nowMs)) ? 'ended' : 'upcoming';
  }
  if (endDate.getTime() <= startDate.getTime()) {
    endDate.setDate(endDate.getDate() + 1);
  }
  if (nowMs >= endDate.getTime()) return 'ended';
  if (nowMs >= startDate.getTime()) return 'in_progress';
  return 'upcoming';
}

export interface WorkerReliabilitySummary {
  absentCount: number;
  lateCancelCount: number;
  warningLevel: 'none' | 'warning' | 'danger';
  warningLabel: string | null;
}

/**
 * Son 30 günlük vardiya kayıtlarından işçinin devamsızlık ve geç iptal risk özetini çıkarır.
 */
export function getWorker30DayReliabilityMap(
  shifts: Array<{ id: string; shift_date: string }>,
  attendance: Array<{
    shift_instance_id: string;
    worker_id: string;
    intent_status: string;
    actual_status: string;
  }>,
  nowMs: number = Date.now(),
): Map<string, WorkerReliabilitySummary> {
  const cutoffIso = toLocalDateIso(new Date(nowMs - 30 * 24 * 60 * 60 * 1000));
  const todayIso = toLocalDateIso(new Date(nowMs));
  const recentShiftIds = new Set(
    shifts
      .filter((s) => s.shift_date >= cutoffIso && s.shift_date <= todayIso)
      .map((s) => s.id),
  );

  const counters = new Map<string, { absentCount: number; lateCancelCount: number }>();
  for (const rec of attendance) {
    if (!recentShiftIds.has(rec.shift_instance_id)) continue;
    const isAbsent = rec.actual_status === 'absent';
    const isLateCancel = rec.intent_status === 'late_cancelled';
    if (!isAbsent && !isLateCancel) continue;
    const cur = counters.get(rec.worker_id) || { absentCount: 0, lateCancelCount: 0 };
    if (isAbsent) cur.absentCount += 1;
    if (isLateCancel) cur.lateCancelCount += 1;
    counters.set(rec.worker_id, cur);
  }

  const result = new Map<string, WorkerReliabilitySummary>();
  for (const [workerId, c] of counters.entries()) {
    const totalFlags = c.absentCount + c.lateCancelCount;
    const warningLevel: WorkerReliabilitySummary['warningLevel'] =
      c.absentCount >= 2 || totalFlags >= 3
        ? 'danger'
        : c.absentCount >= 1 || c.lateCancelCount >= 2
          ? 'warning'
          : 'none';
    const parts: string[] = [];
    if (c.absentCount > 0) parts.push(`${c.absentCount} Gelmedi`);
    if (c.lateCancelCount > 0) parts.push(`${c.lateCancelCount} Geç İptal`);
    result.set(workerId, {
      absentCount: c.absentCount,
      lateCancelCount: c.lateCancelCount,
      warningLevel,
      warningLabel: warningLevel !== 'none' ? `Risk (30g): ${parts.join(' · ')}` : null,
    });
  }
  return result;
}

/**
 * Vardiya tarihi, başlangıç saati ve son iptal saatine göre doğru cancel_cutoff_at ISO değeri üretir.
 * Son iptal saati vardiya başlangıcından büyükse (örn. 10:00 vardiyası için 23:00 veya 20:30),
 * son iptal bir önceki günün akşamı olarak hesaplanır.
 */
export function computeCancelCutoffIso(
  shiftDate: string,
  plannedStartTime: string,
  cutoffTime: string,
): string {
  const safeCutoff = cutoffTime || '20:30';
  const safeStart = plannedStartTime || '08:00';
  const cutoffDate = new Date(`${shiftDate}T${safeCutoff}:00`);
  const startDate = new Date(`${shiftDate}T${safeStart}:00`);
  if (!Number.isNaN(cutoffDate.getTime()) && !Number.isNaN(startDate.getTime())) {
    if (cutoffDate.getTime() > startDate.getTime()) {
      cutoffDate.setDate(cutoffDate.getDate() - 1);
    }
    return cutoffDate.toISOString();
  }
  return new Date(`${shiftDate}T${safeCutoff}:00`).toISOString();
}

/**
 * Geçmişte yanlışlıkla vardiya başlangıcından sonraya yazılmış cancel_cutoff_at değerlerini
 * istemci tarafında bir önceki akşama çekerek tutarlı son iptal zamanı (ms) döndürür.
 */
export function getEffectiveCancelCutoffMs(shift: {
  shift_date: string;
  planned_start_time: string;
  cancel_cutoff_at: string;
}): number {
  const cutoffMs = new Date(shift.cancel_cutoff_at).getTime();
  const startMs = new Date(`${shift.shift_date}T${shift.planned_start_time}:00`).getTime();
  if (!Number.isNaN(cutoffMs) && !Number.isNaN(startMs) && cutoffMs > startMs) {
    return cutoffMs - 86_400_000;
  }
  return cutoffMs;
}
