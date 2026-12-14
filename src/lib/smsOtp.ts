/**
 * Türkiye cep telefonu formatlama, normalize etme ve giriş doğrulama yardımcıları.
 */

export const SYNTHETIC_EMAIL_DOMAIN = 'tel.taseronpuantaj.app';

const EMAIL_STRICT_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function normalizeTrPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('90') && digits.length === 12) return digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return digits.slice(1);
  if (digits.startsWith('5') && digits.length === 10) return digits;
  return digits;
}

export function normalizeTrPhone(raw: string): string {
  const local = normalizeTrPhoneDigits(raw);
  if (/^5\d{9}$/.test(local)) return `+90${local}`;
  const digits = raw.replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}

export function isValidTrPhone(raw: string): boolean {
  return /^5\d{9}$/.test(normalizeTrPhoneDigits(raw));
}

export function isValidEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254 || trimmed.includes('..')) return false;
  return EMAIL_STRICT_REGEX.test(trimmed);
}

export function buildSyntheticPhoneEmail(rawPhone: string): string {
  const local = normalizeTrPhoneDigits(rawPhone);
  return `90${local}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function isSyntheticEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`);
}

export function formatTrPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('90')
    ? digits.slice(2)
    : digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  const clean = local.slice(0, 10);
  if (clean.length <= 3) return clean ? `0${clean}` : '';
  if (clean.length <= 6) return `0${clean.slice(0, 3)} ${clean.slice(3)}`;
  if (clean.length <= 8) return `0${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6)}`;
  return `0${clean.slice(0, 3)} ${clean.slice(3, 6)} ${clean.slice(6, 8)} ${clean.slice(8, 10)}`;
}
