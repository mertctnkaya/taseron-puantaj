import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarOff,
  CheckCircle2,
  Clock,
  KeyRound,
  MapPin,
  Megaphone,
  Pin,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useWorker } from '@/features/worker/WorkerContext';

const ABSENCE_REASONS = ['Sağlık / Hastalık', 'Ailevi Sebep', 'Ulaşım Sorunu', 'İzin / Özel İş', 'Diğer'];

export function WorkerHomePage() {
  const {
    activeMembership,
    activeOrg,
    activeFactory,
    allStops,
    shifts,
    myAttendance,
    myAbsences,
    announcements,
    joinByHrCode,
    submitIntent,
    reportAbsence,
  } = useWorker();

  const [inviteCode, setInviteCode] = useState('');
  const [joinError, setJoinError] = useState('');

  const [notComingShiftId, setNotComingShiftId] = useState<string | null>(null);
  const [reasonCategory, setReasonCategory] = useState(ABSENCE_REASONS[0]);
  const [reasonNote, setReasonNote] = useState('');

  const [absenceOpen, setAbsenceOpen] = useState(false);
  const [absStart, setAbsStart] = useState(new Date().toISOString().slice(0, 10));
  const [absEnd, setAbsEnd] = useState(new Date().toISOString().slice(0, 10));
  const [absReason, setAbsReason] = useState(ABSENCE_REASONS[0]);
  const [absNote, setAbsNote] = useState('');

  const [feedback, setFeedback] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(
    null,
  );

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    setJoinError('');
    try {
      await joinByHrCode(inviteCode);
      setInviteCode('');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Katılım başarısız.');
    }
  }

  async function handleComing(shiftId: string) {
    setFeedback(null);
    try {
      const result = await submitIntent(shiftId, 'coming');
      setFeedback(
        result === 'waitlist'
          ? {
              tone: 'warning',
              text: 'Vardiya kontenjanı dolu olduğu için Yedek Listeye (Waitlist) alındınız. Yer açılırsa bildirim alacaksınız.',
            }
          : { tone: 'success', text: 'Katılım durumunuz GELİYORUM olarak kaydedildi.' },
      );
    } catch (err) {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'İşlem yapılamadı.',
      });
    }
  }

  async function handleConfirmNotComing(e: FormEvent) {
    e.preventDefault();
    if (!notComingShiftId) return;
    setFeedback(null);
    try {
      const reason = reasonNote.trim() ? `${reasonCategory}: ${reasonNote.trim()}` : reasonCategory;
      const result = await submitIntent(notComingShiftId, 'not_coming', reason);
      setNotComingShiftId(null);
      setReasonNote('');
      setFeedback(
        result === 'late_cancelled'
          ? {
              tone: 'danger',
              text: 'Son iptal saati geçtiği için kaydınız GEÇ İPTAL olarak İK yöneticinize bildirildi.',
            }
          : { tone: 'success', text: 'Gelmeyeceğiniz bilgisi İK’ya iletildi.' },
      );
    } catch (err) {
      setFeedback({
        tone: 'danger',
        text: err instanceof Error ? err.message : 'İşlem yapılamadı.',
      });
    }
  }

  async function handleAbsenceSubmit(e: FormEvent) {
    e.preventDefault();
    await reportAbsence(absStart, absEnd, absReason, absNote);
    setAbsenceOpen(false);
    setAbsNote('');
    setFeedback({ tone: 'success', text: 'Mazeret / yokluk tarihleriniz İK’ya bildirildi.' });
  }

  if (!activeMembership) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-4">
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

          <form onSubmit={handleJoin} className="space-y-4">
            <Input
              label="İK Davet Kodu"
              placeholder="Örn. DETAY-4821"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              required
            />
            {joinError ? (
              <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">
                {joinError}
              </p>
            ) : null}
            <Button type="submit" fullWidth>
              Kodu Onayla ve Katıl
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const myStop = allStops.find((s) => s.slug === activeMembership.primary_stop_slug);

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

      {feedback ? (
        <div
          className={`rounded-xl border p-4 text-sm font-semibold ${
            feedback.tone === 'success'
              ? 'border-green-200 bg-green-50 text-green-900'
              : feedback.tone === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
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

      {/* Bugün & Yarın Vardiyalar */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">Bugün & Yarın Vardiyalarım</h2>
          <Button type="button" variant="secondary" onClick={() => setAbsenceOpen(true)}>
            <CalendarOff className="h-4 w-4" />
            <span>Şu Tarihlerde Yokum</span>
          </Button>
        </div>

        {shifts.map((shift) => {
          const rec = myAttendance.find((a) => a.shift_instance_id === shift.id);
          const start = shift.actual_start_time || shift.planned_start_time;
          const end = shift.actual_end_time || shift.planned_end_time;
          const cutoffPassed = Date.now() > new Date(shift.cancel_cutoff_at).getTime();

          return (
            <Card key={shift.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">{shift.title}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-700">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Clock className="h-4 w-4 text-gray-500" />
                      {shift.shift_date} • {start} – {end}
                    </span>
                    {shift.daily_wage_tl ? (
                      <Badge tone="success">Yevmiye: {shift.daily_wage_tl} TL</Badge>
                    ) : null}
                  </div>
                </div>

                {rec ? (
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
                ) : (
                  <Badge tone="warning">Yanıt Bekleniyor</Badge>
                )}
              </div>

              {shift.schedule_note ? (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
                  {shift.schedule_note}
                </div>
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

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="success"
                  className="min-h-[56px] text-base"
                  disabled={shift.status !== 'open'}
                  onClick={() => handleComing(shift.id)}
                >
                  <CheckCircle2 className="h-5 w-5" />
                  <span>GELİYORUM</span>
                </Button>

                <Button
                  type="button"
                  variant="danger"
                  className="min-h-[56px] text-base"
                  disabled={shift.status !== 'open'}
                  onClick={() => setNotComingShiftId(shift.id)}
                >
                  <XCircle className="h-5 w-5" />
                  <span>GELMİYORUM</span>
                </Button>
              </div>
            </Card>
          );
        })}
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

      {/* Gelmiyorum Sebep Modalı */}
      <Modal
        open={Boolean(notComingShiftId)}
        title="Gelmeyeceğim — Sebep Bildir"
        onClose={() => setNotComingShiftId(null)}
      >
        <form onSubmit={handleConfirmNotComing} className="space-y-4">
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
          <Button type="submit" variant="danger" fullWidth>
            Gelmiyorum Olarak Kaydet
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
          <Button type="submit" fullWidth>
            İK'ya Bildir
          </Button>
        </form>
      </Modal>
    </div>
  );
}
