import { useState, type FormEvent } from 'react';
import { AlertTriangle, ExternalLink, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useFounder } from '@/features/founder/FounderContext';
import { searchMasterStops } from '@/lib/turkishSearch';

const DISTRICTS = ['Tümü', 'Darıca', 'Gebze', 'Çayırova', 'Belirsiz', 'Körfez', 'Tuzla / Şifa'];

export function MasterStopsPage() {
  const { stops, addMasterStop } = useFounder();
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('Tümü');
  const [open, setOpen] = useState(false);

  const [canonicalName, setCanonicalName] = useState('');
  const [newDistrict, setNewDistrict] = useState('Gebze');
  const [address, setAddress] = useState('');
  const [aliasesText, setAliasesText] = useState('');
  const [stopType, setStopType] = useState<'specific_stop' | 'general_area'>('specific_stop');
  const [notes, setNotes] = useState('');

  const results = searchMasterStops(stops, query, district);

  async function handleAddStop(e: FormEvent) {
    e.preventDefault();
    await addMasterStop({
      canonical_name: canonicalName,
      district: newDistrict,
      address,
      aliasesText,
      stop_type: stopType,
      notes,
    });
    setOpen(false);
    setCanonicalName('');
    setAddress('');
    setAliasesText('');
    setNotes('');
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
        <Button onClick={() => setOpen(true)}>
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
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3.5 text-base font-medium text-gray-800"
          >
            {DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d === 'Tümü' ? 'Tüm İlçeler' : d}
              </option>
            ))}
          </select>
        </div>

        <p className="mt-3 text-xs text-gray-500">
          Gösterilen sonuç: <strong>{results.length}</strong> durak
        </p>

        <div className="mt-4 divide-y divide-gray-200">
          {results.map((stop) => (
            <div
              key={stop.slug}
              className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-start"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-gray-900">{stop.canonical_name}</span>
                  <Badge tone="neutral">{stop.district}</Badge>
                  {stop.unique_worker_count > 0 ? (
                    <Badge tone="success">{stop.unique_worker_count} kişi</Badge>
                  ) : null}
                  {stop.is_ambiguous || stop.confidence === 'uncertain' ? (
                    <Badge tone="warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>
                        {stop.stop_type === 'general_area'
                          ? 'Genel Bölge (Teyit Gerekli)'
                          : stop.ambiguity_group
                            ? `Çakışma: ${stop.ambiguity_group}`
                            : 'Şube/Konum Netleştirilmeli'}
                      </span>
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

              {stop.maps_url ? (
                <a
                  href={stop.maps_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-gray-50"
                >
                  <span>Harita</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      <Modal open={open} title="Global Durak Havuzuna Ekle" onClose={() => setOpen(false)}>
        <form onSubmit={handleAddStop} className="space-y-4">
          <Input
            label="Standart Durak Adı"
            placeholder="Örn. Gebze Tatlıkuyu Köprüsü"
            value={canonicalName}
            onChange={(e) => setCanonicalName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-gray-800">İlçe</label>
              <select
                value={newDistrict}
                onChange={(e) => setNewDistrict(e.target.value)}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                {DISTRICTS.filter((d) => d !== 'Tümü').map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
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
          <Input
            label="Alternatif Yazımlar (virgülle ayırın)"
            placeholder="tatlikuyu, tatli kuyu koprusu"
            value={aliasesText}
            onChange={(e) => setAliasesText(e.target.value)}
          />
          <Input
            label="Not"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button type="submit" fullWidth>
            Durağı Kaydet
          </Button>
        </form>
      </Modal>
    </div>
  );
}
