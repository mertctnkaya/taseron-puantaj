import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Eye,
  EyeOff,
  FileUp,
  IdCard,
  Landmark,
  Loader2,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useWorker } from '@/features/worker/WorkerContext';
import { formatTrIbanDisplay, normalizeTrIban, TR_BANKS } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS } from '@/lib/documentUtils';
import { searchMasterStops } from '@/lib/turkishSearch';
import type { DocType } from '@/types/database';

const DOC_OPTIONS: DocType[] = [
  'kimlik_on',
  'kimlik_arka',
  'adli_sicil',
  'nufus_kayit',
  'saglik_raporu',
  'isg_belgesi',
];

export function WorkerSettingsPage() {
  const toast = useToast();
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
    updateHrShareSensitive,
  } = useWorker();

  const [stopQuery, setStopQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('Tümü');
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDistrict, setCustomDistrict] = useState('Gebze');
  const [customDesc, setCustomDesc] = useState('');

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

  async function handleCustomStopSubmit(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('custom-stop');
    try {
      await requestCustomStop(customName, customDistrict, customDesc);
      setCustomOpen(false);
      setCustomName('');
      setCustomDesc('');
      toast.success('Özel durak bildiriminiz İK yöneticinize iletildi.');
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
      await joinByHrCode(newHrCode);
      setNewHrCode('');
      toast.success('Yeni İK firmasına katıldınız ve aktif çalışma alanınız güncellendi.');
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

      {/* 1. Durağım Ayarı */}
      {activeMembership ? (
        <Card>
          <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">Biniş Durağımı Seç</h2>
            </div>
            <Button type="button" variant="secondary" onClick={() => setCustomOpen(true)}>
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
                <button
                  key={stop.slug}
                  type="button"
                  onClick={() => handleSelectStop(stop.slug)}
                  className={`flex w-full items-start justify-between gap-3 p-3.5 text-left transition-colors ${
                    selected ? 'bg-green-50' : 'bg-white hover:bg-gray-50'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900">{stop.canonical_name}</span>
                      <Badge tone="neutral">{stop.district}</Badge>
                      {stop.is_ambiguous ? (
                        <Badge tone="warning">
                          <AlertTriangle className="h-3 w-3" />
                          <span>Şubeyi Kontrol Edin</span>
                        </Badge>
                      ) : null}
                    </div>
                    {stop.address ? (
                      <p className="mt-0.5 text-xs text-gray-600">{stop.address}</p>
                    ) : null}
                  </div>
                  {selected ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-green-700 px-2.5 py-1 text-xs font-bold text-white">
                      <Check className="h-3.5 w-3.5" />
                      Seçili
                    </span>
                  ) : null}
                </button>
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

        <div className="mb-4 flex flex-col justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-700" />
              <span className="text-sm font-bold text-gray-900">
                Yeni İK Katılımlarında Varsayılan Veri Paylaşımı
              </span>
            </div>
            <p className="mt-0.5 text-xs text-gray-600">
              Yeni bir İK davet kodu ile katıldığınızda T.C. Kimlik ve belgelerinizin paylaşım
              durumunu belirler. Her İK için aşağıdan ayrıca değiştirebilirsiniz.
            </p>
          </div>
          <Button
            type="button"
            variant={defaultShareSensitiveWithHr ? 'success' : 'secondary'}
            onClick={async () => {
              try {
                const nextVal = !defaultShareSensitiveWithHr;
                await updateDefaultShareSensitive(nextVal);
                toast.success(
                  nextVal
                    ? 'Varsayılan olarak yeni İK firmalarıyla kimlik/belge paylaşımı açıldı.'
                    : 'Varsayılan olarak yeni İK firmalarından kimlik/belge gizlenecek.',
                );
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : 'Varsayılan gizlilik ayarı güncellenemedi.',
                );
              }
            }}
          >
            {defaultShareSensitiveWithHr ? (
              <>
                <Eye className="h-4 w-4" />
                <span>Varsayılan: Paylaş</span>
              </>
            ) : (
              <>
                <EyeOff className="h-4 w-4" />
                <span>Varsayılan: Gizle</span>
              </>
            )}
          </Button>
        </div>

        <div className="mb-4 space-y-2.5">
          {myMemberships.map((m) => {
            const sharesSensitive = m.share_sensitive_data ?? true;
            return (
              <div
                key={m.id}
                className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center ${
                  m.is_currently_active ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-gray-900">{m.hr_org_name}</span>
                    <Badge tone={m.is_currently_active ? 'success' : 'neutral'}>
                      {m.is_currently_active ? 'Aktif' : 'Pasif'}
                    </Badge>
                    <Badge tone={sharesSensitive ? 'success' : 'warning'}>
                      {sharesSensitive ? 'Veri Paylaşımı: Açık' : 'Veriler Gizli'}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-600">
                    Fabrika: {m.assigned_factory_name || 'İK tarafından atanacak'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const nextShare = !sharesSensitive;
                        await updateHrShareSensitive(m.id, nextShare);
                        toast.success(
                          nextShare
                            ? `${m.hr_org_name} için kimlik ve belge paylaşımı açıldı.`
                            : `${m.hr_org_name} için kimlik ve belgeleriniz gizlendi.`,
                        );
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : 'Paylaşım ayarı güncellenemedi.',
                        );
                      }
                    }}
                  >
                    {sharesSensitive ? (
                      <>
                        <EyeOff className="h-4 w-4" />
                        <span>Verileri Gizle</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-4 w-4" />
                        <span>Verileri Paylaş</span>
                      </>
                    )}
                  </Button>
                  {!m.is_currently_active ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await switchActiveHr(m.id);
                          toast.success(`${m.hr_org_name} aktif çalışma alanınız yapıldı.`);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Geçiş yapılamadı.');
                        }
                      }}
                    >
                      Aktif Yap
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="danger"
                    onClick={async () => {
                      try {
                        await leaveHr(m.id);
                        toast.success(`${m.hr_org_name} firmasından ayrıldınız.`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Ayrılma işlemi başarısız.');
                      }
                    }}
                  >
                    Ayrıl
                  </Button>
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

      <Modal
        open={customOpen}
        title="Durağım Listede Yok — İK'ya Bildir"
        onClose={() => setCustomOpen(false)}
      >
        <form onSubmit={handleCustomStopSubmit} className="space-y-4">
          <Input
            label="Durak / Bilinen Yer Adı"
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
            value={customDesc}
            onChange={(e) => setCustomDesc(e.target.value)}
          />
          <Button type="submit" fullWidth>
            İK Yöneticisine Bildir
          </Button>
        </form>
      </Modal>
    </div>
  );
}
