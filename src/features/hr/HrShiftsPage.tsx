import { useState, type FormEvent } from 'react';
import {
  Calendar,
  CalendarOff,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  Lock,
  MessageSquareText,
  PauseCircle,
  PlayCircle,
  Plus,
  Repeat,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useHr, type ActualAttendanceStatus } from '@/features/hr/HrContext';
import { HrWhatsAppParserModal } from '@/features/hr/HrWhatsAppParserModal';
import {
  calculateHourlyRate,
  calculateShiftHours,
  formatTrIbanDisplay,
  getShiftTimePhase,
  getWorker30DayReliabilityMap,
} from '@/lib/bankUtils';
import {
  formatPaymentScheduleSummary,
  generatePaymentPeriods,
} from '@/lib/paymentScheduleUtils';
import {
  exportMonthlyAccountingExcel,
  exportPuantajExcel,
  type MonthlyAccountingRow,
} from '@/lib/exportUtils';
import { trNormalize } from '@/lib/turkishSearch';
import type { IntentStatus, ShiftStatus } from '@/types/database';

function toLocalDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + deltaDays);
  return toLocalDateIso(d);
}

function formatTrDayLabel(iso: string, todayIso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  }).format(d);
  if (iso === todayIso) return `Bugün • ${formatted}`;
  if (iso === shiftIsoDate(todayIso, -1)) return `Dün • ${formatted}`;
  if (iso === shiftIsoDate(todayIso, 1)) return `Yarın • ${formatted}`;
  return formatted;
}

const intentBadgeMap: Record<IntentStatus, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  coming: { label: 'Geliyorum Dedi', tone: 'success' },
  not_coming: { label: 'Gelmiyorum', tone: 'neutral' },
  waitlist: { label: 'Yedek Liste', tone: 'warning' },
  late_cancelled: { label: 'Geç İptal', tone: 'danger' },
  no_response: { label: 'Yanıt Yok', tone: 'neutral' },
};

