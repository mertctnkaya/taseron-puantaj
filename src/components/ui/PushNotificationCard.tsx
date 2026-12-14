import { useState } from 'react';
import { Bell, BellOff, BellRing, CheckCircle2, Send, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import {
  deactivateCurrentPushToken,
  enablePushNotifications,
  getNotificationPermission,
  isPushConfigured,
  isPushSupported,
  triggerPushEvent,
} from '@/lib/pushNotifications';

const BANNER_DISMISSED_KEY = 'taseron_puantaj_push_banner_dismissed_v1';

export function PushPromptBanner() {
  const toast = useToast();
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [permission, setPermission] = useState(() => getNotificationPermission());
  const [enabling, setEnabling] = useState(false);

  if (dismissed || !isPushConfigured() || !isPushSupported() || permission !== 'default') {
    return null;
  }

  async function handleEnable() {
    if (enabling) return;
    setEnabling(true);
    try {
      const res = await enablePushNotifications();
      setPermission(getNotificationPermission());
      if (res.ok) {
        toast.success('Anlık bildirimler aktif edildi.');
      } else if (res.reason) {
        toast.warning(res.reason);
      }
    } finally {
      setEnabling(false);
    }
  }

  function handleDismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-300 bg-white px-4 py-3 shadow-xs">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-white">
          <BellRing className="h-5 w-5" />
        </div>
        <div>
          <div className="text-sm font-bold text-gray-900">
            Vardiya ve Servis Bildirimlerini Açın
          </div>
          <div className="text-xs text-gray-600">
            Şoför gecikmesi, yeni vardiya ve İK onaylarını telefonunuza anında alın.
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" onClick={() => void handleEnable()} disabled={enabling}>
          <Bell className="h-4 w-4" />
          <span>{enabling ? 'Açılıyor...' : 'Bildirimleri Aç'}</span>
        </Button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Bildirim önerisini gizle"
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function PushNotificationCard() {
  const toast = useToast();
  const [permission, setPermission] = useState(() => getNotificationPermission());
  const [busyAction, setBusyAction] = useState<'enable' | 'test' | 'disable' | null>(null);

  const configured = isPushConfigured();
  const supported = isPushSupported();

  async function handleEnableOrRefresh() {
    if (busyAction) return;
    setBusyAction('enable');
    try {
      const res = await enablePushNotifications();
      setPermission(getNotificationPermission());
      if (res.ok) {
        toast.success('Bu cihaz anlık bildirimler için kaydedildi.');
      } else {
        toast.error(res.reason || 'Bildirim kaydı yapılamadı.');
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTest() {
    if (busyAction) return;
    setBusyAction('test');
    try {
      if (permission !== 'granted') {
        const enabled = await enablePushNotifications();
        setPermission(getNotificationPermission());
        if (!enabled.ok) {
          toast.error(enabled.reason || 'Önce bildirim izni verin.');
          return;
        }
      }
      const res = await triggerPushEvent({ event: 'test_self' });
      if (!res.ok) {
        toast.error(res.error || 'Test bildirimi gönderilemedi.');
      } else if ((res.sent ?? 0) === 0) {
        toast.warning(
          'Bildirim gönderildi ancak aktif cihaz kaydı bulunamadı. "Tokenı Yenile"ye basın.',
        );
      } else {
        toast.success('Test bildirimi gönderildi.');
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisableThisDevice() {
    if (busyAction) return;
    setBusyAction('disable');
    try {
      await deactivateCurrentPushToken();
      toast.info('Bu cihaz bildirim listesinden pasife alındı.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <Card>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">Anlık Bildirimler (Push)</h2>
          </div>
          {!configured ? (
            <Badge tone="warning">Ortam Değişkeni Bekleniyor</Badge>
          ) : !supported ? (
            <Badge tone="neutral">Tarayıcı Desteklemiyor</Badge>
          ) : permission === 'granted' ? (
            <Badge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" />
              İzin Verildi
            </Badge>
          ) : permission === 'denied' ? (
            <Badge tone="danger">
              <BellOff className="h-3.5 w-3.5" />
              Engellendi
            </Badge>
          ) : (
            <Badge tone="warning">Onay Bekliyor</Badge>
          )}
        </div>

        <p className="text-sm text-gray-600">
          Yeni vardiya açılışı, İK üyelik onayı ve şoför servis gecikme duyuruları uygulama
          kapalıyken bile bu cihaza gönderilir.
        </p>

        {!configured ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Firebase Web Push anahtarları henüz yapılandırılmamış.
          </div>
        ) : !supported ? (
          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
            Bu tarayıcı Web Push bildirimlerini desteklemiyor. Android/Chrome veya iOS Safari (Ana
            Ekrana Ekle) ile deneyebilirsiniz.
          </div>
        ) : (
          <>
            {permission === 'denied' ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                Tarayıcı ayarlarından bu site için bildirim izni engellenmiş. Adres çubuğundaki
                kilit/ayar simgesinden izin verip tekrar deneyin.
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={permission === 'granted' ? 'secondary' : 'primary'}
                disabled={busyAction !== null}
                onClick={() => void handleEnableOrRefresh()}
              >
                <BellRing className="h-4 w-4" />
                <span>
                  {busyAction === 'enable'
                    ? 'Kaydediliyor...'
                    : permission === 'granted'
                      ? 'Cihaz Tokenını Yenile'
                      : 'Bildirimleri Aç'}
                </span>
              </Button>

              {permission === 'granted' ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={() => void handleSendTest()}
                  >
                    <Send className="h-4 w-4" />
                    <span>
                      {busyAction === 'test' ? 'Gönderiliyor...' : 'Test Bildirimi Gönder'}
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busyAction !== null}
                    onClick={() => void handleDisableThisDevice()}
                  >
                    <BellOff className="h-4 w-4" />
                    <span>{busyAction === 'disable' ? 'Kapatılıyor...' : 'Bu Cihazda Durdur'}</span>
                  </Button>
                </>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
