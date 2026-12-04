import type { PaymentScheduleConfig } from '@/types/database';

export interface ComputedPayPeriod {
  startDate: string;
  endDate: string;
  payDate: string;
  label: string;
  payLabel: string;
}

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Pazartesi',
  2: 'Salı',
  3: 'Çarşamba',
  4: 'Perşembe',
  5: 'Cuma',
  6: 'Cumartesi',
  7: 'Pazar',
};

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function addDaysIso(iso: string, delta: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + delta);
  return toIsoDate(d);
}

function lastDayOfMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0, 12, 0, 0).getDate();
}

function makeClampedDateIso(year: number, monthIndex0: number, day: number): string {
  const d = new Date(year, monthIndex0, 1, 12, 0, 0);
  const maxDay = lastDayOfMonth(d.getFullYear(), d.getMonth());
  const clamped = Math.min(Math.max(1, day), maxDay);
  d.setDate(clamped);
  return toIsoDate(d);
}

export function formatShortTrDate(iso: string): string {
  const d = parseIsoDate(iso);
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(d);
}

function buildPeriodObject(startDate: string, endDate: string, payDate: string): ComputedPayPeriod {
  return {
    startDate,
    endDate,
    payDate,
    label: `${formatShortTrDate(startDate)} – ${formatShortTrDate(endDate)}`,
    payLabel: formatShortTrDate(payDate),
  };
}

/**
 * Ödeme günü dizisi ("2, 12, 22" gibi) metnini güvenli şekilde 1..31 arası sıralı diziye çevirir.
 */
