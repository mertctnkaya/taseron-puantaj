import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bus,
  CalendarOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  MapPin,
  Megaphone,
  Pin,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DriverDelayAlert } from '@/components/ui/DriverDelayAlert';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthContext';
import { useWorker } from '@/features/worker/WorkerContext';
import { getEffectiveCancelCutoffMs, getShiftTimePhase, toLocalDateIso } from '@/lib/bankUtils';
import { isSupabaseConfigured } from '@/lib/supabase';
import { safeExternalUrl } from '@/lib/urlSafety';

function shiftIsoDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateIso(d);
}

function formatTrDayHeader(iso: string, todayIso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  }).format(d);
  if (iso === todayIso) return `Bugün • ${formatted}`;
  if (iso === shiftIsoDate(todayIso, 1)) return `Yarın • ${formatted}`;
  if (iso === shiftIsoDate(todayIso, -1)) return `Dün • ${formatted}`;
  return formatted;
}

const actualStatusLabelMap = {
  pending: 'Yoklama Bekleniyor',
  present: 'Geldi (Onaylı)',
  absent: 'Gelmedi',
  half_day: 'Yarım Gün',
  late: 'Geç Kaldı',
};

const ABSENCE_REASONS = ['Sağlık / Hastalık', 'Ailevi Sebep', 'Ulaşım Sorunu', 'İzin / Özel İş', 'Diğer'];

