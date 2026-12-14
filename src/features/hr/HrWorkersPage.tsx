import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  UserMinus,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { SearchableStopSelect } from '@/components/ui/SearchableStopSelect';
import { useToast } from '@/components/ui/Toast';
import { useHr, type DocsChecklist } from '@/features/hr/HrContext';
import { formatTrIbanDisplay, getWorker30DayReliabilityMap } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS, getSignedDocumentUrl } from '@/lib/documentUtils';
import { logKvkkAudit } from '@/lib/kvkkAudit';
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
    reviewWorkerMemberships,
  } = useHr();

  const [query, setQuery] = useState('');
  const [viewFilter, setViewFilter] = useState<'active' | 'pending' | 'risky' | 'blacklisted'>(
    'active',
  );
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);
  const [rejectAllConfirmOpen, setRejectAllConfirmOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<HrWorkerMembership | null>(null);
  const [inspectMember, setInspectMember] = useState<HrWorkerMembership | null>(null);
  const [docBusyId, setDocBusyId] = useState<string | null>(null);

  const reliabilityMap = getWorker30DayReliabilityMap(shifts, attendance);
  const activeMemberships = memberships.filter((m) => m.status === 'active');
  const pendingMemberships = memberships.filter((m) => m.status === 'pending_approval');
  const blacklistedMemberships = memberships.filter((m) => m.status === 'blacklisted');
  const riskyWorkerCount = activeMemberships.filter(
    (m) => (reliabilityMap.get(m.worker_id)?.warningLevel ?? 'none') !== 'none',
  ).length;

  const baseList =
    viewFilter === 'pending'
      ? pendingMemberships
      : viewFilter === 'blacklisted'
        ? blacklistedMemberships
        : viewFilter === 'risky'
          ? activeMemberships.filter(
              (m) => (reliabilityMap.get(m.worker_id)?.warningLevel ?? 'none') !== 'none',
            )
          : activeMemberships;

  const normQ = trNormalize(query);
  const filtered = baseList.filter((m) => {
    if (!normQ) return true;
    const stopName = stops.find((s) => s.slug === m.primary_stop_slug)?.canonical_name || '';
    return trNormalize(`${m.worker_name} ${m.worker_phone || ''} ${stopName}`).includes(normQ);
  });

  async function handleOpenDocNewTab(doc: WorkerDocument) {
    if (docBusyId) return;
    setDocBusyId(`open-${doc.id}`);
    try {
      const url = await getSignedDocumentUrl(doc);
      logKvkkAudit({
        hrOrgId: inspectMember?.hr_org_id ?? null,
        targetWorkerId: doc.worker_id,
        action: 'view_document',
        resourceType: 'worker_documents',
        resourceId: doc.id,
        metadata: { doc_type: doc.doc_type, file_name: doc.file_name },
      });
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
      logKvkkAudit({
        hrOrgId: inspectMember?.hr_org_id ?? null,
        targetWorkerId: doc.worker_id,
        action: 'download_document',
        resourceType: 'worker_documents',
        resourceId: doc.id,
        metadata: { doc_type: doc.doc_type, file_name: doc.file_name },
      });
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
    actionKey?: string,
  ) {
    if (actionKey) {
      if (busyAction) return;
      setBusyAction(actionKey);
    }
    try {
      await updateWorkerMembership(membershipId, patch);
      toast.success(successText);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Çalışan bilgisi güncellenemedi.');
    } finally {
      if (actionKey) {
        setBusyAction(null);
      }
    }
  }

  const pendingIdSet = new Set(pendingMemberships.map((m) => m.id));
  const selectedPendingInView = filtered
    .map((m) => m.id)
    .filter((id) => selectedPendingIds.includes(id) && pendingIdSet.has(id));
  const allFilteredPendingSelected =
    viewFilter === 'pending' &&
    filtered.length > 0 &&
    filtered.every((m) => selectedPendingIds.includes(m.id));

  async function handleReviewMemberships(
    ids: string[],
    action: 'approve' | 'reject',
    actionKey: string,
  ) {
    if (busyAction || ids.length === 0) return;
    setBusyAction(actionKey);
    try {
      const processed = await reviewWorkerMemberships(ids, action);
      setSelectedPendingIds((prev) => prev.filter((id) => !ids.includes(id)));
      setRejectAllConfirmOpen(false);
      toast.success(
        action === 'approve'
          ? `${processed || ids.length} çalışan onaylandı ve kadroya alındı.`
          : `${processed || ids.length} başvuru reddedildi.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Onay/red işlemi tamamlanamadı.');
    } finally {
      setBusyAction(null);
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
        <div className="mb-4 flex flex-col gap-2.5">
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
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setViewFilter('active')}
              className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                viewFilter === 'active'
                  ? 'border-slate-800 bg-slate-800 text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <span>Aktifler ({activeMemberships.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewFilter('pending')}
              className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                viewFilter === 'pending'
                  ? 'border-amber-600 bg-amber-600 text-white'
                  : pendingMemberships.length > 0
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>Onay Bekleyenler ({pendingMemberships.length})</span>
            </button>
            {riskyWorkerCount > 0 || viewFilter === 'risky' ? (
              <button
                type="button"
                onClick={() => setViewFilter('risky')}
                className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  viewFilter === 'risky'
                    ? 'border-amber-700 bg-amber-700 text-white'
                    : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                <ShieldAlert className="h-4 w-4" />
                <span>Riskli Çalışanlar ({riskyWorkerCount})</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setViewFilter('blacklisted')}
              className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                viewFilter === 'blacklisted'
                  ? 'border-red-700 bg-red-700 text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Ban className="h-4 w-4" />
              <span>Kara Liste ({blacklistedMemberships.length})</span>
            </button>
          </div>
        </div>

        {viewFilter === 'pending' && canManageConfig && pendingMemberships.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-amber-950">
              <input
                type="checkbox"
                checked={allFilteredPendingSelected}
                onChange={(e) => {
                  const viewIds = filtered.map((m) => m.id);
                  if (e.target.checked) {
                    setSelectedPendingIds((prev) => Array.from(new Set([...prev, ...viewIds])));
                  } else {
                    setSelectedPendingIds((prev) => prev.filter((id) => !viewIds.includes(id)));
                  }
                }}
                className="h-4 w-4 rounded border-amber-400"
              />
              <span>Görünenlerin Tümünü Seç ({filtered.length})</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null || selectedPendingInView.length === 0}
                onClick={() =>
                  handleReviewMemberships(selectedPendingInView, 'approve', 'bulk-approve')
                }
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {busyAction === 'bulk-approve'
                    ? 'Onaylanıyor...'
                    : `Seçilenleri Onayla (${selectedPendingInView.length})`}
                </span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null || selectedPendingInView.length === 0}
                onClick={() =>
                  handleReviewMemberships(selectedPendingInView, 'reject', 'bulk-reject')
                }
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                <span>
                  {busyAction === 'bulk-reject'
                    ? 'Reddediliyor...'
                    : `Seçilenleri Reddet (${selectedPendingInView.length})`}
                </span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => setRejectAllConfirmOpen(true)}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <XCircle className="h-4 w-4" />
                <span>Tümünü Reddet ({pendingMemberships.length})</span>
              </button>
            </div>
          </div>
        ) : null}

        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-sm text-gray-500">
              {normQ
                ? 'Aramanızla eşleşen çalışan bulunamadı.'
                : viewFilter === 'pending'
                  ? 'Onay bekleyen katılım başvurusu bulunmuyor.'
                  : viewFilter === 'blacklisted'
                    ? 'Kara listede çalışan bulunmuyor.'
                    : viewFilter === 'risky'
                      ? 'Son 30 günde risk uyarısı olan çalışan bulunmuyor.'
                      : 'Aktif çalışan bulunmuyor.'}
            </div>
          ) : null}
          {filtered.map((m) => {
            const missingDocs = CHECKLIST_KEYS.some((k) => !m.docs_checklist[k.key]);
            const reliability = m.reliability_score ?? 100;
            const reliability30d = reliabilityMap.get(m.worker_id);
            const isPending = m.status === 'pending_approval';
            const isSelected = selectedPendingIds.includes(m.id);

            return (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 lg:flex-row lg:items-center"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isPending && canManageConfig ? (
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedPendingIds((prev) =>
                              prev.includes(m.id) ? prev : [...prev, m.id],
                            );
                          } else {
                            setSelectedPendingIds((prev) => prev.filter((id) => id !== m.id));
                          }
                        }}
                        aria-label={`${m.worker_name} seç`}
                        className="h-4 w-4 rounded border-gray-300"
                      />
                    ) : null}
                    <span className="text-base font-bold text-gray-900">{m.worker_name}</span>
                    {isPending ? (
                      <Badge tone="warning">Onay Bekliyor</Badge>
                    ) : m.status === 'blacklisted' ? (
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

                {isPending ? (
                  <div className="flex flex-wrap items-center justify-end gap-2 lg:w-[320px]">
                    {canManageConfig ? (
                      <>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleReviewMemberships([m.id], 'approve', `approve-${m.id}`)
                          }
                          className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {busyAction === `approve-${m.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          <span>Onayla</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleReviewMemberships([m.id], 'reject', `reject-${m.id}`)
                          }
                          className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {busyAction === `reject-${m.id}` ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <XCircle className="h-4 w-4" />
                          )}
                          <span>Reddet</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-medium text-gray-500">
                        Onay yetkisi İK yöneticisindedir.
                      </span>
                    )}
                  </div>
                ) : (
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

                    <SearchableStopSelect
                      stops={stops}
                      value={m.primary_stop_slug || null}
                      onChange={(slug) =>
                        handleUpdateMembership(
                          m.id,
                          { primary_stop_slug: slug },
                          'Biniş durağı güncellendi.',
                        )
                      }
                    />

                    <select
                      value={m.assigned_shuttle_route_id || ''}
                      onChange={(e) =>
                        handleUpdateMembership(
                          m.id,
                          { assigned_shuttle_route_id: e.target.value || null },
                          'Servis aracı ataması güncellendi.',
                        )
                      }
                      className={`min-h-[42px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm ${
                        canManageSensitive ? '' : 'sm:col-span-2'
                      }`}
                    >
                      <option value="">Servis Aracı Atanmadı</option>
                      {shuttleRoutes.map((sr) => (
                        <option key={sr.id} value={sr.id}>
                          {sr.name}
                        </option>
                      ))}
                    </select>

                    {canManageSensitive ? (
                      <button
                        type="button"
                        onClick={() => {
                          setInspectMember(m);
                          logKvkkAudit({
                            hrOrgId: m.hr_org_id,
                            targetWorkerId: m.worker_id,
                            action: 'view_sensitive_profile',
                            resourceType: 'hr_worker_memberships',
                            resourceId: m.id,
                          });
                        }}
                        className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100"
                      >
                        <FileText className="h-4 w-4" />
                        <span>Profil &amp; Belge</span>
                      </button>
                    ) : null}

                    {canManageConfig ? (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5 sm:col-span-2">
                        {m.status === 'blacklisted' ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              handleUpdateMembership(
                                m.id,
                                { status: 'active' },
                                `${m.worker_name} kara listeden çıkarıldı ve aktif kadroya alındı.`,
                                `status-${m.id}`,
                              )
                            }
                            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {busyAction === `status-${m.id}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {busyAction === `status-${m.id}`
                                ? 'İşleniyor...'
                                : 'Kara Listeden Çıkar'}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              handleUpdateMembership(
                                m.id,
                                { status: 'blacklisted' },
                                `${m.worker_name} kara listeye alındı.`,
                                `status-${m.id}`,
                              )
                            }
                            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {busyAction === `status-${m.id}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Ban className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {busyAction === `status-${m.id}` ? 'İşleniyor...' : 'Kara Listeye Al'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setRemoveTarget(m)}
                          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          <span>Kadrodan Çıkar</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Toplu Reddet Onayı */}
      <Modal
        open={rejectAllConfirmOpen}
        title="Tüm Başvuruları Reddet"
        onClose={() => {
          if (busyAction === 'reject-all') return;
          setRejectAllConfirmOpen(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-700">
            Onay bekleyen <strong>{pendingMemberships.length}</strong> çalışan başvurusunun tamamı
            reddedilecek. Bu işlem yalnızca bekleyen başvuruları kaldırır; aktif çalışanlar
            etkilenmez.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction !== null}
              onClick={() => setRejectAllConfirmOpen(false)}
            >
              Vazgeç
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busyAction !== null}
              onClick={() =>
                handleReviewMemberships(
                  pendingMemberships.map((m) => m.id),
                  'reject',
                  'reject-all',
                )
              }
            >
              {busyAction === 'reject-all' ? 'Reddediliyor...' : 'Evet, Tümünü Reddet'}
            </Button>
          </div>
        </div>
      </Modal>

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

      <Modal
        open={Boolean(removeTarget)}
        title="Çalışanı Kadrodan Çıkar"
        onClose={() => {
          if (!busyAction) setRemoveTarget(null);
        }}
      >
        {removeTarget ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-700">
              <strong>{removeTarget.worker_name}</strong> adlı çalışanı İK kadronuzdan çıkarmak
              istediğinize emin misiniz? Bu işlem sonrası çalışan sizin vardiyalarınıza beyan
              veremez; geçmiş puantaj ve yevmiye kayıtları korunur.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => setRemoveTarget(null)}
              >
                Vazgeç
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={busyAction !== null}
                onClick={async () => {
                  const target = removeTarget;
                  await handleUpdateMembership(
                    target.id,
                    { status: 'removed' },
                    `${target.worker_name} kadrodan çıkarıldı.`,
                    `remove-${target.id}`,
                  );
                  setRemoveTarget(null);
                }}
              >
                {busyAction === `remove-${removeTarget.id}` ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UserMinus className="h-4 w-4" />
                )}
                <span>
                  {busyAction === `remove-${removeTarget.id}`
                    ? 'Çıkarılıyor...'
                    : 'Evet, Kadrodan Çıkar'}
                </span>
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
