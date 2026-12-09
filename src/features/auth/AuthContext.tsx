import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { loadDemoDb, saveDemoDb } from '@/lib/demoStore';
import { normalizeTrPhone } from '@/lib/smsOtp';
import type { Profile, SystemRole } from '@/types/database';

interface AuthContextValue {
  user: Profile | null;
  loading: boolean;
  isDemoMode: boolean;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithPhone: (phone: string, password: string) => Promise<void>;
  checkRegistrationAvailable: (email: string, phone: string) => Promise<void>;
  registerUser: (params: {
    firstName?: string;
    lastName?: string;
    fullName: string;
    phone: string;
    email: string;
    password: string;
    role: 'hr' | 'worker' | 'driver';
    hrCompanyName?: string;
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

  async function signInWithEmail(email: string, password: string) {
    const cleanEmail = email.trim().toLowerCase();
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

    const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) throw new Error('E-posta veya şifre hatalı.');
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

  async function signInWithPhone(phone: string, password: string) {
    const normalizedPhone = normalizeTrPhone(phone);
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
    });
    if (error) throw new Error('Telefon numarası veya şifre hatalı.');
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
    hrCompanyName?: string;
  }) {
    const normalizedPhone = normalizeTrPhone(params.phone);
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanFirst = params.firstName?.trim() || '';
    const cleanLast = params.lastName?.trim() || '';
    const cleanFull = [cleanFirst, cleanLast].filter(Boolean).join(' ') || params.fullName.trim();

    await checkRegistrationAvailable(cleanEmail, normalizedPhone);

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
      const matchedDriverRoutes =
        params.role === 'worker'
          ? db.shuttleRoutes.filter(
              (sr) =>
                sr.is_active &&
                sr.driver_phone &&
                normalizeTrPhone(sr.driver_phone) === normalizedPhone,
            )
          : [];
      const resolvedRole: SystemRole =
        matchedDriverRoutes.length > 0 ? 'driver' : params.role;

      const newProfile: Profile & { password?: string } = {
        id: newId,
        first_name: cleanFirst || null,
        last_name: cleanLast || null,
        full_name: cleanFull,
        phone: normalizedPhone,
        phone_verified_at: nowIso,
        email: cleanEmail,
        tc_kimlik_no: null,
        system_role: resolvedRole,
        is_active: true,
        kvkk_accepted_at: nowIso,
        created_at: nowIso,
        password: params.password,
      };
      db.users.push(newProfile);

      if (resolvedRole === 'driver') {
        db.shuttleRoutes = db.shuttleRoutes.map((sr) =>
          sr.is_active &&
          sr.driver_phone &&
          normalizeTrPhone(sr.driver_phone) === normalizedPhone
            ? { ...sr, driver_profile_id: newId }
            : sr,
        );
      } else if (resolvedRole === 'hr' && params.hrCompanyName?.trim()) {
        const orgId = `hr-org-${Date.now()}`;
        const codePrefix = params.hrCompanyName
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 5) || 'IK';
        db.hrOrgs.push({
          id: orgId,
          name: params.hrCompanyName.trim(),
          invite_code: `${codePrefix}-${Math.floor(1000 + Math.random() * 9000)}`,
          requested_doc_types: ['kimlik_on', 'adli_sicil'],
          status: 'pending',
          created_at: nowIso,
          members: [
            {
              id: `hm-${Date.now()}`,
              hr_org_id: orgId,
              profile_id: newId,
              full_name: newProfile.full_name,
              email: newProfile.email,
              phone: newProfile.phone,
              role: 'org_owner',
              is_active: true,
            },
          ],
        });
      } else if (resolvedRole === 'worker') {
        db.workers.unshift({
          id: newId,
          full_name: newProfile.full_name,
          phone: newProfile.phone,
          email: newProfile.email,
          phone_verified: true,
          active_hr_name: null,
          active_factory_name: null,
          primary_stop_name: null,
          is_active: true,
          created_at: nowIso,
        });
      }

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
        data: {
          first_name: cleanFirst || null,
          last_name: cleanLast || null,
          full_name: cleanFull,
          phone: normalizedPhone,
          requested_role: params.role,
          kvkk_accepted: true,
          hr_company_name: params.hrCompanyName?.trim() || null,
        },
      },
    });
    if (error) throw new Error(error.message);
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new Error('Bu e-posta adresi zaten kayıtlı. Lütfen giriş yapın.');
    }
    if (!data.session) {
      throw new Error(
        'Kayıt oluşturuldu. Lütfen e-posta adresinize gelen onay bağlantısına tıklayıp giriş yapın.',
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

  async function checkRegistrationAvailable(email: string, phone: string) {
    const cleanEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizeTrPhone(phone);

    if (!isSupabaseConfigured || !supabase) {
      const db = loadDemoDb();
      const emailTaken = Boolean(
        cleanEmail && db.users.some((u) => u.email?.toLowerCase() === cleanEmail),
      );
      const phoneTaken = Boolean(
        normalizedPhone && db.users.some((u) => u.phone === normalizedPhone),
      );
      if (emailTaken && phoneTaken) {
        throw new Error('Bu e-posta ve telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
      }
      if (emailTaken) {
        throw new Error('Bu e-posta adresi zaten kayıtlı. Lütfen giriş yapın.');
      }
      if (phoneTaken) {
        throw new Error('Bu telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
      }
      return;
    }

    const { data, error } = await supabase.rpc('check_registration_available', {
      p_email: cleanEmail || null,
      p_phone: normalizedPhone || null,
    });
    if (error) throw new Error(error.message);

    const res = data as { email_taken?: boolean; phone_taken?: boolean } | null;
    if (res?.email_taken && res?.phone_taken) {
      throw new Error('Bu e-posta ve telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
    }
    if (res?.email_taken) {
      throw new Error('Bu e-posta adresi zaten kayıtlı. Lütfen giriş yapın.');
    }
    if (res?.phone_taken) {
      throw new Error('Bu telefon numarası zaten kayıtlı. Lütfen giriş yapın.');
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
        checkRegistrationAvailable,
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
