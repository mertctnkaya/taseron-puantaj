import { Bus, CheckCircle2, Clock, ExternalLink, MapPin, Wallet } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DriverDelayAlert } from '@/components/ui/DriverDelayAlert';
import { EmptyState } from '@/components/ui/EmptyState';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useWorker } from '@/features/worker/WorkerContext';
import { getShiftTimePhase } from '@/lib/bankUtils';
import { safeExternalUrl } from '@/lib/urlSafety';
import {
  findPaymentPeriodForDate,
  formatPaymentScheduleSummary,
  formatShortTrDate,
} from '@/lib/paymentScheduleUtils';

const actualLabels = {
  pending: 'Bekliyor',
  present: 'Geldi',
  absent: 'Gelmedi',
  half_day: 'Yarım Gün',
  late: 'Geç Kaldı',
};

export function WorkerShuttlePage() {
  const {
    activeMembership,
    activeOrg,
    activeFactory,
    shuttleRoutes,
    publishedTrips,
    assignedRoute,
    allStops,
    shifts,
    myAttendance,
    paymentBatches,
  } = useWorker();

  const myStop = activeMembership?.primary_stop_slug
    ? allStops.find((s) => s.slug === activeMembership.primary_stop_slug) || null
    : null;

  // Devam eden veya yaklaşan "Geliyorum" vardiyası (yoksa açık/yaklaşan ilk vardiya; yoksa son geçmiş vardiya)
  const nowMs = Date.now();
  const sortedAsc = [...shifts].sort(
    (a, b) =>
      a.shift_date.localeCompare(b.shift_date) ||
      a.planned_start_time.localeCompare(b.planned_start_time),
  );
  const upcomingOrActiveShifts = sortedAsc.filter((s) => getShiftTimePhase(s, nowMs) !== 'ended');
  const comingShiftIds = new Set(
    myAttendance.filter((a) => a.intent_status === 'coming').map((a) => a.shift_instance_id),
  );
  const activeTripShift =
    upcomingOrActiveShifts.find((s) => comingShiftIds.has(s.id)) ||
    upcomingOrActiveShifts.find((s) => s.status === 'open') ||
    upcomingOrActiveShifts[0] ||
    [...shifts].sort((a, b) => b.shift_date.localeCompare(a.shift_date))[0];

  const shiftComingAtt = activeTripShift
    ? myAttendance.find(
        (a) => a.shift_instance_id === activeTripShift.id && a.intent_status === 'coming',
      )
    : undefined;

  // Aynı tarih & aynı başlangıç saatindeki kardeş vardiyalar (ortak sabah geliş havuzu)
  const siblingArrivalShiftIds = activeTripShift
    ? shifts
        .filter(
          (s) =>
            s.shift_date === activeTripShift.shift_date &&
            s.planned_start_time === activeTripShift.planned_start_time,
        )
        .map((s) => s.id)
    : [];
  const arrivalShiftSet = new Set(siblingArrivalShiftIds);

  const arrivalTrips = publishedTrips.filter(
    (t) => arrivalShiftSet.has(t.shift_instance_id) && (t.trip_direction || 'arrival') === 'arrival',
  );
  const departureTrips = activeTripShift
    ? publishedTrips.filter(
        (t) =>
          t.shift_instance_id === activeTripShift.id &&
          (t.trip_direction || 'arrival') === 'departure',
      )
    : [];

  const preferredArrivalRouteId =
    shiftComingAtt?.assigned_shuttle_route_id || activeMembership?.assigned_shuttle_route_id || null;
  const preferredDepartureRouteId = shiftComingAtt?.departure_shuttle_route_id || null;

  const activePublishedTrip =
    (preferredArrivalRouteId
      ? arrivalTrips.find((t) => t.route_id === preferredArrivalRouteId)
      : undefined) ||
    (myStop
      ? arrivalTrips.find((t) => t.stops.some((st) => st.stop_slug === myStop.slug))
      : undefined) ||
    null;

  const activeDepartureTrip =
    (preferredDepartureRouteId
      ? departureTrips.find((t) => t.route_id === preferredDepartureRouteId)
      : undefined) ||
    (myStop
      ? departureTrips.find((t) => t.stops.some((st) => st.stop_slug === myStop.slug))
      : undefined) ||
    null;

  const effectiveRoute = activePublishedTrip
    ? shuttleRoutes.find((r) => r.id === activePublishedTrip.route_id) || assignedRoute
    : null;
  const effectiveDepartureRoute = activeDepartureTrip
    ? shuttleRoutes.find((r) => r.id === activeDepartureTrip.route_id) || null
    : null;

  const publishedStopMeta =
    activePublishedTrip && myStop
      ? activePublishedTrip.stops.find((st) => st.stop_slug === myStop.slug)
      : undefined;
  const publishedDepartureStopMeta =
    activeDepartureTrip && myStop
      ? activeDepartureTrip.stops.find((st) => st.stop_slug === myStop.slug)
      : undefined;

  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const workedRecords = myAttendance
    .filter((a) => a.actual_status !== 'pending' || a.calculated_wage_tl !== null)
    .sort((a, b) => {
      const sa = shiftById.get(a.shift_instance_id);
      const sb = shiftById.get(b.shift_instance_id);
      return (sb?.shift_date || '').localeCompare(sa?.shift_date || '');
    });
  const totalHours = workedRecords.reduce((sum, r) => sum + (r.worked_hours || 0), 0);
  const totalWage = workedRecords.reduce((sum, r) => sum + (r.calculated_wage_tl || 0), 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Servisim & Çalışma Saatlerim</h1>
        <p className="mt-1 text-sm text-gray-600">
          Yayınlanan günlük servis aracınız, biniş saatiniz ve puantaj/kazanç özetiniz.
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
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bus className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">Servisim</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeTripShift ? (
                <Badge tone="neutral">
                  {activeTripShift.shift_date} • {activeTripShift.title}
                </Badge>
              ) : null}
              {activePublishedTrip ? (
                <Badge tone="success">Rota Yayınlandı</Badge>
              ) : shiftComingAtt ? (
                <Badge tone="warning">Planlama Sürüyor</Badge>
              ) : null}
            </div>
          </div>

          {effectiveRoute && activePublishedTrip ? (
            <div className="space-y-4">
              {/* Hero Strip: Biniş Saati & Plaka */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-green-300 bg-green-50 p-4 sm:grid-cols-2 sm:items-center">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-green-800">
                    Kesin Biniş Saati
                  </p>
                  <p className="mt-1 text-4xl font-extrabold tracking-tight text-green-700">
                    {publishedStopMeta?.pickup_time ||
                      activePublishedTrip.departure_time ||
                      '—'}
                  </p>
                  <p className="mt-1 text-xs font-medium text-green-800">
                    Biniş saatinden 5 dk önce durakta olun
                  </p>
                </div>

                <div className="sm:border-l sm:border-green-200 sm:pl-5">
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-600">
                    Servis Aracı &amp; Plaka
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-gray-900">
                    {effectiveRoute.plate_number || 'Plaka Belirtilmedi'}
                  </p>
                  <p className="mt-0.5 text-base font-bold text-gray-700">{effectiveRoute.name}</p>
                </div>
              </div>

              <DriverDelayAlert
                delayMinutes={activePublishedTrip.driver_delay_minutes}
                note={activePublishedTrip.driver_delay_note}
                updatedAt={activePublishedTrip.driver_delay_updated_at}
                baseTime={
                  publishedStopMeta?.pickup_time || activePublishedTrip.departure_time || null
                }
              />

              {/* Durak & Şoför Bilgisi */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                      Biniş Durağım
                    </p>
                    <p className="mt-1 text-base font-bold text-gray-900">
                      {myStop ? myStop.canonical_name : 'Durak seçilmedi'}
                    </p>
                    {myStop?.address ? (
                      <p className="mt-1 text-sm text-gray-600">{myStop.address}</p>
                    ) : null}
                  </div>
                  {safeExternalUrl(myStop?.maps_url) ? (
                    <a
                      href={safeExternalUrl(myStop?.maps_url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-gray-100 sm:w-fit"
                    >
                      <MapPin className="h-4 w-4" />
                      <span>Haritada Aç</span>
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                      Servis Şoförü
                    </p>
                    <p className="mt-1 text-base font-bold text-gray-900">
                      {effectiveRoute.driver_name || 'Şoför atanacak'}
                    </p>
                  </div>
                  {effectiveRoute.show_driver_phone_to_workers && effectiveRoute.driver_phone ? (
                    <div className="pt-1">
                      <PhoneLink phone={effectiveRoute.driver_phone} />
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500">
                      Şoför iletişim bilgisi İK tarafından paylaşılacaktır.
                    </p>
                  )}
                </div>
              </div>

              {/* Akşam Dönüş Servisi Hero Alt Kartı */}
              {effectiveDepartureRoute && activeDepartureTrip ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Akşam Dönüş Servisi
                    </span>
                    <Badge tone="neutral">
                      {activeTripShift?.actual_end_time || activeTripShift?.planned_end_time} Çıkışı
                    </Badge>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-center">
                    <div>
                      <p className="text-xs text-gray-500">Çıkış / İniş Saati</p>
                      <p className="mt-0.5 text-2xl font-extrabold text-gray-900">
                        {publishedDepartureStopMeta?.pickup_time ||
                          activeDepartureTrip.departure_time ||
                          activeTripShift?.actual_end_time ||
                          activeTripShift?.planned_end_time}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Dönüş Aracı &amp; Plaka</p>
                      <p className="mt-0.5 font-mono text-xl font-extrabold text-gray-900">
                        {effectiveDepartureRoute.plate_number || 'Plakasız'}
                      </p>
                      <p className="text-sm font-bold text-gray-700">
                        {effectiveDepartureRoute.name}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Dönüş Şoförü</p>
                      <p className="mt-0.5 text-base font-bold text-gray-900">
                        {effectiveDepartureRoute.driver_name || '—'}
                      </p>
                      {effectiveDepartureRoute.show_driver_phone_to_workers &&
                      effectiveDepartureRoute.driver_phone ? (
                        <div className="mt-1">
                          <PhoneLink phone={effectiveDepartureRoute.driver_phone} />
                        </div>
                      ) : null}
                    </div>
                  </div>
                  {(activeDepartureTrip.driver_delay_minutes ?? 0) > 0 ? (
                    <div className="mt-3">
                      <DriverDelayAlert
                        delayMinutes={activeDepartureTrip.driver_delay_minutes}
                        note={activeDepartureTrip.driver_delay_note}
                        updatedAt={activeDepartureTrip.driver_delay_updated_at}
                        baseTime={
                          publishedDepartureStopMeta?.pickup_time ||
                          activeDepartureTrip.departure_time ||
                          activeTripShift?.actual_end_time ||
                          activeTripShift?.planned_end_time ||
                          null
                        }
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                    Biniş Durağım
                  </p>
                  <p className="mt-1 text-base font-bold text-gray-900">
                    {myStop ? myStop.canonical_name : 'Durak seçilmedi'}
                  </p>
                  {myStop?.address ? (
                    <p className="mt-0.5 text-sm text-gray-600">{myStop.address}</p>
                  ) : null}
                </div>
                {safeExternalUrl(myStop?.maps_url) ? (
                  <a
                    href={safeExternalUrl(myStop?.maps_url)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-gray-100"
                  >
                    <MapPin className="h-4 w-4" />
                    <span>Haritada Aç</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
              </div>

              {shiftComingAtt ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-900">
                  <strong>{activeTripShift?.title}</strong> için günlük servis planı İK tarafından
                  hazırlanıyor (Taslak). İK rotayı yayınladığında biniş saatiniz ve plakanız burada
                  büyük kart olarak görünecektir.
                </div>
              ) : assignedRoute ? (
                <div className="rounded-lg border border-gray-200 p-3.5 text-sm text-gray-700">
                  Varsayılan Servis Aracınız: <strong>{assignedRoute.name}</strong>
                  {assignedRoute.plate_number ? ` (${assignedRoute.plate_number})` : ''}. Vardiya
                  rotası yayınlandığında kesin biniş saatiniz burada görünür.
                </div>
              ) : (
                <p className="text-sm text-gray-600">
                  Henüz yayınlanmış bir servis seferine atanmadınız. İK yöneticiniz vardiya rotası
                  yayınladığında araç ve saat bilginiz burada görünür.
                </p>
              )}
            </div>
          )}

          {activeFactory?.gate_note ? (
            <p className="text-sm text-gray-600">
              Fabrika Giriş Notu: <strong>{activeFactory.gate_note}</strong>
            </p>
          ) : null}
        </Card>
      )}

      {/* Çalışma Saatlerim & Kazancım */}
      <Card>
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">Çalışma Saatlerim & Kazancım</h2>
            </div>
            {activeOrg?.payment_schedule ? (
              <p className="mt-1 text-xs font-medium text-gray-600">
                Ödeme Planı: {formatPaymentScheduleSummary(activeOrg.payment_schedule)}
              </p>
            ) : null}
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
              const shiftDate = sh?.shift_date || '';
              const paidBatch = shiftDate
                ? paymentBatches.find(
                    (b) =>
                      b.status === 'paid' &&
                      shiftDate >= b.period_start &&
                      shiftDate <= b.period_end,
                  )
                : undefined;
              const expectedPeriod =
                shiftDate && activeOrg?.payment_schedule
                  ? findPaymentPeriodForDate(activeOrg.payment_schedule, shiftDate)
                  : null;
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
                  <div className="flex flex-wrap items-center gap-2 pl-6 sm:pl-0">
                    <Badge tone={rec.actual_status === 'present' ? 'success' : 'warning'}>
                      {actualLabels[rec.actual_status]}
                    </Badge>
                    {rec.calculated_wage_tl !== null ? (
                      <Badge tone="success">
                        {rec.calculated_wage_tl.toLocaleString('tr-TR')} TL
                      </Badge>
                    ) : null}
                    {paidBatch ? (
                      <Badge tone="success">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Ödendi</span>
                      </Badge>
                    ) : expectedPeriod ? (
                      <Badge tone="neutral">
                        Tahmini Ödeme: {formatShortTrDate(expectedPeriod.payDate)}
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
