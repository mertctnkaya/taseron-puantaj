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
import { EmailVerificationBox } from '@/components/ui/EmailVerificationBox';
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
  const { user, signOut } = useAuth();
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const emailGateLocked = Boolean(isSupabaseConfigured && !user?.email_verified_at);
  const {
    myMemberships,
    activeMembership,
    activeOrg,
    supportedStops,
    allStops,
    myDocuments,
    myBankAccounts,
    myBankName,
    myIban,
    myTcKimlikNo,
    defaultShareSensitiveWithHr,
    joinByHrCode,
    switchActiveHr,
    leaveHr,
    updateMyStops,
    requestCustomStop,
    updateTcKimlik,
    addBankAccount,
    setBankAccountAssignment,
    deleteBankAccount,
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
  const [bankNameInput, setBankNameInput] = useState(() => requiredBank || '');
  const [ibanInput, setIbanInput] = useState('');
  const [bankAssignmentInput, setBankAssignmentInput] = useState<string>(() =>
    myBankAccounts.length === 0 ? 'default' : 'none',
  );
  const [assignmentTouched, setAssignmentTouched] = useState(false);
  const [selectedDocType, setSelectedDocType] = useState<DocType>(
    availableDocOptions[0] || 'adli_sicil',
  );
  const [newHrCode, setNewHrCode] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setTcInput(myTcKimlikNo);
  }, [myTcKimlikNo]);

  useEffect(() => {
    if (!requiredBank) return;
    const alreadyHasPreferred = myBankAccounts.some((b) => b.bank_name === requiredBank);
    if (!alreadyHasPreferred) {
      setBankNameInput((prev) => prev || requiredBank);
      if (!assignmentTouched && activeOrg?.id) {
        setBankAssignmentInput(myBankAccounts.length === 0 ? 'default' : `hr:${activeOrg.id}`);
      }
    }
  }, [requiredBank, activeOrg?.id, myBankAccounts.length]);

  useEffect(() => {
    if (availableDocOptions.length > 0 && !availableDocOptions.includes(selectedDocType)) {
      setSelectedDocType(availableDocOptions[0]);
    }
  }, [myDocuments.length]);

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

  async function handleAddBank(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('bank-add');
    try {
      await addBankAccount(bankNameInput, ibanInput, bankAssignmentInput);
      setIbanInput('');
      setBankNameInput('');
      setAssignmentTouched(false);
      setBankAssignmentInput('none');
      toast.success('Banka ve IBAN hesabınız eklendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Banka bilgileri kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBankAssignmentChange(accountId: string, nextAssignment: string) {
    if (busyAction) return;
    setBusyAction(`bank-assign-${accountId}`);
    try {
      await setBankAccountAssignment(accountId, nextAssignment);
      toast.success('IBAN paylaşım tercihi güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tercih güncellenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteBankAccount(accountId: string) {
    if (busyAction) return;
    setBusyAction(`bank-del-${accountId}`);
    try {
      await deleteBankAccount(accountId);
      toast.info('IBAN kaydı silindi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'IBAN silinemedi.');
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
            <h2 className="text-lg font-bold text-gray-900">Hesap &amp; İletişim Bilgileri</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Cep Telefonu */}
            <div className="space-y-2.5 rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-slate-700" />
                  <span className="text-sm font-bold text-gray-900">Cep Telefonu</span>
                </div>
                {user?.phone_verified_at ? (
                  <Badge tone="success">İK Onaylı</Badge>
                ) : (
                  <Badge tone="neutral">Kayıtlı</Badge>
                )}
              </div>

              <div className="font-mono text-base font-bold text-gray-900">
                {user?.phone ? formatTrPhoneDisplay(user.phone) : 'Telefon kayıtlı değil'}
              </div>

              {user?.phone_verified_at ? (
                <p className="text-xs text-gray-500">
                  İK onay tarihi: {new Date(user.phone_verified_at).toLocaleString('tr-TR')}
                </p>
              ) : (
                <p className="text-xs text-gray-500">
                  İK yöneticiniz üyeliğinizi onayladığında telefon kaydınız doğrulanmış olarak
                  işaretlenir.
                </p>
              )}
            </div>

            {/* E-posta Ekleme & 6 Haneli Kod Doğrulama */}
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <EmailVerificationBox />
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">Banka &amp; IBAN Bilgilerim</h2>
          </div>
          <Badge tone="neutral">{myBankAccounts.length} / 5</Badge>
        </div>
        <p className="mb-3 text-sm text-gray-600">
          Birden fazla banka IBAN&apos;ı ekleyebilir; her IBAN&apos;ın yanındaki seçimle tüm
          İK&apos;lar için <strong>Varsayılan</strong> yapabilir veya yalnızca belirli bir İK
          firmasına atayabilirsiniz.
        </p>

        {requiredBank && !myBankAccounts.some((b) => b.bank_name === requiredBank) ? (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800">
            <strong>{activeOrg?.name}</strong> İK&apos;nız <strong>{requiredBank}</strong> ile
            çalışmayı önermektedir. Aşağıdan ekleyip bu İK&apos;ya atayabilirsiniz.
          </div>
        ) : null}

        {myBankAccounts.length < 5 ? (
          <form
            onSubmit={handleAddBank}
            className="mb-4 grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-3">
              <label className="mb-1.5 block text-sm font-semibold text-gray-800">Banka Adı</label>
              <select
                value={bankNameInput}
                onChange={(e) => {
                  const chosenBank = e.target.value;
                  setBankNameInput(chosenBank);
                  if (!assignmentTouched && activeOrg?.preferred_bank === chosenBank && activeOrg.id) {
                    setBankAssignmentInput(
                      myBankAccounts.length === 0 ? 'default' : `hr:${activeOrg.id}`,
                    );
                  }
                }}
                className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
                required
              >
                <option value="">Banka seçin...</option>
                {TR_BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <Input
                label="IBAN"
                placeholder="TR00 0000 0000 0000 0000 0000 00"
                value={ibanInput}
                onChange={(e) => setIbanInput(formatTrIbanDisplay(normalizeTrIban(e.target.value)))}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1.5 block text-sm font-semibold text-gray-800">
                Kim Görsün?
              </label>
              <select
                value={bankAssignmentInput}
                onChange={(e) => {
                  setAssignmentTouched(true);
                  setBankAssignmentInput(e.target.value);
                }}
                className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-900"
              >
                <option value="default">Varsayılan (Genel)</option>
                <option value="none">Sadece Kayıtlı</option>
                {myMemberships.map((m) => (
                  <option key={m.hr_org_id} value={`hr:${m.hr_org_id}`}>
                    Sadece: {m.hr_org_name || 'İK Firması'}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" fullWidth disabled={busyAction !== null}>
                {busyAction === 'bank-add' ? 'Ekleniyor...' : 'IBAN Ekle'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            En fazla 5 IBAN ekleyebilirsiniz. Yeni eklemek için mevcutlardan birini silin.
          </div>
        )}

        {myBankAccounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 text-center text-sm text-gray-500">
            Henüz kayıtlı banka / IBAN hesabınız yok.
          </div>
        ) : (
          <div className="space-y-2.5">
            {myBankAccounts.map((acc) => {
              const assignVal = acc.assigned_hr_org_id
                ? `hr:${acc.assigned_hr_org_id}`
                : acc.is_default
                  ? 'default'
                  : 'none';
              const assignedOrgName = acc.assigned_hr_org_id
                ? myMemberships.find((m) => m.hr_org_id === acc.assigned_hr_org_id)?.hr_org_name ||
                  'İK Firması'
                : null;
              return (
                <div
                  key={acc.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">{acc.bank_name}</span>
                      {acc.is_default ? (
                        <Badge tone="success">Varsayılan</Badge>
                      ) : assignedOrgName ? (
                        <Badge tone="neutral">{assignedOrgName}</Badge>
                      ) : (
                        <Badge tone="warning">Sadece Kayıtlı</Badge>
                      )}
                    </div>
                    <div className="font-mono text-sm font-semibold text-gray-700 break-all">
                      {formatTrIbanDisplay(acc.iban)}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      aria-label={`${acc.bank_name} IBAN görünürlük seçimi`}
                      value={assignVal}
                      disabled={busyAction !== null}
                      onChange={(e) => void handleBankAssignmentChange(acc.id, e.target.value)}
                      className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-semibold text-gray-800"
                    >
                      <option value="default">Varsayılan (Genel)</option>
                      <option value="none">Sadece Kayıtlı</option>
                      {myMemberships.map((m) => (
                        <option key={m.hr_org_id} value={`hr:${m.hr_org_id}`}>
                          {m.hr_org_name || 'İK Firması'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDeleteBankAccount(acc.id)}
                      aria-label="IBAN kaydını sil"
                      className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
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

        {emailGateLocked ? (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Yeni bir İK firmasına katılabilmek için önce yukarıdaki{' '}
            <strong>Hesap &amp; İletişim Bilgileri</strong> bölümünden e-posta adresinizi 6 haneli
            kod ile doğrulayın.
          </div>
        ) : null}

        <form onSubmit={handleAddHrCode} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Yeni İK Davet Kodu ile Katıl"
              placeholder="Örn. DESEN-1905"
              value={newHrCode}
              onChange={(e) => setNewHrCode(e.target.value.toUpperCase())}
              disabled={emailGateLocked}
              required
            />
          </div>
          <Button type="submit" disabled={emailGateLocked || busyAction === 'join-hr'}>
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
                    bank_accounts: myBankAccounts,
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
                ? '05XXXXXXXXX'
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
