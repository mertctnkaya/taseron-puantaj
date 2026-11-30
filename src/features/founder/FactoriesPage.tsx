import { useState, type FormEvent } from 'react';
import { Clock, MapPin, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';

export function FactoriesPage() {
  const { factories, links, hrOrgs, addFactory, toggleFactoryActive } = useFounder();
  const toast = useToast();
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [city, setCity] = useState('Kocaeli');
  const [district, setDistrict] = useState('Çayırova');
  const [address, setAddress] = useState('');
  const [gateNote, setGateNote] = useState('');
  const [cutoff, setCutoff] = useState('20:00');
  const [shifts, setShifts] = useState<Array<{ name: string; start_time: string; end_time: string }>>([
    { name: 'Gündüz Vardiyası', start_time: '10:00', end_time: '22:00' },
  ]);

  function generateCode(facName: string) {
    const clean = facName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    setCode(`FAB-${clean || 'YENI'}-${Math.floor(10 + Math.random() * 89)}`);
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
        gate_note: gateNote,
        default_cancel_cutoff_time: cutoff,
        shifts,
      });
      toast.success('Yeni fabrika eklendi.');
      setOpen(false);
      setName('');
      setCode('');
      setAddress('');
      setGateNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fabrika eklenemedi.');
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

          return (
            <Card key={fac.id}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-gray-900">{fac.name}</h2>
                    <Badge tone={fac.is_active ? 'success' : 'neutral'}>
                      {fac.is_active ? 'Aktif' : 'Pasif'}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-xs font-bold text-slate-700">
                    Fabrika Kodu: {fac.code}
                  </p>
                </div>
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

              <div className="mt-3 space-y-1.5 text-sm text-gray-600">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-gray-400" />
                  <span>
                    {fac.district} / {fac.city}
                    {fac.address ? ` — ${fac.address}` : ''}
                  </span>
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
    </div>
  );
}
