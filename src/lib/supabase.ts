import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  clearActiveTenantConfig,
  getActiveTenantConfig,
  saveActiveTenantConfig,
  type ActiveTenantConfig,
} from '@/lib/tenantConfig';

const envSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const envSupabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
const forceDemoMode =
  String(import.meta.env.VITE_FORCE_DEMO ?? '').trim().toLowerCase() === 'true';

export const activeTenant: ActiveTenantConfig | null = getActiveTenantConfig();

const supabaseUrl = activeTenant?.supabaseUrl || envSupabaseUrl;
const supabaseAnonKey = activeTenant?.supabaseAnonKey || envSupabaseAnonKey;

export const isSupabaseConfigured =
  !forceDemoMode && Boolean(supabaseUrl && supabaseAnonKey);

export function switchActiveTenant(config: ActiveTenantConfig): void {
  saveActiveTenantConfig(config);
  window.location.reload();
}

export function resetActiveTenant(): void {
  clearActiveTenantConfig();
  window.location.reload();
}

const REMEMBER_SESSION_KEY = 'taseron_puantaj_remember_session';

export function getRememberSession(): boolean {
  try {
    return window.localStorage.getItem(REMEMBER_SESSION_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setRememberSession(remember: boolean): void {
  try {
    window.localStorage.setItem(REMEMBER_SESSION_KEY, remember ? 'true' : 'false');
    // Oturum modu değiştirildiğinde diğer depolama alanındaki eski oturum anahtarlarını temizle
    const clearOther = remember ? window.sessionStorage : window.localStorage;
    for (let i = clearOther.length - 1; i >= 0; i -= 1) {
      const k = clearOther.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        clearOther.removeItem(k);
      }
    }
  } catch {
    // Depolama erişim hatası sessizce geçilir
  }
}

const adaptiveAuthStorage = {
  getItem(key: string): string | null {
    try {
      const primary = getRememberSession() ? window.localStorage : window.sessionStorage;
      return primary.getItem(key) ?? window.sessionStorage.getItem(key) ?? window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      const remember = getRememberSession();
      const target = remember ? window.localStorage : window.sessionStorage;
      const other = remember ? window.sessionStorage : window.localStorage;
      target.setItem(key, value);
      other.removeItem(key);
    } catch {
      // Depolama erişim hatası sessizce geçilir
    }
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    } catch {
      // Depolama erişim hatası sessizce geçilir
    }
  },
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: adaptiveAuthStorage,
      },
    })
  : null;
