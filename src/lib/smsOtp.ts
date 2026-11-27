/**
 * Adaptör Mimarili SMS OTP Servisi
 * Faz 1'de varsayılan olarak ücretsiz 'mock' modunda çalışır.
 * Canlıya geçişte VITE_SMS_MODE=supabase_hook ile Edge Function (Netgsm / İleti Merkezi) kullanılır.
 */

export type SmsMode = 'mock' | 'supabase_hook';

export const smsMode: SmsMode =
  (import.meta.env.VITE_SMS_MODE as SmsMode | undefined) === 'supabase_hook'
    ? 'supabase_hook'
    : 'mock';

interface PendingOtp {
  code: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}

const otpMemoryStore = new Map<string, PendingOtp>();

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

export async function sendMockOtp(phone: string): Promise<{ cooldownSec: number; devCode: string }> {
  const normalized = normalizeTrPhone(phone);
  const existing = otpMemoryStore.get(normalized);
  const now = Date.now();

  if (existing && now - existing.lastSentAt < 60_000) {
    const wait = Math.ceil((60_000 - (now - existing.lastSentAt)) / 1000);
    throw new Error(`Yeni kod istemek için ${wait} saniye bekleyin.`);
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  otpMemoryStore.set(normalized, {
    code,
    expiresAt: now + 5 * 60_000,
    lastSentAt: now,
    attempts: 0,
  });

  return { cooldownSec: 60, devCode: code };
}

export async function verifyMockOtp(phone: string, code: string): Promise<boolean> {
  const normalized = normalizeTrPhone(phone);
  const record = otpMemoryStore.get(normalized);

  if (!record) {
    throw new Error('Doğrulama kodu bulunamadı. Lütfen yeniden kod isteyin.');
  }
  if (Date.now() > record.expiresAt) {
    otpMemoryStore.delete(normalized);
    throw new Error('Doğrulama kodunun süresi doldu. Lütfen yeniden kod isteyin.');
  }
  if (record.attempts >= 5) {
    throw new Error('Çok fazla hatalı deneme yaptınız. Yeni kod isteyin.');
  }

  record.attempts += 1;
  if (record.code !== code.trim()) {
    throw new Error(`Hatalı doğrulama kodu. (${5 - record.attempts} deneme hakkı kaldı)`);
  }

  otpMemoryStore.delete(normalized);
  return true;
}
