/**
 * Türkiye telefon numaralarını yerel 05XXXXXXXXX formatına dönüştürür.
 * Örn: "+90 546 726 78 77" -> "05467267877"
 */
export function formatLocalPhone(phone: string | null | undefined): string {
  const raw = (phone || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('90')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length === 10 && digits.startsWith('5')) {
    return `0${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('05')) {
    return digits;
  }
  return raw;
}

/**
 * Geçerli mobil numarayı https://wa.me/905XXXXXXXXX bağlantısına dönüştürür.
 */
export function toWhatsAppUrl(phone: string | null | undefined, text?: string): string | null {
  const local = formatLocalPhone(phone);
  const digits = local.replace(/\D/g, '');
  if (digits.length !== 11 || !digits.startsWith('05')) return null;
  const base = `https://wa.me/90${digits.slice(1)}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/**
 * Doğrudan arama için tel:05XXXXXXXXX URL'si üretir.
 */
export function toTelUrl(phone: string | null | undefined): string | null {
  const local = formatLocalPhone(phone);
  const digits = local.replace(/\D/g, '');
  if (digits.length < 10) return null;
  return `tel:${digits}`;
}
