import { useEffect, useState, type FormEvent } from 'react';
import {
  CalendarRange,
  ExternalLink,
  FileCheck,
  Landmark,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { PushNotificationCard } from '@/components/ui/PushNotificationCard';
import { useToast } from '@/components/ui/Toast';
import { useHr } from '@/features/hr/HrContext';
import { toLocalDateIso, TR_BANKS } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS } from '@/lib/documentUtils';
import {
  fetchOrgKvkkAuditLogs,
  runKvkkRetentionCleanup,
  type KvkkAuditLogRow,
} from '@/lib/kvkkAudit';
import {
  formatPaymentScheduleSummary,
  generatePaymentPeriods,
  parsePayoutDaysText,
} from '@/lib/paymentScheduleUtils';
import { extractCoordsFromMapsUrl } from '@/lib/routeOptimizer';
import { safeExternalUrl } from '@/lib/urlSafety';
import type {
  DocType,
  HrRole,
  PaymentScheduleConfig,
  PaymentScheduleType,
} from '@/types/database';

const ALL_DOC_TYPES: DocType[] = [
  'kimlik_on',
  'kimlik_arka',
  'adli_sicil',
  'nufus_kayit',
  'saglik_raporu',
  'isg_belgesi',
];

export function HrSettingsPage() {
  const toast = useToast();
  const {
    hrOrg,
    activeFactory,
    isOrgOwner,
    canManageConfig,
    regenerateInviteCode,
    updateInviteSettings,
    updateRequestedDocTypes,
    updatePreferredBank,
    updatePaymentSchedule,
    updateFactoryLocation,
    updateMemberRole,
    addHrMember,
  } = useHr();

  const [addOpen, setAddOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberRole, setMemberRole] = useState<HrRole>('hr_manager');
  const [inviteCodeInput, setInviteCodeInput] = useState(hrOrg?.invite_code || '');
  const [inviteEnabled, setInviteEnabled] = useState(hrOrg?.invite_code_enabled ?? true);
  const [inviteRequireApproval, setInviteRequireApproval] = useState(
    hrOrg?.require_member_approval ?? false,
  );
  const [inviteExpiryPreset, setInviteExpiryPreset] = useState<'keep' | 'never' | '24h' | '7d' | '30d'>('keep');
  const [preferredBank, setPreferredBank] = useState(hrOrg?.preferred_bank || '');
  const [facDistrict, setFacDistrict] = useState(activeFactory?.district || 'Gebze');
  const [facAddress, setFacAddress] = useState(activeFactory?.address || '');
  const [facGateNote, setFacGateNote] = useState(activeFactory?.gate_note || '');
  const [facMapsUrl, setFacMapsUrl] = useState(activeFactory?.maps_url || '');
  const [facLat, setFacLat] = useState<number | null>(() => {
    const parsed = extractCoordsFromMapsUrl(activeFactory?.maps_url);
    return activeFactory?.lat ?? parsed?.lat ?? null;
  });
  const [facLng, setFacLng] = useState<number | null>(() => {
    const parsed = extractCoordsFromMapsUrl(activeFactory?.maps_url);
    return activeFactory?.lng ?? parsed?.lng ?? null;
  });
  const [payType, setPayType] = useState<PaymentScheduleType>(
    hrOrg?.payment_schedule?.type || 'monthly_cycle',
  );
  const [payCycleDay, setPayCycleDay] = useState<string>(
    String(hrOrg?.payment_schedule?.cycle_day ?? 5),
  );
  const [payWeeklyDay, setPayWeeklyDay] = useState<number>(
    hrOrg?.payment_schedule?.weekly_payout_day ?? 5,
  );
  const [payDaysText, setPayDaysText] = useState<string>(
    (hrOrg?.payment_schedule?.payout_days || [2, 12, 22]).join(', '),
  );
  const [payCutoffLag, setPayCutoffLag] = useState<string>(
    String(hrOrg?.payment_schedule?.cutoff_lag_days ?? 0),
  );
  const [auditLogs, setAuditLogs] = useState<KvkkAuditLogRow[]>([]);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setPreferredBank(hrOrg?.preferred_bank || '');
  }, [hrOrg?.preferred_bank]);

  useEffect(() => {
    setInviteCodeInput(hrOrg?.invite_code || '');
    setInviteEnabled(hrOrg?.invite_code_enabled ?? true);
    setInviteRequireApproval(hrOrg?.require_member_approval ?? false);
  }, [hrOrg?.invite_code, hrOrg?.invite_code_enabled, hrOrg?.require_member_approval]);

  useEffect(() => {
    if (!activeFactory) return;
    const parsed = extractCoordsFromMapsUrl(activeFactory.maps_url);
    setFacDistrict(activeFactory.district || 'Gebze');
    setFacAddress(activeFactory.address || '');
    setFacGateNote(activeFactory.gate_note || '');
    setFacMapsUrl(activeFactory.maps_url || '');
    setFacLat(activeFactory.lat ?? parsed?.lat ?? null);
    setFacLng(activeFactory.lng ?? parsed?.lng ?? null);
  }, [
    activeFactory?.id,
    activeFactory?.district,
    activeFactory?.address,
    activeFactory?.gate_note,
    activeFactory?.maps_url,
    activeFactory?.lat,
    activeFactory?.lng,
  ]);

  useEffect(() => {
    if (!hrOrg?.payment_schedule) return;
    setPayType(hrOrg.payment_schedule.type);
    setPayCycleDay(String(hrOrg.payment_schedule.cycle_day ?? 5));
    setPayWeeklyDay(hrOrg.payment_schedule.weekly_payout_day ?? 5);
    setPayDaysText((hrOrg.payment_schedule.payout_days || [2, 12, 22]).join(', '));
    setPayCutoffLag(String(hrOrg.payment_schedule.cutoff_lag_days ?? 0));
  }, [hrOrg?.payment_schedule]);

  const previewPaymentConfig: PaymentScheduleConfig = {
    type: payType,
    cycle_day: Math.max(1, Math.min(28, Number(payCycleDay) || 1)),
    weekly_payout_day: payWeeklyDay,
    payout_days: parsePayoutDaysText(payDaysText),
    cutoff_lag_days: Math.max(0, Math.min(31, Number(payCutoffLag) || 0)),
  };
  const previewPeriods = generatePaymentPeriods(
    previewPaymentConfig,
    toLocalDateIso(new Date()),
    1,
    1,
  ).slice(0, 3);

  const requestedSet = new Set(hrOrg?.requested_doc_types || []);

  if (!canManageConfig) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">İK Ekibi &amp; Belge Ayarları</h1>
        </div>
        <Card>
          <p className="text-sm font-semibold text-gray-700">
            Bu sayfaya yalnızca <strong>İK Firma Sahibi</strong> ve{' '}
            <strong>İK Yöneticisi</strong> erişebilir.
          </p>
        </Card>
      </div>
    );
  }

  async function toggleDocRequirement(docType: DocType) {
    if (busyAction) return;
    setBusyAction(`doc-${docType}`);
    try {
      const next = new Set(requestedSet);
      if (next.has(docType)) next.delete(docType);
      else next.add(docType);
      await updateRequestedDocTypes(Array.from(next));
      toast.success('İstenen belge ayarları güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Belge ayarları güncellenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveBank(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('bank');
    try {
      await updatePreferredBank(preferredBank || null);
      toast.success(
        preferredBank
          ? `Ödeme bankası "${preferredBank}" olarak kaydedildi. Çalışanlarınız yalnızca bu bankayı seçebilecek.`
          : 'Banka kısıtı kaldırıldı; çalışanlar tüm bankalardan IBAN girebilir.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Banka ayarı kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSavePaymentSchedule(e: FormEvent) {
    e.preventDefault();
    if (busyAction || !isOrgOwner) return;
    setBusyAction('payment-schedule');
    try {
      await updatePaymentSchedule(previewPaymentConfig);
      toast.success('Ödeme periyodu kuralı kaydedildi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ödeme periyodu kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('add-member');
    try {
      await addHrMember(memberName, memberEmail, memberPhone, memberRole);
      toast.success('Üye İK ekibine eklendi.');
      setAddOpen(false);
      setMemberName('');
      setMemberEmail('');
      setMemberPhone('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Üye eklenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveFactoryLocation(e: FormEvent) {
    e.preventDefault();
    if (busyAction || !activeFactory || !canManageConfig) return;
    setBusyAction('factory_loc');
    try {
      await updateFactoryLocation({
        district: facDistrict,
        address: facAddress,
        gate_note: facGateNote,
        maps_url: facMapsUrl,
        lat: facLat,
        lng: facLng,
      });
      toast.success(`${activeFactory.name} konumu kaydedildi.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fabrika konumu kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">İK Ekibi & Belge Ayarları</h1>
        <p className="mt-1 text-sm text-gray-600">
          İK grubunuzdaki yöneticilerin rollerini, davet kodunu ve çalışanlardan istenecek belgeleri
          yönetin.
        </p>
      </div>

      <PushNotificationCard />

      <Card>
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-gray-900">İK Davet Kodu &amp; Katılım Güvenliği</h2>
                {hrOrg?.invite_code_enabled === false ? (
                  <Badge tone="danger">Alımlar Kapalı</Badge>
                ) : hrOrg?.invite_code_expires_at &&
                  new Date(hrOrg.invite_code_expires_at).getTime() < Date.now() ? (
                  <Badge tone="warning">Süresi Dolmuş</Badge>
                ) : (
                  <Badge tone="success">Aktif</Badge>
                )}
                {hrOrg?.require_member_approval ? (
                  <Badge tone="warning">Onaylı Katılım</Badge>
                ) : null}
              </div>
              <p className="mt-1 font-mono text-xl font-bold text-slate-900">
                {hrOrg?.invite_code || '—'}
              </p>
              {hrOrg?.invite_code_expires_at ? (
                <p className="mt-0.5 text-xs text-gray-500">
                  Son geçerlilik:{' '}
                  {new Date(hrOrg.invite_code_expires_at).toLocaleString('tr-TR')}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-gray-500">Geçerlilik: Süresiz</p>
              )}
              {!isOrgOwner ? (
                <p className="mt-1 text-xs text-gray-500">
                  Davet kodunu ve katılım güvenliği ayarlarını yalnızca İK Firma Sahibi
                  değiştirebilir.
                </p>
              ) : null}
            </div>

            {isOrgOwner ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={async () => {
                  if (busyAction) return;
                  setBusyAction('invite');
                  try {
                    const code = await regenerateInviteCode();
                    setInviteCodeInput(code);
                    toast.success(`Yeni davet kodu üretildi: ${code}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Kod yenilenemedi.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                <RefreshCw className="h-4 w-4" />
                <span>{busyAction === 'invite' ? 'Üretiliyor...' : 'Rastgele Üret'}</span>
              </Button>
            ) : null}
          </div>

          {isOrgOwner ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busyAction) return;
                setBusyAction('invite-settings');
                try {
                  let expiresAt: string | null = hrOrg?.invite_code_expires_at ?? null;
                  if (inviteExpiryPreset === 'never') {
                    expiresAt = null;
                  } else if (inviteExpiryPreset === '24h') {
                    expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
                  } else if (inviteExpiryPreset === '7d') {
                    expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
                  } else if (inviteExpiryPreset === '30d') {
                    expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
                  }

                  await updateInviteSettings({
                    inviteCode: inviteCodeInput,
                    enabled: inviteEnabled,
                    expiresAt,
                    requireApproval: inviteRequireApproval,
                  });
                  setInviteExpiryPreset('keep');
                  toast.success('Davet kodu ve katılım ayarları kaydedildi.');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Davet ayarları kaydedilemedi.');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="space-y-3 border-t border-gray-200 pt-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Özel Davet Kodu"
                  placeholder="Örn. FABRIKA-2026"
                  maxLength={24}
                  value={inviteCodeInput}
                  onChange={(e) =>
                    setInviteCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
                  }
                  hint="En az 4 karakter (harf, rakam, - veya _)"
                  required
                />
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-gray-800">
                    Kod Geçerlilik Süresi
                  </label>
                  <select
                    value={inviteExpiryPreset}
                    onChange={(e) =>
                      setInviteExpiryPreset(
                        e.target.value as 'keep' | 'never' | '24h' | '7d' | '30d',
                      )
                    }
                    className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
                  >
                    <option value="keep">Mevcut Süreyi Koru</option>
                    <option value="never">Süresiz</option>
                    <option value="24h">Şimdi Başlat — 24 Saat</option>
                    <option value="7d">Şimdi Başlat — 7 Gün</option>
                    <option value="30d">Şimdi Başlat — 30 Gün</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={inviteEnabled}
                    onChange={(e) => setInviteEnabled(e.target.checked)}
                    className="h-5 w-5 rounded border-gray-300"
                  />
                  <span>Davet koduyla yeni alıma izin ver</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={inviteRequireApproval}
                    onChange={(e) => setInviteRequireApproval(e.target.checked)}
                    className="h-5 w-5 rounded border-gray-300"
                  />
                  <span>Yeni katılanları önce İK onayına düşür</span>
                </label>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={busyAction !== null}>
                  {busyAction === 'invite-settings'
                    ? 'Kaydediliyor...'
                    : 'Davet Ayarlarını Kaydet'}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Landmark className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">Çalışılan Banka (Ödeme Bankası)</h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Belirli bir banka ile çalışıyorsanız buradan seçin. Seçtiğinizde çalışanlarınız IBAN
          ekranında yalnızca bu bankayı görür ve bilgilendirilir.
        </p>
        <form onSubmit={handleSaveBank} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1.5 block text-sm font-semibold text-gray-800">
              Tercih Edilen Banka
            </label>
            <select
              disabled={!isOrgOwner}
              value={preferredBank}
              onChange={(e) => setPreferredBank(e.target.value)}
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 disabled:bg-gray-100 disabled:opacity-75"
            >
              <option value="">Tüm Bankalar (Çalışan serbest seçer)</option>
              {TR_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </select>
          </div>
          {isOrgOwner ? (
            <Button type="submit" variant="secondary" disabled={busyAction === 'bank'}>
              {busyAction === 'bank' ? 'Kaydediliyor...' : 'Banka Ayarını Kaydet'}
            </Button>
          ) : (
            <span className="text-xs font-medium text-gray-500">
              Yalnızca İK Firma Sahibi değiştirebilir.
            </span>
          )}
        </form>
      </Card>

      {activeFactory ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">
                Fabrika Konumu &amp; Servis Varış Noktası
              </h2>
            </div>
            {facLat != null && facLng != null ? (
              <Badge tone="success">
                Koordinat kayıtlı ({facLat.toFixed(4)}, {facLng.toFixed(4)})
              </Badge>
            ) : (
              <Badge tone="warning">
                Konum tanımlı değil — haritada Gebze merkez varsayılıyor
              </Badge>
            )}
          </div>
          <p className="mb-4 text-sm text-gray-600">
            <strong>{activeFactory.name}</strong> için servis rota optimizasyonu ve şoför
            navigasyonunun kullanacağı gerçek fabrika giriş noktasını belirleyin.
          </p>

          <form onSubmit={handleSaveFactoryLocation} className="space-y-4">
            <PlaceSearchInput
              label="Haritadan Fabrika / Giriş Kapısı Ara"
              placeholder="Örn. TAYSAD, GOSB, fabrika adı veya cadde..."
              biasCenter={facLat != null && facLng != null ? { lat: facLat, lng: facLng } : null}
              onSelectPlace={(place) => {
                setFacDistrict(place.district);
                setFacAddress(place.address);
                setFacMapsUrl(place.mapsUrl);
                setFacLat(place.lat);
                setFacLng(place.lng);
              }}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="İlçe"
                value={facDistrict}
                onChange={(e) => setFacDistrict(e.target.value)}
                required
                disabled={!canManageConfig}
              />
              <Input
                label="Servis Giriş Kapısı Notu"
                value={facGateNote}
                onChange={(e) => setFacGateNote(e.target.value)}
                placeholder="Örn. B Kapısı / Personel Girişi"
                disabled={!canManageConfig}
              />
            </div>
            <Input
              label="Açık Adres"
              value={facAddress}
              onChange={(e) => setFacAddress(e.target.value)}
              placeholder="OSB, cadde, no..."
              disabled={!canManageConfig}
            />
            <Input
              label="Google Maps Linki"
              value={facMapsUrl}
              onChange={(e) => {
                const val = e.target.value;
                setFacMapsUrl(val);
                const parsed = extractCoordsFromMapsUrl(val);
                setFacLat(parsed?.lat ?? null);
                setFacLng(parsed?.lng ?? null);
              }}
              placeholder="https://maps.google.com/?q=40.8...,29.4..."
              disabled={!canManageConfig}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              {safeExternalUrl(facMapsUrl) ? (
                <a
                  href={safeExternalUrl(facMapsUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"
                >
                  <span>Haritada Aç</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span />
              )}
              <Button type="submit" disabled={!canManageConfig || busyAction === 'factory_loc'}>
                {busyAction === 'factory_loc' ? 'Kaydediliyor...' : 'Fabrika Konumunu Kaydet'}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">
              Ödeme Periyodu &amp; Hakediş Döngüsü
            </h2>
          </div>
          {hrOrg?.payment_schedule ? (
            <Badge tone="success">{formatPaymentScheduleSummary(hrOrg.payment_schedule)}</Badge>
          ) : (
            <Badge tone="neutral">Henüz tanımlanmadı</Badge>
          )}
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Çalışanlarınıza hangi sıklıkta ödeme yaptığınızı belirleyin. Aylık Muhasebe sekmesi ve
          çalışanların kazanç takvimi bu kurala göre otomatik hesaplanır.
        </p>

        <form onSubmit={handleSavePaymentSchedule} className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                { k: 'monthly_cycle', l: "Ayın X'inden X'ine" },
                { k: 'multi_day', l: 'Ayda Çoklu Gün (2,12,22)' },
                { k: 'biweekly', l: '15 Günde Bir' },
                { k: 'weekly', l: 'Haftada Bir' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.k}
                type="button"
                disabled={!isOrgOwner}
                onClick={() => {
                  setPayType(opt.k);
                  if (opt.k === 'monthly_cycle') {
                    setPayCycleDay('5');
                    setPayCutoffLag('0');
                  } else if (opt.k === 'multi_day') {
                    setPayDaysText('2, 12, 22');
                    setPayCutoffLag('2');
                  } else if (opt.k === 'biweekly') {
                    setPayCutoffLag('2');
                  } else if (opt.k === 'weekly') {
                    setPayWeeklyDay(5);
                    setPayCutoffLag('5');
                  }
                }}
                className={`min-h-[44px] cursor-pointer rounded-lg border px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  payType === opt.k
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {opt.l}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {payType === 'monthly_cycle' ? (
              <Input
                label="Dönem Başlangıç / Ödeme Günü (1–31)"
                type="number"
                min={1}
                max={31}
                disabled={!isOrgOwner}
                value={payCycleDay}
                onChange={(e) => setPayCycleDay(e.target.value)}
                hint="Örn. 5 yazarsanız ayın 5'inden sonraki ayın 4'üne kadar hesaplanır; 31 yazarsanız kısa aylarda otomatik ay sonu esas alınır."
              />
            ) : payType === 'multi_day' ? (
              <Input
                label="Ayın Ödeme Günleri (Virgülle)"
                placeholder="2, 12, 22"
                disabled={!isOrgOwner}
                value={payDaysText}
                onChange={(e) => setPayDaysText(e.target.value)}
                hint="Örn. 2, 12, 22 yazıp kesim gecikmesini 2 gün seçerseniz 1–10 arası 12'sinde, 11–20 arası 22'sinde yatar."
              />
            ) : payType === 'weekly' ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-semibold text-gray-800">Haftalık Ödeme Günü</label>
                <select
                  disabled={!isOrgOwner}
                  value={payWeeklyDay}
                  onChange={(e) => setPayWeeklyDay(Number(e.target.value))}
                  className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 disabled:bg-gray-100"
                >
                  <option value={1}>Pazartesi</option>
                  <option value={2}>Salı</option>
                  <option value={3}>Çarşamba</option>
                  <option value={4}>Perşembe</option>
                  <option value={5}>Cuma</option>
                  <option value={6}>Cumartesi</option>
                  <option value={7}>Pazar</option>
                </select>
              </div>
            ) : (
              <div className="flex flex-col justify-center rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
                <strong className="text-gray-900">15 Günlük Standart Dönem</strong>
                <span>Ayın 1–15 ve 16–Ay Sonu dönemleri olarak ikiye bölünür.</span>
              </div>
            )}

            <Input
              label="Kesim Gecikmesi (Gün)"
              type="number"
              min={0}
              max={31}
              disabled={!isOrgOwner}
              value={payCutoffLag}
              onChange={(e) => setPayCutoffLag(e.target.value)}
              hint="Ödeme gününden kaç gün önce dönem kesilir? (0 = dönem biter bitmez yatar)"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1.5 text-xs font-bold uppercase text-gray-600">
              Canlı Dönem Önizlemesi
            </div>
            <div className="flex flex-wrap gap-2">
              {previewPeriods.map((p) => (
                <div
                  key={`${p.startDate}-${p.endDate}`}
                  className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <span className="font-bold text-gray-900">{p.label}</span>
                  <span className="mx-1.5 text-gray-400">→</span>
                  <span className="font-semibold text-green-700">Ödeme: {p.payLabel}</span>
                </div>
              ))}
            </div>
          </div>

          {isOrgOwner ? (
            <Button type="submit" variant="secondary" disabled={busyAction === 'payment-schedule'}>
              {busyAction === 'payment-schedule' ? 'Kaydediliyor...' : 'Ödeme Periyodunu Kaydet'}
            </Button>
          ) : (
            <span className="block text-xs font-medium text-gray-500">
              Ödeme periyodunu yalnızca İK Firma Sahibi değiştirebilir.
            </span>
          )}
        </form>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <FileCheck className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">
            Çalışanlardan İstenen Opsiyonel Belgeler
          </h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Seçtiğiniz belgeler çalışanın profil ekranında yükleme önerisi olarak görünür.
        </p>
        <div className="flex flex-wrap gap-2">
          {ALL_DOC_TYPES.map((dt) => {
            const active = requestedSet.has(dt);
            return (
              <button
                key={dt}
                type="button"
                onClick={() => toggleDocRequirement(dt)}
                className={`min-h-[44px] rounded-lg border px-3.5 text-sm font-semibold ${
                  active
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-gray-300 bg-white text-gray-700'
                }`}
              >
                {active ? '✓ ' : ''}
                {DOC_TYPE_LABELS[dt]}
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">
              İK Grubu Üyeleri ({hrOrg?.members?.length || 0})
            </h2>
          </div>
          {isOrgOwner ? (
            <Button type="button" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Üye Ekle</span>
            </Button>
          ) : null}
        </div>

        <div className="divide-y divide-gray-100">
          {(hrOrg?.members || []).map((member) => (
            <div
              key={member.id}
              className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-gray-900">{member.full_name}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span>{member.email}</span>
                  {member.phone ? <PhoneLink phone={member.phone} /> : null}
                </div>
              </div>
              <select
                disabled={!isOrgOwner}
                value={member.role}
                onChange={async (e) => {
                  try {
                    await updateMemberRole(member.id, e.target.value as HrRole);
                    toast.success('Üye rolü güncellendi.');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Rol güncellenemedi.');
                  }
                }}
                className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold disabled:bg-gray-100 disabled:opacity-75"
              >
                <option value="org_owner">İK Firma Sahibi (Tam Yetki)</option>
                <option value="hr_manager">İK Yöneticisi (Operasyon &amp; Evrak)</option>
                <option value="field_supervisor">Saha Sorumlusu (Yoklama &amp; Servis)</option>
              </select>
            </div>
          ))}
        </div>
      </Card>

      {isOrgOwner ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">
                KVKK Erişim Kayıtları &amp; Veri İmha
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={async () => {
                  if (!hrOrg || busyAction) return;
                  setBusyAction('kvkk-logs');
                  try {
                    const rows = await fetchOrgKvkkAuditLogs(hrOrg.id, 30);
                    setAuditLogs(rows);
                    setAuditLoaded(true);
                    toast.success(`${rows.length} erişim kaydı yüklendi.`);
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : 'KVKK erişim kayıtları alınamadı.',
                    );
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                <RefreshCw className="h-4 w-4" />
                <span>{busyAction === 'kvkk-logs' ? 'Yükleniyor...' : 'Kayıtları Getir'}</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={async () => {
                  if (busyAction) return;
                  setBusyAction('kvkk-cleanup');
                  try {
                    const res = await runKvkkRetentionCleanup(180);
                    toast.success(
                      `Temizlik tamamlandı: ${res.pruned_documents} eski belge, ${res.pruned_rate_limits} limit kaydı temizlendi.`,
                    );
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : 'Veri imha temizliği çalıştırılamadı.',
                    );
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                <span>
                  {busyAction === 'kvkk-cleanup' ? 'Temizleniyor...' : 'Süresi Dolan Verileri İmha Et'}
                </span>
              </Button>
            </div>
          </div>
          <p className="mb-3 text-sm text-gray-600">
            İK ekibinin çalışan kimlik/IBAN ve belge görüntüleme hareketleri değiştirilemez biçimde
            kayıt altına alınır; 180 günü aşan ayrılmış çalışan belgeleri tek tıkla imha edilebilir.
          </p>
          {auditLoaded ? (
            auditLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-xs text-gray-500">
                Henüz KVKK erişim kaydı oluşmamış.
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">{log.action}</Badge>
                      <span className="font-semibold text-gray-800">
                        {log.resource_type || 'kayıt'}
                      </span>
                    </div>
                    <span className="text-gray-500">
                      {new Date(log.created_at).toLocaleString('tr-TR')}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : null}
        </Card>
      ) : null}

      <Modal open={addOpen} title="İK Ekibine Üye Ekle" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleAddMember} className="space-y-4">
          <Input
            label="Ad Soyad"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            required
          />
          <Input
            label="E-posta"
            type="email"
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            required
          />
          <Input
            label="Telefon"
            value={memberPhone}
            onChange={(e) => setMemberPhone(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Yetki Rolü</label>
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as HrRole)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="hr_manager">İK Yöneticisi (Operasyon &amp; Evrak)</option>
              <option value="field_supervisor">Saha Sorumlusu (Yoklama &amp; Servis)</option>
              <option value="org_owner">İK Firma Sahibi (Tam Yetki)</option>
            </select>
          </div>
          <Button type="submit" fullWidth disabled={busyAction === 'add-member'}>
            {busyAction === 'add-member' ? 'Ekleniyor...' : 'Ekibe Ekle'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
