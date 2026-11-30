import { useEffect, useState } from 'react';
import { Check, Copy, FileText, Sparkles, UserCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { compareStopsByDistrict } from '@/lib/turkishSearch';
import {
  formatCleanWhatsAppList,
  parseWhatsAppList,
  type ParsedWhatsAppRow,
} from '@/lib/whatsappParser';
import type { HrWorkerMembership, MasterStop, ShiftInstance } from '@/types/database';

interface HrWhatsAppParserModalProps {
  open: boolean;
  onClose: () => void;
  shifts: ShiftInstance[];
  defaultShiftId: string;
  stops: MasterStop[];
  memberships: HrWorkerMembership[];
  onImportToShift: (
    shiftId: string,
    entries: Array<{ workerId: string; stopSlug: string | null }>,
  ) => Promise<number>;
}

const SAMPLE_LIST = `1. Hatice Nur Yılmaz - Cevizli Fırın
2. Ahmet Kaya (AVEME)
3. Mehmet Demir / GTÜ Köprü`;

export function HrWhatsAppParserModal({
  open,
  onClose,
  shifts,
  defaultShiftId,
  stops,
  memberships,
  onImportToShift,
}: HrWhatsAppParserModalProps) {
  const toast = useToast();
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<ParsedWhatsAppRow[]>([]);
  const [targetShiftId, setTargetShiftId] = useState(defaultShiftId || shifts[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (defaultShiftId) setTargetShiftId(defaultShiftId);
    else if (shifts[0]?.id) setTargetShiftId(shifts[0].id);
  }, [defaultShiftId, shifts]);

  const sortedStops = [...stops].sort(compareStopsByDistrict);

  function handleParse() {
    if (!rawText.trim()) {
      toast.warning('Lütfen önce WhatsApp metnini yapıştırın.');
      return;
    }
    const parsed = parseWhatsAppList(rawText, stops, memberships);
    setRows(parsed);
    const matchedCount = parsed.filter((r) => r.status === 'matched').length;
    toast.success(`${parsed.length} satır ayrıştırıldı (${matchedCount} kesin durak eşleşmesi).`);
  }

  function handleStopChange(rowId: string, nextSlug: string) {
    const found = stops.find((s) => s.slug === nextSlug) || null;
    setRows((prev) =>
      prev.map((r) =>
        r.id !== rowId
          ? r
          : {
              ...r,
              matchedStopSlug: found?.slug || null,
              matchedStopName: found?.canonical_name || null,
              status: found ? (found.is_ambiguous ? 'ambiguous' : 'matched') : 'unmatched',
            },
      ),
    );
  }

  function handleWorkerChange(rowId: string, workerId: string) {
    const found = memberships.find((m) => m.worker_id === workerId) || null;
    setRows((prev) =>
      prev.map((r) =>
        r.id !== rowId
          ? r
          : {
              ...r,
              matchedWorkerId: found?.worker_id || null,
              matchedWorkerName: found?.worker_name || null,
            },
      ),
    );
  }

  async function handleCopyClean() {
    const text = formatCleanWhatsAppList(rows);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Temizlenmiş liste panoya kopyalandı.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Metin kopyalanamadı.');
    }
  }

  async function handleImport() {
    if (busy || !targetShiftId) return;
    const importable = rows.filter((r) => Boolean(r.matchedWorkerId));
    if (importable.length === 0) {
      toast.warning('Vardiyaya aktarmak için kayıtlı çalışan eşleşmesi bulunamadı.');
      return;
    }
    setBusy(true);
    try {
      const count = await onImportToShift(
        targetShiftId,
        importable.map((r) => ({
          workerId: r.matchedWorkerId!,
          stopSlug: r.matchedStopSlug,
        })),
      );
      toast.success(`${count} kayıtlı çalışan seçili vardiyaya "Geliyorum" olarak aktarıldı.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aktarım başarısız.');
    } finally {
      setBusy(false);
    }
  }

  const matchedWorkerCount = rows.filter((r) => Boolean(r.matchedWorkerId)).length;

  return (
    <Modal
      open={open}
      title="WhatsApp Metni Yapıştır → Ayrıştır"
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <p className="text-xs text-gray-600">
          Eski WhatsApp gruplarından gelen karışık listeyi yapıştırın. Sistem durak takma adlarını
          (örn. <code>aveme</code>, <code>gtü</code>, <code>cevzili</code>) ve kayıtlı çalışanları
          otomatik eşleştirir.
        </p>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-semibold text-gray-800">WhatsApp Listesi</label>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_LIST)}
              className="cursor-pointer text-xs font-semibold text-slate-700 hover:underline"
            >
              Örnek Metin Doldur
            </button>
          </div>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="Örn.&#10;1. Ahmet Kaya - Cevizli Fırın&#10;2. Fatma Demir (AVEME)"
            className="w-full rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 focus:border-slate-700 focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={handleParse}>
              <Sparkles className="h-4 w-4" />
              <span>Metni Ayrıştır</span>
            </Button>
            {rows.length > 0 ? (
              <Button type="button" variant="secondary" onClick={handleCopyClean}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'Kopyalandı' : 'Temiz Metni Kopyala'}</span>
              </Button>
            ) : null}
          </div>
        </div>

        {rows.length > 0 ? (
          <div className="space-y-3">
            <div className="max-h-[280px] overflow-y-auto rounded-lg border border-gray-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-gray-50 text-[11px] uppercase text-gray-500">
                  <tr className="border-b border-gray-200">
                    <th className="p-2.5">Ham Satır / İsim</th>
                    <th className="p-2.5">Standart Durak</th>
                    <th className="p-2.5">Durum</th>
                    <th className="p-2.5">Kayıtlı Çalışan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="p-2.5">
                        <div className="font-bold text-gray-900">{r.rawName}</div>
                        {r.rawStop ? (
                          <div className="text-[11px] text-gray-500">Algılanan: {r.rawStop}</div>
                        ) : null}
                      </td>
                      <td className="p-2.5">
                        <select
                          value={r.matchedStopSlug || ''}
                          onChange={(e) => handleStopChange(r.id, e.target.value)}
                          className="min-h-[34px] max-w-[230px] rounded border border-gray-300 bg-white px-2 text-xs"
                        >
                          <option value="">Durak seçin...</option>
                          {sortedStops.map((st) => (
                            <option key={st.slug} value={st.slug}>
                              {st.canonical_name} ({st.district})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2.5">
                        <Badge
                          tone={
                            r.status === 'matched'
                              ? 'success'
                              : r.status === 'ambiguous'
                                ? 'warning'
                                : 'danger'
                          }
                        >
                          {r.status === 'matched'
                            ? 'Kesin'
                            : r.status === 'ambiguous'
                              ? 'Şubeyi Kontrol Et'
                              : 'Eşleşmedi'}
                        </Badge>
                      </td>
                      <td className="p-2.5">
                        <select
                          value={r.matchedWorkerId || ''}
                          onChange={(e) => handleWorkerChange(r.id, e.target.value)}
                          className="min-h-[34px] max-w-[200px] rounded border border-gray-300 bg-white px-2 text-xs"
                        >
                          <option value="">Sistemde Eşleşmedi</option>
                          {memberships
                            .filter((m) => m.status === 'active')
                            .map((m) => (
                              <option key={m.worker_id} value={m.worker_id}>
                                {m.worker_name}
                              </option>
                            ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {shifts.length > 0 ? (
              <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <FileText className="h-4 w-4 text-slate-700" />
                  <span className="font-semibold text-gray-800">Hedef Vardiya:</span>
                  <select
                    value={targetShiftId}
                    onChange={(e) => setTargetShiftId(e.target.value)}
                    className="min-h-[36px] rounded border border-gray-300 bg-white px-2 text-xs font-semibold"
                  >
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shift_date} • {s.title}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="success"
                  disabled={busy || matchedWorkerCount === 0}
                  onClick={handleImport}
                >
                  <UserCheck className="h-4 w-4" />
                  <span>
                    {busy
                      ? 'Aktarılıyor...'
                      : `Kayıtlı Çalışanları Aktar (${matchedWorkerCount})`}
                  </span>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
