import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  Download,
  FileUp,
  IdCard,
  Landmark,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { PushNotificationCard } from '@/components/ui/PushNotificationCard';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthContext';
import { useWorker } from '@/features/worker/WorkerContext';
import { formatTrIbanDisplay, normalizeTrIban, toLocalDateIso, TR_BANKS } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS } from '@/lib/documentUtils';
import { recordKvkkConsent } from '@/lib/kvkkAudit';
import {
  formatTrPhoneDisplay,
  isSyntheticEmail,
  isValidEmail,
  normalizeTrPhoneDigits,
} from '@/lib/smsOtp';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { searchMasterStops } from '@/lib/turkishSearch';
import type { DocType, MasterStop } from '@/types/database';

const DOC_OPTIONS: DocType[] = [
  'kimlik_on',
  'kimlik_arka',
  'adli_sicil',
  'nufus_kayit',
  'saglik_raporu',
  'isg_belgesi',
];

function ToggleSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-green-700' : 'bg-slate-500'
      }`}
    >
      <span
        style={{ backgroundColor: '#ffffff' }}
        className={`inline-block h-5 w-5 rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function WorkerSettingsPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user, refreshProfile, signOut } = useAuth();
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [phoneVerifyCode, setPhoneVerifyCode] = useState('');
  const [phoneCodeRequested, setPhoneCodeRequested] = useState(false);
  const [phoneTestCode, setPhoneTestCode] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState(() =>
    user?.email && !isSyntheticEmail(user.email) ? user.email : '',
  );
  const [authEmailVerified, setAuthEmailVerified] = useState(false);
  const [authEmailAddress, setAuthEmailAddress] = useState<string | null>(null);
  const {
    myMemberships,
    activeMembership,
    activeOrg,
    supportedStops,
    allStops,
    myDocuments,
    myTcKimlikNo,
    myBankName,
    myIban,
    defaultShareSensitiveWithHr,
    joinByHrCode,
    switchActiveHr,
    leaveHr,
    updateMyStops,
    requestCustomStop,
    updateTcKimlik,
    updateBankInfo,
    uploadMyDocument,
    deleteMyDocument,
    updateDefaultShareSensitive,
    updateHrSharePrefs,
  } = useWorker();

  const [stopQuery, setStopQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('Tümü');
  const [customOpen, setCustomOpen] = useState(false);
  const [customMode, setCustomMode] = useState<'new' | 'correction'>('new');
  const [correctionSourceName, setCorrectionSourceName] = useState('');
  const [customName, setCustomName] = useState('');
  const [customDistrict, setCustomDistrict] = useState('Gebze');
  const [customDesc, setCustomDesc] = useState('');
  const [customMapsUrl, setCustomMapsUrl] = useState('');

  const requiredBank = activeOrg?.preferred_bank || null;
  const uploadedDocTypes = new Set(myDocuments.map((d) => d.doc_type));
  const availableDocOptions = DOC_OPTIONS.filter((dt) => !uploadedDocTypes.has(dt));

  const [tcInput, setTcInput] = useState(myTcKimlikNo);
  const [bankNameInput, setBankNameInput] = useState(requiredBank || myBankName);
  const [ibanInput, setIbanInput] = useState(myIban ? formatTrIbanDisplay(myIban) : '');
  const [selectedDocType, setSelectedDocType] = useState<DocType>(
    availableDocOptions[0] || 'adli_sicil',
  );
  const [newHrCode, setNewHrCode] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setTcInput(myTcKimlikNo);
  }, [myTcKimlikNo]);

  useEffect(() => {
    setBankNameInput(requiredBank || myBankName);
    setIbanInput(myIban ? formatTrIbanDisplay(myIban) : '');
  }, [requiredBank, myBankName, myIban]);

  useEffect(() => {
    if (availableDocOptions.length > 0 && !availableDocOptions.includes(selectedDocType)) {
      setSelectedDocType(availableDocOptions[0]);
    }
  }, [myDocuments.length]);

  useEffect(() => {
    const visibleEmail = user?.email && !isSyntheticEmail(user.email) ? user.email : '';
    if (visibleEmail) {
      setEmailInput(visibleEmail);
    }
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!active || !data.user) return;
      const au = data.user;
      if (au.email && !isSyntheticEmail(au.email)) {
        setAuthEmailAddress(au.email);
        setEmailInput((prev) => prev || au.email || '');
      }
      setAuthEmailVerified(
        Boolean(au.email_confirmed_at && au.email && !isSyntheticEmail(au.email)),
      );
    });
    return () => {
      active = false;
    };
  }, [user?.email, user?.phone_verified_at]);

  async function handleRequestPhoneCode() {
    if (busyAction || !user?.phone) return;
    setBusyAction('phone-req');
    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.rpc('request_phone_verification_code');
        if (error) throw new Error(error.message);
        const res = (data || {}) as { test_code?: string };
        setPhoneTestCode(res.test_code || null);
      } else {
        setPhoneTestCode('123456');
      }
      setPhoneCodeRequested(true);
      toast.success('6 haneli doğrulama kodu oluşturuldu.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Doğrulama kodu oluşturulamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyPhoneCode(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    const digits = phoneVerifyCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      toast.error('Lütfen 6 haneli doğrulama kodunu eksiksiz girin.');
      return;
    }
    setBusyAction('phone-verify');
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('verify_phone_verification_code', {
          p_code: digits,
        });
        if (error) throw new Error(error.message);
        await refreshProfile();
      } else {
        setPhoneTestCode(null);
      }
      setPhoneCodeRequested(false);
      setPhoneVerifyCode('');
      setPhoneTestCode(null);
      toast.success('Telefon numaranız doğrulandı.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kod doğrulanamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveContactEmail(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      toast.error('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }
    if (isSyntheticEmail(cleanEmail)) {
      toast.error('Lütfen kendi kişisel e-posta adresinizi girin.');
      return;
    }
    setBusyAction('email-save');
    try {
      if (isSupabaseConfigured && supabase) {
        const { error: rpcErr } = await supabase.rpc('update_my_contact_email', {
          p_email: cleanEmail,
        });
        if (rpcErr) throw new Error(rpcErr.message);

        const { error: authErr } = await supabase.auth.updateUser({ email: cleanEmail });
        if (authErr) {
          toast.warning(
            `İletişim e-postanız kaydedildi; doğrulama postası gönderilemedi: ${authErr.message}`,
          );
        } else {
          toast.success(
            'E-posta adresiniz kaydedildi ve doğrulama bağlantısı adresinize gönderildi.',
          );
        }
        await refreshProfile();
      } else {
        toast.success('E-posta adresiniz güncellendi.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'E-posta kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  const stopPool = supportedStops.length > 0 ? supportedStops : allStops;
  const searchResults = searchMasterStops(stopPool, stopQuery, districtFilter).slice(0, 25);

  async function handleSelectStop(slug: string) {
    if (busyAction) return;
    setBusyAction('stop');
    try {
      await updateMyStops(slug, activeMembership?.secondary_stop_slug || null);
      toast.success('Varsayılan durağınız güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Durak güncellenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  function openNewStopModal() {
    setCustomMode('new');
    setCorrectionSourceName('');
    setCustomName('');
    setCustomDistrict('Gebze');
    setCustomDesc('');
    setCustomMapsUrl('');
    setCustomOpen(true);
  }

  function openStopSuggestModal(stop: MasterStop) {
    setCustomMode('correction');
    setCorrectionSourceName(stop.canonical_name);
    setCustomName(stop.canonical_name);
    setCustomDistrict(
      ['Darıca', 'Gebze', 'Çayırova'].includes(stop.district) ? stop.district : 'Diğer',
    );
    setCustomDesc('');
    setCustomMapsUrl(stop.maps_url || '');
    setCustomOpen(true);
  }

  async function handleCustomStopSubmit(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('custom-stop');
    try {
      const descParts: string[] = [];
      if (customMode === 'correction' && correctionSourceName) {
        descParts.push(`[Durak Düzeltme: ${correctionSourceName}]`);
      }
      if (customDesc.trim()) {
        descParts.push(customDesc.trim());
      }
      await requestCustomStop(customName, customDistrict, descParts.join(' | '), customMapsUrl);
      setCustomOpen(false);
      setCustomName('');
      setCustomDesc('');
      setCustomMapsUrl('');
      toast.success(
        customMode === 'correction'
          ? 'Durak düzeltme öneriniz İK yöneticinize iletildi.'
          : 'Özel durak bildiriminiz İK yöneticinize iletildi.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bildirim gönderilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveTc(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('tc');
    try {
      await updateTcKimlik(tcInput);
      toast.success('T.C. Kimlik Numaranız kaydedildi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'T.C. Kimlik doğrulanamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveBank(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('bank');
    try {
      await updateBankInfo(bankNameInput, ibanInput);
      toast.success('Banka ve IBAN bilgileriniz kaydedildi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Banka bilgileri kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file || busyAction) return;
    setBusyAction('upload');
    try {
      await uploadMyDocument(selectedDocType, file);
      toast.success(
        `${DOC_TYPE_LABELS[selectedDocType]} yüklendi. İK yöneticiniz profilinizden görüntüleyebilir.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Dosya yüklenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddHrCode(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('join-hr');
    try {
      const result = await joinByHrCode(newHrCode);
      setNewHrCode('');
      if (result.status === 'pending_approval') {
        toast.info(
          `${result.hrOrgName ? `${result.hrOrgName}: ` : ''}Başvurunuz İK onayına gönderildi.`,
        );
      } else {
        toast.success('Yeni İK firmasına katıldınız ve aktif çalışma alanınız güncellendi.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Katılım başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Ayarlar, Durağım & Belgelerim</h1>
        <p className="mt-1 text-sm text-gray-600">
          Servis durağınızı seçin, kimlik/belge bilgilerinizi ekleyin ve aktif İK firmanızı
          yönetin.
        </p>
      </div>

      <PushNotificationCard />

      <Card>
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">Hesap, Telefon &amp; E-posta Doğrulama</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Telefon Doğrulama */}
            <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-slate-700" />
                  <span className="text-sm font-bold text-gray-900">Cep Telefonu</span>
                </div>
                {user?.phone_verified_at ? (
                  <Badge tone="success">Doğrulandı</Badge>
                ) : (
                  <Badge tone="warning">Doğrulanmadı</Badge>
                )}
              </div>

              <div className="font-mono text-base font-bold text-gray-900">
                {user?.phone ? formatTrPhoneDisplay(user.phone) : 'Telefon kayıtlı değil'}
              </div>

              {!user?.phone_verified_at && user?.phone ? (
                <div className="space-y-2.5">
                  <Button
                    type="button"
                    variant="secondary"
                    fullWidth
                    disabled={busyAction !== null}
                    onClick={() => void handleRequestPhoneCode()}
                  >
                    {busyAction === 'phone-req'
                      ? 'Kod Oluşturuluyor...'
                      : phoneCodeRequested
                        ? 'Kodu Tekrar Gönder'
                        : 'Doğrulama Kodu Gönder'}
                  </Button>

                  {phoneTestCode ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      Geçici doğrulama modu (SMS sağlayıcısı bağlanana kadar): Kodunuz{' '}
                      <strong className="font-mono text-sm">{phoneTestCode}</strong>
                    </div>
                  ) : null}

                  {phoneCodeRequested ? (
                    <form onSubmit={handleVerifyPhoneCode} className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="6 haneli kod"
                        value={phoneVerifyCode}
                        onChange={(e) => setPhoneVerifyCode(e.target.value.replace(/\D/g, ''))}
                        className="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white px-3 text-base font-mono tracking-widest"
                        required
                      />
                      <Button type="submit" disabled={busyAction !== null}>
                        {busyAction === 'phone-verify' ? 'Doğrulanıyor...' : 'Doğrula'}
                      </Button>
                    </form>
                  ) : null}
                </div>
              ) : user?.phone_verified_at ? (
                <p className="text-xs text-gray-500">
                  Onay tarihi: {new Date(user.phone_verified_at).toLocaleString('tr-TR')}
                </p>
              ) : null}
            </div>

            {/* E-posta Ekleme & Doğrulama */}
            <div className="space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-slate-700" />
                  <span className="text-sm font-bold text-gray-900">E-posta Adresi</span>
                </div>
                {authEmailVerified ? (
                  <Badge tone="success">Doğrulandı</Badge>
                ) : (user?.email && !isSyntheticEmail(user.email)) || authEmailAddress ? (
                  <Badge tone="warning">Doğrulama Bekliyor</Badge>
                ) : (
                  <Badge tone="neutral">Eklenmedi</Badge>
                )}
              </div>

              <form onSubmit={handleSaveContactEmail} className="space-y-2.5">
                <Input
                  label="İletişim / Kurtarma E-postası"
                  type="email"
                  inputMode="email"
                  placeholder="ornek@mail.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  required
                />
                <Button type="submit" variant="secondary" fullWidth disabled={busyAction !== null}>
                  {busyAction === 'email-save'
                    ? 'Kaydediliyor...'
                    : 'E-postayı Kaydet & Doğrulama Gönder'}
                </Button>
              </form>
            </div>
          </div>
        </div>
      </Card>

      {/* 1. Durağım Ayarı */}
      {activeMembership ? (
        <Card>
          <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">Biniş Durağımı Seç</h2>
            </div>
            <Button type="button" variant="secondary" onClick={openNewStopModal}>
              <Plus className="h-4 w-4" />
              <span>Durağım Listede Yok / İK'ya Bildir</span>
            </Button>
          </div>

          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
              <input
                type="search"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                placeholder="Durak adı yazın (örn. aveme, gtü, cevzili, Shell...)"
                className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base"
              />
            </div>
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {['Tümü', 'Darıca', 'Gebze', 'Çayırova'].map((d) => (
                <option key={d} value={d}>
                  {d === 'Tümü' ? 'Tüm İlçeler' : d}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-80 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
            {searchResults.map((stop) => {
              const selected = activeMembership.primary_stop_slug === stop.slug;
              return (
                <div
                  key={stop.slug}
                  className={`flex flex-wrap items-center justify-between gap-2 p-3.5 transition-colors sm:flex-nowrap ${
                    selected ? 'bg-green-50' : 'bg-white hover:bg-gray-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectStop(stop.slug)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900">{stop.canonical_name}</span>
                      <Badge tone="neutral">{stop.district}</Badge>
                    </div>
                    {stop.address ? (
                      <p className="mt-0.5 text-xs text-gray-600">{stop.address}</p>
                    ) : null}
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    {stop.is_ambiguous ? (
                      <button
                        type="button"
                        onClick={() => openStopSuggestModal(stop)}
                        className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-gray-100"
                      >
                        <MapPin className="h-3 w-3" />
                        <span>Doğrusunu Öner</span>
                      </button>
                    ) : null}
                    {selected ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-green-700 px-2.5 py-1 text-xs font-bold text-white">
                        <Check className="h-3.5 w-3.5" />
                        Seçili
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* 2. Kimlik (T.C.) & Belgelerim */}
      <Card>
        <div className="mb-3 flex items-center gap-2">
          <IdCard className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">Kimlik & Belgelerim (Opsiyonel)</h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          İK firmanız talep ediyorsa T.C. Kimlik numaranızı ve Adli Sicil, Nüfus Kayıt veya Kimlik
          ön/arka görsellerinizi buradan güvenle yükleyebilirsiniz.
        </p>

        {activeOrg?.requested_doc_types && activeOrg.requested_doc_types.length > 0 ? (
          <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
            <strong>{activeOrg.name}</strong> tarafından istenen belgeler:{' '}
            {activeOrg.requested_doc_types.map((dt) => DOC_TYPE_LABELS[dt]).join(', ')}
          </div>
        ) : null}

        <form onSubmit={handleSaveTc} className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="T.C. Kimlik Numarası"
              inputMode="numeric"
              maxLength={11}
              placeholder="11 haneli T.C. Kimlik No"
              value={tcInput}
              onChange={(e) => setTcInput(e.target.value.replace(/\D/g, '').slice(0, 11))}
            />
          </div>
          <Button type="submit" variant="secondary" disabled={busyAction === 'tc'}>
            {busyAction === 'tc' ? 'Kaydediliyor...' : 'T.C. Kaydet'}
          </Button>
        </form>

        {availableDocOptions.length === 0 ? (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3.5 text-sm font-medium text-green-900">
            Tüm belge türleri yüklendi. Yenisini yüklemek için aşağıdaki listeden ilgili belgenin
            yanındaki çarpı (✕) butonuna basarak silebilirsiniz.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-col gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 sm:flex-row sm:items-center">
              <select
                disabled={busyAction === 'upload'}
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value as DocType)}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base font-medium disabled:opacity-60"
              >
                {availableDocOptions.map((dt) => (
                  <option key={dt} value={dt}>
                    {DOC_TYPE_LABELS[dt]}
                  </option>
                ))}
              </select>

              <label
                className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white ${
                  busyAction === 'upload'
                    ? 'cursor-not-allowed bg-slate-500 opacity-80'
                    : 'cursor-pointer bg-slate-800 hover:bg-slate-900'
                }`}
              >
                {busyAction === 'upload' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileUp className="h-4 w-4" />
                )}
                <span>{busyAction === 'upload' ? 'Yükleniyor...' : 'Fotoğraf / PDF Yükle'}</span>
                <input
                  type="file"
                  disabled={busyAction === 'upload'}
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const picked = e.target.files?.[0] || null;
                    e.target.value = '';
                    await handleFileUpload(picked);
                  }}
                />
              </label>
            </div>
            {busyAction === 'upload' ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {DOC_TYPE_LABELS[selectedDocType]} güvenli alana yükleniyor, lütfen bekleyin...
                </span>
              </div>
            ) : null}
          </div>
        )}

        {myDocuments.length > 0 ? (
          <div className="mt-4 space-y-2">
            {myDocuments.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1 truncate">
                  <span className="font-bold text-gray-900">{DOC_TYPE_LABELS[doc.doc_type]}</span>
                  <span className="ml-2 text-xs text-gray-500">{doc.file_name}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone="success">Yüklendi</Badge>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction(`del-doc-${doc.id}`);
                      try {
                        await deleteMyDocument(doc.id);
                        toast.success(`${DOC_TYPE_LABELS[doc.doc_type]} silindi.`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Belge silinemedi.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                    title="Belgeyi Sil"
                    aria-label={`${DOC_TYPE_LABELS[doc.doc_type]} belgesini sil`}
                    className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Banka & IBAN Bilgilerim */}
      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Landmark className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">Banka & IBAN Bilgilerim</h2>
        </div>
        <p className="mb-3 text-sm text-gray-600">
          Yevmiye ve hakediş ödemeleri için banka adı ve IBAN bilginizi ekleyin. Gizlilik
          ayarından paylaşımı kapatırsanız İK bu bilgiyi göremez.
        </p>

        {requiredBank ? (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800">
            <strong>{activeOrg?.name}</strong> İK&apos;nız yalnızca{' '}
            <strong>{requiredBank}</strong> ile çalışmaktadır. Lütfen {requiredBank} hesabınıza ait
            IBAN bilgisini girin.
          </div>
        ) : null}

        <form onSubmit={handleSaveBank} className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-4">
            <label className="mb-1.5 block text-sm font-semibold text-gray-800">Banka Adı</label>
            <select
              value={requiredBank || bankNameInput}
              onChange={(e) => setBankNameInput(e.target.value)}
              disabled={Boolean(requiredBank)}
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900 disabled:bg-gray-50 disabled:text-gray-700"
            >
              {requiredBank ? (
                <option value={requiredBank}>{requiredBank}</option>
              ) : (
                <>
                  <option value="">Banka seçin...</option>
                  {TR_BANKS.map((bank) => (
                    <option key={bank} value={bank}>
                      {bank}
                    </option>
                  ))}
                </>
              )}
            </select>
          </div>
          <div className="sm:col-span-5">
            <Input
              label="IBAN"
              placeholder="TR00 0000 0000 0000 0000 0000 00"
              value={ibanInput}
              onChange={(e) => setIbanInput(formatTrIbanDisplay(normalizeTrIban(e.target.value)))}
            />
          </div>
          <div className="sm:col-span-3">
            <Button type="submit" variant="secondary" fullWidth disabled={busyAction === 'bank'}>
              {busyAction === 'bank' ? 'Kaydediliyor...' : 'IBAN Kaydet'}
            </Button>
          </div>
        </form>
      </Card>

      {/* 3. İK Firmalarım (Tek Aktif İK Kuralı) */}
      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Building2 className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">Kayıtlı İK Firmalarım</h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Birden fazla İK’ya kayıt olabilirsiniz ancak aynı anda <strong>yalnızca 1 İK</strong>{' '}
          aktif olabilir.
        </p>

        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-slate-700" />
              <span className="text-sm font-bold text-gray-900">
                Yeni İK Katılımlarında Varsayılan Veri Paylaşımı
              </span>
            </div>
            <p className="mt-0.5 text-xs text-gray-600">
              Yeni bir İK davet kodu ile katıldığınızda T.C., IBAN ve belgelerinizin varsayılan
              paylaşım durumunu belirler. Her İK için aşağıdan ayrı ayrı açıp kapatabilirsiniz.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-xs font-semibold text-gray-700">
              {defaultShareSensitiveWithHr ? 'Açık' : 'Gizli'}
            </span>
            <ToggleSwitch
              checked={defaultShareSensitiveWithHr}
              disabled={busyAction === 'default-share'}
              label="Yeni İK katılımlarında varsayılan veri paylaşımı"
              onToggle={async () => {
                if (busyAction) return;
                setBusyAction('default-share');
                try {
                  const nextVal = !defaultShareSensitiveWithHr;
                  await updateDefaultShareSensitive(nextVal);
                  recordKvkkConsent({
                    consentType: 'default_sensitive_sharing',
                    policyVersion: 'v1.0',
                    accepted: nextVal,
                  });
                  toast.success(
                    nextVal
                      ? 'Varsayılan olarak yeni İK firmalarıyla kimlik/IBAN/belge paylaşımı açıldı.'
                      : 'Varsayılan olarak yeni İK firmalarından kimlik/IBAN/belge gizlenecek.',
                  );
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : 'Varsayılan gizlilik ayarı güncellenemedi.',
                  );
                } finally {
                  setBusyAction(null);
                }
              }}
            />
          </div>
        </div>

        <div className="mb-4 space-y-3">
          {myMemberships.map((m) => {
            const fallbackShare = m.share_sensitive_data ?? true;
            const shareTc = m.share_tc ?? fallbackShare;
            const shareIban = m.share_iban ?? fallbackShare;
            const shareDocs = m.share_documents ?? fallbackShare;
            const allHidden = !shareTc && !shareIban && !shareDocs;

            const handleToggleField = async (
              field: 'share_tc' | 'share_iban' | 'share_documents',
              labelText: string,
              currentValue: boolean,
            ) => {
              if (busyAction) return;
              setBusyAction(`share-${m.id}-${field}`);
              try {
                const nextValue = !currentValue;
                await updateHrSharePrefs(m.id, { [field]: nextValue });
                recordKvkkConsent({
                  consentType: `hr_${field}`,
                  policyVersion: 'v1.0',
                  accepted: nextValue,
                  metadata: { hr_org_id: m.hr_org_id },
                });
                toast.success(
                  nextValue
                    ? `${m.hr_org_name} ile ${labelText} paylaşımı açıldı.`
                    : `${m.hr_org_name} için ${labelText} gizlendi.`,
                );
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : 'Paylaşım ayarı güncellenemedi.',
                );
              } finally {
                setBusyAction(null);
              }
            };

            return (
              <div
                key={m.id}
                className={`space-y-3 rounded-lg border p-3.5 ${
                  m.is_currently_active ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-white'
                }`}
              >
                <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900">{m.hr_org_name}</span>
                      <Badge tone={m.is_currently_active ? 'success' : 'neutral'}>
                        {m.is_currently_active ? 'Aktif' : 'Pasif'}
                      </Badge>
                      <Badge tone={allHidden ? 'warning' : 'success'}>
                        {allHidden ? 'Tüm Hassas Veriler Gizli' : 'Paylaşım Aktif'}
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-600">
                      Fabrika: {m.assigned_factory_name || 'İK tarafından atanacak'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!m.is_currently_active ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyAction !== null}
                        onClick={async () => {
                          if (busyAction) return;
                          setBusyAction(`switch-${m.id}`);
                          try {
                            await switchActiveHr(m.id);
                            toast.success(`${m.hr_org_name} aktif çalışma alanınız yapıldı.`);
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'Geçiş yapılamadı.');
                          } finally {
                            setBusyAction(null);
                          }
                        }}
                      >
                        Aktif Yap
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="danger"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        if (busyAction) return;
                        setBusyAction(`leave-${m.id}`);
                        try {
                          await leaveHr(m.id);
                          toast.success(`${m.hr_org_name} firmasından ayrıldınız.`);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Ayrılma işlemi başarısız.');
                        } finally {
                          setBusyAction(null);
                        }
                      }}
                    >
                      Ayrıl
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 border-t border-gray-200 pt-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        field: 'share_tc' as const,
                        title: 'T.C. Kimlik No',
                        checked: shareTc,
                      },
                      {
                        field: 'share_iban' as const,
                        title: 'Banka & IBAN',
                        checked: shareIban,
                      },
                      {
                        field: 'share_documents' as const,
                        title: 'Belgeler',
                        checked: shareDocs,
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.field}
                      className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-gray-900">{item.title}</div>
                        <div className="text-[11px] text-gray-500">
                          {item.checked ? 'Paylaşılıyor' : 'Gizli'}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={item.checked}
                        disabled={busyAction !== null}
                        label={`${m.hr_org_name} - ${item.title}`}
                        onToggle={() => handleToggleField(item.field, item.title, item.checked)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <form onSubmit={handleAddHrCode} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Yeni İK Davet Kodu ile Katıl"
              placeholder="Örn. DESEN-1905"
              value={newHrCode}
              onChange={(e) => setNewHrCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <Button type="submit" disabled={busyAction === 'join-hr'}>
            {busyAction === 'join-hr' ? 'Ekleniyor...' : 'Katıl ve Aktifleştir'}
          </Button>
        </form>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">KVKK Veri Haklarım (Madde 11)</h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          6698 sayılı KVKK uyarınca sistemde kayıtlı tüm kişisel verilerinizi, rıza geçmişinizi ve
          puantaj özetinizi JSON dosyası olarak indirebilir veya hesabınızı anonimleştirerek kalıcı
          olarak silebilirsiniz.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={busyAction !== null}
            onClick={async () => {
              if (busyAction) return;
              setBusyAction('kvkk-export');
              try {
                let payload: unknown;
                if (isSupabaseConfigured && supabase) {
                  const { data, error } = await supabase.rpc('worker_export_my_kvkk_data');
                  if (error) throw new Error(error.message);
                  payload = data;
                } else {
                  payload = {
                    exported_at: new Date().toISOString(),
                    profile: {
                      id: user?.id,
                      full_name: user?.full_name,
                      phone: user?.phone,
                      email: user?.email,
                      tc_kimlik_no: myTcKimlikNo || null,
                      bank_name: myBankName || null,
                      iban: myIban || null,
                    },
                    memberships: myMemberships,
                    documents: myDocuments.map((d) => ({
                      id: d.id,
                      doc_type: d.doc_type,
                      file_name: d.file_name,
                      uploaded_at: d.uploaded_at,
                    })),
                  };
                }
                const blob = new Blob([JSON.stringify(payload, null, 2)], {
                  type: 'application/json;charset=utf-8',
                });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `kvkk-verilerim-${toLocalDateIso(new Date())}.json`;
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                toast.success('Kişisel verileriniz JSON dosyası olarak indirildi.');
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Veri dışa aktarılamadı.');
              } finally {
                setBusyAction(null);
              }
            }}
          >
            <Download className="h-4 w-4" />
            <span>{busyAction === 'kvkk-export' ? 'Hazırlanıyor...' : 'Verilerimi İndir (JSON)'}</span>
          </Button>

          <Button
            type="button"
            variant="danger"
            disabled={busyAction !== null}
            onClick={() => {
              setDeleteConfirmText('');
              setDeleteModalOpen(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            <span>Hesabımı ve Verilerimi Sil</span>
          </Button>
        </div>
      </Card>

      <Modal
        open={deleteModalOpen}
        title="Hesabı Sil ve Kişisel Verileri Anonimleştir"
        onClose={() => {
          if (busyAction === 'kvkk-delete') return;
          setDeleteModalOpen(false);
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busyAction) return;
            const hasPhone = Boolean(user?.phone && normalizeTrPhoneDigits(user.phone).length === 10);
            if (hasPhone) {
              if (
                normalizeTrPhoneDigits(deleteConfirmText) !==
                normalizeTrPhoneDigits(user?.phone || '')
              ) {
                toast.error('Onay için kendi cep telefonu numaranızı doğru yazmalısınız.');
                return;
              }
            } else {
              const expectedFallback =
                user?.email && !isSyntheticEmail(user.email)
                  ? user.email.trim().toLowerCase()
                  : 'onayliyorum';
              if (deleteConfirmText.trim().toLowerCase() !== expectedFallback) {
                toast.error('Onay bilgisi eşleşmedi.');
                return;
              }
            }
            setBusyAction('kvkk-delete');
            try {
              if (isSupabaseConfigured && supabase) {
                if (myDocuments.length > 0) {
                  await supabase.storage
                    .from('worker-documents')
                    .remove(myDocuments.map((d) => d.storage_path));
                }
                const { error } = await supabase.rpc('worker_anonymize_my_account', {
                  p_confirm_text: deleteConfirmText,
                });
                if (error) throw new Error(error.message);
              }
              setDeleteModalOpen(false);
              await signOut();
              toast.success('Kişisel verileriniz anonimleştirildi ve oturumunuz kapatıldı.');
              navigate('/login', { replace: true });
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Hesap silme işlemi tamamlanamadı.');
            } finally {
              setBusyAction(null);
            }
          }}
          className="space-y-4"
        >
          <p className="text-sm text-gray-700">
            Bu işlem sonucunda ad-soyad, telefon, e-posta, T.C. Kimlik, IBAN ve yüklenen tüm
            belgeleriniz kalıcı olarak silinir / anonimleştirilir ve tüm aktif İK bağlantılarınız
            sonlandırılır. İşlem geri alınamaz.
          </p>
          <Input
            label={
              user?.phone && normalizeTrPhoneDigits(user.phone).length === 10
                ? `Onay için kendi telefon numaranızı yazın (${formatTrPhoneDisplay(user.phone)})`
                : 'Onay için kayıtlı e-posta adresinizi (yoksa ONAYLIYORUM) yazın'
            }
            placeholder={
              user?.phone && normalizeTrPhoneDigits(user.phone).length === 10
                ? '05XX XXX XX XX veya 05XXXXXXXXX'
                : 'Onay bilgisini yazın'
            }
            value={deleteConfirmText}
            onChange={(e) => setDeleteConfirmText(e.target.value)}
            hint="Boşluklu, boşluksuz veya başında 0 olmadan da yazabilirsiniz."
            required
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction === 'kvkk-delete'}
              onClick={() => setDeleteModalOpen(false)}
            >
              Vazgeç
            </Button>
            <Button type="submit" variant="danger" disabled={busyAction === 'kvkk-delete'}>
              {busyAction === 'kvkk-delete' ? 'Siliniyor...' : 'Kalıcı Olarak Sil'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={customOpen}
        title={
          customMode === 'correction'
            ? 'Doğrusunu Öner — İK’ya Bildir'
            : "Durağım Listede Yok — İK'ya Bildir"
        }
        onClose={() => setCustomOpen(false)}
      >
        <form onSubmit={handleCustomStopSubmit} className="space-y-4">
          {customMode === 'correction' && correctionSourceName ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              Düzeltme önerilen durak: <strong>{correctionSourceName}</strong>
            </div>
          ) : null}
          <PlaceSearchInput
            label="Haritadan Yer / Cadde / Dükkan Ara (Opsiyonel)"
            onSelectPlace={(place) => {
              setCustomName(place.name);
              setCustomDistrict(
                ['Darıca', 'Gebze', 'Çayırova'].includes(place.district)
                  ? place.district
                  : 'Diğer',
              );
              setCustomDesc(place.address);
              setCustomMapsUrl(place.mapsUrl);
            }}
          />
          <Input
            label="Durak / Doğru Şube veya Yer Adı"
            placeholder="Örn. Osmangazi Merkez Cami Önü"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">İlçe</label>
            <select
              value={customDistrict}
              onChange={(e) => setCustomDistrict(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="Darıca">Darıca</option>
              <option value="Gebze">Gebze</option>
              <option value="Çayırova">Çayırova</option>
              <option value="Diğer">Diğer</option>
            </select>
          </div>
          <Input
            label="Tarif / Cadde / Yakın Market (Opsiyonel)"
            placeholder="Örn. Şok karşısı, sağlık ocağı önü"
            value={customDesc}
            onChange={(e) => setCustomDesc(e.target.value)}
          />
          <Input
            label="Google Maps Linki (Opsiyonel)"
            type="url"
            placeholder="https://maps.app.goo.gl/..."
            value={customMapsUrl}
            onChange={(e) => setCustomMapsUrl(e.target.value)}
          />
          <Button type="submit" fullWidth disabled={busyAction === 'custom-stop'}>
            {busyAction === 'custom-stop' ? 'Gönderiliyor...' : 'İK Yöneticisine Bildir'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
