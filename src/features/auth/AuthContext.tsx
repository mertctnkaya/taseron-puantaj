import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isSupabaseConfigured, setRememberSession, supabase } from '@/lib/supabase';
import { loadDemoDb, saveDemoDb } from '@/lib/demoStore';
import { deactivateCurrentPushToken } from '@/lib/pushNotifications';
import { normalizeTrPhone } from '@/lib/smsOtp';
import type { Profile, SystemRole } from '@/types/database';

interface SignInOptions {
  captchaToken?: string;
  rememberMe?: boolean;
}

interface AuthContextValue {
  user: Profile | null;
  loading: boolean;
  isDemoMode: boolean;
  signInWithEmail: (email: string, password: string, options?: SignInOptions) => Promise<void>;
  signInWithPhone: (phone: string, password: string, options?: SignInOptions) => Promise<void>;
  registerUser: (params: {
    firstName?: string;
    lastName?: string;
    fullName: string;
    phone: string;
    email: string;
    password: string;
    role: 'hr' | 'worker' | 'driver';
    captchaToken?: string;
  }) => Promise<void>;
  signInAsDemoRole: (role: SystemRole) => void;
  signOut: () => Promise<void>;
}

const DEMO_SESSION_KEY = 'taseron_puantaj_demo_user_id';
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const loadedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    async function init() {
      if (!isSupabaseConfigured || !supabase) {
        const savedId = localStorage.getItem(DEMO_SESSION_KEY);
        if (savedId) {
          const db = loadDemoDb();
          const found = db.users.find((u) => u.id === savedId) || null;
          loadedUserIdRef.current = found?.id ?? null;
          if (active) setUser(found);
        }
        if (active) setLoading(false);
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.session.user.id)
          .single();
        const resolved = (profile as Profile) || null;
        loadedUserIdRef.current = resolved?.id ?? data.session.user.id;
        if (active) setUser(resolved);
      }
      if (active) setLoading(false);
    }

    init();

    if (isSupabaseConfigured && supabase) {
      const { data: sub } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (!session?.user) {
          loadedUserIdRef.current = null;
          setUser(null);
          setLoading(false);
          return;
        }
        if (event === 'INITIAL_SESSION') {
          return;
        }
        if (
          loadedUserIdRef.current === session.user.id &&
          (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')
        ) {
          return;
        }
        const { data: profile } = await supabase!
          .from('profiles')
          .select('*')
          .eq('id', session.user.id)
          .single();
        const resolved = (profile as Profile) || null;
        loadedUserIdRef.current = resolved?.id ?? session.user.id;
        setUser(resolved);
      });
      return () => {
        active = false;
        sub.subscription.unsubscribe();
      };
    }

    return () => {
      active = false;
    };
  }, []);

  async function signInWithEmail(email: string, password: string, options?: SignInOptions) {
    const cleanEmail = email.trim().toLowerCase();
    if (options?.rememberMe !== undefined) {
      setRememberSession(options.rememberMe);
    }
    if (!isSupabaseConfigured || !supabase) {
      const db = loadDemoDb();
      const found = db.users.find((u) => u.email?.toLowerCase() === cleanEmail);
      if (!found) {
        throw new Error('Bu e-posta ile kayıtlı demo kullanıcı bulunamadı.');
      }
      if (found.password && found.password !== password) {
        throw new Error('Şifre hatalı.');
      }
      localStorage.setItem(DEMO_SESSION_KEY, found.id);
      loadedUserIdRef.current = found.id;
      setUser(found);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
      options: options?.captchaToken ? { captchaToken: options.captchaToken } : undefined,
    });
    if (error) {
      if (error.message.toLowerCase().includes('captcha')) {
        throw new Error('Güvenlik doğrulaması geçersiz. Lütfen tekrar doğrulayıp deneyin.');
      }
      throw new Error('E-posta veya şifre hatalı.');
    }
    if (data.user) {
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .single();
      if (profileErr || !profile) {
        throw new Error(
          'Profil bilgisi yüklenemedi: ' + (profileErr?.message || 'Profil kaydı bulunamadı.'),
        );
      }
      loadedUserIdRef.current = (profile as Profile).id;
      setUser(profile as Profile);
    }
  }

  async function signInWithPhone(phone: string, password: string, options?: SignInOptions) {
    const normalizedPhone = normalizeTrPhone(phone);
    if (options?.rememberMe !== undefined) {
      setRememberSession(options.rememberMe);
    }
    if (!isSupabaseConfigured || !supabase) {
      const db = loadDemoDb();
      const found = db.users.find((u) => u.phone === normalizedPhone);
      if (!found) {
        throw new Error('Bu telefon numarası ile kayıtlı kullanıcı bulunamadı.');
      }
      if (found.password && found.password !== password) {
        throw new Error('Şifre hatalı.');
      }
      localStorage.setItem(DEMO_SESSION_KEY, found.id);
      loadedUserIdRef.current = found.id;
      setUser(found);
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      phone: normalizedPhone,
      password,
      options: options?.captchaToken ? { captchaToken: options.captchaToken } : undefined,
    });
    if (error) {
      if (error.message.toLowerCase().includes('captcha')) {
        throw new Error('Güvenlik doğrulaması geçersiz. Lütfen tekrar doğrulayıp deneyin.');
      }
      throw new Error('Telefon numarası veya şifre hatalı.');
    }
    if (data.user) {
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .single();
      if (profileErr || !profile) {
        throw new Error(
          'Profil bilgisi yüklenemedi: ' + (profileErr?.message || 'Profil kaydı bulunamadı.'),
        );
      }
      loadedUserIdRef.current = (profile as Profile).id;
      setUser(profile as Profile);
    }
  }

  async function registerUser(params: {
    firstName?: string;
    lastName?: string;
    fullName: string;
    phone: string;
    email: string;
    password: string;
    role: 'hr' | 'worker' | 'driver';
    captchaToken?: string;
  }) {
    const normalizedPhone = normalizeTrPhone(params.phone);
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanFirst = params.firstName?.trim() || '';
    const cleanLast = params.lastName?.trim() || '';
    const cleanFull = [cleanFirst, cleanLast].filter(Boolean).join(' ') || params.fullName.trim();

    if (!isSupabaseConfigured || !supabase) {
      const db = loadDemoDb();
      const duplicate = db.users.find(
        (u) => u.phone === normalizedPhone || (cleanEmail && u.email?.toLowerCase() === cleanEmail),
      );
      if (duplicate) {
        throw new Error('Bu telefon veya e-posta adresi zaten kayıtlı.');
      }

      const newId = `user-${Date.now()}`;
      const nowIso = new Date().toISOString();

      const newProfile: Profile & { password?: string } = {
        id: newId,
        first_name: cleanFirst || null,
        last_name: cleanLast || null,
        full_name: cleanFull,
        phone: normalizedPhone,
        phone_verified_at: null,
        email: cleanEmail,
        tc_kimlik_no: null,
        system_role: 'worker',
        is_active: true,
        kvkk_accepted_at: nowIso,
        created_at: nowIso,
        password: params.password,
      };
      db.users.push(newProfile);
      db.workers.unshift({
        id: newId,
        full_name: newProfile.full_name,
        phone: newProfile.phone,
        email: newProfile.email,
        phone_verified: false,
        active_hr_name: null,
        active_factory_name: null,
        primary_stop_name: null,
        is_active: true,
        created_at: nowIso,
      });

      saveDemoDb(db);
      localStorage.setItem(DEMO_SESSION_KEY, newId);
      loadedUserIdRef.current = newProfile.id;
      setUser(newProfile);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password: params.password,
      options: {
        ...(params.captchaToken ? { captchaToken: params.captchaToken } : {}),
        data: {
          first_name: cleanFirst || null,
          last_name: cleanLast || null,
          full_name: cleanFull,
          phone: normalizedPhone,
          requested_role: params.role,
          kvkk_accepted: true,
        },
      },
    });
    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('captcha')) {
        throw new Error('Güvenlik doğrulaması geçersiz. Lütfen robot doğrulamasını yenileyip deneyin.');
      }
      if (msg.includes('already registered') || msg.includes('already exists')) {
        throw new Error('Bu e-posta veya telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
      }
      if (msg.includes('phone') && msg.includes('unique')) {
        throw new Error('Bu telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
      }
      throw new Error(error.message);
    }
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Bu e-posta adresi zaten kayıtlı. Lütfen giriş yapın.');
    }
    if (!data.session) {
      throw new Error(
        'Kayıt oluşturuldu. Lütfen giriş yapın.',
      );
    }
    if (data.session.user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', data.session.user.id)
        .single();
      const resolved = (profile as Profile) || null;
      loadedUserIdRef.current = resolved?.id ?? data.session.user.id;
      setUser(resolved);
    }
  }

  function signInAsDemoRole(role: SystemRole) {
    const db = loadDemoDb();
    const target = db.users.find((u) => u.system_role === role);
    if (target) {
      localStorage.setItem(DEMO_SESSION_KEY, target.id);
      loadedUserIdRef.current = target.id;
      setUser(target);
    }
  }

  async function signOut() {
    if (isSupabaseConfigured && supabase) {
      await deactivateCurrentPushToken().catch(() => {});
      await supabase.auth.signOut();
    }
    try {
      localStorage.removeItem(DEMO_SESSION_KEY);
      localStorage.removeItem('taseron_puantaj_worker_offline_v1');
    } catch {
      // ignore storage errors
    }
    loadedUserIdRef.current = null;
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isDemoMode: !isSupabaseConfigured,
        signInWithEmail,
        signInWithPhone,
        registerUser,
        signInAsDemoRole,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
