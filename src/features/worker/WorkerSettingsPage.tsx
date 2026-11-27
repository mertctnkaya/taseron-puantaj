import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  FileUp,
  IdCard,
  MapPin,
  Plus,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useWorker } from '@/features/worker/WorkerContext';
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
  const {
    myMemberships,
    activeMembership,
    activeOrg,
    supportedStops,
    allStops,
    myDocuments,
    myTcKimlikNo,
    joinByHrCode,
    switchActiveHr,
    leaveHr,
    updateMyStops,
    requestCustomStop,
    updateTcKimlik,
    uploadMyDocument,
  } = useWorker();

  const [stopQuery, setStopQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('Tümü');
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customDistrict, setCustomDistrict] = useState('Gebze');
  const [customDesc, setCustomDesc] = useState('');

  const [tcInput, setTcInput] = useState(myTcKimlikNo);
  const [selectedDocType, setSelectedDocType] = useState<DocType>('adli_sicil');
  const [newHrCode, setNewHrCode] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const stopPool = supportedStops.length > 0 ? supportedStops : allStops;
  const searchResults = searchMasterStops(stopPool, stopQuery, districtFilter).slice(0, 25);

  async function handleSelectStop(slug: string) {
    await updateMyStops(slug, activeMembership?.secondary_stop_slug || null);
    setMessage({ tone: 'success', text: 'Varsayılan durağınız güncellendi.' });
  }

  async function handleCustomStopSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await requestCustomStop(customName, customDistrict, customDesc);
      setCustomOpen(false);
      setCustomName('');
      setCustomDesc('');
      setMessage({
        tone: 'success',
        text: 'Özel durak bildiriminiz İK yöneticinize iletildi.',
      });
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Bildirim gönderilemedi.',
      });
    }
  }

  async function handleSaveTc(e: FormEvent) {
    e.preventDefault();
    try {
      await updateTcKimlik(tcInput);
      setMessage({ tone: 'success', text: 'T.C. Kimlik Numaranız kaydedildi.' });
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'T.C. Kimlik doğrulanamadı.',
      });
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    try {
      await uploadMyDocument(selectedDocType, file);
      setMessage({
        tone: 'success',
        text: `${DOC_TYPE_LABELS[selectedDocType]} yüklendi. İK yöneticiniz profilinizden görüntüleyebilir.`,
      });
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Dosya yüklenemedi.',
      });
    }
  }

  async function handleAddHrCode(e: FormEvent) {
    e.preventDefault();
    try {
      await joinByHrCode(newHrCode);
      setNewHrCode('');
      setMessage({
        tone: 'success',
        text: 'Yeni İK firmasına katıldınız ve aktif çalışma alanınız güncellendi.',
      });
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'Katılım başarısız.',
      });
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

      {message ? (
        <div
          className={`rounded-xl border p-4 text-sm font-semibold ${
            message.tone === 'success'
              ? 'border-green-200 bg-green-50 text-green-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {message.text}
        </div>
      ) : null}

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
          <Button type="submit" variant="secondary">
            T.C. Kaydet
          </Button>
        </form>

        <div className="flex flex-col gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4 sm:flex-row sm:items-center">
          <select
            value={selectedDocType}
            onChange={(e) => setSelectedDocType(e.target.value as DocType)}
            className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base font-medium"
          >
            {DOC_OPTIONS.map((dt) => (
              <option key={dt} value={dt}>
                {DOC_TYPE_LABELS[dt]}
              </option>
            ))}
          </select>

          <label className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-slate-800 px-4 text-sm font-semibold text-white hover:bg-slate-900">
            <FileUp className="h-4 w-4" />
            <span>Fotoğraf / PDF Yükle</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        {myDocuments.length > 0 ? (
          <div className="mt-4 space-y-2">
            {myDocuments.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-sm"
              >
                <div>
                  <span className="font-bold text-gray-900">{DOC_TYPE_LABELS[doc.doc_type]}</span>
                  <span className="ml-2 text-xs text-gray-500">{doc.file_name}</span>
                </div>
                <Badge tone="success">Yüklendi</Badge>
              </div>
            ))}
          </div>
        ) : null}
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

        <div className="mb-4 space-y-2.5">
          {myMemberships.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col justify-between gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center ${
                m.is_currently_active ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-white'
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-gray-900">{m.hr_org_name}</span>
                  <Badge tone={m.is_currently_active ? 'success' : 'neutral'}>
                    {m.is_currently_active ? 'Aktif' : 'Pasif'}
                  </Badge>
                </div>
                <p className="text-xs text-gray-600">
                  Fabrika: {m.assigned_factory_name || 'İK tarafından atanacak'}
                </p>
              </div>
              <div className="flex gap-2">
                {!m.is_currently_active ? (
                  <Button type="button" variant="secondary" onClick={() => switchActiveHr(m.id)}>
                    Aktif Yap
                  </Button>
                ) : null}
                <Button type="button" variant="danger" onClick={() => leaveHr(m.id)}>
                  Ayrıl
                </Button>
              </div>
            </div>
          ))}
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
          <Button type="submit">Katıl ve Aktifleştir</Button>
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
