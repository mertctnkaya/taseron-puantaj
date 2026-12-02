import { formatTrIbanDisplay } from '@/lib/bankUtils';
import { formatLocalPhone, toWhatsAppUrl } from '@/lib/phoneUtils';
import type { AttendanceRecord, ShiftInstance, ShuttleRoute } from '@/types/database';

type XlsxModule = typeof import('xlsx-js-style');
type XlsxWorkSheet = import('xlsx-js-style').WorkSheet;

let xlsxPromise: Promise<XlsxModule> | null = null;
function loadXlsx(): Promise<XlsxModule> {
  if (!xlsxPromise) {
    xlsxPromise = import('xlsx-js-style').then(
      (mod) => ((mod as unknown as { default?: XlsxModule }).default ?? mod) as XlsxModule,
    );
  }
  return xlsxPromise;
}

interface TableStyleOptions {
  rowCount: number;
  colCount: number;
  centeredCols: number[];
  phoneCol?: number;
  rawPhones?: Array<string | null | undefined>;
}

const THIN_GRID_BORDER = {
  top: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  left: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
  right: { style: 'thin' as const, color: { rgb: 'CBD5E1' } },
};

const HEADER_BORDER = {
  top: { style: 'thin' as const, color: { rgb: '0F172A' } },
  bottom: { style: 'medium' as const, color: { rgb: '0F172A' } },
  left: { style: 'thin' as const, color: { rgb: '334155' } },
  right: { style: 'thin' as const, color: { rgb: '334155' } },
};

function applyTableStyles(XLSX: XlsxModule, ws: XlsxWorkSheet, options: TableStyleOptions): void {
  const { rowCount, colCount, centeredCols, phoneCol, rawPhones } = options;
  const centeredSet = new Set(centeredCols);
  const rowsMeta: Array<{ hpt: number }> = [{ hpt: 28 }];

  for (let c = 0; c < colCount; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    const cell = ws[addr];
    if (!cell) continue;
    cell.s = {
      fill: { patternType: 'solid', fgColor: { rgb: '1E293B' } },
      font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      border: HEADER_BORDER,
    };
  }

  for (let r = 0; r < rowCount; r += 1) {
    const sheetRow = r + 1;
    const isAltRow = r % 2 === 1;
    const bgRgb = isAltRow ? 'F1F5F9' : 'FFFFFF';
    rowsMeta.push({ hpt: 22 });

    for (let c = 0; c < colCount; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: sheetRow, c });
      const cell = ws[addr];
      if (!cell) continue;

      const isPhoneCell = phoneCol === c && rawPhones;
      const waUrl = isPhoneCell ? toWhatsAppUrl(rawPhones[r]) : null;
      if (waUrl) {
        cell.l = { Target: waUrl, Tooltip: 'WhatsApp ile mesaj gönder' };
      }

      cell.s = {
        fill: { patternType: 'solid', fgColor: { rgb: bgRgb } },
        font: waUrl
          ? { name: 'Calibri', sz: 10.5, bold: true, underline: true, color: { rgb: '047857' } }
          : { name: 'Calibri', sz: 10.5, color: { rgb: '0F172A' } },
        alignment: {
          horizontal: centeredSet.has(c) ? 'center' : 'left',
          vertical: 'center',
        },
        border: THIN_GRID_BORDER,
      };
    }
  }

  ws['!rows'] = rowsMeta;
}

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
    route.driver_name
      ? `Şoför: ${route.driver_name}${route.driver_phone ? ` (${formatLocalPhone(route.driver_phone)})` : ''}`
      : '',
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
        `${idx + 1}. [${r.pickupTime}] ${r.stopName} — ${r.workerName}${r.workerPhone ? ` (${formatLocalPhone(r.workerPhone)})` : ''}`,
    )
    .join('\n');

  return `${header}\n${body}`;
}

export async function exportShuttleExcel(
  factoryName: string,
  shiftDate: string,
  route: ShuttleRoute,
  rows: ShuttlePassengerRow[],
): Promise<void> {
  const XLSX = await loadXlsx();
  const sheetRows = rows.map((r, idx) => ({
    'Sıra': idx + 1,
    'Alış Saati': r.pickupTime,
    'Durak': r.stopName,
    'Ad Soyad': r.workerName,
    'Telefon': formatLocalPhone(r.workerPhone) || '-',
    'Araç': `${route.name} (${route.plate_number || 'Plakasız'})`,
  }));

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 7 },
    { wch: 13 },
    { wch: 36 },
    { wch: 24 },
    { wch: 17 },
    { wch: 28 },
  ];
  applyTableStyles(XLSX, ws, {
    rowCount: sheetRows.length,
    colCount: 6,
    centeredCols: [0, 1, 4],
    phoneCol: 4,
    rawPhones: rows.map((r) => r.workerPhone),
  });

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

