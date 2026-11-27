import * as XLSX from 'xlsx';
import type { AttendanceRecord, ShiftInstance, ShuttleRoute } from '@/types/database';

export interface ShuttlePassengerRow {
  workerName: string;
  workerPhone: string | null;
  stopName: string;
  pickupTime: string;
  stopOrder: number;
}

export function buildShuttlePassengers(
  route: ShuttleRoute,
  comingRecords: AttendanceRecord[],
): ShuttlePassengerRow[] {
  const stopOrderMap = new Map(
    route.stops.map((s) => [s.stop_slug, { order: s.stop_order, time: s.pickup_time || '--:--', name: s.stop_name }]),
  );

  const passengers = comingRecords.filter((rec) => {
    if (rec.intent_status !== 'coming') return false;
    if (rec.assigned_shuttle_route_id) return rec.assigned_shuttle_route_id === route.id;
    return rec.stop_slug ? stopOrderMap.has(rec.stop_slug) : false;
  });

  return passengers
    .map((rec) => {
      const stopMeta = rec.stop_slug ? stopOrderMap.get(rec.stop_slug) : undefined;
      return {
        workerName: rec.worker_name,
        workerPhone: rec.worker_phone,
        stopName: stopMeta?.name || rec.stop_name || 'Durak Belirtilmedi',
        pickupTime: stopMeta?.time || '--:--',
        stopOrder: stopMeta?.order ?? 999,
      };
    })
    .sort((a, b) => a.stopOrder - b.stopOrder || a.workerName.localeCompare(b.workerName, 'tr'));
}

export function formatShuttleWhatsAppText(
  factoryName: string,
  shift: ShiftInstance | undefined,
  route: ShuttleRoute,
  rows: ShuttlePassengerRow[],
): string {
  const shiftHours = shift
    ? `${shift.actual_start_time || shift.planned_start_time}–${shift.actual_end_time || shift.planned_end_time}`
    : '';
  const header = [
    `*${factoryName}*${shift ? ` | ${shift.shift_date} (${shiftHours})` : ''}`,
    `Servis: *${route.name}*${route.plate_number ? ` (${route.plate_number})` : ''}`,
    `Kapasite: ${rows.length} / ${route.capacity} kişi`,
    route.driver_name ? `Şoför: ${route.driver_name}${route.driver_phone ? ` (${route.driver_phone})` : ''}` : '',
    '------------------------------',
  ]
    .filter(Boolean)
    .join('\n');

  if (rows.length === 0) {
    return `${header}\nHenüz bu araca atanmış yolcu yok.`;
  }

  const body = rows
    .map(
      (r, idx) =>
        `${idx + 1}. [${r.pickupTime}] ${r.stopName} — ${r.workerName}${r.workerPhone ? ` (${r.workerPhone})` : ''}`,
    )
    .join('\n');

  return `${header}\n${body}`;
}

export function exportShuttleExcel(
  factoryName: string,
  shiftDate: string,
  route: ShuttleRoute,
  rows: ShuttlePassengerRow[],
): void {
  const sheetRows = rows.map((r, idx) => ({
    'Sıra': idx + 1,
    'Alış Saati': r.pickupTime,
    'Durak': r.stopName,
    'Ad Soyad': r.workerName,
    'Telefon': r.workerPhone || '-',
    'Araç': `${route.name} (${route.plate_number || 'Plakasız'})`,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 36 },
    { wch: 24 },
    { wch: 16 },
    { wch: 28 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Servis Listesi');
  const safeName = `${factoryName}_${route.name}_${shiftDate}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);
  XLSX.writeFile(wb, `${safeName}.xlsx`);
}

const actualStatusLabels: Record<AttendanceRecord['actual_status'], string> = {
  pending: 'Bekliyor',
  present: 'Geldi',
  absent: 'Gelmedi',
  half_day: 'Yarım Gün',
  late: 'Geç Kaldı',
};

const intentLabels: Record<AttendanceRecord['intent_status'], string> = {
  coming: 'Geliyorum Dedi',
  not_coming: 'Gelmiyorum Dedi',
  waitlist: 'Yedek Liste',
  late_cancelled: 'Geç İptal',
  no_response: 'Yanıt Yok',
};

export function exportPuantajExcel(
  factoryName: string,
  shift: ShiftInstance,
  records: AttendanceRecord[],
): void {
  const start = shift.actual_start_time || shift.planned_start_time;
  const end = shift.actual_end_time || shift.planned_end_time;

  const sheetRows = records.map((r, idx) => ({
    'Sıra': idx + 1,
    'Ad Soyad': r.worker_name,
    'Telefon': r.worker_phone || '-',
    'Durak': r.stop_name || '-',
    'Vardiya Tarihi': shift.shift_date,
    'Vardiya Saati': `${start} - ${end}`,
    'Katılım Beyanı': intentLabels[r.intent_status],
    'Gerçek Durum': actualStatusLabels[r.actual_status],
    'Giriş Saati': r.worked_start_time || '-',
    'Çıkış Saati': r.worked_end_time || '-',
    'Toplam Saat': r.worked_hours ?? 0,
    'Fazla Mesai (Saat)': r.overtime_hours ?? 0,
    'Günlük Yevmiye / Hakediş (TL)': r.calculated_wage_tl ?? 0,
    'İK Notu': r.hr_note || '',
  }));

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 15 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
    { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Puantaj');
  const safeName = `Puantaj_${factoryName}_${shift.shift_date}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);
  XLSX.writeFile(wb, `${safeName}.xlsx`);
}
