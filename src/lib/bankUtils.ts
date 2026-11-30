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