export async function exportPuantajExcel(
  factoryName: string,
  shift: ShiftInstance,
  records: AttendanceRecord[],
): Promise<void> {
  const XLSX = await loadXlsx();
  const start = shift.actual_start_time || shift.planned_start_time;
  const end = shift.actual_end_time || shift.planned_end_time;

  const sheetRows = records.map((r, idx) => ({
    'Sıra': idx + 1,
    'Ad Soyad': r.worker_name,
    'Telefon': formatLocalPhone(r.worker_phone) || '-',
    'Banka': r.worker_bank_name || '-',
    'IBAN': r.worker_iban ? formatTrIbanDisplay(r.worker_iban) : '-',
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
    { wch: 7 },
    { wch: 24 },
    { wch: 17 },
    { wch: 18 },
    { wch: 32 },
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
  applyTableStyles(XLSX, ws, {
    rowCount: sheetRows.length,
    colCount: 16,
    centeredCols: [0, 2, 6, 7, 10, 11, 12, 13],
    phoneCol: 2,
    rawPhones: records.map((r) => r.worker_phone),
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Puantaj');
  const safeName = `Puantaj_${factoryName}_${shift.shift_date}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);
  XLSX.writeFile(wb, `${safeName}.xlsx`);
}

export interface MonthlyAccountingRow {
  workerId: string;
  workerName: string;
  workerPhone: string | null;
  workerBankName: string | null;
  workerIban: string | null;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  lateCancelCount: number;
  totalHours: number;
  totalOvertimeHours: number;
  totalWageTl: number;
}

export async function exportMonthlyAccountingExcel(
  factoryName: string,
  startDate: string,
  endDate: string,
  rows: MonthlyAccountingRow[],
): Promise<void> {
  const XLSX = await loadXlsx();
  const sheetRows = rows.map((r, idx) => ({
    'Sıra': idx + 1,
    'Ad Soyad': r.workerName,
    'Telefon': formatLocalPhone(r.workerPhone) || '-',
    'Banka': r.workerBankName || '-',
    'IBAN': r.workerIban ? formatTrIbanDisplay(r.workerIban) : '-',
    'Geldi (Gün)': r.presentDays,
    'Yarım Gün': r.halfDays,
    'Gelmedi': r.absentDays,
    'Geç İptal': r.lateCancelCount,
    'Toplam Saat': Math.round(r.totalHours * 100) / 100,
    'Fazla Mesai (Saat)': Math.round(r.totalOvertimeHours * 100) / 100,
    'Toplam Hakediş (TL)': Math.round(r.totalWageTl * 100) / 100,
  }));

  const totals = rows.reduce(
    (acc, r) => ({
      present: acc.present + r.presentDays,
      half: acc.half + r.halfDays,
      absent: acc.absent + r.absentDays,
      lateCancel: acc.lateCancel + r.lateCancelCount,
      hours: acc.hours + r.totalHours,
      overtime: acc.overtime + r.totalOvertimeHours,
      wage: acc.wage + r.totalWageTl,
    }),
    { present: 0, half: 0, absent: 0, lateCancel: 0, hours: 0, overtime: 0, wage: 0 },
  );

  sheetRows.push({
    'Sıra': '' as unknown as number,
    'Ad Soyad': 'GENEL TOPLAM',
    'Telefon': '-',
    'Banka': '-',
    'IBAN': '-',
    'Geldi (Gün)': totals.present,
    'Yarım Gün': totals.half,
    'Gelmedi': totals.absent,
    'Geç İptal': totals.lateCancel,
    'Toplam Saat': Math.round(totals.hours * 100) / 100,
    'Fazla Mesai (Saat)': Math.round(totals.overtime * 100) / 100,
    'Toplam Hakediş (TL)': Math.round(totals.wage * 100) / 100,
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 17 },
    { wch: 18 },
    { wch: 32 },
    { wch: 12 },
    { wch: 11 },
    { wch: 10 },
    { wch: 11 },
    { wch: 13 },
    { wch: 18 },
    { wch: 20 },
  ];

  applyTableStyles(XLSX, ws, {
    rowCount: sheetRows.length,
    colCount: 12,
    centeredCols: [0, 2, 5, 6, 7, 8, 9, 10, 11],
    phoneCol: 2,
    rawPhones: [...rows.map((r) => r.workerPhone), null],
  });

  // Toplam satırını koyu vurgulu yap
  const totalRowIdx = sheetRows.length;
  for (let c = 0; c < 12; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: totalRowIdx, c });
    const cell = ws[addr];
    if (!cell || !cell.s) continue;
    cell.s = {
      ...cell.s,
      fill: { patternType: 'solid', fgColor: { rgb: 'E2E8F0' } },
      font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '0F172A' } },
    };
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Muhasebe Ozeti');
  const safeName = `Muhasebe_${factoryName}_${startDate}_${endDate}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  XLSX.writeFile(wb, `${safeName}.xlsx`);
}
