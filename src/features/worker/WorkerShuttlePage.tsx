import { Bus, Clock, ExternalLink, MapPin, Phone, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useWorker } from '@/features/worker/WorkerContext';

const actualLabels = {
  pending: 'Bekliyor',
  present: 'Geldi',
  absent: 'Gelmedi',
  half_day: 'Yarım Gün',
  late: 'Geç Kaldı',
};

export function WorkerShuttlePage() {
  const { activeMembership, activeFactory, assignedRoute, allStops, shifts, myAttendance } =
    useWorker();

  const myStop = activeMembership?.primary_stop_slug
    ? allStops.find((s) => s.slug === activeMembership.primary_stop_slug) || null
    : null;

  const routeStopMeta = assignedRoute?.stops.find(
    (s) => s.stop_slug === activeMembership?.primary_stop_slug,
  );

  const workedRecords = myAttendance.filter(
    (a) => a.actual_status !== 'pending' || a.calculated_wage_tl !== null,
  );
  const totalHours = workedRecords.reduce((sum, r) => sum + (r.worked_hours || 0), 0);
  const totalWage = workedRecords.reduce((sum, r) => sum + (r.calculated_wage_tl || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Servisim & Çalışma Saatlerim</h1>
        <p className="mt-1 text-sm text-gray-600">
          Atandığınız servis aracı, biniş saatiniz ve günlük kazanç/puantaj özetiniz.
        </p>
      </div>

      {/* Servis Bilgisi */}
      {!activeMembership ? (
        <EmptyState
          icon={<Bus className="h-10 w-10" />}
          title="Henüz İK'ya katılmadınız"
          description="Ana Sayfa'dan İK davet kodunu girdikten sonra servis bilgileriniz burada görünür."
        />
      ) : (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bus className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">Servis Aracı & Durağım</h2>
            </div>
            {assignedRoute?.plate_number ? (
              <Badge tone="neutral">{assignedRoute.plate_number}</Badge>
            ) : null}
          </div>

          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase text-gray-500">Seçili Durağım</p>
                  <p className="mt-0.5 text-base font-bold text-gray-900">
                    {myStop ? myStop.canonical_name : 'Durak seçilmedi'}
                  </p>
                  {myStop?.address ? (
                    <p className="mt-0.5 text-xs text-gray-600">{myStop.address}</p>
                  ) : null}
                </div>
                {myStop?.maps_url ? (
                  <a
                    href={myStop.maps_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-slate-800"
                  >
                    <MapPin className="h-4 w-4" />
                    <span>Harita</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            </div>

            {assignedRoute ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">Servis Hattı</p>
                  <p className="mt-0.5 font-bold text-gray-900">{assignedRoute.name}</p>
                </div>
                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">Tahmini Biniş Saati</p>
                  <p className="mt-0.5 font-bold text-gray-900">
                    {routeStopMeta?.pickup_time || 'İK tarafından güncellenecek'}
                  </p>
                </div>
                <div className="rounded-lg border border-gray-200 p-3">
                  <p className="text-xs text-gray-500">Şoför Bilgisi</p>
                  <p className="mt-0.5 font-bold text-gray-900">
                    {assignedRoute.driver_name || '—'}
                  </p>
                  {assignedRoute.show_driver_phone_to_workers && assignedRoute.driver_phone ? (
                    <a
                      href={`tel:${assignedRoute.driver_phone}`}
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-800 underline"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      <span>{assignedRoute.driver_phone}</span>
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-600">
                Henüz bir servis aracına atanmadınız. İK yöneticiniz durak bilginize göre sizi
                ilgili araca atayacaktır.
              </p>
            )}

            {activeFactory?.gate_note ? (
              <p className="text-xs text-gray-500">
                Fabrika Giriş Notu: <strong>{activeFactory.gate_note}</strong>
              </p>
            ) : null}
          </div>
        </Card>
      )}

      {/* Çalışma Saatlerim & Kazancım */}
      <Card>
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">Çalışma Saatlerim & Kazancım</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">Toplam: {totalHours} saat</Badge>
            <Badge tone="success">Toplam Hakediş: {totalWage.toLocaleString('tr-TR')} TL</Badge>
          </div>
        </div>

        {workedRecords.length === 0 ? (
          <p className="text-sm text-gray-600">
            Henüz onaylanmış günlük çalışma saat veya yevmiye kaydınız bulunmuyor.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {workedRecords.map((rec) => {
              const sh = shifts.find((s) => s.id === rec.shift_instance_id);
              return (
                <div
                  key={rec.id}
                  className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-gray-400" />
                      <span className="font-bold text-gray-900">
                        {sh?.shift_date || 'Vardiya'} — {sh?.title || ''}
                      </span>
                    </div>
                    <p className="pl-6 text-xs text-gray-600">
                      {rec.worked_start_time && rec.worked_end_time
                        ? `${rec.worked_start_time} – ${rec.worked_end_time} (${rec.worked_hours ?? 0} saat)`
                        : `${rec.worked_hours ?? 0} saat`}
                      {rec.hr_note ? ` • ${rec.hr_note}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pl-6 sm:pl-0">
                    <Badge tone={rec.actual_status === 'present' ? 'success' : 'warning'}>
                      {actualLabels[rec.actual_status]}
                    </Badge>
                    {rec.calculated_wage_tl !== null ? (
                      <Badge tone="success">
                        {rec.calculated_wage_tl.toLocaleString('tr-TR')} TL
                      </Badge>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
