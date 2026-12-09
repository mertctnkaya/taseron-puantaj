import { useState, type FormEvent } from 'react';
import { Clock, Edit3, ExternalLink, MapPin, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';
import { extractCoordsFromMapsUrl } from '@/lib/routeOptimizer';
import { safeExternalUrl } from '@/lib/urlSafety';
import type { Factory } from '@/types/database';

export function FactoriesPage() {
  const { factories, links, hrOrgs, addFactory, updateFactoryLocation, toggleFactoryActive } =
    useFounder();
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [city, setCity] = useState('Kocaeli');
  const [district, setDistrict] = useState('Çayırova');
  const [address, setAddress] = useState('');
  const [mapsUrl, setMapsUrl] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [gateNote, setGateNote] = useState('');
  const [cutoff, setCutoff] = useState('20:00');
  const [shifts, setShifts] = useState<Array<{ name: string; start_time: string; end_time: string }>>([
    { name: 'Gündüz Vardiyası', start_time: '10:00', end_time: '22:00' },
  ]);

  const [editTarget, setEditTarget] = useState<Factory | null>(null);
  const [editDistrict, setEditDistrict] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editGateNote, setEditGateNote] = useState('');
  const [editMapsUrl, setEditMapsUrl] = useState('');
  const [editLat, setEditLat] = useState<number | null>(null);
  const [editLng, setEditLng] = useState<number | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);

  function generateCode(facName: string) {
    const clean = facName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    setCode(`FAB-${clean || 'YENI'}-${Math.floor(10 + Math.random() * 89)}`);
  }

  function openEditLocationModal(fac: Factory) {
    const extracted = extractCoordsFromMapsUrl(fac.maps_url);
    setEditTarget(fac);
    setEditDistrict(fac.district || 'Gebze');
    setEditAddress(fac.address || '');
    setEditGateNote(fac.gate_note || '');
    setEditMapsUrl(fac.maps_url || '');
    setEditLat(fac.lat ?? extracted?.lat ?? null);
    setEditLng(fac.lng ?? extracted?.lng ?? null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await addFactory({
        name,
        code: code || `FAB-${Math.floor(1000 + Math.random() * 9000)}`,
        city,
        district,
        address,
        maps_url: mapsUrl.trim() || null,
        lat,
        lng,
        gate_note: gateNote,
        default_cancel_cutoff_time: cutoff,
        shifts,
      });
      toast.success('Yeni fabrika eklendi.');
      setOpen(false);
      setName('');
      setCode('');
      setAddress('');
      setMapsUrl('');
      setLat(null);
      setLng(null);
      setGateNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fabrika eklenemedi.');
    }
  }

  async function handleSaveLocation(e: FormEvent) {
    e.preventDefault();
    if (!editTarget || savingLoc) return;
    setSavingLoc(true);
    try {
      await updateFactoryLocation(editTarget.id, {
        district: editDistrict,
        address: editAddress,
        gate_note: editGateNote,
        maps_url: editMapsUrl,
        lat: editLat,
        lng: editLng,
      });
      toast.success(`${editTarget.name} konumu güncellendi.`);
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Konum güncellenemedi.');
    } finally {
      setSavingLoc(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Fabrikalar ve Vardiyalar</h1>
          <p className="mt-1 text-sm text-gray-600">
            Fabrika kodlarını, varsayılan vardiya saatlerini ve bağlı İK firmalarını yönetin.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus className="h-5 w-5" />
          <span>Yeni Fabrika Ekle</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {factories.map((fac) => {
          const connectedOrgs = links
            .filter((l) => l.factory_id === fac.id && l.is_active)
            .map((l) => hrOrgs.find((o) => o.id === l.hr_org_id)?.name)
            .filter(Boolean);
          const facCoords =
            fac.lat != null && fac.lng != null
              ? { lat: fac.lat, lng: fac.lng }
              : extractCoordsFromMapsUrl(fac.maps_url);

          return (
            <Card key={fac.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-gray-900">{fac.name}</h2>
                    <Badge tone={fac.is_active ? 'success' : 'neutral'}>
                      {fac.is_active ? 'Aktif' : 'Pasif'}
                    </Badge>
                    <Badge tone={facCoords ? 'success' : 'warning'}>
                      {facCoords ? 'Konum kayıtlı' : 'Konum girilmedi'}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-xs font-bold text-slate-700">
                    Fabrika Kodu: {fac.code}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => openEditLocationModal(fac)}
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Konumu Düzenle</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={async () => {
                      try {
                        const nextActive = !fac.is_active;
                        await toggleFactoryActive(fac.id);
                        toast.success(
                          nextActive ? 'Fabrika aktifleştirildi.' : 'Fabrika pasife alındı.',
                        );
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Durum güncellenemedi.');
                      }
                    }}
                  >
                    {fac.is_active ? 'Pasife Al' : 'Aktifleştir'}
                  </Button>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-sm text-gray-600">
                <div className="flex flex-wrap items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-gray-400" />
                  <span>
                    {fac.district} / {fac.city}
                    {fac.address ? ` — ${fac.address}` : ''}
                    {fac.gate_note ? ` (${fac.gate_note})` : ''}
                  </span>
                  {safeExternalUrl(fac.maps_url) ? (
                    <a
                      href={safeExternalUrl(fac.maps_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"
                    >
                      <span>Haritada Aç</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 shrink-0 text-gray-400" />
                  <span>Varsayılan İptal Son Saati: {fac.default_cancel_cutoff_time}</span>
                </div>
              </div>

              {fac.shifts && fac.shifts.length > 0 ? (
                <div className="mt-4 border-t border-gray-100 pt-3">
                  <div className="mb-2 text-xs font-bold uppercase text-gray-500">
                    Vardiya Şablonları
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {fac.shifts.map((s) => (
                      <Badge key={s.id} tone="neutral">
                        {s.name} ({s.start_time}–{s.end_time})
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="mt-4 border-t border-gray-100 pt-3">
                <div className="mb-1 text-xs font-bold uppercase text-gray-500">
                  Bağlı İK Firmaları ({connectedOrgs.length})
                </div>
                <p className="text-sm text-gray-700">
                  {connectedOrgs.length > 0 ? connectedOrgs.join(', ') : 'Henüz İK bağlı değil'}
                </p>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal open={open} title="Yeni Fabrika Ekle" onClose={() => setOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Fabrika Adı"
            placeholder="Örn. OPLOG Gebze Deposu"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!code) generateCode(e.target.value);
            }}
            required
          />
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Input
                label="Fabrika Kodu"
                placeholder="FAB-OPLOG-41"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                required
              />
            </div>
            <Button type="button" variant="secondary" onClick={() => generateCode(name)}>
              Kod Üret
            </Button>
          </div>
          <PlaceSearchInput
            label="Haritadan Fabrika / Giriş Kapısı Ara (Opsiyonel)"
            placeholder="Örn. GOSB, TAYSAD, OPLOG Gebze, Tosb..."
            onSelectPlace={(place) => {
              if (!name.trim()) {
                setName(place.name);
                if (!code) generateCode(place.name);
              }
              setDistrict(place.district);
              setAddress(place.address);
              setMapsUrl(place.mapsUrl);
              setLat(place.lat);
              setLng(place.lng);
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input label="İl" value={city} onChange={(e) => setCity(e.target.value)} required />
            <Input
              label="İlçe"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              required
            />
          </div>
          <Input
            label="Açık Adres"
            placeholder="Mahalle, cadde, OSB..."
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Input
            label="Google Maps Linki (Opsiyonel)"
            placeholder="https://maps.google.com/?q=40.8...,29.4..."
            value={mapsUrl}
            onChange={(e) => {
              const val = e.target.value;
              setMapsUrl(val);
              const parsed = extractCoordsFromMapsUrl(val);
              setLat(parsed?.lat ?? null);
              setLng(parsed?.lng ?? null);
            }}
          />
          {lat != null && lng != null ? (
            <div className="flex items-center gap-2">
              <Badge tone="success">
                Koordinat hazır: {lat.toFixed(5)}, {lng.toFixed(5)}
              </Badge>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Servis Giriş Kapısı Notu"
              placeholder="Örn. B Kapısı"
              value={gateNote}
              onChange={(e) => setGateNote(e.target.value)}
            />
            <Input
              label="İptal Son Saati (Cutoff)"
              type="time"
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
              required
            />
          </div>

          <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-gray-800">Vardiya Şablonları</span>
              <button
                type="button"
                onClick={() =>
                  setShifts((prev) => [
                    ...prev,
                    { name: 'Ek Vardiya', start_time: '08:30', end_time: '18:30' },
                  ])
                }
                className="text-xs font-bold text-slate-800 underline"
              >
                + Vardiya Ekle
              </button>
            </div>
            {shifts.map((sh, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <input
                  type="text"
                  value={sh.name}
                  onChange={(e) =>
                    setShifts((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                    )
                  }
                  placeholder="Vardiya adı"
                  className="col-span-5 min-h-[42px] rounded-md border border-gray-300 bg-white px-2.5 text-sm"
                />
                <input
                  type="time"
                  value={sh.start_time}
                  onChange={(e) =>
                    setShifts((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, start_time: e.target.value } : item,
                      ),
                    )
                  }
                  className="col-span-3 min-h-[42px] rounded-md border border-gray-300 bg-white px-2 text-sm"
                />
                <input
                  type="time"
                  value={sh.end_time}
                  onChange={(e) =>
                    setShifts((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, end_time: e.target.value } : item,
                      ),
                    )
                  }
                  className="col-span-3 min-h-[42px] rounded-md border border-gray-300 bg-white px-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShifts((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Vardiyayı sil"
                  className="col-span-1 flex h-10 items-center justify-center text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <Button type="submit" fullWidth>
            Fabrikayı Kaydet
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        title={editTarget ? `Fabrika Konumu — ${editTarget.name}` : 'Fabrika Konumu'}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleSaveLocation} className="space-y-4">
          <PlaceSearchInput
            label="Haritadan Fabrika / Giriş Kapısı Ara"
            placeholder="Örn. TAYSAD, GOSB, fabrika adı veya cadde..."
            biasCenter={editLat != null && editLng != null ? { lat: editLat, lng: editLng } : null}
            onSelectPlace={(place) => {
              setEditDistrict(place.district);
              setEditAddress(place.address);
              setEditMapsUrl(place.mapsUrl);
              setEditLat(place.lat);
              setEditLng(place.lng);
            }}
          />
          <Input
            label="İlçe"
            value={editDistrict}
            onChange={(e) => setEditDistrict(e.target.value)}
            required
          />
          <Input
            label="Açık Adres"
            value={editAddress}
            onChange={(e) => setEditAddress(e.target.value)}
            placeholder="OSB, cadde, no..."
          />
          <Input
            label="Servis Giriş Kapısı Notu"
            value={editGateNote}
            onChange={(e) => setEditGateNote(e.target.value)}
            placeholder="Örn. B Kapısı / Personel Girişi"
          />
          <Input
            label="Google Maps Linki"
            value={editMapsUrl}
            onChange={(e) => {
              const val = e.target.value;
              setEditMapsUrl(val);
              const parsed = extractCoordsFromMapsUrl(val);
              setEditLat(parsed?.lat ?? null);
              setEditLng(parsed?.lng ?? null);
            }}
            placeholder="https://maps.google.com/?q=40.8...,29.4..."
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {editLat != null && editLng != null ? (
              <Badge tone="success">
                Koordinat: {editLat.toFixed(5)}, {editLng.toFixed(5)}
              </Badge>
            ) : (
              <Badge tone="warning">Koordinat yok (haritada ilçe merkezi varsayılır)</Badge>
            )}
            {safeExternalUrl(editMapsUrl) ? (
              <a
                href={safeExternalUrl(editMapsUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 underline"
              >
                <span>Haritada Test Et</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
          <Button type="submit" fullWidth disabled={savingLoc}>
            {savingLoc ? 'Kaydediliyor...' : 'Konumu Kaydet'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
