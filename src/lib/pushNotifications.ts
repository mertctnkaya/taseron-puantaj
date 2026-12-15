import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const TOKEN_STORAGE_KEY = 'taseron_puantaj_fcm_token_v1';

const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim() || '';

export type PushEventPayload =
  | { event: 'test_self' }
  | { event: 'driver_delay'; trip_id: string; delay_minutes: number; note?: string | null }
  | { event: 'membership_reviewed'; membership_ids: string[]; action: 'approve' | 'reject' }
  | { event: 'shift_created'; shift_id: string };

export function isPushConfigured(): boolean {
  return Boolean(
    isSupabaseConfigured &&
      supabase &&
      FIREBASE_CONFIG.apiKey &&
      FIREBASE_CONFIG.projectId &&
      FIREBASE_CONFIG.messagingSenderId &&
      FIREBASE_CONFIG.appId &&
      VAPID_KEY,
  );
}

export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    'Notification' in window &&
    'serviceWorker' in navigator &&
    typeof window.PushManager !== 'undefined'
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

async function getFirebaseMessagingInstance() {
  const [{ initializeApp, getApps, getApp }, { getMessaging, isSupported }] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);

  const supported = await isSupported();
  if (!supported) return null;

  const app = getApps().length > 0 ? getApp() : initializeApp(FIREBASE_CONFIG);
  return {
    messaging: getMessaging(app),
  };
}

async function registerSwAndGetToken(): Promise<string | null> {
  if (!isPushConfigured() || !isPushSupported()) return null;

  const swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
    scope: '/',
  });
  await navigator.serviceWorker.ready;

  const instance = await getFirebaseMessagingInstance();
  if (!instance) return null;

  const { getToken } = await import('firebase/messaging');
  const token = await getToken(instance.messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: swRegistration,
  });

  if (!token) return null;

  if (supabase) {
    const { error } = await supabase.rpc('upsert_device_token', {
      p_token: token,
      p_platform: 'web',
      p_user_agent: navigator.userAgent || null,
    });
    if (error) {
      throw new Error(error.message);
    }
  }

  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore storage failures
  }

  return token;
}

export async function enablePushNotifications(): Promise<{ ok: boolean; reason?: string }> {
  if (!isPushConfigured()) {
    return { ok: false, reason: 'Firebase Web Push ortam değişkenleri henüz tanımlı değil.' };
  }
  if (!isPushSupported()) {
    return { ok: false, reason: 'Bu tarayıcı veya cihaz web push bildirimlerini desteklemiyor.' };
  }

  try {
    const permission = await Notification.requestPermission();
    if (permission === 'denied') {
      return {
        ok: false,
        reason: 'Tarayıcı bildirim izni reddedildi. Tarayıcı site ayarlarından izin verebilirsiniz.',
      };
    }
    if (permission !== 'granted') {
      return { ok: false, reason: 'Bildirim izni onaylanmadı.' };
    }

    const token = await registerSwAndGetToken();
    if (!token) {
      return { ok: false, reason: 'Bildirim tokenı oluşturulamadı.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Bildirim kaydı tamamlanamadı.',
    };
  }
}

export async function syncExistingPushToken(
  onForegroundMessage?: (msg: { title: string; body: string }) => void,
): Promise<() => void> {
  if (!isPushConfigured() || !isPushSupported() || Notification.permission !== 'granted') {
    return () => {};
  }

  let active = true;
  let unsubscribe = () => {};

  try {
    await registerSwAndGetToken();
    if (!active) return () => {};

    const instance = await getFirebaseMessagingInstance();
    if (instance && active && onForegroundMessage) {
      const { onMessage } = await import('firebase/messaging');
      unsubscribe = onMessage(instance.messaging, (payload) => {
        const title = payload.notification?.title || payload.data?.title || 'Taşeron Puantaj';
        const body = payload.notification?.body || payload.data?.body || '';
        onForegroundMessage({ title, body });
      });
    }
  } catch {
    // Sessiz eşitleme hatası kullanıcı akışını kesmez
  }

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function deactivateCurrentPushToken(): Promise<void> {
  let token: string | null = null;
  try {
    token = localStorage.getItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    token = null;
  }

  if (!token || !isSupabaseConfigured || !supabase) return;

  try {
    await supabase.rpc('deactivate_device_token', { p_token: token });
  } catch {
    // Çıkış sırasında ağ hatası oturumu kapatmayı engellemesin
  }
}

export async function triggerPushEvent(
  payload: PushEventPayload,
): Promise<{ ok: boolean; sent?: number; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Demo modunda push bildirimi gönderilmez.' };
  }

  try {
    const { data, error } = await supabase.functions.invoke('send-push', {
      body: payload,
    });
    if (error) {
      let detail = '';
      const ctx = (error as { context?: { json?: () => Promise<{ error?: string }>; status?: number } })
        .context;
      if (ctx?.json) {
        try {
          const parsed = await ctx.json();
          if (parsed?.error) detail = parsed.error;
        } catch {
          // ignore JSON parse errors
        }
      }
      if (!detail && ctx?.status) {
        detail = `${error.message} (HTTP ${ctx.status})`;
      }
      return { ok: false, error: detail || error.message };
    }
    const res = (data || {}) as { sent?: number; error?: string };
    if (res.error) {
      return { ok: false, error: res.error };
    }
    return { ok: true, sent: res.sent ?? 0 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Push bildirimi gönderilemedi.',
    };
  }
}
