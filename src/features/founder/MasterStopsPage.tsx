import { useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Edit3, ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';
import { compareStopsByDistrict, searchMasterStops, trNormalize } from '@/lib/turkishSearch';
import { safeExternalUrl } from '@/lib/urlSafety';
import type { MasterStop } from '@/types/database';

const BASE_EDIT_DISTRICTS = ['Darıca', 'Gebze', 'Çayırova', 'Tuzla / Şifa'];

function getReviewReasonLabel(stop: MasterStop): string {
  if (stop.district === 'Belirsiz') return 'İlçe Belirsiz';
  if (stop.stop_type === 'general_area') return 'Genel Bölge (Teyit Gerekli)';
  if (stop.ambiguity_group) return `Çakışma: ${stop.ambiguity_group}`;
  return 'Şube/Konum Netleştirilmeli';
}

export function MasterStopsPage() {
  const { stops, addMasterStop, updateMasterStop, archiveMasterStop } = useFounder();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('Tümü');
  const [open, setOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<MasterStop | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);

  const [canonicalName, setCanonicalName] = useState('');
  const [newDistrict, setNewDistrict] = useState('Gebze');
  const [address, setAddress] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [aliasesText, setAliasesText] = useState('');
  const [stopType, setStopType] = useState<'specific_stop' | 'general_area'>('specific_stop');
  const [notes, setNotes] = useState('');

  const availableDistricts = Array.from(
    new Set(
      stops
        .map((s) => s.district?.trim())
        .filter((d): d is string => Boolean(d) && d !== 'Belirsiz'),
    ),
  ).sort((a, b) => a.localeCompare(b, 'tr'));

  const filterDistricts = ['Tümü', ...availableDistricts];
  const modalDistricts = Array.from(new Set([...BASE_EDIT_DISTRICTS, ...availableDistricts])).sort(
    (a, b) => a.localeCompare(b, 'tr'),
  );

  const activeDistrictFilter = filterDistricts.includes(district) ? district : 'Tümü';
  const results = searchMasterStops(stops, query, activeDistrictFilter);

  const reviewStops = stops
    .filter(
      (s) =>
        s.is_ambiguous ||
        s.confidence === 'uncertain' ||
        s.stop_type === 'general_area' ||
        s.district === 'Belirsiz',
    )
    .sort(compareStopsByDistrict);

  function openCreateModal() {
    setEditingStop(null);
    setCanonicalName('');
    setNewDistrict(availableDistricts[0] || 'Gebze');
    setAddress('');
    setMapsUrl('');
    setAliasesText('');
    setStopType('specific_stop');
    setNotes('');
    setOpen(true);
  }

  function openEditModal(stop: MasterStop, forceSpecificForApproval = false) {
    setEditingStop(stop);
    setCanonicalName(stop.canonical_name);
    setNewDistrict(stop.district === 'Belirsiz' ? 'Gebze' : stop.district);
    setAddress(stop.address || '');
    setMapsUrl(stop.maps_url || '');
    setAliasesText(stop.aliases.join(', '));
    setStopType(
      forceSpecificForApproval
        ? 'specific_stop'
        : stop.stop_type === 'general_area'
          ? 'general_area'
          : 'specific_stop',
    );
    setNotes(stop.notes || '');
    setOpen(true);
  }

  async function handleSaveModal(e: FormEvent) {
    e.preventDefault();
    try {
      const cleanDistrict = newDistrict.trim() || 'Gebze';
      const cleanMapsUrl = mapsUrl.trim() || null;

      if (editingStop) {
        const aliases = aliasesText
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean);
        const norm = trNormalize(canonicalName);
        if (norm && !aliases.includes(norm)) aliases.push(norm);

        await updateMasterStop(editingStop.slug, {
          canonical_name: canonicalName.trim(),
          district: cleanDistrict,
          address: address.trim() || null,
          maps_url: cleanMapsUrl,
          aliases,
          stop_type: stopType,
          confidence: 'verified',
          is_ambiguous: false,
          ambiguity_group: null,
          notes: notes.trim() || null,
        });
        toast.success(`"${canonicalName.trim()}" durağı güncellendi ve doğrulandı.`);
      } else {
        await addMasterStop({
          canonical_name: canonicalName,
          district: cleanDistrict,
          address,
          maps_url: cleanMapsUrl,
          aliasesText,
          stop_type: stopType,
          notes,
        });
        toast.success(`"${canonicalName.trim()}" global havuza eklendi.`);
      }
      setOpen(false);
      setEditingStop(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Durak kaydedilemedi.');
    }
  }

  async function handleQuickApprove(stop: MasterStop) {
    setBusySlug(stop.slug);
    try {
      await updateMasterStop(stop.slug, {
        canonical_name: stop.canonical_name,
        district: stop.district,
        address: stop.address,
        maps_url: stop.maps_url,
        aliases: stop.aliases,
        stop_type: 'specific_stop',
        confidence: 'verified',
        is_ambiguous: false,
        ambiguity_group: null,
        notes: stop.notes,
      });
      toast.success(`"${stop.canonical_name}" doğrulandı ve netleştirme listesinden kaldırıldı.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Onay işlemi başarısız.');
    } finally {
      setBusySlug(null);
    }
  }

  async function handleArchive(stop: MasterStop) {
    setBusySlug(stop.slug);
    try {
      await archiveMasterStop(stop.slug);
      toast.success(`"${stop.canonical_name}" durak havuzundan kaldırıldı.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kaldırma işlemi başarısız.');
    } finally {
      setBusySlug(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            Global Durak Havuzu ({stops.length} Durak)
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            Halk dili ve yazım hatası toleranslı arama destekli kalıcı durak envanteri (örn.{' '}
            <code>aveme</code>, <code>cevzili</code>, <code>gtü</code>, <code>Shell</code>).
          </p>
        </div>
        <Button onClick={openCreateModal}>
          <Plus className="h-5 w-5" />
          <span>Genel Durak Ekle</span>
        </Button>
      </div>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Durak, mahalle veya halk dili yazımı ara (aveme, cevzili, gtü...)"
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base text-gray-900 focus:border-slate-700 focus:outline-none"
            />
          </div>
          <select
            value={activeDistrictFilter}
            onChange={(e) => setDistrict(e.target.value)}
            className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3.5 text-base font-medium text-gray-800"
          >
            {filterDistricts.map((d) => (
              <option key={d} value={d}>
                {d === 'Tümü' ? 'Tüm İlçeler' : d}
              </option>
            ))}
          </select>
        </div>

        <p className="mt-3 text-xs text-gray-500">
          Gösterilen sonuç: <strong>{results.length}</strong> durak
        </p>

        <div className="mt-4 max-h-[420px] divide-y divide-gray-200 overflow-y-auto pr-2">
          {results.map((stop) => (
            <div
              key={stop.slug}
              className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-start"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-gray-900">{stop.canonical_name}</span>
                  <Badge tone={stop.district === 'Belirsiz' ? 'warning' : 'neutral'}>
                    {stop.district}
                  </Badge>
                  {stop.is_ambiguous || stop.confidence === 'uncertain' || stop.stop_type === 'general_area' ? (
                    <Badge tone="warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>{getReviewReasonLabel(stop)}</span>
                    </Badge>
                  ) : null}
                </div>

                {stop.address ? <p className="text-sm text-gray-700">{stop.address}</p> : null}

                {stop.aliases.length > 0 ? (
                  <p className="text-xs text-gray-500">
                    Bilinen yazımlar: {stop.aliases.slice(0, 6).join(', ')}
                    {stop.aliases.length > 6 ? ` (+${stop.aliases.length - 6})` : ''}
                  </p>
                ) : null}

                {stop.notes ? <p className="text-xs text-gray-500">{stop.notes}</p> : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(stop)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  <Edit3 className="h-4 w-4" />
                  <span>Düzenle</span>
                </button>
                {safeExternalUrl(stop.maps_url) ? (
                  <a
                    href={safeExternalUrl(stop.maps_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-gray-50"
                  >
                    <span>Harita</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Netleştirme & Onay Gereken Duraklar */}
      <Card>
        <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-gray-900">
              Netleştirme & Onay Gereken Duraklar ({reviewStops.length})
            </h2>
            <p className="text-xs text-gray-600">
              Çakışmalı şubeler, ilçe/konumu netleşmemiş noktalar ve teyit gereken genel bölgeler
              buradan düzenlenip onaylanır veya havuzdan kaldırılır.
            </p>
          </div>
          <Badge tone={reviewStops.length > 0 ? 'warning' : 'success'}>
            {reviewStops.length > 0 ? `${reviewStops.length} Bekleyen` : 'Hepsi Doğrulandı'}
          </Badge>
        </div>

        {reviewStops.length === 0 ? (
          <div className="rounded-lg border border-green-200 bg-green-50 p-3.5 text-sm font-medium text-green-900">
            Tüm duraklar doğrulanmış durumda; çakışma veya belirsiz konum bulunmuyor.
          </div>
        ) : (
          <div className="max-h-[380px] divide-y divide-gray-200 overflow-y-auto pr-2">
            {reviewStops.map((stop) => {
              const isBusy = busySlug === stop.slug;
              return (
                <div
                  key={stop.slug}
                  className="flex flex-col justify-between gap-3 py-3.5 lg:flex-row lg:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gray-900">{stop.canonical_name}</span>
                      <Badge tone={stop.district === 'Belirsiz' ? 'danger' : 'neutral'}>
                        {stop.district}
                      </Badge>
                      <Badge tone="warning">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>{getReviewReasonLabel(stop)}</span>
                      </Badge>
                    </div>
                    {stop.address ? <p className="text-sm text-gray-700">{stop.address}</p> : null}
                    {stop.notes ? <p className="text-xs text-gray-500">{stop.notes}</p> : null}
                  </div>

                  <div className="flex flex-wrap shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => openEditModal(stop, true)}
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>Düzenle & Onayla</span>
                    </Button>
                    {stop.district !== 'Belirsiz' ? (
                      <Button
                        type="button"
                        variant="success"
                        disabled={isBusy}
                        onClick={() => handleQuickApprove(stop)}
                      >
                        <Check className="h-4 w-4" />
                        <span>Hızlı Onayla</span>
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="danger"
                      disabled={isBusy}
                      onClick={() => handleArchive(stop)}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Kaldır</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={open}
        title={editingStop ? 'Durağı Netleştir & Onayla' : 'Global Durak Havuzuna Ekle'}
        onClose={() => {
          setOpen(false);
          setEditingStop(null);
        }}
      >
        <form onSubmit={handleSaveModal} className="space-y-4">
          <PlaceSearchInput
            label="Haritadan Yer / Cadde / İşletme Ara"
            onSelectPlace={(place) => {
              setCanonicalName(place.name);
              setNewDistrict(place.district);
              setAddress(place.address);
              setMapsUrl(place.mapsUrl);
            }}
          />
          <Input
            label="Standart Durak Adı"
            placeholder="Örn. Gebze Tatlıkuyu Köprüsü"
            value={canonicalName}
            onChange={(e) => setCanonicalName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="founder-stop-district" className="text-sm font-semibold text-gray-800">
                İlçe
              </label>
              <input
                id="founder-stop-district"
                list="founder-district-options"
                value={newDistrict}
                onChange={(e) => setNewDistrict(e.target.value)}
                placeholder="Örn. Gebze, Dilovası..."
                required
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
              />
              <datalist id="founder-district-options">
                {modalDistricts.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-gray-800">Durak Tipi</label>
              <select
                value={stopType}
                onChange={(e) => setStopType(e.target.value as 'specific_stop' | 'general_area')}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                <option value="specific_stop">Kesin Durak Noktası</option>
                <option value="general_area">Genel Bölge / Mahalle</option>
              </select>
            </div>
          </div>
          <Input
            label="Mahalle / Cadde / Adres"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <div className="space-y-1">
            <Input
              label="Google Haritalar Linki (Opsiyonel)"
              type="url"
              placeholder="https://maps.app.goo.gl/... (boş bırakılırsa otomatik üretilir)"
              value={mapsUrl}
              onChange={(e) => setMapsUrl(e.target.value)}
            />
            {safeExternalUrl(mapsUrl) ? (
              <a
                href={safeExternalUrl(mapsUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Haritada Test Et</span>
              </a>
            ) : null}
          </div>
          <Input
            label="Alternatif Yazımlar (virgülle ayırın)"
            placeholder="tatlikuyu, tatli kuyu koprusu"
            value={aliasesText}
            onChange={(e) => setAliasesText(e.target.value)}
          />
          <Input label="Not" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Button type="submit" fullWidth>
            {editingStop ? 'Kaydet ve Doğrula' : 'Durağı Kaydet'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
