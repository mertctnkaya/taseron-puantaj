export interface ActiveTenantConfig {
  tenantCode: string;
  companyName: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
}

const TENANT_STORAGE_KEY = 'taseron_puantaj_active_tenant_v1';
const SUPABASE_URL_REGEX = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i;
const TENANT_CODE_REGEX = /^[A-Z0-9_-]{3,24}$/;

const registryUrl = (import.meta.env.VITE_TENANT_REGISTRY_URL as string | undefined)?.trim();
const registryAnonKey = (import.meta.env.VITE_TENANT_REGISTRY_ANON_KEY as string | undefined)?.trim();
const allowedTenantDomains = (
  (import.meta.env.VITE_ALLOWED_TENANT_DOMAINS as string | undefined) || ''
)
  .split(',')
  .map((d) => d.trim().toLowerCase().replace(/^\./, ''))
  .filter(Boolean);

export function isValidSupabaseUrl(url: string): boolean {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) return false;
  if (SUPABASE_URL_REGEX.test(clean)) return true;

  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (clean !== parsed.origin) return false;
    const host = parsed.hostname.toLowerCase();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false;
    return allowedTenantDomains.some((dom) => host === dom || host.endsWith(`.${dom}`));
  } catch {
    return false;
  }
}

export const isTenantRegistryConfigured = Boolean(
  registryUrl && registryAnonKey && isValidSupabaseUrl(registryUrl),
);

export const isTenantSwitchVisible = Boolean(
  isTenantRegistryConfigured &&
    String(import.meta.env.VITE_ENABLE_DEDICATED_TENANT_SWITCH ?? 'true')
      .trim()
      .toLowerCase() !== 'false',
);

export function getTenantCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('firma') || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    return TENANT_CODE_REGEX.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function getActiveTenantConfig(): ActiveTenantConfig | null {
  try {
    const raw = window.localStorage.getItem(TENANT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveTenantConfig>;
    if (
      !parsed.tenantCode ||
      !parsed.companyName ||
      !parsed.supabaseUrl ||
      !parsed.supabaseAnonKey ||
      !isValidSupabaseUrl(parsed.supabaseUrl)
    ) {
      window.localStorage.removeItem(TENANT_STORAGE_KEY);
      return null;
    }
    return {
      tenantCode: parsed.tenantCode,
      companyName: parsed.companyName,
      supabaseUrl: parsed.supabaseUrl.trim().replace(/\/+$/, ''),
      supabaseAnonKey: parsed.supabaseAnonKey.trim(),
    };
  } catch {
    return null;
  }
}

export function saveActiveTenantConfig(cfg: ActiveTenantConfig): void {
  const cleanUrl = cfg.supabaseUrl.trim().replace(/\/+$/, '');
  if (!isValidSupabaseUrl(cleanUrl)) {
    throw new Error('Geçersiz sunucu adresi (yalnızca yetkili HTTPS sunucular kabul edilir).');
  }
  const normalized: ActiveTenantConfig = {
    tenantCode: cfg.tenantCode.trim().toUpperCase(),
    companyName: cfg.companyName.trim() || cfg.tenantCode.trim().toUpperCase(),
    supabaseUrl: cleanUrl,
    supabaseAnonKey: cfg.supabaseAnonKey.trim(),
  };
  window.localStorage.setItem(TENANT_STORAGE_KEY, JSON.stringify(normalized));
}

export function clearActiveTenantConfig(): void {
  try {
    window.localStorage.removeItem(TENANT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function lookupTenantByCode(code: string): Promise<ActiveTenantConfig> {
  if (!isTenantRegistryConfigured || !registryUrl || !registryAnonKey) {
    throw new Error('Kurumsal Firma Kodu yönlendirme servisi (.env) henüz tanımlanmamış.');
  }
  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleanCode.length < 3) {
    throw new Error('Firma kodu en az 3 karakter olmalıdır.');
  }

  const res = await fetch(`${registryUrl.replace(/\/+$/, '')}/rest/v1/rpc/lookup_tenant_by_code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: registryAnonKey,
      Authorization: `Bearer ${registryAnonKey}`,
    },
    body: JSON.stringify({ p_code: cleanCode }),
  });

  if (!res.ok) {
    throw new Error('Firma kodu doğrulanırken bağlantı hatası oluştu.');
  }

  const data = (await res.json()) as {
    found?: boolean;
    tenant_code?: string;
    company_display_name?: string;
    supabase_url?: string;
    supabase_anon_key?: string;
  } | null;

  if (!data?.found || !data.supabase_url || !data.supabase_anon_key) {
    throw new Error('Bu firma kodu ile eşleşen aktif bir kurumsal sunucu bulunamadı.');
  }

  if (!isValidSupabaseUrl(data.supabase_url)) {
    throw new Error('Sunucu adresi güvenlik politikasına uygun değil.');
  }

  return {
    tenantCode: data.tenant_code || cleanCode,
    companyName: data.company_display_name || cleanCode,
    supabaseUrl: data.supabase_url.trim().replace(/\/+$/, ''),
    supabaseAnonKey: data.supabase_anon_key.trim(),
  };
}
