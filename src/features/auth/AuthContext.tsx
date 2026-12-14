import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isSupabaseConfigured, setRememberSession, supabase } from '@/lib/supabase';
import { loadDemoDb, saveDemoDb } from '@/lib/demoStore';
import { deactivateCurrentPushToken } from '@/lib/pushNotifications';
import {
  buildSyntheticPhoneEmail,
  isValidEmail,
  isValidTrPhone,
  normalizeTrPhone,
} from '@/lib/smsOtp';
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
    email?: string;
    password: string;
    role: 'hr' | 'worker' | 'driver';
    captchaToken?: string;
  }) => Promise<void>;
  refreshProfile: () => Promise<void>;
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
    if (!isValidEmail(cleanEmail)) {
      throw new Error('Lütfen geçerli bir e-posta adresi girin.');
    }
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
    if (!isValidTrPhone(phone)) {
      throw new Error('Lütfen geçerli bir Türkiye cep telefonu numarası girin (05XX...).');
    }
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

    let userId: string | null = null;
    const { data: fnData, error: fnError } = await supabase.functions.invoke('phone-login', {
      body: {
        phone: normalizedPhone,
        password,
        captchaToken: options?.captchaToken || undefined,
      },
    });

    if (fnError) {
      const status = (fnError as { context?: { status?: number } }).context?.status;
      const isFnMissing =
        status === 404 || fnError.name === 'FunctionsFetchError';

      if (!isFnMissing) {
        let serverMsg = '';
        try {
          const errJson = (await (
            fnError as { context?: { json?: () => Promise<{ error?: string }> } }
          ).context?.json?.()) as { error?: string } | undefined;
          serverMsg = errJson?.error || '';
        } catch {
          serverMsg = '';
        }
        throw new Error(serverMsg || 'Telefon numarası veya şifre hatalı.');
      }

      // phone-login Edge Function henüz deploy edilmemişse e-postasız hesaplar için yedek giriş
      const fallbackEmail = buildSyntheticPhoneEmail(normalizedPhone);
      const { data: fbData, error: fbError } = await supabase.auth.signInWithPassword({
        email: fallbackEmail,
        password,
        options: options?.captchaToken ? { captchaToken: options.captchaToken } : undefined,
      });
      if (fbError || !fbData.user) {
        if (fbError?.message.toLowerCase().includes('captcha')) {
          throw new Error('Güvenlik doğrulaması geçersiz. Lütfen tekrar doğrulayıp deneyin.');
        }
        throw new Error(
          'Telefonla giriş şu an için e-postasız hesaplarda çalışıyor; e-postanız varsa E-posta sekmesinden giriş yapın.',
        );
      }
      userId = fbData.user.id;
    } else {
      const payload = (fnData || {}) as {
        session?: { access_token?: string; refresh_token?: string };
        error?: string;
      };
      if (payload.error || !payload.session?.access_token || !payload.session?.refresh_token) {
        throw new Error(payload.error || 'Telefon numarası veya şifre hatalı.');
      }
      const { data: sessionRes, error: setSessErr } = await supabase.auth.setSession({
        access_token: payload.session.access_token,
        refresh_token: payload.session.refresh_token,
      });
      if (setSessErr || !sessionRes.user) {
        throw new Error(setSessErr?.message || 'Oturum başlatılamadı.');
      }
      userId = sessionRes.user.id;
    }

    if (userId) {
      const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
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

  async function refreshProfile() {
    if (!isSupabaseConfigured || !supabase) {
      const db = loadDemoDb();
      const activeId = localStorage.getItem(DEMO_SESSION_KEY);
      const found = db.users.find((u) => u.id === activeId);
      if (found) setUser({ ...found });
      return;
    }
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    if (!authUser) return;
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .single();
    if (profile) {
      loadedUserIdRef.current = (profile as Profile).id;
      setUser(profile as Profile);
    }
  }

  async function registerUser(params: {
    firstName?: string;
    lastName?: string;
    fullName: string;
    phone: string;
    email?: string;
    password: string;
    role: 'hr' | 'worker' | 'driver';
    captchaToken?: string;
  }) {
    if (!isValidTrPhone(params.phone)) {
      throw new Error('Lütfen geçerli bir Türkiye cep telefonu numarası girin (05XX...).');
    }
    const normalizedPhone = normalizeTrPhone(params.phone);
    const cleanEmail = (params.email || '').trim().toLowerCase();
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      throw new Error('Lütfen geçerli bir e-posta adresi girin.');
    }
    const authEmail = cleanEmail || buildSyntheticPhoneEmail(normalizedPhone);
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
        email: cleanEmail || null,
        email_verified_at: null,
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
      email: authEmail,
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
        refreshProfile,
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