export function parsePayoutDaysText(raw: string): number[] {
  const nums = raw
    .split(/[\s,;.-]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31);
  const unique = Array.from(new Set(nums)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [2, 12, 22];
}

export function getDefaultPaymentSchedule(): PaymentScheduleConfig {
  return {
    type: 'monthly_cycle',
    cycle_day: 1,
    weekly_payout_day: 5,
    payout_days: [2, 12, 22],
    cutoff_lag_days: 0,
  };
}

/**
 * Referans tarih etrafında ödeme dönemlerini kronolojik (eskiden yeniye) üretir.
 */
export function generatePaymentPeriods(
  config: PaymentScheduleConfig | null | undefined,
  referenceIso: string,
  lookbackMonths = 2,
  lookaheadMonths = 2,
): ComputedPayPeriod[] {
  const cfg = config || getDefaultPaymentSchedule();
  const ref = parseIsoDate(referenceIso);
  const lag = Math.max(0, Math.min(31, Number(cfg.cutoff_lag_days ?? 0)));

  if (cfg.type === 'monthly_cycle') {
    const cycleDay = Math.max(1, Math.min(28, Number(cfg.cycle_day ?? 1)));
    const periods: ComputedPayPeriod[] = [];
    for (let offset = -lookbackMonths; offset <= lookaheadMonths; offset += 1) {
      const startIso = makeClampedDateIso(ref.getFullYear(), ref.getMonth() + offset, cycleDay);
      const nextStartIso = makeClampedDateIso(
        ref.getFullYear(),
        ref.getMonth() + offset + 1,
        cycleDay,
      );
      const endIso = addDaysIso(nextStartIso, -1);
      const payDate = addDaysIso(nextStartIso, lag);
      periods.push(buildPeriodObject(startIso, endIso, payDate));
    }
    return periods;
  }

  if (cfg.type === 'biweekly') {
    const periods: ComputedPayPeriod[] = [];
    for (let offset = -lookbackMonths; offset <= lookaheadMonths; offset += 1) {
      const base = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
      const y = base.getFullYear();
      const m = base.getMonth();
      const maxDay = lastDayOfMonth(y, m);

      const p1Start = makeClampedDateIso(y, m, 1);
      const p1End = makeClampedDateIso(y, m, 15);
      const p1Pay = addDaysIso(p1End, lag);
      periods.push(buildPeriodObject(p1Start, p1End, p1Pay));

      const p2Start = makeClampedDateIso(y, m, 16);
      const p2End = makeClampedDateIso(y, m, maxDay);
      const p2Pay = addDaysIso(p2End, lag);
      periods.push(buildPeriodObject(p2Start, p2End, p2Pay));
    }
    return periods;
  }

  if (cfg.type === 'weekly') {
    const targetWeekday = Math.max(1, Math.min(7, Number(cfg.weekly_payout_day ?? 5)));
    // JS getDay(): 0=Paz, 1=Pzt..6=Cmt -> ISO: 1..7
    const refJsDay = ref.getDay();
    const refIsoDay = refJsDay === 0 ? 7 : refJsDay;
    const basePayDate = addDaysIso(referenceIso, targetWeekday - refIsoDay);

    const periods: ComputedPayPeriod[] = [];
    const totalWeeksBack = lookbackMonths * 5;
    const totalWeeksAhead = lookaheadMonths * 5;
    for (let w = -totalWeeksBack; w <= totalWeeksAhead; w += 1) {
      const payDate = addDaysIso(basePayDate, w * 7);
      const endIso = addDaysIso(payDate, -lag);
      const startIso = addDaysIso(endIso, -6);
      periods.push(buildPeriodObject(startIso, endIso, payDate));
    }
    return periods;
  }

  // 'multi_day' (örn. 2, 12, 22 + lag=2 gün -> 1-10'u 12'sinde, 11-20'si 22'sinde, 21-ay sonu 2'sinde)
  const payoutDays =
    cfg.payout_days && cfg.payout_days.length > 0
      ? [...cfg.payout_days].sort((a, b) => a - b)
      : [2, 12, 22];

  const payDates: string[] = [];
  for (let offset = -lookbackMonths - 1; offset <= lookaheadMonths + 1; offset += 1) {
    const base = new Date(ref.getFullYear(), ref.getMonth() + offset, 1, 12, 0, 0);
    for (const dayNum of payoutDays) {
      payDates.push(makeClampedDateIso(base.getFullYear(), base.getMonth(), dayNum));
    }
  }
  const uniquePayDates = Array.from(new Set(payDates)).sort();
  const periods: ComputedPayPeriod[] = [];
  for (let i = 1; i < uniquePayDates.length; i += 1) {
    const prevPayDate = uniquePayDates[i - 1];
    const currPayDate = uniquePayDates[i];
    const prevCutoffEnd = addDaysIso(prevPayDate, -lag);
    const currCutoffEnd = addDaysIso(currPayDate, -lag);
    const startIso = addDaysIso(prevCutoffEnd, 1);
    if (startIso <= currCutoffEnd) {
      periods.push(buildPeriodObject(startIso, currCutoffEnd, currPayDate));
    }
  }
  return periods;
}

/**
 * Verilen tarihin (YYYY-MM-DD) düştüğü ödeme dönemini döndürür.
 */
export function findPaymentPeriodForDate(
  config: PaymentScheduleConfig | null | undefined,
  workDateIso: string,
): ComputedPayPeriod | null {
  const periods = generatePaymentPeriods(config, workDateIso, 2, 2);
  return periods.find((p) => workDateIso >= p.startDate && workDateIso <= p.endDate) || null;
}

export function formatPaymentScheduleSummary(
  config: PaymentScheduleConfig | null | undefined,
): string {
  if (!config) return 'Tanımlı özel ödeme periyodu yok (Takvim ayı)';
  const lag = Math.max(0, Number(config.cutoff_lag_days ?? 0));
  if (config.type === 'monthly_cycle') {
    const day = config.cycle_day ?? 1;
    return lag > 0
      ? `Aylık (Ayın ${day}'inden sonraki ayın ${day}'ine • +${lag} gün ödeme)`
      : `Aylık (Ayın ${day}'inden sonraki ayın ${day}'ine)`;
  }
  if (config.type === 'biweekly') {
    return lag > 0
      ? `15 Günde Bir (1–15 / 16–Ay Sonu • +${lag} gün sonra ödeme)`
      : '15 Günde Bir (1–15 / 16–Ay Sonu)';
  }
  if (config.type === 'weekly') {
    const dayName = WEEKDAY_LABELS[config.weekly_payout_day ?? 5] || 'Cuma';
    return `Haftalık (Her ${dayName} ödeme • ${lag} gün kesim)`;
  }
  const daysStr = (config.payout_days || [2, 12, 22]).join(', ');
  return `Ayda ${(config.payout_days || [2, 12, 22]).length} Kez (Ayın ${daysStr}. günleri • ${lag} gün kesim)`;
}
