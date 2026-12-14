/**
 * Türkiye cep telefonu formatlama ve normalize etme yardımcıları.
 * Güvenlik gereği mock SMS OTP kod üretimi kaldırılmıştır.
 */

export function normalizeTrPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('90') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 11) return `+9${digits}`;
  if (digits.startsWith('5') && digits.length === 10) return `+90${digits}`;
  return `+${digits}`;
}

export function formatTrPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('90') ? digits.slice(2) : digits.startsWith('0') ? digits.slice(1) : digits;
  const clean = local.slice(0, 10);
  if (clean.length <= 3) return clean ? `0${clean}` : '';
  if (clean.length <= 6) return `0${clean.slice(0, 3)} ${clean.slice(3)}`;
  if (clean.length <= 8) return `0${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6)}`;
  return `0${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6, 8)} ${clean.slice(8, 10)}`;
}
