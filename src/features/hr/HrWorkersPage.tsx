import { useState } from 'react';
import { Ban, Copy, Download, ExternalLink, FileText, Search, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useHr, type DocsChecklist } from '@/features/hr/HrContext';
import { formatTrIbanDisplay, getWorker30DayReliabilityMap } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS, getSignedDocumentUrl } from '@/lib/documentUtils';
import { trNormalize } from '@/lib/turkishSearch';
import type { HrWorkerMembership, WorkerDocument } from '@/types/database';

const CHECKLIST_KEYS: Array<{ key: keyof DocsChecklist; label: string }> = [
  { key: 'kimlik', label: 'Kimlik' },
  { key: 'sgk', label: 'SGK' },
  { key: 'isg', label: 'İSG' },
  { key: 'saglik', label: 'Sağlık' },
];

export function HrWorkersPage() {
  const toast = useToast();
  const {
    memberships,
    workspaces,
    stops,
    shuttleRoutes,
    shifts,
    attendance,
    documents,
    canManageSensitive,
    canManageConfig,
    updateWorkerMembership,
  } = useHr();

  const [query, setQuery] = useState('');
  const [riskOnly, setRiskOnly] = useState(false);
  const [inspectMember, setInspectMember] = useState<HrWorkerMembership | null>(null);
  const [docBusyId, setDocBusyId] = useState<string | null>(null);

  const reliabilityMap = getWorker30DayReliabilityMap(shifts, attendance);
  const riskyWorkerCount = memberships.filter(
    (m) => (reliabilityMap.get(m.worker_id)?.warningLevel ?? 'none') !== 'none',
  ).length;

  const normQ = trNormalize(query);
  const filtered = memberships.filter((m) => {
    if (riskOnly && (reliabilityMap.get(m.worker_id)?.warningLevel ?? 'none') === 'none') {
      return false;
    }
    if (!normQ) return true;
    const stopName = stops.find((s) => s.slug === m.primary_stop_slug)?.canonical_name || '';
    return trNormalize(`${m.worker_name} ${m.worker_phone || ''} ${stopName}`).includes(normQ);
  });

  async function handleOpenDocNewTab(doc: WorkerDocument) {
    if (docBusyId) return;
    setDocBusyId(`open-${doc.id}`);
    try {
      const url = await getSignedDocumentUrl(doc);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Belge açılamadı.');
    } finally {
      setDocBusyId(null);
    }
  }

  async function handleDownloadDoc(doc: WorkerDocument) {
    if (docBusyId) return;
    setDocBusyId(`dl-${doc.id}`);
    try {
      const url = await getSignedDocumentUrl(doc);
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('fetch failed');
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = doc.file_name || 'belge';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(objectUrl);
      } catch {
        const link = document.createElement('a');
        link.href = url;
        link.download = doc.file_name || 'belge';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      toast.success('Belge indiriliyor.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Belge indirilemedi.');
    } finally {
      setDocBusyId(null);
    }
  }

  async function handleUpdateMembership(
    membershipId: string,
    patch: Parameters<typeof updateWorkerMembership>[1],
    successText: string,
  ) {
    try {
      await updateWorkerMembership(membershipId, patch);
      toast.success(successText);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Çalışan bilgisi güncellenemedi.');
    }
  }

  const memberDocs = inspectMember
    ? documents.filter((d) => d.worker_id === inspectMember.worker_id)
    : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Yevmiyeci Kadrosu & Evraklar</h1>
        <p className="mt-1 text-sm text-gray-600">
          Çalışanların fabrika atamasını, servis durağını, İSG/SGK onaylarını ve profil belgelerini
          yönetin.
        </p>
      </div>

      <Card>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Çalışan adı, telefon veya durak ara..."
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base"
            />
          </div>
          {riskyWorkerCount > 0 ? (
            <Button
              type="button"
              variant={riskOnly ? 'danger' : 'secondary'}
              onClick={() => setRiskOnly((v) => !v)}
            >
              <ShieldAlert className="h-4 w-4" />
              <span>Riskli Çalışanlar ({riskyWorkerCount})</span>
            </Button>
          ) : null}
        </div>

        <div className="space-y-3">
          {filtered.map((m) => {
            const missingDocs = CHECKLIST_KEYS.some((k) => !m.docs_checklist[k.key]);
            const reliability = m.reliability_score ?? 100;
            const reliability30d = reliabilityMap.get(m.worker_id);

            return (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 lg:flex-row lg:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-gray-900">{m.worker_name}</span>
                    {m.status === 'blacklisted' ? (
                      <Badge tone="danger">Kara Listede</Badge>
                    ) : (
                      <Badge tone={reliability >= 90 ? 'success' : 'warning'}>
                        Devam: %{reliability}
                      </Badge>
                    )}
                    {reliability30d?.warningLabel ? (
                      <Badge tone={reliability30d.warningLevel === 'danger' ? 'danger' : 'warning'}>
                        {reliability30d.warningLabel}
                      </Badge>
                    ) : null}
                    {missingDocs ? (
                      <Badge tone="warning">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>Eksik Evrak Bayrağı</span>
                      </Badge>
                    ) : (
                      <Badge tone="success">Evraklar Tam</Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <PhoneLink phone={m.worker_phone} />
                    {m.share_sensitive_data !== false && m.worker_bank_name ? (
                      <span className="text-xs text-gray-600">
                        • {m.worker_bank_name}
                        {m.worker_iban ? ` (${formatTrIbanDisplay(m.worker_iban)})` : ''}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {CHECKLIST_KEYS.map((item) => {
                      const checked = m.docs_checklist[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={!canManageConfig}
                          onClick={() =>
                            handleUpdateMembership(
                              m.id,
                              {
                                docs_checklist: {
                                  ...m.docs_checklist,
                                  [item.key]: !checked,
                                },
                              },
                              `${item.label} durumu güncellendi.`,
                            )
                          }
                          className={`min-h-[34px] rounded-md border px-2.5 text-xs font-semibold ${
                            checked
                              ? 'border-green-700 bg-green-50 text-green-800'
                              : 'border-gray-300 bg-white text-gray-500'
                          }`}
                        >
                          {checked ? '✓ ' : ''}
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[460px]">
                  <select
                    disabled={!canManageConfig}
                    value={m.assigned_workspace_id || ''}
                    onChange={(e) =>
                      handleUpdateMembership(
                        m.id,
                        { assigned_workspace_id: e.target.value || null },
                        'Fabrika ataması güncellendi.',
                      )
                    }
                    className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm"
                  >
                    <option value="">Fabrika Atanmadı</option>
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.factory?.name || ws.id}
                      </option>
                    ))}
                  </select>

                  <select
                    value={m.primary_stop_slug || ''}
                    onChange={(e) =>
                      handleUpdateMembership(
                        m.id,
                        { primary_stop_slug: e.target.value || null },
                        'Biniş durağı güncellendi.',
                      )
                    }
                    className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm"
                  >
                    <option value="">Durak Seçilmedi</option>
                    {stops.map((st) => (
                      <option key={st.slug} value={st.slug}>
                        {st.canonical_name} ({st.district})
                      </option>
                    ))}
                  </select>

                  <select
                    value={m.assigned_shuttle_route_id || ''}
                    onChange={(e) =>
                      handleUpdateMembership(
                        m.id,
                        { assigned_shuttle_route_id: e.target.value || null },
                        'Servis aracı ataması güncellendi.',
                      )
                    }
                    className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm"
                  >
                    <option value="">Servis Aracı Atanmadı</option>
                    {shuttleRoutes.map((sr) => (
                      <option key={sr.id} value={sr.id}>
                        {sr.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex gap-2">
                    {canManageSensitive ? (
                      <Button
                        type="button"
                        variant="secondary"
                        className="flex-1"
                        onClick={() => setInspectMember(m)}
                      >
                        <FileText className="h-4 w-4" />
                        <span>Profil & Belge</span>
                      </Button>
                    ) : null}
                    {canManageConfig ? (
                      <Button
                        type="button"
                        variant={m.status === 'blacklisted' ? 'success' : 'danger'}
                        onClick={() =>
                          handleUpdateMembership(
                            m.id,
                            { status: m.status === 'blacklisted' ? 'active' : 'blacklisted' },
                            m.status === 'blacklisted'
                              ? 'Çalışan kara listeden çıkarıldı.'
                              : 'Çalışan kara listeye alındı.',
                          )
                        }
                        title="Kara Liste İşlemi"
                      >
                        <Ban className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Çalışan Profil & Belge Okuyucu */}
      <Modal
        open={Boolean(inspectMember)}
        title={inspectMember ? `${inspectMember.worker_name} — Kimlik & Belgeler` : ''}
        onClose={() => {
          setInspectMember(null);
        }}
      >
        {inspectMember ? (
          <div className="space-y-4">
            {inspectMember.share_sensitive_data === false ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-900">
                Çalışan bu İK firması için T.C. Kimlik ve belge paylaşımını gizlemiştir.
              </div>
            ) : null}

            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5 text-sm">
              <div className="flex justify-between py-1">
                <span className="text-gray-600">T.C. Kimlik No:</span>
                <span className="font-mono font-bold text-gray-900">
                  {inspectMember.share_sensitive_data === false
                    ? 'Çalışan tarafından gizlendi'
                    : inspectMember.worker_tc_kimlik_no || 'Henüz eklenmedi'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-gray-600">Telefon:</span>
                <PhoneLink phone={inspectMember.worker_phone} />
              </div>
              <div className="flex justify-between py-1">
                <span className="text-gray-600">Banka Adı:</span>
                <span className="font-semibold text-gray-900">
                  {inspectMember.share_sensitive_data === false
                    ? 'Çalışan tarafından gizlendi'
                    : inspectMember.worker_bank_name || 'Henüz eklenmedi'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="text-gray-600">IBAN:</span>
                {inspectMember.share_sensitive_data === false ? (
                  <span className="font-semibold text-gray-900">Çalışan tarafından gizlendi</span>
                ) : inspectMember.worker_iban ? (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(inspectMember.worker_iban!);
                        toast.success('IBAN kopyalandı.');
                      } catch {
                        toast.error('IBAN kopyalanamadı.');
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 font-mono font-bold text-slate-800 hover:underline"
                  >
                    <span>{formatTrIbanDisplay(inspectMember.worker_iban)}</span>
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="font-semibold text-gray-500">Henüz eklenmedi</span>
                )}
              </div>
              <div className="flex justify-between py-1">
                <span className="text-gray-600">Geç İptal Sayısı:</span>
                <span className="font-semibold text-gray-900">
                  {inspectMember.late_cancel_count ?? 0}
                </span>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold text-gray-900">
                Yüklenen Belgeler ({inspectMember.share_sensitive_data === false ? 0 : memberDocs.length})
              </h3>
              {inspectMember.share_sensitive_data === false ? (
                <p className="text-sm text-amber-800">
                  Çalışan belge paylaşımını bu İK firması için kapattığı için belgeler görüntülenemez.
                </p>
              ) : memberDocs.length === 0 ? (
                <p className="text-sm text-gray-600">
                  Çalışan henüz profiline belge yüklememiş.
                </p>
              ) : (
                <div className="space-y-2">
                  {memberDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-gray-200 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-gray-900">
                          {DOC_TYPE_LABELS[doc.doc_type]}
                        </div>
                        <div className="truncate text-xs text-gray-500">{doc.file_name}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={docBusyId !== null}
                          onClick={() => handleOpenDocNewTab(doc)}
                        >
                          <ExternalLink className="h-4 w-4" />
                          <span>
                            {docBusyId === `open-${doc.id}` ? 'Açılıyor...' : 'Yeni Sekmede Aç'}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={docBusyId !== null}
                          onClick={() => handleDownloadDoc(doc)}
                        >
                          <Download className="h-4 w-4" />
                          <span>
                            {docBusyId === `dl-${doc.id}` ? 'İndiriliyor...' : 'İndir'}
                          </span>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
