import { useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, Megaphone, Pin, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PlaceSearchInput } from '@/components/ui/PlaceSearchInput';
import { useToast } from '@/components/ui/Toast';
import { useHr } from '@/features/hr/HrContext';
import { safeExternalUrl } from '@/lib/urlSafety';
import type { StopRequest } from '@/types/database';

export function HrDashboardPage() {
  const toast = useToast();
  const {
    hrOrg,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeFactory,
    memberships,
    shifts,
    attendance,
    announcements,
    stopRequests,
    canManageConfig,
    createAnnouncement,
    deleteAnnouncement,
    resolveStopRequest,
  } = useHr();

  const [copied, setCopied] = useState(false);
  const [annOpen, setAnnOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(true);
  const [reviewReq, setReviewReq] = useState<StopRequest | null>(null);
  const [reqName, setReqName] = useState('');
  const [reqDistrict, setReqDistrict] = useState('Gebze');
  const [reqAddress, setReqAddress] = useState('');
  const [reqMapsUrl, setReqMapsUrl] = useState('');
  const [reqBusy, setReqBusy] = useState(false);

  const activeWorkers = memberships.filter((m) => m.status === 'active').length;
  const comingCount = attendance.filter((a) => a.intent_status === 'coming').length;
  const lateCancelCount = attendance.filter((a) => a.intent_status === 'late_cancelled').length;
  const pendingStops = stopRequests.filter((r) => r.status === 'pending_hr');

  function copyCode() {
    if (!hrOrg?.invite_code) return;
    navigator.clipboard.writeText(hrOrg.invite_code);
    setCopied(true);
    toast.success('İK davet kodu kopyalandı.');
    window.setTimeout(() => setCopied(false), 2000);
  }

  async function handleApproveReviewedStop(e: FormEvent) {
    e.preventDefault();
    if (!reviewReq || reqBusy) return;
    setReqBusy(true);
    try {
      await resolveStopRequest(reviewReq.id, 'approved_workspace', {
        canonical_name: reqName.trim(),
        district: reqDistrict.trim() || 'Belirsiz',
        address: reqAddress.trim(),
        maps_url: reqMapsUrl.trim() || null,
      });
      toast.success('Durak düzenlenerek onaylandı ve durak havuzuna eklendi.');
      setReviewReq(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Onay başarısız.');
    } finally {
      setReqBusy(false);
    }
  }

  async function handleCreateAnnouncement(e: FormEvent) {
    e.preventDefault();
    try {
      await createAnnouncement(annTitle, annBody, annPinned);
      toast.success('Duyuru yayınlandı.');
      setAnnOpen(false);
      setAnnTitle('');
      setAnnBody('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Duyuru yayınlanamadı.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">İK Operasyon Merkezi</h1>
          <p className="mt-1 text-sm text-gray-600">
            {activeFactory
              ? `${activeFactory.name} (${activeFactory.district})`
              : 'Henüz bağlı fabrika seçilmedi'}
          </p>
        </div>

        {workspaces.length > 0 ? (
          <div className="flex items-center gap-2">
            <label htmlFor="ws-select" className="text-sm font-semibold text-gray-700">
              Fabrika:
            </label>
            <select
              id="ws-select"
              value={activeWorkspaceId}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.factory?.name || ws.id}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {/* İK Davet Kodu Kartı */}
      <Card className="border-slate-300 bg-white">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
              Yevmiyeci Davet Kodu (İK Bazlı)
            </p>
            <div className="mt-1 flex items-center gap-3">
              <span className="font-mono text-2xl font-bold tracking-wider text-slate-900">
                {hrOrg?.invite_code || '—'}
              </span>
              <Badge tone="success">Aktif Kod</Badge>
            </div>
            <p className="mt-1 text-sm text-gray-600">
              Çalışanlar uygulamaya kayıt olduktan sonra bu kodu girerek ekibinize katılır.
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={copyCode}>
            {copied ? <Check className="h-5 w-5 text-green-700" /> : <Copy className="h-5 w-5" />}
            <span>{copied ? 'Kopyalandı' : 'Kodu Kopyala'}</span>
          </Button>
        </div>
      </Card>

      {/* Özet Kartlar */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <p className="text-sm font-semibold text-gray-600">Kayıtlı Yevmiyeci</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{activeWorkers}</p>
        </Card>
        <Card>
          <p className="text-sm font-semibold text-gray-600">Açık Vardiya</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">
            {shifts.filter((s) => s.status === 'open').length}
          </p>
        </Card>
        <Card>
          <p className="text-sm font-semibold text-gray-600">Geliyorum Beyanı</p>
          <p className="mt-1 text-3xl font-bold text-green-700">{comingCount}</p>
        </Card>
        <Card>
          <p className="text-sm font-semibold text-gray-600">Geç İptal Uyarısı</p>
          <p className="mt-1 text-3xl font-bold text-red-700">{lateCancelCount}</p>
        </Card>
      </div>

      {/* Bekleyen Durak Talepleri */}
      {pendingStops.length > 0 ? (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">
              Çalışanlardan Gelen Özel Durak Talepleri
            </h2>
            <Badge tone="warning">{pendingStops.length} Bekliyor</Badge>
          </div>
          <div className="divide-y divide-gray-200">
            {pendingStops.map((req) => (
              <div
                key={req.id}
                className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="font-bold text-gray-900">
                    {req.proposed_name} ({req.district})
                  </div>
                  <div className="text-xs text-gray-600">
                    Talep Eden: {req.worker_name}
                    {req.description ? ` — ${req.description}` : ''}
                  </div>
                  {safeExternalUrl(req.maps_url) ? (
                    <a
                      href={safeExternalUrl(req.maps_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 underline hover:text-emerald-900 dark:text-emerald-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Haritada Gör</span>
                    </a>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="success"
                    disabled={reqBusy}
                    onClick={() => {
                      setReviewReq(req);
                      setReqName(req.proposed_name || '');
                      setReqDistrict(req.district || 'Gebze');
                      setReqAddress(req.description || '');
                      setReqMapsUrl(req.maps_url || '');
                    }}
                  >
                    İncele & Ekle
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={reqBusy}
                    onClick={async () => {
                      setReqBusy(true);
                      try {
                        await resolveStopRequest(req.id, 'rejected');
                        toast.info('Durak talebi reddedildi.');
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'İşlem başarısız.');
                      } finally {
                        setReqBusy(false);
                      }
                    }}
                  >
                    Reddet
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Duyuru Panosu */}
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">Duyuru Panosu</h2>
          </div>
          {canManageConfig ? (
            <Button type="button" onClick={() => setAnnOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Duyuru Yayınla</span>
            </Button>
          ) : null}
        </div>

        <div className="space-y-3">
          {announcements.map((ann) => (
            <div
              key={ann.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3.5"
            >
              <div>
                <div className="flex items-center gap-2">
                  {ann.is_pinned ? <Pin className="h-4 w-4 text-slate-700" /> : null}
                  <h3 className="font-bold text-gray-900">{ann.title}</h3>
                </div>
                <p className="mt-1 text-sm text-gray-700">{ann.body}</p>
                <p className="mt-1.5 text-xs text-gray-500">
                  {ann.created_by_name} • {new Date(ann.created_at).toLocaleString('tr-TR')}
                </p>
              </div>
              {canManageConfig ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await deleteAnnouncement(ann.id);
                      toast.success('Duyuru silindi.');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Duyuru silinemedi.');
                    }
                  }}
                  aria-label="Duyuruyu sil"
                  className="p-2 text-red-700 hover:bg-red-50 rounded-lg"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      <Modal open={annOpen} title="Yeni Duyuru Yayınla" onClose={() => setAnnOpen(false)}>
        <form onSubmit={handleCreateAnnouncement} className="space-y-4">
          <Input
            label="Başlık"
            placeholder="Örn. Yarınki Servis Saati Değişikliği"
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Duyuru Metni</label>
            <textarea
              rows={4}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="Tüm çalışanlara görünecek açıklamayı yazın..."
              className="rounded-lg border border-gray-300 bg-white p-3 text-base text-gray-900 focus:border-slate-700 focus:outline-none"
              required
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
            <input
              type="checkbox"
              checked={annPinned}
              onChange={(e) => setAnnPinned(e.target.checked)}
              className="h-5 w-5 rounded border-gray-300"
            />
            <span>En üste sabitle</span>
          </label>
          <Button type="submit" fullWidth>
            Duyuruyu Yayınla
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewReq)}
        title="Özel Durak Talebini İncele & Düzenle"
        onClose={() => setReviewReq(null)}
      >
        {reviewReq ? (
          <form onSubmit={handleApproveReviewedStop} className="space-y-4">
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700">
              <div>
                <span className="font-bold text-gray-900">Talep Eden:</span> {reviewReq.worker_name}
              </div>
              <div className="mt-1">
                <span className="font-bold text-gray-900">Çalışanın Yazdığı:</span>{' '}
                {reviewReq.proposed_name} ({reviewReq.district})
                {reviewReq.description ? ` — ${reviewReq.description}` : ''}
              </div>
              {safeExternalUrl(reviewReq.maps_url) ? (
                <a
                  href={safeExternalUrl(reviewReq.maps_url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 font-semibold text-emerald-700 underline dark:text-emerald-400"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Çalışanın Gönderdiği Konumu Aç</span>
                </a>
              ) : null}
            </div>

            <PlaceSearchInput
              label="Haritadan Gerçek Konum / Şube Ara"
              onSelectPlace={(place) => {
                setReqName(place.name);
                setReqDistrict(place.district);
                setReqAddress(place.address);
                setReqMapsUrl(place.mapsUrl);
              }}
            />
            <Input
              label="Standart Durak Adı (Düzenlenebilir)"
              placeholder="Örn. Osmangazi Merkez Cami Önü"
              value={reqName}
              onChange={(e) => setReqName(e.target.value)}
              required
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-gray-800">İlçe</label>
              <select
                value={reqDistrict}
                onChange={(e) => setReqDistrict(e.target.value)}
                className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
              >
                {['Gebze', 'Darıca', 'Çayırova', 'Dilovası', 'Tuzla', 'Pendik', 'İzmit', 'Belirsiz'].map(
                  (d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ),
                )}
              </select>
            </div>
            <Input
              label="Açık Adres / Tarif"
              placeholder="Örn. Atatürk Cd. Bim Market önü"
              value={reqAddress}
              onChange={(e) => setReqAddress(e.target.value)}
            />
            <Input
              label="Google Maps Linki (Opsiyonel)"
              placeholder="https://maps.google.com/..."
              value={reqMapsUrl}
              onChange={(e) => setReqMapsUrl(e.target.value)}
            />
            <Button type="submit" variant="success" fullWidth disabled={reqBusy || !reqName.trim()}>
              {reqBusy ? 'Ekleniyor...' : 'Onayla ve Duraklara Ekle'}
            </Button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