export function WorkerHomePage() {
  const { user } = useAuth();
  const toast = useToast();
  const {
    pendingMemberships,
    activeMembership,
    activeOrg,
    activeFactory,
    allStops,
    shifts,
    shuttleRoutes,
    assignedRoute,
    publishedTrips,
    myAttendance,
    myAbsences,
    myDocuments,
    myTcKimlikNo,
    myIban,
    announcements,
    joinByHrCode,
    submitIntent,
    reportAbsence,
  } = useWorker();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const todayIso = toLocalDateIso(new Date(nowMs));
  const [shiftViewTab, setShiftViewTab] = useState<'upcoming' | 'past'>('upcoming');
  const [inviteCode, setInviteCode] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [notComingShiftId, setNotComingShiftId] = useState<string | null>(null);
  const [reasonCategory, setReasonCategory] = useState(ABSENCE_REASONS[0]);
  const [reasonNote, setReasonNote] = useState('');

  const [absenceOpen, setAbsenceOpen] = useState(false);
  const [absStart, setAbsStart] = useState(todayIso);
  const [absEnd, setAbsEnd] = useState(todayIso);
  const [absReason, setAbsReason] = useState(ABSENCE_REASONS[0]);
  const [absNote, setAbsNote] = useState('');

  const emailGateLocked = Boolean(isSupabaseConfigured && !user?.email_verified_at);

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    if (emailGateLocked) {
      toast.error('İK firmasına katılmak için önce e-posta adresinizi 6 haneli kodla doğrulayın.');
      return;
    }
    setBusyAction('join');
    try {
      const result = await joinByHrCode(inviteCode);
      setInviteCode('');
      if (result.status === 'pending_approval') {
        toast.info(
          `${result.hrOrgName ? `${result.hrOrgName}: ` : ''}Başvurunuz İK onayına gönderildi.`,
        );
      } else {
        toast.success(
          `${result.hrOrgName ? `${result.hrOrgName} firmasına ` : 'İK firmasına '}katıldınız.`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Katılım başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleComing(shiftId: string) {
    if (busyAction) return;
    const targetShift = shifts.find((s) => s.id === shiftId);
    if (targetShift) {
      const conflictShift = shifts.find((other) => {
        if (other.id === shiftId || other.shift_date !== targetShift.shift_date) return false;
        const otherRec = myAttendance.find((a) => a.shift_instance_id === other.id);
        return otherRec?.intent_status === 'coming' || otherRec?.intent_status === 'waitlist';
      });
      if (conflictShift) {
        toast.info(
          `Aynı gün yalnızca 1 vardiyaya katılım bildirebilirsiniz (seçili: ${conflictShift.title}).`,
        );
        return;
      }
    }
    setBusyAction(`coming-${shiftId}`);
    try {
      const result = await submitIntent(shiftId, 'coming');
      if (result === 'waitlist') {
        toast.warning(
          'Vardiya kontenjanı dolu olduğu için Yedek Listeye (Waitlist) alındınız. Yer açılırsa bildirim alacaksınız.',
        );
      } else {
        toast.success('Katılım durumunuz GELİYORUM olarak kaydedildi.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İşlem yapılamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDirectNotComing(shiftId: string) {
    if (busyAction) return;
    setBusyAction(`not-coming-${shiftId}`);
    try {
      const result = await submitIntent(shiftId, 'not_coming');
      if (result === 'late_cancelled') {
        toast.error(
          'Son iptal saati geçtiği için kaydınız GEÇ İPTAL olarak İK yöneticinize bildirildi.',
        );
      } else {
        toast.success('Katılım durumunuz GELMİYORUM olarak kaydedildi.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İşlem yapılamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmNotComing(e: FormEvent) {
    e.preventDefault();
    if (!notComingShiftId || busyAction) return;
    setBusyAction('not-coming');
    try {
      const reason = reasonNote.trim() ? `${reasonCategory}: ${reasonNote.trim()}` : reasonCategory;
      const result = await submitIntent(notComingShiftId, 'not_coming', reason);
      setNotComingShiftId(null);
      setReasonNote('');
      if (result === 'late_cancelled') {
        toast.error(
          'Son iptal saati geçtiği için kaydınız GEÇ İPTAL olarak İK yöneticinize bildirildi.',
        );
      } else {
        toast.success('Gelmeyeceğiniz bilgisi İK’ya iletildi.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İşlem yapılamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAbsenceSubmit(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('absence');
    try {
      await reportAbsence(absStart, absEnd, absReason, absNote);
      setAbsenceOpen(false);
      setAbsNote('');
      toast.success('Mazeret / yokluk tarihleriniz İK’ya bildirildi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bildirim gönderilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  if (!activeMembership) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-4">
        {pendingMemberships.length > 0 ? (
          <Card className="border-amber-200 bg-amber-50/70">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <Clock className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-amber-950">İK Onayı Bekleniyor</h2>
                <p className="text-sm text-amber-900">
                  Katılım başvurunuz İK yöneticisine iletildi. Onaylandığında vardiyalarınız ve
                  servis bilgileriniz bu ekranda otomatik olarak açılacaktır.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {pendingMemberships.map((pm) => (
                    <Badge key={pm.id} tone="warning">
                      {pm.hr_org_name || 'İK Firması'}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          </Card>
        ) : null}

        <Card>
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-white">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">İK Firmasına Katıl</h1>
              <p className="text-sm text-gray-600">
                Çalışacağınız İK firmasının verdiği davet kodunu girin.
              </p>
            </div>
          </div>

          {emailGateLocked ? (
            <div className="mb-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
              <div className="text-sm font-bold text-amber-950">
                Önce E-posta Doğrulaması Gerekli
              </div>
              <p className="text-xs text-amber-900">
                İK firmasına katılabilmek için önce Ayarlar sayfasından e-posta adresinizi 6 haneli
                kod ile doğrulamanız gerekiyor.
              </p>
              <Link
                to="/worker/settings"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
              >
                Ayarlar&apos;da E-postanı Doğrula
              </Link>
            </div>
          ) : null}

          <form onSubmit={handleJoin} className="space-y-4">
            <Input
              label="İK Davet Kodu"
              placeholder="Örn. DETAY-4821"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              disabled={emailGateLocked}
              required
            />
            <Button type="submit" fullWidth disabled={emailGateLocked || busyAction === 'join'}>
              {busyAction === 'join' ? 'Katılınıyor...' : 'Kodu Onayla ve Katıl'}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const myStop = allStops.find((s) => s.slug === activeMembership.primary_stop_slug);

  const upcomingShifts = shifts
    .filter((s) => getShiftTimePhase(s, nowMs) !== 'ended')
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.planned_start_time.localeCompare(b.planned_start_time),
    );
  const pastShifts = shifts
    .filter((s) => getShiftTimePhase(s, nowMs) === 'ended')
    .sort(
      (a, b) =>
        b.shift_date.localeCompare(a.shift_date) ||
        b.planned_start_time.localeCompare(a.planned_start_time),
    );
  const activeShiftList = shiftViewTab === 'upcoming' ? upcomingShifts : pastShifts;
  const groupedDays: Array<{ date: string; items: typeof shifts }> = [];
  for (const sh of activeShiftList) {
    const existingGroup = groupedDays.find((g) => g.date === sh.shift_date);
    if (existingGroup) {
      existingGroup.items.push(sh);
    } else {
      groupedDays.push({ date: sh.shift_date, items: [sh] });
    }
  }

  // Hero Servis Özeti: Devam eden veya yaklaşan ilk "Geliyorum" vardiyasının yayınlanmış seferi
  const heroComingAtt = myAttendance.find((a) => {
    if (a.intent_status !== 'coming') return false;
    return upcomingShifts.some((s) => s.id === a.shift_instance_id);
  });
  const heroShift = heroComingAtt
    ? upcomingShifts.find((s) => s.id === heroComingAtt.shift_instance_id) || null
    : null;
  const heroPhase = heroShift ? getShiftTimePhase(heroShift, nowMs) : null;
  const heroArrivalPoolIds = new Set(
    heroShift
      ? shifts
          .filter(
            (s) =>
              s.shift_date === heroShift.shift_date &&
              s.planned_start_time === heroShift.planned_start_time,
          )
          .map((s) => s.id)
      : [],
  );
  const heroArrivalTrips = publishedTrips.filter(
    (t) =>
      heroArrivalPoolIds.has(t.shift_instance_id) &&
      (t.trip_direction || 'arrival') === 'arrival',
  );
  const heroDepartureTrips = heroShift
    ? publishedTrips.filter(
        (t) =>
          t.shift_instance_id === heroShift.id &&
          (t.trip_direction || 'arrival') === 'departure',
      )
    : [];
  const preferredArrId =
    heroComingAtt?.assigned_shuttle_route_id || activeMembership.assigned_shuttle_route_id || null;
  const preferredDepId = heroComingAtt?.departure_shuttle_route_id || null;

  const heroArrivalTrip =
    (preferredArrId ? heroArrivalTrips.find((t) => t.route_id === preferredArrId) : undefined) ||
    (myStop ? heroArrivalTrips.find((t) => t.stops.some((st) => st.stop_slug === myStop.slug)) : undefined) ||
    null;
  const heroDepartureTrip =
    (preferredDepId ? heroDepartureTrips.find((t) => t.route_id === preferredDepId) : undefined) ||
    (myStop ? heroDepartureTrips.find((t) => t.stops.some((st) => st.stop_slug === myStop.slug)) : undefined) ||
    null;

  const useDepartureHero = Boolean(heroPhase === 'in_progress' && heroDepartureTrip);
  const activeHeroTrip = useDepartureHero ? heroDepartureTrip : heroArrivalTrip;
  const activeHeroRoute = activeHeroTrip
    ? shuttleRoutes.find((r) => r.id === activeHeroTrip.route_id) || assignedRoute
    : null;
  const activeHeroStopMeta =
    activeHeroTrip && myStop
      ? activeHeroTrip.stops.find((st) => st.stop_slug === myStop.slug)
      : undefined;
  const activeHeroTime = useDepartureHero
    ? activeHeroStopMeta?.pickup_time ||
      activeHeroTrip?.departure_time ||
      heroShift?.actual_end_time ||
      heroShift?.planned_end_time
    : activeHeroStopMeta?.pickup_time || activeHeroTrip?.departure_time;

  return (
    <div className="space-y-5">
      {/* Aktif İK / Fabrika & Durak Özeti */}
      <Card className="bg-white">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-gray-900">
                {activeFactory?.name || 'Fabrika Ataması Bekleniyor'}
              </h1>
              <Badge tone="success">{activeOrg?.name}</Badge>
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-sm text-gray-700">
              <MapPin className="h-4 w-4 text-slate-600" />
              <span>
                Durağım:{' '}
                <strong>{myStop ? myStop.canonical_name : 'Henüz durak seçmediniz'}</strong>
              </span>
            </div>
          </div>

          <Link
            to="/worker/settings"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-gray-50"
          >
            {myStop ? 'Durağı Değiştir' : 'Durak Seç'}
          </Link>
        </div>
      </Card>

      {(() => {
        const uploadedTypes = new Set(myDocuments.map((d) => d.doc_type));
        const requestedDocs = activeOrg?.requested_doc_types || [];
        const missingDocsCount = requestedDocs.filter((dt) => !uploadedTypes.has(dt)).length;
        const missingItems: string[] = [];
        if (isSupabaseConfigured && !user?.email_verified_at) {
          missingItems.push('E-posta Doğrulama');
        }
        if (!myStop) missingItems.push('Servis Biniş Durağı');
        if (!myTcKimlikNo) missingItems.push('T.C. Kimlik No');
        if (!myIban) missingItems.push('Banka / IBAN');
        if (missingDocsCount > 0) missingItems.push(`Eksik Evrak (${missingDocsCount})`);

        if (missingItems.length === 0) return null;

        return (
          <Card className="border-amber-200 bg-amber-50/70">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <span className="text-sm font-bold text-amber-950">Eksik Ayarlarınız Var</span>
                </div>
                <p className="text-xs text-amber-900">
                  Servis, ödeme ve İK işlemlerinizin aksamaması için eksik bilgilerinizi
                  Ayarlar&apos;dan tamamlayabilirsiniz.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {missingItems.map((item) => (
                    <Badge key={item} tone="warning">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
              <Link
                to="/worker/settings"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-slate-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
              >
                Ayarlar&apos;da Tamamla
              </Link>
            </div>
          </Card>
        );
      })()}

      {/* Kompakt Hero Servis Kartı */}
      {heroShift && activeHeroTrip && activeHeroRoute ? (
        <Card className="border-green-300 bg-green-50 p-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="success">
                  {useDepartureHero ? 'Akşam Dönüş Servisim' : 'Sıradaki Servisim'}
                </Badge>
                <span className="text-xs font-semibold text-green-900">
                  {heroShift.shift_date} • {heroShift.title}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pt-1">
                <span className="text-3xl font-extrabold tracking-tight text-green-800">
                  {activeHeroTime || '—'}
                </span>
                <span className="font-mono text-xl font-extrabold text-gray-900">
                  {activeHeroRoute.plate_number || 'Plakasız'}
                </span>
                <span className="text-sm font-bold text-gray-800">{activeHeroRoute.name}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-gray-700">
                {myStop ? <span>Durak: {myStop.canonical_name}</span> : null}
                {activeHeroRoute.driver_name ? (
                  <span>Şoför: {activeHeroRoute.driver_name}</span>
                ) : null}
                {activeHeroRoute.show_driver_phone_to_workers && activeHeroRoute.driver_phone ? (
                  <PhoneLink phone={activeHeroRoute.driver_phone} />
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              {safeExternalUrl(myStop?.maps_url) ? (
                <a
                  href={safeExternalUrl(myStop?.maps_url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-green-300 bg-white px-3.5 text-xs font-bold text-gray-900 hover:bg-gray-50"
                >
                  <MapPin className="h-4 w-4 text-green-700" />
                  <span>Harita</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <Link
                to="/worker/shuttle"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-4 text-xs font-bold text-white hover:bg-slate-900"
              >
                <Bus className="h-4 w-4" />
                <span>Servisim</span>
              </Link>
            </div>
          </div>
          {(activeHeroTrip.driver_delay_minutes ?? 0) > 0 ? (
            <div className="mt-3">
              <DriverDelayAlert
                delayMinutes={activeHeroTrip.driver_delay_minutes}
                note={activeHeroTrip.driver_delay_note}
                updatedAt={activeHeroTrip.driver_delay_updated_at}
                baseTime={activeHeroTime}
              />
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Duyurular */}
      {announcements.length > 0 ? (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-slate-700" />
            <h2 className="text-base font-bold text-gray-900">İK Duyuruları</h2>
          </div>
          <div className="space-y-2.5">
            {announcements.map((ann) => (
              <div key={ann.id} className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <div className="flex items-center gap-1.5 font-bold text-gray-900">
                  {ann.is_pinned ? <Pin className="h-4 w-4 text-slate-700" /> : null}
                  <span>{ann.title}</span>
                </div>
                <p className="mt-1 text-sm text-gray-700">{ann.body}</p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Vardiyalarım (Bugün & Yaklaşan / Geçmiş) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-gray-900">Vardiyalarım</h2>
          <Button type="button" variant="secondary" onClick={() => setAbsenceOpen(true)}>
            <CalendarOff className="h-4 w-4" />
            <span>Şu Tarihlerde Yokum</span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShiftViewTab('upcoming')}
            className={`min-h-[44px] cursor-pointer rounded-lg border px-4 text-sm font-semibold ${
              shiftViewTab === 'upcoming'
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Bugün &amp; Yaklaşan ({upcomingShifts.length})
          </button>
          <button
            type="button"
            onClick={() => setShiftViewTab('past')}
            className={`min-h-[44px] cursor-pointer rounded-lg border px-4 text-sm font-semibold ${
              shiftViewTab === 'past'
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Geçmiş ({pastShifts.length})
          </button>
        </div>

        {groupedDays.length === 0 ? (
          <Card>
            <p className="text-sm text-gray-600">
              {shiftViewTab === 'upcoming'
                ? 'Bugün ve sonrası için açık vardiya bulunmuyor.'
                : 'Henüz geçmiş vardiya kaydınız bulunmuyor.'}
            </p>
          </Card>
        ) : (
          groupedDays.map((group) => (
            <div key={group.date} className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-gray-200 pb-1.5">
                <h3 className="text-sm font-bold text-gray-800">
                  {formatTrDayHeader(group.date, todayIso)}
                </h3>
                <Badge tone="neutral">{group.items.length} vardiya</Badge>
              </div>

              {group.items.map((shift) => {
                const rec = myAttendance.find((a) => a.shift_instance_id === shift.id);
                const otherSelectedShiftSameDay = group.items.find((other) => {
                  if (other.id === shift.id) return false;
                  const otherRec = myAttendance.find((a) => a.shift_instance_id === other.id);
                  return (
                    otherRec?.intent_status === 'coming' || otherRec?.intent_status === 'waitlist'
                  );
                });
                const start = shift.actual_start_time || shift.planned_start_time;
                const end = shift.actual_end_time || shift.planned_end_time;
                const phase = getShiftTimePhase(shift, nowMs);
                const effectiveCutoffMs = getEffectiveCancelCutoffMs(shift);
                const cutoffPassed = nowMs > effectiveCutoffMs;
                const siblingIds = new Set(
                  shifts
                    .filter(
                      (s) =>
                        s.shift_date === shift.shift_date &&
                        s.planned_start_time === shift.planned_start_time,
                    )
                    .map((s) => s.id),
                );
                const hasPublishedShuttle = publishedTrips.some(
                  (t) =>
                    siblingIds.has(t.shift_instance_id) &&
                    (t.trip_direction || 'arrival') === 'arrival',
                );
                const hasPublishedDeparture = publishedTrips.some(
                  (t) =>
                    t.shift_instance_id === shift.id &&
                    (t.trip_direction || 'arrival') === 'departure',
                );

                return (
                  <Card key={shift.id}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-lg font-bold text-gray-900">{shift.title}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-700">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Clock className="h-4 w-4 text-gray-500" />
                            {start} – {end}
                          </span>
                          {shift.daily_wage_tl ? (
                            <Badge tone="success">Yevmiye: {shift.daily_wage_tl} TL</Badge>
                          ) : null}
                          <Badge tone="neutral">
                            {shift.quota ? `Kota: ${shift.quota} kişi` : 'Kota: Sınırsız'}
                          </Badge>
                        </div>
                      </div>

                      {shift.status === 'closed' ? (
                        <Badge tone="danger">İş Yok / Kapalı</Badge>
                      ) : shift.status === 'locked' ? (
                        <Badge tone="warning">Dönem Kilitli</Badge>
                      ) : phase === 'in_progress' ? (
                        <Badge tone="success">Şu An Devam Ediyor</Badge>
                      ) : rec ? (
                        <Badge
                          tone={
                            rec.intent_status === 'coming'
                              ? 'success'
                              : rec.intent_status === 'waitlist'
                                ? 'warning'
                                : rec.intent_status === 'late_cancelled'
                                  ? 'danger'
                                  : 'neutral'
                          }
                        >
                          {rec.intent_status === 'coming'
                            ? 'Geliyorum İşaretlendi'
                            : rec.intent_status === 'waitlist'
                              ? 'Yedek Listede'
                              : rec.intent_status === 'late_cancelled'
                                ? 'Geç İptal'
                                : 'Gelmiyorum'}
                        </Badge>
                      ) : otherSelectedShiftSameDay ? (
                        <Badge tone="neutral">Diğer Vardiya Seçili</Badge>
                      ) : (
                        <Badge tone="warning">Yanıt Bekleniyor</Badge>
                      )}
                    </div>

                    {shiftViewTab === 'past' ? (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-700">
                        <span>
                          Gerçek Yoklama:{' '}
                          <strong>
                            {rec ? actualStatusLabelMap[rec.actual_status] : 'Katılım Kaydı Yok'}
                          </strong>
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {rec?.worked_hours !== null && rec?.worked_hours !== undefined ? (
                            <Badge tone="neutral">{rec.worked_hours} saat</Badge>
                          ) : null}
                          {rec?.calculated_wage_tl !== null && rec?.calculated_wage_tl !== undefined ? (
                            <Badge tone="success">
                              {rec.calculated_wage_tl.toLocaleString('tr-TR')} TL
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    ) : phase === 'in_progress' && shift.status !== 'closed' ? (
                      <div className="mt-3 space-y-2.5">
                        {shift.schedule_note ? (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
                            {shift.schedule_note}
                          </div>
                        ) : null}
                        {rec?.intent_status === 'coming' ? (
                          <div className="flex flex-col justify-between gap-2 rounded-lg border border-green-300 bg-green-50 px-3.5 py-3 text-sm font-bold text-green-900 sm:flex-row sm:items-center">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="h-5 w-5 shrink-0 text-green-700" />
                              <span>
                                Şu an vardiyadasınız ({start} – {end})
                              </span>
                            </div>
                            {hasPublishedDeparture ? (
                              <Link
                                to="/worker/shuttle"
                                className="inline-flex items-center gap-1 text-xs font-bold text-green-800 underline"
                              >
                                <Bus className="h-4 w-4" />
                                <span>Akşam Dönüş Servisim</span>
                              </Link>
                            ) : null}
                          </div>
                        ) : (
                          <div className="rounded-lg border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm font-medium text-gray-700">
                            Vardiya başladı — Bu vardiya için katılım bildirimi kapandı.
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                        {shift.status !== 'closed' && shift.schedule_note ? (
                          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
                            {shift.schedule_note}
                          </div>
                        ) : null}

                        {shift.status === 'open' && rec?.intent_status === 'coming' ? (
                          hasPublishedShuttle ? (
                            <Link
                              to="/worker/shuttle"
                              className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-900 hover:bg-green-100"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <Bus className="h-4 w-4 shrink-0 text-green-700" />
                                <span>
                                  Servis rotası yayınlandı — Aracınızı ve biniş saatinizi Servisim
                                  ekranından görün.
                                </span>
                              </span>
                              <span className="underline">Aç</span>
                            </Link>
                          ) : (
                            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                              <Bus className="h-4 w-4 shrink-0 text-amber-700" />
                              <span>
                                Servis planlaması sürüyor; İK rotayı yayınladığında aracınız ve biniş
                                saatiniz Servisim ekranında paylaşılacaktır.
                              </span>
                            </div>
                          )
                        ) : null}

                        {cutoffPassed && rec?.intent_status === 'coming' ? (
                          <div className="mt-3 flex items-center gap-2 text-xs font-medium text-amber-800">
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>
                              Son iptal saati geçti. Şimdi iptal ederseniz İK’ya “Geç İptal” olarak
                              bildirilir.
                            </span>
                          </div>
                        ) : null}

                        {shift.status === 'closed' ? (
                          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-semibold text-red-900">
                            {shift.schedule_note ||
                              'Bu tarih için iş yok / vardiya İK tarafından kapatıldı.'}
                          </div>
                        ) : rec?.intent_status === 'coming' || rec?.intent_status === 'waitlist' ? (
                          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex flex-1 items-center gap-2 rounded-lg border border-green-300 bg-green-50 px-3.5 py-3 text-sm font-bold text-green-900">
                              <CheckCircle2 className="h-5 w-5 shrink-0 text-green-700" />
                              <div>
                                <div>
                                  {rec.intent_status === 'waitlist'
                                    ? 'Yedek Listeye Alındınız'
                                    : 'Katılımınız Onaylandı (Geliyorum)'}
                                </div>
                                <div className="text-xs font-medium text-green-800">
                                  {cutoffPassed
                                    ? 'Son iptal saati geçti.'
                                    : `Son iptal saatine (${new Date(effectiveCutoffMs).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}) kadar kararınızı değiştirebilirsiniz.`}
                                </div>
                              </div>
                            </div>
                            {shift.status === 'open' ? (
                              <Button
                                type="button"
                                variant="danger"
                                disabled={busyAction !== null}
                                onClick={() => {
                                  if (cutoffPassed) {
                                    setNotComingShiftId(shift.id);
                                  } else {
                                    handleDirectNotComing(shift.id);
                                  }
                                }}
                              >
                                <XCircle className="h-4 w-4" />
                                <span>
                                  {busyAction === `not-coming-${shift.id}`
                                    ? 'Kaydediliyor...'
                                    : cutoffPassed
                                      ? 'Geç İptal Bildir'
                                      : 'Vazgeç (Gelmiyorum)'}
                                </span>
                              </Button>
                            ) : null}
                          </div>
                        ) : otherSelectedShiftSameDay ? (
                          <div className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                            <span>
                              Bu gün için <strong>“{otherSelectedShiftSameDay.title}”</strong>{' '}
                              vardiyasına katılım bildirdiniz. Aynı gün yalnızca 1 vardiyaya
                              katılabilirsiniz; değiştirmek için önce diğer vardiyadan vazgeçin.
                            </span>
                          </div>
                        ) : rec?.intent_status === 'not_coming' ||
                          rec?.intent_status === 'late_cancelled' ? (
                          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                            <div
                              className={`flex flex-1 items-center gap-2 rounded-lg border px-3.5 py-3 text-sm font-bold ${
                                rec.intent_status === 'late_cancelled'
                                  ? 'border-red-300 bg-red-50 text-red-900'
                                  : 'border-gray-300 bg-gray-100 text-gray-800'
                              }`}
                            >
                              <XCircle className="h-5 w-5 shrink-0" />
                              <span>
                                {rec.intent_status === 'late_cancelled'
                                  ? 'Geç İptal Olarak İK’ya Bildirildi'
                                  : 'Gelmiyorum Olarak İşaretlendi'}
                              </span>
                            </div>
                            {shift.status === 'open' ? (
                              <Button
                                type="button"
                                variant="success"
                                disabled={busyAction !== null}
                                onClick={() => handleComing(shift.id)}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                <span>
                                  {busyAction === `coming-${shift.id}`
                                    ? 'Kaydediliyor...'
                                    : 'Kararımı Değiştir (Geliyorum)'}
                                </span>
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <Button
                              type="button"
                              variant="success"
                              className="min-h-[56px] text-base"
                              disabled={shift.status !== 'open' || busyAction !== null}
                              onClick={() => handleComing(shift.id)}
                            >
                              <CheckCircle2 className="h-5 w-5" />
                              <span>
                                {busyAction === `coming-${shift.id}` ? 'Kaydediliyor...' : 'GELİYORUM'}
                              </span>
                            </Button>

                            <Button
                              type="button"
                              variant="danger"
                              className="min-h-[56px] text-base"
                              disabled={shift.status !== 'open' || busyAction !== null}
                              onClick={() => {
                                if (cutoffPassed) {
                                  setNotComingShiftId(shift.id);
                                } else {
                                  handleDirectNotComing(shift.id);
                                }
                              }}
                            >
                              <XCircle className="h-5 w-5" />
                              <span>
                                {busyAction === `not-coming-${shift.id}`
                                  ? 'Kaydediliyor...'
                                  : 'GELMİYORUM'}
                              </span>
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </Card>
                );
              })}
            </div>
          ))
        )}
      </div>

      {myAbsences.length > 0 ? (
        <Card>
          <h3 className="mb-2 text-base font-bold text-gray-900">Bildirdiğim İzin / Yokluklar</h3>
          <div className="space-y-2 text-sm text-gray-700">
            {myAbsences.map((ab) => (
              <div key={ab.id} className="rounded-lg bg-gray-50 px-3 py-2">
                <strong>
                  {ab.start_date} – {ab.end_date}:
                </strong>{' '}
                {ab.reason_category}
                {ab.reason_note ? ` (${ab.reason_note})` : ''}
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Son İptal Saati Sonrası Geç İptal Sebep Modalı */}
      <Modal
        open={Boolean(notComingShiftId)}
        title="Geç İptal Bildirimi — Sebep Seçin"
        onClose={() => setNotComingShiftId(null)}
      >
        <form onSubmit={handleConfirmNotComing} className="space-y-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-900">
            Son iptal saati geçtiği için bu bildirim İK yöneticinize <strong>GEÇ İPTAL</strong>{' '}
            olarak düşecektir.
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Sebep Seçin</label>
            <select
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {ABSENCE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Kısa Açıklama (Opsiyonel)"
            placeholder="Örn. Hastaneye gitmem gerekiyor"
            value={reasonNote}
            onChange={(e) => setReasonNote(e.target.value)}
          />
          <Button type="submit" variant="danger" fullWidth disabled={busyAction === 'not-coming'}>
            {busyAction === 'not-coming' ? 'Kaydediliyor...' : 'Geç İptal Olarak Bildir'}
          </Button>
        </form>
      </Modal>

      {/* Tarih Aralığında Yokum Modalı */}
      <Modal
        open={absenceOpen}
        title="Şu Tarihlerde Yokum (İzin Bildir)"
        onClose={() => setAbsenceOpen(false)}
      >
        <form onSubmit={handleAbsenceSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Başlangıç"
              type="date"
              value={absStart}
              onChange={(e) => setAbsStart(e.target.value)}
              required
            />
            <Input
              label="Bitiş"
              type="date"
              value={absEnd}
              onChange={(e) => setAbsEnd(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Sebep</label>
            <select
              value={absReason}
              onChange={(e) => setAbsReason(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              {ABSENCE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Açıklama (Opsiyonel)"
            value={absNote}
            onChange={(e) => setAbsNote(e.target.value)}
          />
          <Button type="submit" fullWidth disabled={busyAction === 'absence'}>
            {busyAction === 'absence' ? 'Gönderiliyor...' : "İK'ya Bildir"}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
