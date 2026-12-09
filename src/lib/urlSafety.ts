/**
 * Dış bağlantıların yalnızca güvenli HTTP(S) protokolüyle açılmasını sağlar;
 * `javascript:`, `data:` veya `vbscript:` gibi XSS şemalarını engeller.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function assertValidOptionalHttpUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const safe = safeExternalUrl(trimmed);
  if (!safe) {
    throw new Error('Bağlantı yalnızca https:// veya http:// ile başlamalıdır.');
  }
  return safe;
}
