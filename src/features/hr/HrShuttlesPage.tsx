import { useState, type FormEvent } from 'react';
import { Bus, Check, Copy, Download, MapPin, Plus, Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useHr } from '@/features/hr/HrContext';
import {
  buildShuttlePassengers,
  exportShuttleExcel,
  formatShuttleWhatsAppText,
} from '@/lib/exportUtils';
import { searchMasterStops } from '@/lib/turkishSearch';

export function HrShuttlesPage() {
  const {
    activeFactory,
    stops,
    corridors,
    supportedStopSlugs,
    shuttleRoutes,
    shifts,
    attendance,
    canManageConfig,
    createShuttleRoute,
    toggleSupportedStop,
  } = useHr();

  const [tab, setTab] = useState<'routes' | 'stops'>('routes');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedShiftId, setSelectedShiftId] = useState<string>(shifts[0]?.id || '');

  const [createOpen, setCreateOpen] = useState(false);
  const [routeName, setRouteName] = useState('');
  const [plate, setPlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [capacity, setCapacity] = useState('19');
  const [corridorSlug, setCorridorSlug] = useState('');

  const [stopQuery, setStopQuery] = useState('');
  const [districtFilter, setDistrictFilter] = useState('Tümü');

  const activeShift = shifts.find((s) => s.id === selectedShiftId) || shifts[0];
  const comingRecords = attendance.filter(
    (a) => a.shift_instance_id === activeShift?.id && a.intent_status === 'coming',
  );
  const supportedSet = new Set(supportedStopSlugs);
  const filteredStops = searchMasterStops(stops, stopQuery, districtFilter);

  async function handleCreateRoute(e: FormEvent) {
    e.preventDefault();
    await createShuttleRoute({
      name: routeName,
      plate_number: plate,
      driver_name: driverName,
      driver_phone: driverPhone,
      capacity: Number(capacity) || 19,
      corridorSlug: corridorSlug || undefined,
    });
    setCreateOpen(false);
    setRouteName('');
    setPlate('');
    setDriverName('');
    setDriverPhone('');
    setCorridorSlug('');
  }

  function handleCopyWhatsApp(routeId: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(routeId);
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Servis Araçları & Durak Seçimi</h1>
          <p className="mt-1 text-sm text-gray-600">
            Birden fazla servis aracı tanımlayın, şoför listesi alın ve genel durak havuzundan
            desteklediğiniz durakları seçin.
          </p>
        </div>
        {tab === 'routes' && canManageConfig ? (
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-5 w-5" />
            <span>Servis Aracı Ekle</span>
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('routes')}
          className={`min-h-[44px] rounded-lg border px-4 text-sm font-semibold ${
            tab === 'routes'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700'
          }`}
        >
          Servis Araçları ({shuttleRoutes.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('stops')}
          className={`min-h-[44px] rounded-lg border px-4 text-sm font-semibold ${
            tab === 'stops'
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700'
          }`}
        >
          Desteklenen Duraklar ({supportedStopSlugs.length} / {stops.length})
        </button>
      </div>

      {tab === 'routes' ? (
        <div className="space-y-4">
          {shifts.length > 0 ? (
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-gray-700">Liste Vardiyası:</span>
              <select
                value={activeShift?.id || ''}
                onChange={(e) => setSelectedShiftId(e.target.value)}
                className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold"
              >
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shift_date} • {s.title}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {shuttleRoutes.map((route) => {
              const passengers = buildShuttlePassengers(route, comingRecords);
              const waText = formatShuttleWhatsAppText(
                activeFactory?.name || 'Fabrika',
                activeShift,
                route,
                passengers,
              );
              const occupancyTone =
                passengers.length >= route.capacity
                  ? 'danger'
                  : passengers.length > 0
                    ? 'success'
                    : 'neutral';

              return (
                <Card key={route.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Bus className="h-5 w-5 text-slate-700" />
                        <h2 className="text-lg font-bold text-gray-900">{route.name}</h2>
                      </div>
                      <p className="mt-1 text-xs text-gray-600">
                        {route.plate_number ? `Plaka: ${route.plate_number} • ` : ''}
                        {route.driver_name ? `Şoför: ${route.driver_name}` : 'Şoför atanmadı'}
                        {route.driver_phone ? ` (${route.driver_phone})` : ''}
                      </p>
                    </div>
                    <Badge tone={occupancyTone}>
                      {passengers.length} / {route.capacity} koltuk
                    </Badge>
                  </div>

                  <div className="mt-3 rounded-lg bg-gray-50 p-3">
                    <div className="mb-1.5 text-xs font-bold uppercase text-gray-500">
                      Güzergâh Durakları ({route.stops.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs text-gray-700">
                      {route.stops.map((rs) => (
                        <span
                          key={rs.id}
                          className="rounded border border-gray-200 bg-white px-2 py-0.5"
                        >
                          {rs.stop_order}. {rs.stop_name}
                          {rs.pickup_time ? ` (${rs.pickup_time})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        exportShuttleExcel(
                          activeFactory?.name || 'Fabrika',
                          activeShift?.shift_date || new Date().toISOString().slice(0, 10),
                          route,
                          passengers,
                        )
                      }
                    >
                      <Download className="h-4 w-4" />
                      <span>Şoför Excel (.xlsx)</span>
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => handleCopyWhatsApp(route.id, waText)}
                    >
                      {copiedId === route.id ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                      <span>
                        {copiedId === route.id ? 'Metin Kopyalandı' : 'WhatsApp Metni Kopyala'}
                      </span>
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ) : (
        <Card>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
              <input
                type="search"
                value={stopQuery}
                onChange={(e) => setStopQuery(e.target.value)}
                placeholder="Durak ara (örn. aveme, gtü, cevzili, Shell...)"
                className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base"
              />
            </div>
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {['Tümü', 'Darıca', 'Gebze', 'Çayırova', 'Belirsiz'].map((d) => (
                <option key={d} value={d}>
                  {d === 'Tümü' ? 'Tüm İlçeler' : d}
                </option>
              ))}
            </select>
          </div>

          <p className="mb-3 text-xs text-gray-500">
            Buradan kapattığınız duraklar genel havuzdan silinmez; sadece çalışanlarınızın seçim
            listesinden gizlenir.
          </p>

          <div className="divide-y divide-gray-100">
            {filteredStops.map((stop) => {
              const enabled = supportedSet.has(stop.slug);
              return (
                <div
                  key={stop.slug}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <MapPin className="h-4 w-4 text-gray-400" />
                      <span className="font-semibold text-gray-900">{stop.canonical_name}</span>
                      <Badge tone="neutral">{stop.district}</Badge>
                    </div>
                    {stop.address ? (
                      <p className="mt-0.5 pl-6 text-xs text-gray-500">{stop.address}</p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    disabled={!canManageConfig}
                    onClick={() => toggleSupportedStop(stop.slug)}
                    className={`min-h-[40px] shrink-0 rounded-lg border px-3.5 text-sm font-semibold ${
                      enabled
                        ? 'border-green-700 bg-green-50 text-green-800'
                        : 'border-gray-300 bg-white text-gray-600'
                    }`}
                  >
                    {enabled ? 'Destekleniyor' : 'Kapalı'}
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Modal open={createOpen} title="Yeni Servis Aracı Tanımla" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateRoute} className="space-y-4">
          <Input
            label="Hat / Araç Adı"
            placeholder="Örn. Beylikbağı Sabah Servisi"
            value={routeName}
            onChange={(e) => setRouteName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Plaka"
              placeholder="41 P 1713"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
            />
            <Input
              label="Kapasite (Koltuk)"
              type="number"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Şoför Adı"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
            />
            <Input
              label="Şoför Telefonu"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">
              Hazır Fiziksel Koridor Şablonu (Opsiyonel)
            </label>
            <select
              value={corridorSlug}
              onChange={(e) => setCorridorSlug(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="">Şablon seçmeden boş oluştur</option>
              {corridors.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name} ({c.stops.length} durak)
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" fullWidth>
            Servis Aracını Kaydet
          </Button>
        </form>
      </Modal>
    </div>
  );
}
