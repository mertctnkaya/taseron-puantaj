import { useState, type FormEvent } from 'react';
import { Clock, Download, Edit3, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useHr, type ActualAttendanceStatus } from '@/features/hr/HrContext';
import { exportPuantajExcel } from '@/lib/exportUtils';
import type { IntentStatus, ShiftStatus } from '@/types/database';

const intentBadgeMap: Record<IntentStatus, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  coming: { label: 'Geliyorum Dedi', tone: 'success' },
  not_coming: { label: 'Gelmiyorum', tone: 'neutral' },
  waitlist: { label: 'Yedek Liste', tone: 'warning' },
  late_cancelled: { label: 'Geç İptal', tone: 'danger' },
  no_response: { label: 'Yanıt Yok', tone: 'neutral' },
};

export function HrShiftsPage() {
  const {
    activeFactory,
    shifts,
    attendance,
    shuttleRoutes,
    canManageConfig,
    createShiftInstance,
    updateShiftScheduleAndWage,
    updateAttendanceRecord,
  } = useHr();

  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [filterIntent, setFilterIntent] = useState<string>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('Gündüz Vardiyası');
  const [shiftDate, setShiftDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('22:00');
  const [dailyWage, setDailyWage] = useState('1500');
  const [overtimeWage, setOvertimeWage] = useState('200');
  const [quota, setQuota] = useState('30');
  const [cutoff, setCutoff] = useState('20:30');
  const [note, setNote] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editActualStart, setEditActualStart] = useState('');
  const [editActualEnd, setEditActualEnd] = useState('');
  const [editWage, setEditWage] = useState('');
  const [editOvertimeWage, setEditOvertimeWage] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editStatus, setEditStatus] = useState<ShiftStatus>('open');

  const activeShift = shifts.find((s) => s.id === selectedShiftId) || shifts[0];
  const shiftRecords = attendance.filter((a) => a.shift_instance_id === activeShift?.id);
  const visibleRecords =
    filterIntent === 'all'
      ? shiftRecords
      : shiftRecords.filter((r) => r.intent_status === filterIntent);

  async function handleCreateShift(e: FormEvent) {
    e.preventDefault();
    await createShiftInstance({
      title,
      shift_date: shiftDate,
      planned_start_time: startTime,
      planned_end_time: endTime,
      daily_wage_tl: dailyWage ? Number(dailyWage) : null,
      overtime_hourly_wage_tl: overtimeWage ? Number(overtimeWage) : null,
      quota: quota ? Number(quota) : null,
      cancel_cutoff_time: cutoff,
      schedule_note: note,
    });
    setCreateOpen(false);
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
    if (!activeShift) return;
    await updateShiftScheduleAndWage(activeShift.id, {
      actual_start_time: editActualStart || null,
      actual_end_time: editActualEnd || null,
      daily_wage_tl: editWage ? Number(editWage) : null,
      overtime_hourly_wage_tl: editOvertimeWage ? Number(editOvertimeWage) : null,
      schedule_note: editNote.trim() || null,
      status: editStatus,
    });
    setEditOpen(false);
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
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-5 w-5" />
            <span>Yeni Vardiya Aç</span>
          </Button>
        ) : null}
      </div>

      {/* Vardiya Seçici */}
      <div className="flex flex-wrap gap-2">
        {shifts.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSelectedShiftId(s.id)}
            className={`min-h-[44px] rounded-lg border px-4 text-sm font-semibold ${
              activeShift?.id === s.id
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {s.shift_date} • {s.title}
          </button>
        ))}
      </div>

      {activeShift ? (
        <>
          <Card>
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-gray-900">{activeShift.title}</h2>
                  <Badge tone={activeShift.status === 'locked' ? 'warning' : 'success'}>
                    {activeShift.status === 'locked'
                      ? 'Dönem Kilitli'
                      : activeShift.status === 'closed'
                        ? 'Kapalı'
                        : 'Açık'}
                  </Badge>
                  {activeShift.daily_wage_tl ? (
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
                  {activeShift.quota ? <span>• Kota: {activeShift.quota} kişi</span> : null}
                </div>
                {activeShift.schedule_note ? (
                  <p className="rounded-md bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                    Bilgi Notu: {activeShift.schedule_note}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {canManageConfig ? (
                  <Button type="button" variant="secondary" onClick={openEditModal}>
                    <Edit3 className="h-4 w-4" />
                    <span>Saat & Yevmiye Güncelle</span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="primary"
                  onClick={() =>
                    exportPuantajExcel(activeFactory?.name || 'Fabrika', activeShift, shiftRecords)
                  }
                >
                  <Download className="h-4 w-4" />
                  <span>Puantaj Excel (.xlsx)</span>
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap gap-2">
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

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <th className="py-3 pr-3">Çalışan</th>
                    <th className="py-3 pr-3">Durak & Servis</th>
                    <th className="py-3 pr-3">Beyan (Niyet)</th>
                    <th className="py-3 pr-3">Gerçek Yoklama</th>
                    <th className="py-3 pr-3">Saat</th>
                    <th className="py-3">Yevmiye (TL)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleRecords.map((rec) => {
                    const badge = intentBadgeMap[rec.intent_status];
                    const isLocked = activeShift.status === 'locked';
                    return (
                      <tr key={rec.id}>
                        <td className="py-3 pr-3">
                          <div className="font-bold text-gray-900">{rec.worker_name}</div>
                          <div className="font-mono text-xs text-gray-500">
                            {rec.worker_phone || '-'}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-gray-800">{rec.stop_name || '—'}</div>
                          <select
                            disabled={isLocked}
                            value={rec.assigned_shuttle_route_id || ''}
                            onChange={(e) =>
                              updateAttendanceRecord(rec.id, {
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
                          <Badge tone={badge.tone}>{badge.label}</Badge>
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
                              updateAttendanceRecord(rec.id, {
                                actual_status: nextStatus,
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
                              updateAttendanceRecord(rec.id, {
                                worked_hours: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="8.5"
                            className="min-h-[40px] w-20 rounded-lg border border-gray-300 px-2 text-sm"
                          />
                        </td>
                        <td className="py-3">
                          <input
                            type="number"
                            disabled={isLocked}
                            value={rec.calculated_wage_tl ?? ''}
                            onChange={(e) =>
                              updateAttendanceRecord(rec.id, {
                                calculated_wage_tl: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="1500"
                            className="min-h-[40px] w-24 rounded-lg border border-gray-300 px-2 text-sm font-semibold"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      <Modal open={createOpen} title="Yeni Vardiya Aç" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateShift} className="space-y-4">
          <Input label="Vardiya Adı" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Tarih" type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} required />
            <Input label="İptal Son Saati" type="time" value={cutoff} onChange={(e) => setCutoff(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Başlangıç Saati" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            <Input label="Bitiş Saati" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input label="Yevmiye (TL)" type="number" value={dailyWage} onChange={(e) => setDailyWage(e.target.value)} />
            <Input label="Mesai (TL/sa)" type="number" value={overtimeWage} onChange={(e) => setOvertimeWage(e.target.value)} />
            <Input label="Kota (Kişi)" type="number" value={quota} onChange={(e) => setQuota(e.target.value)} />
          </div>
          <Input
            label="Çalışana Not (Opsiyonel)"
            placeholder="Örn. Bugün 18:30 erken çıkış"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button type="submit" fullWidth>
            Vardiyayı Aç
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
            <Input
              label="Mesai Ücreti (TL/sa)"
              type="number"
              value={editOvertimeWage}
              onChange={(e) => setEditOvertimeWage(e.target.value)}
            />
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
          <Button type="submit" fullWidth>
            Güncelle ve Çalışana Yansıt
          </Button>
        </form>
      </Modal>
    </div>
  );
}