export function HrShiftsPage() {
  const toast = useToast();
  const {
    hrOrg,
    activeFactory,
    shifts,
    shiftTemplates,
    attendance,
    shuttleRoutes,
    stops,
    memberships,
    paymentBatches,
    canManageConfig,
    canManageSensitive,
    canLockPeriod,
    createShiftTemplate,
    toggleShiftTemplateActive,
    deleteShiftTemplate,
    markShiftOffDay,
    reopenShift,
    deleteShiftInstance,
    createShiftInstance,
    updateShiftScheduleAndWage,
    updateAttendanceRecord,
    lockShiftsInRange,
    markPaymentBatch,
    bulkMarkComingFromParser,
    copyComingWorkersToShift,
    bulkApproveComingAttendance,
  } = useHr();

  const todayIso = toLocalDateIso(new Date());
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const tomorrowIso = shiftIsoDate(todayIso, 1);
  const monthStartIso = `${todayIso.slice(0, 7)}-01`;

  const [pageTab, setPageTab] = useState<'daily' | 'accounting'>('daily');
  const [parserOpen, setParserOpen] = useState(false);
  const [accStartDate, setAccStartDate] = useState(monthStartIso);
  const [accEndDate, setAccEndDate] = useState(todayIso);

  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [templatesExpanded, setTemplatesExpanded] = useState<boolean>(false);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [selectedTemplateFillId, setSelectedTemplateFillId] = useState<string>('');
  const [filterIntent, setFilterIntent] = useState<string>('all');
  const [attendanceSearch, setAttendanceSearch] = useState<string>('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'daily' | 'single'>('daily');
  const [title, setTitle] = useState('Gündüz Vardiyası (12 Saat)');
  const [shiftDate, setShiftDate] = useState(todayIso);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('22:00');
  const [dailyWage, setDailyWage] = useState('1500');
  const [overtimeWage, setOvertimeWage] = useState('');
  const [unlimitedQuota, setUnlimitedQuota] = useState(true);
  const [quota, setQuota] = useState('30');
  const [cutoff, setCutoff] = useState('20:30');
  const [note, setNote] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [editActualStart, setEditActualStart] = useState('');
  const [editActualEnd, setEditActualEnd] = useState('');
  const [editWage, setEditWage] = useState('');
  const [editOvertimeWage, setEditOvertimeWage] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editStatus, setEditStatus] = useState<ShiftStatus>('open');

  const shiftHours = calculateShiftHours(startTime, endTime);
  const autoHourlyRate = calculateHourlyRate(
    dailyWage ? Number(dailyWage) : null,
    startTime,
    endTime,
  );

  const availableDates = Array.from(new Set(shifts.map((s) => s.shift_date))).sort((a, b) =>
    b.localeCompare(a),
  );
  const dayShifts = shifts.filter((s) => s.shift_date === selectedDate);
  const activeShift = dayShifts.find((s) => s.id === selectedShiftId) || dayShifts[0] || null;
  const activeShiftPhase = activeShift ? getShiftTimePhase(activeShift) : null;
  const isEndedShift = activeShiftPhase === 'ended';
  const activeShiftHours = activeShift
    ? calculateShiftHours(
        activeShift.actual_start_time || activeShift.planned_start_time,
        activeShift.actual_end_time || activeShift.planned_end_time,
      )
    : 0;
  const editAutoHourlyRate = calculateHourlyRate(
    editWage ? Number(editWage) : null,
    editActualStart || activeShift?.planned_start_time || '',
    editActualEnd || activeShift?.planned_end_time || '',
  );
  const shiftRecords = attendance.filter((a) => a.shift_instance_id === activeShift?.id);
  const reliabilityMap = getWorker30DayReliabilityMap(shifts, attendance);
  const nextDayTargetShift = activeShift
    ? (() => {
        const nextIso = shiftIsoDate(activeShift.shift_date, 1);
        const candidates = shifts.filter((s) => s.shift_date === nextIso && s.status === 'open');
        return (
          candidates.find((s) => s.planned_start_time === activeShift.planned_start_time) ||
          candidates[0] ||
          null
        );
      })()
    : null;
  const copyableToTomorrowCount = shiftRecords.filter(
    (r) =>
      r.actual_status === 'present' ||
      r.actual_status === 'late' ||
      (r.actual_status !== 'absent' && r.intent_status === 'coming'),
  ).length;
  const pendingComingCount = shiftRecords.filter(
    (r) => r.intent_status === 'coming' && r.actual_status === 'pending',
  ).length;
  const intentFilteredRecords =
    filterIntent === 'all'
      ? shiftRecords
      : shiftRecords.filter((r) => r.intent_status === filterIntent);
  const normAttendanceSearch = trNormalize(attendanceSearch);
  const visibleRecords = normAttendanceSearch
    ? intentFilteredRecords.filter((r) => {
        const stopObj = r.stop_slug ? stops.find((s) => s.slug === r.stop_slug) : undefined;
        const routeName = r.assigned_shuttle_route_id
          ? shuttleRoutes.find((sr) => sr.id === r.assigned_shuttle_route_id)?.name || ''
          : '';
        return trNormalize(
          `${r.worker_name} ${r.worker_phone || ''} ${r.stop_name || ''} ${
            stopObj?.district || ''
          } ${routeName}`,
        ).includes(normAttendanceSearch);
      })
    : intentFilteredRecords;

  // Aylık Muhasebe & Dönem Kilidi hesaplamaları
  const rangeShifts = shifts.filter(
    (s) => s.shift_date >= accStartDate && s.shift_date <= accEndDate,
  );
  const rangeShiftSet = new Set(rangeShifts.map((s) => s.id));
  const rangeRecords = attendance.filter((a) => rangeShiftSet.has(a.shift_instance_id));
  const memMap = new Map(memberships.map((m) => [m.worker_id, m]));

  const accountingMap = new Map<string, MonthlyAccountingRow>();
  for (const rec of rangeRecords) {
    const mem = memMap.get(rec.worker_id);
    const existing = accountingMap.get(rec.worker_id) || {
      workerId: rec.worker_id,
      workerName: rec.worker_name,
      workerPhone: rec.worker_phone,
      workerBankName: mem?.worker_bank_name ?? rec.worker_bank_name ?? null,
      workerIban: mem?.worker_iban ?? rec.worker_iban ?? null,
      presentDays: 0,
      halfDays: 0,
      absentDays: 0,
      lateCancelCount: 0,
      totalHours: 0,
      totalOvertimeHours: 0,
      totalWageTl: 0,
    };

    if (rec.actual_status === 'present' || rec.actual_status === 'late') {
      existing.presentDays += 1;
    } else if (rec.actual_status === 'half_day') {
      existing.halfDays += 1;
    } else if (rec.actual_status === 'absent') {
      existing.absentDays += 1;
    }
    if (rec.intent_status === 'late_cancelled') {
      existing.lateCancelCount += 1;
    }
    existing.totalHours += rec.worked_hours || 0;
    existing.totalOvertimeHours += rec.overtime_hours || 0;
    existing.totalWageTl += rec.calculated_wage_tl || 0;
    accountingMap.set(rec.worker_id, existing);
  }

  const accountingRows = Array.from(accountingMap.values()).sort(
    (a, b) => b.totalWageTl - a.totalWageTl || a.workerName.localeCompare(b.workerName, 'tr'),
  );
  const rangeTotalHours = accountingRows.reduce((s, r) => s + r.totalHours, 0);
  const rangeTotalWage = accountingRows.reduce((s, r) => s + r.totalWageTl, 0);
  const rangeLockedCount = rangeShifts.filter((s) => s.status === 'locked').length;
  const rangeUnlockedCount = rangeShifts.length - rangeLockedCount;

  const orgSchedule = hrOrg?.payment_schedule || null;
  const quickPayPeriods = generatePaymentPeriods(orgSchedule, todayIso, 2, 1)
    .filter((p) => p.startDate <= todayIso)
    .slice(-4)
    .reverse();
  const matchingPeriod = quickPayPeriods.find(
    (p) => p.startDate === accStartDate && p.endDate === accEndDate,
  );
  const currentPaidBatch = paymentBatches.find(
    (b) =>
      b.status === 'paid' && b.period_start === accStartDate && b.period_end === accEndDate,
  );

  function applyTemplateToForm(tplId: string) {
    setSelectedTemplateFillId(tplId);
    const tpl = shiftTemplates.find((t) => t.id === tplId);
    if (!tpl) return;
    setTitle(tpl.title);
    setStartTime(tpl.planned_start_time);
    setEndTime(tpl.planned_end_time);
    setDailyWage(tpl.daily_wage_tl ? String(tpl.daily_wage_tl) : '');
    setOvertimeWage(tpl.overtime_hourly_wage_tl ? String(tpl.overtime_hourly_wage_tl) : '');
    setUnlimitedQuota(tpl.quota === null);
    setQuota(tpl.quota ? String(tpl.quota) : '30');
    setCutoff(tpl.cancel_cutoff_time || '20:30');
    setNote(tpl.schedule_note || '');
    setRepeatMode('single');
  }

  async function handleCreateShift(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    const wageNum = dailyWage ? Number(dailyWage) : null;
    const resolvedHourly = overtimeWage ? Number(overtimeWage) : autoHourlyRate;
    const resolvedQuota = unlimitedQuota ? null : quota ? Number(quota) : null;

    setBusyAction('create');
    try {
      if (repeatMode === 'daily') {
        await createShiftTemplate({
          title,
          planned_start_time: startTime,
          planned_end_time: endTime,
          daily_wage_tl: wageNum,
          overtime_hourly_wage_tl: resolvedHourly,
          quota: resolvedQuota,
          cancel_cutoff_time: cutoff,
          schedule_note: note,
        });
        toast.success('Her gün otomatik tekrarlayan sabit vardiya kaydedildi ve bugün için açıldı.');
      } else {
        await createShiftInstance({
          title,
          shift_date: shiftDate,
          planned_start_time: startTime,
          planned_end_time: endTime,
          daily_wage_tl: wageNum,
          overtime_hourly_wage_tl: resolvedHourly,
          quota: resolvedQuota,
          cancel_cutoff_time: cutoff,
          schedule_note: note,
        });
        toast.success('Tek seferlik vardiya açıldı.');
      }
      setSelectedDate(repeatMode === 'daily' ? todayIso : shiftDate);
      setSelectedShiftId('');
      setSelectedTemplateFillId('');
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Vardiya açılamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  function openEditModal() {
    if (!activeShift) return;
    setEditActualStart(activeShift.actual_start_time || activeShift.planned_start_time);
    setEditActualEnd(activeShift.actual_end_time || activeShift.planned_end_time);
    setEditWage(activeShift.daily_wage_tl ? String(activeShift.daily_wage_tl) : '');
    setEditOvertimeWage(
      activeShift.overtime_hourly_wage_tl ? String(activeShift.overtime_hourly_wage_tl) : '',
    );
    setEditNote(activeShift.schedule_note || '');
    setEditStatus(activeShift.status);
    setEditOpen(true);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!activeShift || busyAction) return;
    setBusyAction('edit');
    try {
      await updateShiftScheduleAndWage(activeShift.id, {
        actual_start_time: editActualStart || null,
        actual_end_time: editActualEnd || null,
        daily_wage_tl: editWage ? Number(editWage) : null,
        overtime_hourly_wage_tl: editOvertimeWage ? Number(editOvertimeWage) : null,
        schedule_note: editNote.trim() || null,
        status: editStatus,
      });
      toast.success('Vardiya saati ve yevmiye güncellendi.');
      setEditOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Vardiya güncellenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAttendancePatch(
    recordId: string,
    patch: Parameters<typeof updateAttendanceRecord>[1],
  ) {
    try {
      await updateAttendanceRecord(recordId, patch);
      toast.success('Puantaj kaydı güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Puantaj kaydı güncellenemedi.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Vardiya, Yoklama & Saat Puantajı</h1>
          <p className="mt-1 text-sm text-gray-600">
            Dinamik çalışma saatlerini (erken çıkış/mesai) ve günlük yevmiye TL tutarlarını yönetin,
            Excel puantajı indirin.
          </p>
        </div>
        {canManageConfig ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setParserOpen(true)}>
              <MessageSquareText className="h-5 w-5" />
              <span>WhatsApp Listesi Ayrıştır</span>
            </Button>
            <Button
              type="button"
              onClick={() => {
                setShiftDate(selectedDate);
                setSelectedTemplateFillId('');
                setCreateOpen(true);
              }}
            >
              <Plus className="h-5 w-5" />
              <span>Yeni Vardiya Aç</span>
            </Button>
          </div>
        ) : null}
      </div>

      {/* Görünüm Sekmeleri */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setPageTab('daily')}
          className={`min-h-[44px] cursor-pointer rounded-lg border px-4 text-sm font-semibold ${
            pageTab === 'daily' || !canManageSensitive
              ? 'border-slate-800 bg-slate-800 text-white'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
          }`}
        >
          Günlük Vardiya &amp; Yoklama
        </button>
        {canManageSensitive ? (
          <button
            type="button"
            onClick={() => setPageTab('accounting')}
            className={`min-h-[44px] cursor-pointer rounded-lg border px-4 text-sm font-semibold ${
              pageTab === 'accounting'
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Aylık Muhasebe &amp; Dönem Kilidi
          </button>
        ) : null}
      </div>

      {pageTab === 'daily' || !canManageSensitive ? (
        <>

      {/* Sabit Günlük Vardiya Şablonları (Açılır/Kapanır Kompakt Bar) */}
      {shiftTemplates.length > 0 ? (
        <Card className="border-dashed border-slate-300 bg-slate-50/70 p-3.5 sm:p-4">
          <button
            type="button"
            onClick={() => setTemplatesExpanded((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Repeat className="h-4 w-4 shrink-0 text-slate-700" />
              <h2 className="text-sm font-bold text-gray-900">
                Sabit Vardiya Şablonları
              </h2>
              <Badge tone="neutral">
                {shiftTemplates.filter((t) => t.is_active).length} aktif / {shiftTemplates.length}
              </Badge>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700">
              <span>{templatesExpanded ? 'Gizle' : 'Yönet'}</span>
              {templatesExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </button>

          {templatesExpanded ? (
            <div className="mt-3 space-y-2.5 border-t border-gray-200 pt-3">
              <p className="text-xs text-gray-600">
                Her gün otomatik vardiya açan şablonlardır. Şablonu kaldırmak için buradan silin;
                sadece bugün iş yoksa aşağıdaki günlük vardiyayı kapatın.
              </p>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {shiftTemplates.map((tpl) => {
                  const hrs = calculateShiftHours(tpl.planned_start_time, tpl.planned_end_time);
                  return (
                    <div
                      key={tpl.id}
                      className="flex flex-col justify-between gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-gray-900">
                          <span>{tpl.title}</span>
                          <Badge tone={tpl.is_active ? 'success' : 'neutral'}>
                            {tpl.is_active ? 'Her Gün Aktif' : 'Duraklatıldı'}
                          </Badge>
                        </div>
                        <div className="mt-0.5 text-gray-600">
                          {tpl.planned_start_time}–{tpl.planned_end_time} ({hrs} sa)
                          {tpl.daily_wage_tl ? ` • ${tpl.daily_wage_tl} TL` : ''}
                          {tpl.overtime_hourly_wage_tl ? ` (${tpl.overtime_hourly_wage_tl} TL/sa)` : ''}
                          {tpl.quota ? ` • Kota: ${tpl.quota}` : ' • Sınırsız'}
                        </div>
                      </div>
                      {canManageConfig ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={async () => {
                              if (busyAction) return;
                              setBusyAction(`tpl-toggle-${tpl.id}`);
                              try {
                                await toggleShiftTemplateActive(tpl.id, !tpl.is_active);
                                if (!tpl.is_active) {
                                  setSelectedDate(todayIso);
                                  setSelectedShiftId('');
                                }
                                toast.success(
                                  tpl.is_active
                                    ? 'Sabit vardiya duraklatıldı.'
                                    : 'Sabit vardiya aktifleştirildi ve bugün için kontrol edildi.',
                                );
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'İşlem başarısız.');
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            title={tpl.is_active ? 'Otomatik açılışı duraklat' : 'Otomatik açılışı başlat'}
                            className="inline-flex cursor-pointer items-center gap-1 rounded border border-gray-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {tpl.is_active ? (
                              <>
                                <PauseCircle className="h-3.5 w-3.5 text-amber-700" />
                                <span>Duraklat</span>
                              </>
                            ) : (
                              <>
                                <PlayCircle className="h-3.5 w-3.5 text-green-700" />
                                <span>Aktifleştir</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={async () => {
                              if (busyAction) return;
                              setBusyAction(`tpl-del-${tpl.id}`);
                              try {
                                await deleteShiftTemplate(tpl.id);
                                toast.success('Sabit vardiya şablonu silindi.');
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'Şablon silinemedi.');
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            title="Sabit şablonu tamamen sil"
                            className="inline-flex cursor-pointer items-center gap-1 rounded border border-red-200 bg-white px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Şablonu Sil</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Gün Bazlı Akıllı Vardiya Seçici */}
      <Card className="space-y-3 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedDate(shiftIsoDate(selectedDate, -1));
                setSelectedShiftId('');
              }}
              aria-label="Önceki gün"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="h-4 w-4 shrink-0 text-slate-700" />
                <span className="truncate text-sm font-bold text-gray-900 sm:text-base">
                  {formatTrDayLabel(selectedDate, todayIso)}
                </span>
                <Badge tone={dayShifts.length > 0 ? 'neutral' : 'warning'}>
                  {dayShifts.length} vardiya
                </Badge>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedDate(shiftIsoDate(selectedDate, 1));
                setSelectedShiftId('');
              }}
              aria-label="Sonraki gün"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: 'Dün', iso: yesterdayIso },
              { label: 'Bugün', iso: todayIso },
              { label: 'Yarın', iso: tomorrowIso },
            ].map((item) => (
              <button
                key={item.iso}
                type="button"
                onClick={() => {
                  setSelectedDate(item.iso);
                  setSelectedShiftId('');
                }}
                className={`min-h-[40px] cursor-pointer rounded-lg border px-3 text-xs font-semibold ${
                  selectedDate === item.iso
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {item.label}
              </button>
            ))}

            <input
              type="date"
              aria-label="Tarih seç"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDate(e.target.value);
                  setSelectedShiftId('');
                }
              }}
              className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-semibold text-gray-800"
            />

            {availableDates.length > 0 ? (
              <select
                aria-label="Kayıtlı günlere git"
                value={availableDates.includes(selectedDate) ? selectedDate : ''}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value);
                    setSelectedShiftId('');
                  }
                }}
                className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-2.5 text-xs font-semibold text-gray-800"
              >
                <option value="">Kayıtlı Günler ({availableDates.length})</option>
                {availableDates.map((d) => {
                  const count = shifts.filter((s) => s.shift_date === d).length;
                  return (
                    <option key={d} value={d}>
                      {d} ({count} vardiya)
                    </option>
                  );
                })}
              </select>
            ) : null}
          </div>
        </div>

        {dayShifts.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 border-t border-gray-200 pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {dayShifts.map((s) => {
              const isSelected = activeShift?.id === s.id;
              const start = s.actual_start_time || s.planned_start_time;
              const end = s.actual_end_time || s.planned_end_time;
              const phase = getShiftTimePhase(s);
              const pillBadge =
                s.status === 'locked'
                  ? { label: 'Kilitli', cls: 'bg-amber-50 text-amber-800' }
                  : s.status === 'closed'
                    ? { label: 'Kapalı', cls: 'bg-gray-200 text-gray-700' }
                    : phase === 'ended'
                      ? { label: 'Tamamlandı', cls: 'bg-gray-200 text-gray-700' }
                      : phase === 'in_progress'
                        ? { label: 'Devam Ediyor', cls: 'bg-green-100 text-green-800' }
                        : null;
              const comingCount = attendance.filter(
                (a) => a.shift_instance_id === s.id && a.intent_status === 'coming',
              ).length;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedShiftId(s.id)}
                  className={`flex min-h-[52px] cursor-pointer flex-col justify-center rounded-lg border px-3.5 py-2 text-left transition-colors ${
                    isSelected
                      ? 'border-slate-800 bg-slate-800 text-white'
                      : 'border-gray-200 bg-gray-50 text-gray-800 hover:bg-gray-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold">{s.title}</span>
                    {pillBadge ? (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                          isSelected ? 'bg-white/20 text-white' : pillBadge.cls
                        }`}
                      >
                        {pillBadge.label}
                      </span>
                    ) : null}
                  </div>
                  <div
                    className={`mt-0.5 text-xs ${isSelected ? 'text-slate-200' : 'text-gray-600'}`}
                  >
                    {start}–{end} • {comingCount} gelen
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-start justify-between gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3.5 py-3 text-sm text-gray-600 sm:flex-row sm:items-center">
            <span>Bu tarih için kayıtlı vardiya bulunmuyor.</span>
            <div className="flex flex-wrap gap-2">
              {availableDates.length > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setSelectedDate(availableDates[0]);
                    setSelectedShiftId('');
                  }}
                >
                  En Son Vardiya Gününe Git ({availableDates[0]})
                </Button>
              ) : null}
              {canManageConfig ? (
                <Button
                  type="button"
                  onClick={() => {
                    setRepeatMode('single');
                    setShiftDate(selectedDate);
                    setSelectedTemplateFillId('');
                    setCreateOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Bu Güne Vardiya Aç</span>
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </Card>

      {activeShift ? (
        <>
          <Card>
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-gray-900">{activeShift.title}</h2>
                  <Badge
                    tone={
                      activeShift.status === 'locked'
                        ? 'warning'
                        : activeShift.status === 'closed' || isEndedShift
                          ? 'neutral'
                          : 'success'
                    }
                  >
                    {activeShift.status === 'locked'
                      ? 'Dönem Kilitli'
                      : activeShift.status === 'closed'
                        ? 'Kapalı'
                        : isEndedShift
                          ? 'Tamamlandı'
                          : activeShiftPhase === 'in_progress'
                            ? 'Devam Ediyor'
                            : 'Açık'}
                  </Badge>
                  {canManageSensitive && activeShift.daily_wage_tl ? (
                    <Badge tone="neutral">Yevmiye: {activeShift.daily_wage_tl} TL</Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Clock className="h-4 w-4 text-gray-500" />
                    Güncel Saat:{' '}
                    <strong>
                      {activeShift.actual_start_time || activeShift.planned_start_time} –{' '}
                      {activeShift.actual_end_time || activeShift.planned_end_time}
                    </strong>
                  </span>
                  <span>
                    • {activeShift.quota ? `Kota: ${activeShift.quota} kişi` : 'Kota: Sınırsız'}
                  </span>
                  {canManageSensitive && activeShift.overtime_hourly_wage_tl ? (
                    <span>• Saatlik: {activeShift.overtime_hourly_wage_tl} TL/sa</span>
                  ) : null}
                </div>
                {activeShift.schedule_note ? (
                  <p className="rounded-md bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                    Bilgi Notu: {activeShift.schedule_note}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {canManageConfig && activeShift.status === 'open' && !isEndedShift ? (
                  <Button
                    type="button"
                    variant="danger"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('off-day');
                      try {
                        await markShiftOffDay(activeShift.id);
                        toast.success('Bu vardiya "Bugün İş Yok" olarak kapatıldı.');
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Vardiya kapatılamadı.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <CalendarOff className="h-4 w-4" />
                    <span>
                      {busyAction === 'off-day' ? 'Kapatılıyor...' : 'Bugün İş Yok (Kapat)'}
                    </span>
                  </Button>
                ) : canManageConfig && activeShift.status === 'closed' && !isEndedShift ? (
                  <Button
                    type="button"
                    variant="success"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('reopen');
                      try {
                        await reopenShift(activeShift.id);
                        toast.success('Vardiya yeniden açıldı; çalışanlar katılım bildirebilir.');
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Vardiya açılamadı.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <PlayCircle className="h-4 w-4" />
                    <span>
                      {busyAction === 'reopen' ? 'Açılıyor...' : 'Vardiyayı Yeniden Aç'}
                    </span>
                  </Button>
                ) : null}
                {canManageConfig && nextDayTargetShift && copyableToTomorrowCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('copy-tomorrow');
                      try {
                        const count = await copyComingWorkersToShift(
                          activeShift.id,
                          nextDayTargetShift.id,
                        );
                        toast.success(
                          `${count} çalışan ${nextDayTargetShift.shift_date} (${nextDayTargetShift.title}) vardiyasına Geliyorum olarak aktarıldı.`,
                        );
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Ekip yarına aktarılamadı.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <Repeat className="h-4 w-4" />
                    <span>
                      {busyAction === 'copy-tomorrow'
                        ? 'Aktarılıyor...'
                        : `Ekibi Yarına Aktar (${copyableToTomorrowCount})`}
                    </span>
                  </Button>
                ) : null}
                {canManageConfig ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={openEditModal}
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Saat & Yevmiye Güncelle</span>
                  </Button>
                ) : null}
                {canManageConfig && activeShift.status !== 'locked' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    title="Seçili vardiyayı onay alarak siler"
                    onClick={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 className="h-4 w-4 text-red-700" />
                    <span>{busyAction === 'delete-shift' ? 'Siliniyor...' : 'Vardiyayı Sil'}</span>
                  </Button>
                ) : null}
                {canManageSensitive ? (
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => {
                      exportPuantajExcel(activeFactory?.name || 'Fabrika', activeShift, shiftRecords);
                      toast.success('Puantaj Excel dosyası indirildi.');
                    }}
                  >
                    <Download className="h-4 w-4" />
                    <span>Puantaj Excel (.xlsx)</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div className="flex flex-wrap gap-2">
                {[
                  { k: 'all', l: `Tümü (${shiftRecords.length})` },
                  { k: 'coming', l: 'Geliyorum Diyenler' },
                  { k: 'waitlist', l: 'Yedek Liste' },
                  { k: 'late_cancelled', l: 'Geç İptaller' },
                  { k: 'not_coming', l: 'Gelmeyenler' },
                ].map((f) => (
                  <button
                    key={f.k}
                    type="button"
                    onClick={() => setFilterIntent(f.k)}
                    className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold ${
                      filterIntent === f.k
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-gray-300 bg-white text-gray-700'
                    }`}
                  >
                    {f.l}
                  </button>
                ))}
              </div>
              {canManageConfig && activeShift.status !== 'locked' && pendingComingCount > 0 ? (
                <Button
                  type="button"
                  variant="success"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    if (busyAction) return;
                    setBusyAction('bulk-approve');
                    try {
                      const count = await bulkApproveComingAttendance(
                        activeShift.id,
                        activeShiftHours > 0 ? activeShiftHours : null,
                        activeShift.daily_wage_tl,
                      );
                      toast.success(
                        `${count} çalışan toplu olarak Geldi onaylandı ve puantaja işlendi.`,
                      );
                    } catch (err) {
                      toast.error(
                        err instanceof Error ? err.message : 'Toplu onay tamamlanamadı.',
                      );
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {busyAction === 'bulk-approve'
                      ? 'Onaylanıyor...'
                      : `Bekleyen 'Geliyorum'ları Toplu Geldi Onayla (${pendingComingCount})`}
                  </span>
                </Button>
              ) : null}
            </div>

            <div className="relative mb-4">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-gray-400" />
              <input
                type="text"
                value={attendanceSearch}
                onChange={(e) => setAttendanceSearch(e.target.value)}
                placeholder="Çalışan adı, telefon, durak veya araç ara..."
                className="min-h-[44px] w-full rounded-lg border border-gray-300 bg-white pl-9 pr-9 text-sm text-gray-900 focus:border-slate-700 focus:outline-none"
              />
              {attendanceSearch ? (
                <button
                  type="button"
                  onClick={() => setAttendanceSearch('')}
                  aria-label="Aramayı temizle"
                  className="absolute right-3 top-3 cursor-pointer text-gray-400 hover:text-gray-600"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <th className="py-3 pr-3">Çalışan</th>
                    <th className="py-3 pr-3">Durak & Servis</th>
                    <th className="py-3 pr-3">Beyan (Niyet)</th>
                    <th className="py-3 pr-3">Gerçek Yoklama</th>
                    <th className="py-3 pr-3">Saat</th>
                    {canManageSensitive ? <th className="py-3">Yevmiye (TL)</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleRecords.map((rec) => {
                    const badge = intentBadgeMap[rec.intent_status];
                    const isLocked = activeShift.status === 'locked';
                    const relWarning = reliabilityMap.get(rec.worker_id);
                    return (
                      <tr key={rec.id}>
                        <td className="py-3 pr-3">
                          <div className="font-bold text-gray-900">{rec.worker_name}</div>
                          <div className="mt-0.5">
                            <PhoneLink phone={rec.worker_phone} />
                          </div>
                          {relWarning?.warningLabel ? (
                            <div className="mt-1">
                              <Badge tone={relWarning.warningLevel === 'danger' ? 'danger' : 'warning'}>
                                {relWarning.warningLabel}
                              </Badge>
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-gray-800">{rec.stop_name || '—'}</div>
                          <select
                            disabled={isLocked}
                            value={rec.assigned_shuttle_route_id || ''}
                            onChange={(e) =>
                              handleAttendancePatch(rec.id, {
                                assigned_shuttle_route_id: e.target.value || null,
                              })
                            }
                            className="mt-1 min-h-[36px] rounded border border-gray-300 bg-white px-2 text-xs"
                          >
                            <option value="">Servis Seçilmedi</option>
                            {shuttleRoutes.map((sr) => (
                              <option key={sr.id} value={sr.id}>
                                {sr.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                            {rec.boarding_status === 'boarded' ? (
                              <Badge tone="success">Şoför: Aldı</Badge>
                            ) : rec.boarding_status === 'no_show' ? (
                              <Badge tone="danger">Şoför: Binmedi</Badge>
                            ) : null}
                          </div>
                          {rec.intent_reason ? (
                            <div className="mt-1 text-xs text-gray-500">{rec.intent_reason}</div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            disabled={isLocked}
                            value={rec.actual_status}
                            onChange={(e) => {
                              const nextStatus = e.target.value as ActualAttendanceStatus;
                              handleAttendancePatch(rec.id, {
                                actual_status: nextStatus,
                                worked_hours:
                                  nextStatus === 'present'
                                    ? rec.worked_hours ??
                                      (activeShiftHours > 0 ? activeShiftHours : null)
                                    : nextStatus === 'half_day' && activeShiftHours > 0
                                      ? Math.round((activeShiftHours / 2) * 100) / 100
                                      : nextStatus === 'absent'
                                        ? 0
                                        : rec.worked_hours,
                                calculated_wage_tl:
                                  nextStatus === 'present'
                                    ? rec.calculated_wage_tl ?? activeShift.daily_wage_tl
                                    : nextStatus === 'half_day' && activeShift.daily_wage_tl
                                      ? Math.round(activeShift.daily_wage_tl / 2)
                                      : nextStatus === 'absent'
                                        ? 0
                                        : rec.calculated_wage_tl,
                              });
                            }}
                            className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-semibold"
                          >
                            <option value="pending">Bekliyor</option>
                            <option value="present">Geldi</option>
                            <option value="absent">Gelmedi (No-Show)</option>
                            <option value="half_day">Yarım Gün</option>
                            <option value="late">Geç Kaldı</option>
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <input
                            type="number"
                            step="0.5"
                            disabled={isLocked}
                            value={rec.worked_hours ?? ''}
                            onChange={(e) =>
                              handleAttendancePatch(rec.id, {
                                worked_hours: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder={activeShiftHours > 0 ? String(activeShiftHours) : ''}
                            className="min-h-[40px] w-20 rounded-lg border border-gray-300 px-2 text-sm"
                          />
                        </td>
                        {canManageSensitive ? (
                          <td className="py-3">
                            <input
                              type="number"
                              disabled={isLocked}
                              value={rec.calculated_wage_tl ?? ''}
                              onChange={(e) =>
                                handleAttendancePatch(rec.id, {
                                  calculated_wage_tl: e.target.value ? Number(e.target.value) : null,
                                })
                              }
                              placeholder={
                                activeShift.daily_wage_tl ? String(activeShift.daily_wage_tl) : ''
                              }
                              className="min-h-[40px] w-24 rounded-lg border border-gray-300 px-2 text-sm font-semibold"
                            />
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                  {visibleRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManageSensitive ? 6 : 5}
                        className="py-6 text-center text-sm text-gray-500"
                      >
                        {attendanceSearch.trim()
                          ? 'Aramanızla eşleşen çalışan bulunamadı.'
                          : 'Bu filtrede kayıt bulunmuyor.'}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
        </>
      ) : (
        <div className="space-y-4">
          <Card className="space-y-3">
            {orgSchedule ? (
              <div className="flex flex-col justify-between gap-2 border-b border-gray-200 pb-3 sm:flex-row sm:items-center">
                <div className="text-xs font-semibold text-gray-700">
                  Ödeme Planı: <span className="text-gray-900">{formatPaymentScheduleSummary(orgSchedule)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickPayPeriods.map((p) => {
                    const isSelected = p.startDate === accStartDate && p.endDate === accEndDate;
                    const isBatchPaid = paymentBatches.some(
                      (b) =>
                        b.status === 'paid' &&
                        b.period_start === p.startDate &&
                        b.period_end === p.endDate,
                    );
                    return (
                      <button
                        key={`${p.startDate}-${p.endDate}`}
                        type="button"
                        onClick={() => {
                          setAccStartDate(p.startDate);
                          setAccEndDate(p.endDate);
                        }}
                        className={`min-h-[36px] cursor-pointer rounded-lg border px-2.5 text-xs font-semibold ${
                          isSelected
                            ? 'border-slate-800 bg-slate-800 text-white'
                            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {p.label} ({p.payLabel})
                        {isBatchPaid ? ' ✓ Ödendi' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div className="flex flex-wrap items-end gap-3">
                <Input
                  label="Başlangıç Tarihi"
                  type="date"
                  value={accStartDate}
                  onChange={(e) => setAccStartDate(e.target.value)}
                />
                <Input
                  label="Bitiş Tarihi"
                  type="date"
                  value={accEndDate}
                  onChange={(e) => setAccEndDate(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAccStartDate(monthStartIso);
                      setAccEndDate(todayIso);
                    }}
                    className="min-h-[40px] cursor-pointer rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Bu Ay
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(Date.now() - 6 * 86_400_000);
                      setAccStartDate(d.toISOString().slice(0, 10));
                      setAccEndDate(todayIso);
                    }}
                    className="min-h-[40px] cursor-pointer rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    Son 7 Gün
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {canLockPeriod && rangeUnlockedCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('lock-range');
                      try {
                        const count = await lockShiftsInRange(accStartDate, accEndDate, true);
                        toast.success(
                          `${count} vardiya dönemi kilitlendi; puantajlar düzenlemeye kapatıldı.`,
                        );
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Dönem kilitlenemedi.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <Lock className="h-4 w-4 text-amber-700" />
                    <span>
                      {busyAction === 'lock-range'
                        ? 'Kilitleniyor...'
                        : `Dönemi Kilitle (${rangeUnlockedCount})`}
                    </span>
                  </Button>
                ) : null}

                {canLockPeriod && rangeLockedCount > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('unlock-range');
                      try {
                        const count = await lockShiftsInRange(accStartDate, accEndDate, false);
                        toast.success(`${count} vardiyanın dönem kilidi açıldı.`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Kilit açılamadı.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <Unlock className="h-4 w-4 text-green-700" />
                    <span>
                      {busyAction === 'unlock-range'
                        ? 'Açılıyor...'
                        : `Kilidi Aç (${rangeLockedCount})`}
                    </span>
                  </Button>
                ) : !canLockPeriod && rangeLockedCount > 0 ? (
                  <Badge tone="warning">Dönem Kilidi Yetkisi: İK Firma Sahibi</Badge>
                ) : null}

                {currentPaidBatch ? (
                  <Badge tone="success">
                    Ödendi ({new Date(currentPaidBatch.paid_at).toLocaleDateString('tr-TR')})
                  </Badge>
                ) : null}

                {canLockPeriod && (rangeShifts.length > 0 || currentPaidBatch) ? (
                  <Button
                    type="button"
                    variant={currentPaidBatch ? 'secondary' : 'success'}
                    disabled={busyAction !== null}
                    onClick={async () => {
                      if (busyAction) return;
                      setBusyAction('mark-paid');
                      try {
                        const nextPaid = !currentPaidBatch;
                        await markPaymentBatch({
                          period_start: accStartDate,
                          period_end: accEndDate,
                          expected_pay_date: matchingPeriod?.payDate || accEndDate,
                          total_wage_tl: rangeTotalWage,
                          worker_count: accountingRows.length,
                          paid: nextPaid,
                        });
                        toast.success(
                          nextPaid
                            ? `${accStartDate} – ${accEndDate} dönemi ÖDENDİ olarak işaretlendi.`
                            : 'Ödeme işareti kaldırıldı.',
                        );
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Ödeme durumu güncellenemedi.');
                      } finally {
                        setBusyAction(null);
                      }
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {busyAction === 'mark-paid'
                        ? 'Kaydediliyor...'
                        : currentPaidBatch
                          ? 'Ödeme İşaretini Kaldır'
                          : 'Dönemi Ödendi İşaretle'}
                    </span>
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="primary"
                  disabled={accountingRows.length === 0}
                  onClick={() => {
                    exportMonthlyAccountingExcel(
                      activeFactory?.name || 'Fabrika',
                      accStartDate,
                      accEndDate,
                      accountingRows,
                    );
                    toast.success('Muhasebe özet Excel dosyası indirildi.');
                  }}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Muhasebe Excel (.xlsx)</span>
                </Button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card>
              <div className="text-xs font-semibold text-gray-500">Vardiya Sayısı</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">{rangeShifts.length}</div>
              <div className="text-xs text-gray-500">{rangeLockedCount} dönem kilitli</div>
            </Card>
            <Card>
              <div className="text-xs font-semibold text-gray-500">Puantajdaki Kişi</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">{accountingRows.length}</div>
            </Card>
            <Card>
              <div className="text-xs font-semibold text-gray-500">Toplam Saat</div>
              <div className="mt-1 text-2xl font-bold text-gray-900">
                {Math.round(rangeTotalHours * 10) / 10} sa
              </div>
            </Card>
            <Card>
              <div className="text-xs font-semibold text-gray-500">Toplam Hakediş</div>
              <div className="mt-1 text-2xl font-bold text-emerald-700">
                {rangeTotalWage.toLocaleString('tr-TR')} TL
              </div>
            </Card>
          </div>

          <Card>
            {accountingRows.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">
                Seçilen tarih aralığında puantaj veya yoklama kaydı bulunamadı.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                      <th className="py-3 pr-3">Çalışan</th>
                      <th className="py-3 pr-3">Banka / IBAN</th>
                      <th className="py-3 pr-3">Geldi / Yarım</th>
                      <th className="py-3 pr-3">Gelmedi / Geç İptal</th>
                      <th className="py-3 pr-3">Toplam Saat</th>
                      <th className="py-3 text-right">Toplam Hakediş</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {accountingRows.map((row) => (
                      <tr key={row.workerId}>
                        <td className="py-3 pr-3">
                          <div className="font-bold text-gray-900">{row.workerName}</div>
                          <div className="mt-0.5">
                            <PhoneLink phone={row.workerPhone} />
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-gray-700">
                          {row.workerBankName || row.workerIban ? (
                            <div>
                              <div className="font-semibold text-gray-900">
                                {row.workerBankName || 'Banka'}
                              </div>
                              {row.workerIban ? (
                                <div className="font-mono text-[11px] text-gray-600">
                                  {formatTrIbanDisplay(row.workerIban)}
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-gray-400">Gizli / Eklenmedi</span>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-xs font-semibold text-gray-800">
                          {row.presentDays} gün{row.halfDays > 0 ? ` + ${row.halfDays} yarım` : ''}
                        </td>
                        <td className="py-3 pr-3 text-xs text-gray-600">
                          {row.absentDays} gelmedi • {row.lateCancelCount} geç iptal
                        </td>
                        <td className="py-3 pr-3 font-semibold text-gray-900">
                          {Math.round(row.totalHours * 100) / 100} sa
                          {row.totalOvertimeHours > 0
                            ? ` (+${Math.round(row.totalOvertimeHours * 100) / 100} mesai)`
                            : ''}
                        </td>
                        <td className="py-3 text-right font-bold text-emerald-700">
                          {row.totalWageTl.toLocaleString('tr-TR')} TL
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      <HrWhatsAppParserModal
        open={parserOpen}
        onClose={() => setParserOpen(false)}
        shifts={shifts}
        defaultShiftId={activeShift?.id || ''}
        stops={stops}
        memberships={memberships}
        onImportToShift={bulkMarkComingFromParser}
      />

      <Modal
        open={createOpen}
        title="Yeni Vardiya Aç"
        onClose={() => {
          setSelectedTemplateFillId('');
          setCreateOpen(false);
        }}
      >
        <form onSubmit={handleCreateShift} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setRepeatMode('daily')}
              className={`min-h-[42px] cursor-pointer rounded-lg border px-3 text-sm font-semibold ${
                repeatMode === 'daily'
                  ? 'border-slate-800 bg-slate-800 text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Her Gün (Sabit Vardiya)
            </button>
            <button
              type="button"
              onClick={() => setRepeatMode('single')}
              className={`min-h-[42px] cursor-pointer rounded-lg border px-3 text-sm font-semibold ${
                repeatMode === 'single'
                  ? 'border-slate-800 bg-slate-800 text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Tek Seferlik (Özel Tarih)
            </button>
          </div>

          {shiftTemplates.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-bold text-gray-700">
                Kayıtlı Şablondan Hızlı Doldur (Opsiyonel)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {shiftTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplateToForm(tpl.id)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors ${
                      selectedTemplateFillId === tpl.id
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    <span>{tpl.title}</span>
                    <span
                      className={`ml-1.5 ${selectedTemplateFillId === tpl.id ? 'text-slate-200' : 'text-gray-500'}`}
                    >
                      ({tpl.planned_start_time}–{tpl.planned_end_time}
                      {!tpl.is_active ? ' • Duraklatıldı' : ''})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <Input label="Vardiya Adı" value={title} onChange={(e) => setTitle(e.target.value)} required />

          <div className="grid grid-cols-2 gap-3">
            {repeatMode === 'single' ? (
              <Input
                label="Tarih"
                type="date"
                value={shiftDate}
                onChange={(e) => setShiftDate(e.target.value)}
                required
              />
            ) : (
              <div className="flex flex-col justify-end rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
                <span className="font-semibold text-gray-900">Her Gün Tekrarlar</span>
                <span>Bugün için hemen açılır; iş yoksa kapatabilirsiniz.</span>
              </div>
            )}
            <Input
              label="İptal Son Saati"
              type="time"
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Başlangıç Saati"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
            <Input
              label="Bitiş Saati"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>

          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
            <span>Hesaplanan Vardiya Süresi:</span>
            <strong>{shiftHours > 0 ? `${shiftHours} saat` : '—'}</strong>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label="Yevmiye (TL)"
              type="number"
              value={dailyWage}
              onChange={(e) => setDailyWage(e.target.value)}
            />
            <div>
              <Input
                label="Saatlik (Opsiyonel)"
                type="number"
                step="0.5"
                placeholder={autoHourlyRate ? `Oto: ${autoHourlyRate}` : 'Otomatik'}
                value={overtimeWage}
                onChange={(e) => setOvertimeWage(e.target.value)}
              />
              {autoHourlyRate ? (
                <p className="mt-1 text-[11px] text-gray-500">
                  Boşsa otomatik: {autoHourlyRate} TL/sa
                </p>
              ) : null}
            </div>
            <div>
              <Input
                label="Kota (Kişi)"
                type="number"
                disabled={unlimitedQuota}
                placeholder="Sınırsız"
                value={unlimitedQuota ? '' : quota}
                onChange={(e) => setQuota(e.target.value)}
              />
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-gray-700">
                <input
                  type="checkbox"
                  checked={unlimitedQuota}
                  onChange={(e) => setUnlimitedQuota(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300"
                />
                <span>Sınırsız Kota</span>
              </label>
            </div>
          </div>

          <Input
            label="Çalışana Not (Opsiyonel)"
            placeholder="Örn. Bugün 18:30 erken çıkış"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button type="submit" fullWidth disabled={busyAction === 'create'}>
            {busyAction === 'create'
              ? 'Kaydediliyor...'
              : repeatMode === 'daily'
                ? 'Sabit Vardiyayı Kaydet & Aç'
                : 'Vardiyayı Aç'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={editOpen}
        title="Dinamik Saat, Yevmiye & Dönem Durumu"
        onClose={() => setEditOpen(false)}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Güncel Başlangıç"
              type="time"
              value={editActualStart}
              onChange={(e) => setEditActualStart(e.target.value)}
            />
            <Input
              label="Güncel Bitiş (Erken Çıkış / Mesai)"
              type="time"
              value={editActualEnd}
              onChange={(e) => setEditActualEnd(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Günlük Yevmiye (TL)"
              type="number"
              value={editWage}
              onChange={(e) => setEditWage(e.target.value)}
            />
            <div>
              <Input
                label="Saatlik / Mesai (Opsiyonel)"
                type="number"
                step="0.5"
                placeholder={editAutoHourlyRate ? `Oto: ${editAutoHourlyRate}` : 'Otomatik'}
                value={editOvertimeWage}
                onChange={(e) => setEditOvertimeWage(e.target.value)}
              />
              {editAutoHourlyRate ? (
                <p className="mt-1 text-[11px] text-gray-500">
                  Boşsa otomatik: {editAutoHourlyRate} TL/sa
                </p>
              ) : null}
            </div>
          </div>
          <Input
            label="Çalışan Ekranında Görünecek Not"
            placeholder="Örn. 10:00–18:30 erken çıkış uygulanacaktır."
            value={editNote}
            onChange={(e) => setEditNote(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Vardiya / Dönem Durumu</label>
            <select
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as ShiftStatus)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="open">Açık</option>
              <option value="closed">Katılıma Kapalı</option>
              <option value="locked">Dönem Kilitli (Puantaj Düzenlenemez)</option>
            </select>
          </div>
          <Button type="submit" fullWidth disabled={busyAction === 'edit'}>
            {busyAction === 'edit' ? 'Güncelleniyor...' : 'Güncelle ve Çalışana Yansıt'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={deleteConfirmOpen && Boolean(activeShift)}
        title="Vardiyayı Silmeyi Onayla"
        onClose={() => setDeleteConfirmOpen(false)}
      >
        {activeShift ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-900">
              <div className="font-bold">
                {activeShift.shift_date} • {activeShift.title} (
                {activeShift.actual_start_time || activeShift.planned_start_time}–
                {activeShift.actual_end_time || activeShift.planned_end_time})
              </div>
              <p className="mt-1.5 text-xs leading-relaxed">
                Bu vardiya kaydı kalıcı olarak silinecektir.
                {shiftRecords.length > 0
                  ? ` Bu vardiyaya ait ${shiftRecords.length} adet yoklama/puantaj kaydı da silinir.`
                  : ''}
              </p>
              {activeShift.template_id ? (
                <p className="mt-1.5 text-xs font-semibold">
                  Not: Sabit vardiya şablonunuz silinmez; sadece bu tarihteki vardiya kaldırılır ve
                  bugün/yarın yeniden otomatik açılmaz.
                </p>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={busyAction === 'delete-shift'}
                onClick={() => setDeleteConfirmOpen(false)}
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                variant="danger"
                fullWidth
                disabled={busyAction === 'delete-shift'}
                onClick={async () => {
                  if (busyAction) return;
                  setBusyAction('delete-shift');
                  try {
                    await deleteShiftInstance(activeShift.id);
                    setDeleteConfirmOpen(false);
                    setSelectedShiftId('');
                    toast.success('Vardiya silindi.');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Vardiya silinemedi.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                <span>{busyAction === 'delete-shift' ? 'Siliniyor...' : 'Evet, Vardiyayı Sil'}</span>
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
