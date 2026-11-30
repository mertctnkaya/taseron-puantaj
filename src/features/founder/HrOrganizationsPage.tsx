import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Link2, Plus, Settings2, Unlink } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';

type TabFilter = 'linked' | 'unlinked' | 'suspended';

export function HrOrganizationsPage() {
  const toast = useToast();
  const {
    hrOrgs,
    factories,
    links,
    createHrOrg,
    setHrOrgStatus,
    linkHrToFactory,
    unlinkHrFromFactory,
  } = useFounder();

  const [tab, setTab] = useState<TabFilter>('linked');
  const [createOpen, setCreateOpen] = useState(false);
  const [orgName, setOrgName] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [linkTargetOrgId, setLinkTargetOrgId] = useState<string | null>(null);
  const [selectedFactoryId, setSelectedFactoryId] = useState('');

  const activeLinkByOrg = (orgId: string) =>
    links.filter((l) => l.hr_org_id === orgId && l.is_active);

  const filteredOrgs = hrOrgs.filter((org) => {
    const orgLinks = activeLinkByOrg(org.id);
    if (tab === 'suspended') return org.status === 'suspended';
    if (tab === 'linked') return org.status !== 'suspended' && orgLinks.length > 0;
    return org.status !== 'suspended' && orgLinks.length === 0;
  });

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    try {
      const prefix =
        orgName
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 5) || 'IK';
      await createHrOrg({
        name: orgName,
        invite_code: inviteCode || `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`,
        status: 'pending',
      });
      toast.success('Yeni İK firması oluşturuldu.');
      setCreateOpen(false);
      setOrgName('');
      setInviteCode('');
      setTab('unlinked');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İK firması oluşturulamadı.');
    }
  }

  async function handleAssignFactory(e: FormEvent) {
    e.preventDefault();
    if (!linkTargetOrgId || !selectedFactoryId) return;
    try {
      await linkHrToFactory(linkTargetOrgId, selectedFactoryId);
      toast.success('İK firması fabrikaya bağlandı.');
      setLinkTargetOrgId(null);
      setSelectedFactoryId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fabrika bağlantısı kurulamadı.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">İK Firmaları ve Bağlantılar</h1>
          <p className="mt-1 text-sm text-gray-600">
            Fabrikalara bağlı, boşta (kayıt olmuş ama fabrikasız) veya askıya alınmış İK
            firmalarını yönetin.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-5 w-5" />
          <span>İK Firması Ekle</span>
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'linked' as const, label: 'Fabrikaya Bağlı İK’lar' },
          { key: 'unlinked' as const, label: 'Boşta / Fabrika Bekleyen' },
          { key: 'suspended' as const, label: 'Askıya Alınmış' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`min-h-[44px] rounded-lg border px-4 text-sm font-semibold ${
              tab === item.key
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {filteredOrgs.length === 0 ? (
        <EmptyState
          title="Bu kategoride İK firması bulunmuyor"
          description="Yeni İK firmaları kayıt olduğunda önce boşta listesine düşer, ardından fabrikalara bağlayabilirsiniz."
        />
      ) : (
        <div className="space-y-4">
          {filteredOrgs.map((org) => {
            const orgLinks = activeLinkByOrg(org.id);
            return (
              <Card key={org.id}>
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-gray-900">{org.name}</h2>
                      <Badge
                        tone={
                          org.status === 'active'
                            ? 'success'
                            : org.status === 'suspended'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {org.status === 'active'
                          ? 'Aktif'
                          : org.status === 'suspended'
                            ? 'Askıda'
                            : 'Fabrika Bekliyor'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-gray-600">
                      İK Davet Kodu:{' '}
                      <span className="rounded bg-gray-100 px-2 py-0.5 font-mono font-bold text-gray-900">
                        {org.invite_code}
                      </span>
                      <span className="ml-3 text-xs text-gray-500">
                        Ekip: <strong>{(org.members || []).length}</strong> üye
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/founder-console/hr-orgs/${org.id}`}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-slate-800 bg-slate-800 px-4 py-2.5 text-base font-semibold text-white transition-all duration-150 hover:bg-slate-900 hover:shadow-sm"
                    >
                      <Settings2 className="h-4 w-4" />
                      <span>Detay &amp; Yönetim</span>
                    </Link>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setLinkTargetOrgId(org.id);
                        setSelectedFactoryId(factories[0]?.id || '');
                      }}
                    >
                      <Link2 className="h-4 w-4" />
                      <span>Fabrikaya Bağla</span>
                    </Button>
                    <Button
                      type="button"
                      variant={org.status === 'suspended' ? 'success' : 'danger'}
                      onClick={async () => {
                        try {
                          const next = org.status === 'suspended' ? 'active' : 'suspended';
                          await setHrOrgStatus(org.id, next);
                          toast.success(
                            next === 'suspended'
                              ? 'İK firması askıya alındı.'
                              : 'İK firması aktif edildi.',
                          );
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Durum güncellenemedi.');
                        }
                      }}
                    >
                      {org.status === 'suspended' ? 'Askıyı Kaldır' : 'Askıya Al'}
                    </Button>
                  </div>
                </div>

                <div className="mt-4 border-t border-gray-100 pt-3">
                  <div className="mb-2 text-xs font-bold uppercase text-gray-500">
                    Bağlı Olduğu Fabrikalar ({orgLinks.length})
                  </div>
                  {orgLinks.length === 0 ? (
                    <p className="text-sm text-gray-500">Henüz hiçbir fabrikaya bağlı değil.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {orgLinks.map((lnk) => {
                        const fac = factories.find((f) => f.id === lnk.factory_id);
                        return (
                          <div
                            key={lnk.id}
                            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm font-medium text-gray-800"
                          >
                            <span>{fac ? `${fac.name} (${fac.code})` : lnk.factory_id}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await unlinkHrFromFactory(org.id, lnk.factory_id);
                                  toast.success('Fabrika bağlantısı kaldırıldı.');
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : 'Bağlantı kaldırılamadı.',
                                  );
                                }
                              }}
                              title="Bağlantıyı Kaldır"
                              className="rounded p-0.5 text-red-700 hover:bg-red-50 hover:text-red-900"
                            >
                              <Unlink className="h-4 w-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} title="Yeni İK Firması Oluştur" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateOrg} className="space-y-4">
          <Input
            label="İK / Taşeron Firma Adı"
            placeholder="Örn. Güngör İnsan Kaynakları"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            required
          />
          <Input
            label="İK Davet Kodu (Opsiyonel — boş bırakılırsa otomatik üretilir)"
            placeholder="GUNGOR-4100"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
          />
          <Button type="submit" fullWidth>
            İK Firmasını Oluştur
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(linkTargetOrgId)}
        title="İK Firmasını Fabrikaya Bağla"
        onClose={() => setLinkTargetOrgId(null)}
      >
        <form onSubmit={handleAssignFactory} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Fabrika Seçin</label>
            <select
              value={selectedFactoryId}
              onChange={(e) => setSelectedFactoryId(e.target.value)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
              required
            >
              {factories.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.name} ({fac.code})
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" fullWidth>
            Bağlantıyı Onayla
          </Button>
        </form>
      </Modal>
    </div>
  );
}
