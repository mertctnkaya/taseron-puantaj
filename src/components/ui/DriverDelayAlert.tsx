import { AlertTriangle } from 'lucide-react';

function shiftHHMM(hhmm: string | null | undefined, addMinutes: number): string | null {
  if (!hhmm) return null;
  const parts = hhmm.split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  const total = (((h * 60 + m + addMinutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function formatUpdatedClock(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface DriverDelayAlertProps {
  delayMinutes?: number | null;
  note?: string | null;
  updatedAt?: string | null;
  baseTime?: string | null;
}

export function DriverDelayAlert({
  delayMinutes,
  note,
  updatedAt,
  baseTime,
}: DriverDelayAlertProps) {
  const delay = Number(delayMinutes || 0);
  if (delay <= 0) return null;

  const shifted = shiftHHMM(baseTime, delay);
  const updatedClock = formatUpdatedClock(updatedAt);

  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-bold">
          <span>Şoför Duyurusu: Servis +{delay} dk gecikmeli gelecek</span>
          {shifted ? (
            <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-xs font-extrabold text-amber-950">
              Tahmini yeni saat: {shifted}
            </span>
          ) : null}
        </div>
        {note || updatedClock ? (
          <div className="text-xs text-amber-900">
            {note ? <span>{note}</span> : null}
            {note && updatedClock ? <span> • </span> : null}
            {updatedClock ? <span>{updatedClock} bildirildi</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
