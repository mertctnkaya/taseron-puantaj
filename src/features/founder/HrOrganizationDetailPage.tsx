import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlink,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';
import { DOC_TYPE_LABELS } from '@/lib/documentUtils';
import type { DocType, HrRole } from '@/types/database';

const ROLE_LABELS: Record<HrRole, string> = {
  org_owner: 'Tam Yetkili Yönetici (Firma Sahibi)',
  hr_manager: 'İK Yöneticisi',
  field_supervisor: 'Saha Sorumlusu',
};

const ALL_DOC_TYPES: DocType[] = [
  'kimlik_on',
  'kimlik_arka',
  'adli_sicil',
  'nufus_kayit',
  'saglik_raporu',
  'isg_belgesi',
];

export function HrOrganizationDetailPage() {
  const { orgId = '' } = useParams();
  const toast = useToast();
  const {
    hrOrgs,
    factories,
    links,
    orgMemberships,
    loading,
    setHrOrgStatus,
    linkHrToFactory,
    unlinkHrFromFactory,
    updateHrOrgDetails,
    addHrOrgMember,
    updateHrOrgMemberRole,
    removeHrOrgMember,
  } = useFounder();

  const org = hrOrgs.find((o) => o.id === orgId) || null;
  const orgLinks = links.filter((l) => l.hr_org_id === orgId && l.is_active);
  const orgWorkers = orgMemberships.filter((m) => m.hr_org_id === orgId);

  const [nameInput, setNameInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [docTypes, setDocTypes] = useState<DocType[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberRole, setMemberRole] = useState<HrRole>('hr_manager');
  const [addingMember, setAddingMember] = useState(false);

  const [linkOpen, setLinkOpen] = useState(false);
  const [selectedFactoryId, setSelectedFactoryId] = useState('');

  useEffect(() => {
    if (!org) return;
    setNameInput(org.name);
    setCodeInput(org.invite_code);
    setDocTypes(org.requested_doc_types || []);
  }, [org?.id, org?.name, org?.invite_code, org?.requested_doc_types]);

  if (loading && !org) {
    return (
      <div className="py-12 text-center text-sm font-medium text-gray-500">
        İK firma detayları yükleniyor...
      </div>
    );
  }

  if (!org) {
    return (
      <div className="space-y-4">
        <Link
          to="/founder-console/hr-orgs"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>İK Firmalarına Dön</span>
        </Link>
        <EmptyState
          title="İK firması bulunamadı"
          description="Bu İK organizasyonu silinmiş veya erişilebilir değil."
        />
      </div>
    );
  }

  const members = org.members || [];

  function toggleDocType(dt: DocType) {
    setDocTypes((prev) => (prev.includes(dt) ? prev.filter((x) => x !== dt) : [...prev, dt]));
  }

  function generateCode() {
    const prefix =
      nameInput
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 5) || 'IK';
    setCodeInput(`${prefix}-${Math.floor(1000 + Math.random() * 9000)}`);
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(codeInput);
      toast.success('Davet kodu kopyalandı.');
    } catch {
      toast.error('Kod kopyalanamadı.');
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!org) return;
    setSavingSettings(true);
    try {
      await updateHrOrgDetails(org.id, {
        name: nameInput.trim(),
        invite_code: codeInput.trim().toUpperCase(),
        requested_doc_types: docTypes,
      });
      toast.success('İK firma ayarları güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!org) return;
    setAddingMember(true);
    try {
      await addHrOrgMember(org.id, {
        email: memberEmail.trim().toLowerCase(),
        phone: memberPhone.trim(),
        role: memberRole,
      });
      toast.success('Üye İK ekibine eklendi ve rolü atandı.');
      setAddMemberOpen(false);
      setMemberEmail('');
      setMemberPhone('');
      setMemberRole('hr_manager');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Üye eklenemedi.');
    } finally {
      setAddingMember(false);
    }
  }

  async function handleRoleChange(memberId: string, role: HrRole) {
    if (!org) return;
    try {
      await updateHrOrgMemberRole(org.id, memberId, role);
      toast.success(`Üye rolü "${ROLE_LABELS[role]}" olarak güncellendi.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rol güncellenemedi.');
    }
  }

  async function handleRemoveMember(memberId: string, memberName: string) {
    if (!org) return;
    try {
      await removeHrOrgMember(org.id, memberId);
      toast.success(`${memberName} İK ekibinden çıkarıldı.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Üye çıkarılamadı.');
    }
  }

  async function handleToggleStatus() {
    if (!org) return;
    const nextStatus = org.status === 'suspended' ? 'active' : 'suspended';
    try {
      await setHrOrgStatus(org.id, nextStatus);
      toast.success(
        nextStatus === 'suspended' ? 'İK firması askıya alındı.' : 'İK firması aktif edildi.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Durum güncellenemedi.');
    }
  }

  async function handleAssignFactory(e: FormEvent) {
    e.preventDefault();
    if (!org || !selectedFactoryId) return;
    try {
      await linkHrToFactory(org.id, selectedFactoryId);
      toast.success('Fabrika bağlantısı eklendi.');
      setLinkOpen(false);
      setSelectedFactoryId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fabrika bağlanamadı.');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <Link
          to="/founder-console/hr-orgs"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>İK Firmalarına Dön</span>
        </Link>

        <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-gray-900">{org.name}</h1>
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
              Ekip üyelerini ve rollerini yönetin, tam yetkili yönetici atayın veya firma
              ayarlarını düzenleyin.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={org.status === 'suspended' ? 'success' : 'danger'}
              onClick={handleToggleStatus}
            >
              {org.status === 'suspended' ? 'Askıyı Kaldır' : 'Askıya Al'}
            </Button>
          </div>
        </div>
      </div>

      {/* Özet Sayılar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card>
          <div className="text-xs font-semibold text-gray-500">Ekip Üyesi</div>
          <div className="mt-1 text-2xl font-bold text-gray-900">{members.length}</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold text-gray-500">Bağlı Fabrika</div>
          <div className="mt-1 text-2xl font-bold text-gray-900">{orgLinks.length}</div>
        </Card>
        <Card>
          <div className="text-xs font-semibold text-gray-500">Kayıtlı Yevmiyeci</div>
          <div className="mt-1 text-2xl font-bold text-gray-900">{orgWorkers.length}</div>
        </Card>
      </div>

      {/* 1. İK Ekip Üyeleri & Yetkilendirme */}
      <Card>
        <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-slate-700" />
              <h2 className="text-lg font-bold text-gray-900">İK Ekip Üyeleri & Yetkiler</h2>
            </div>
            <p className="mt-0.5 text-xs text-gray-600">
              <strong>Tam Yetkili Yönetici (Firma Sahibi)</strong> rolüne atadığınız kişi kendi
              panelinden ekip ekleyebilir, davet kodunu değiştirebilir ve tüm ayarları yönetebilir.
            </p>
          </div>
          <Button type="button" onClick={() => setAddMemberOpen(true)}>
            <UserPlus className="h-4 w-4" />
            <span>Üye Ekle</span>
          </Button>
        </div>

        {members.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-300 p-4 text-sm text-gray-600">
            Bu İK firmasına henüz üye atanmamış. Sağ üstten kayıtlı bir kullanıcının e-posta veya
            telefonunu girerek ekibe ekleyip tam yetkili atayabilirsiniz.
          </p>
        ) : (
          <div className="divide-y divide-gray-200">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-3 py-3.5 lg:flex-row lg:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-gray-900">{m.full_name || 'İK Üyesi'}</span>
                    <Badge tone={m.role === 'org_owner' ? 'success' : 'neutral'}>
                      {ROLE_LABELS[m.role]}
                    </Badge>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                    <span>{m.email || '-'}</span>
                    {m.phone ? <PhoneLink phone={m.phone} /> : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={m.role}
                    onChange={(e) => handleRoleChange(m.id, e.target.value as HrRole)}
                    aria-label={`${m.full_name || 'Üye'} rolü`}
                    className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-900"
                  >
                    <option value="org_owner">Tam Yetkili Yönetici (Firma Sahibi)</option>
                    <option value="hr_manager">İK Yöneticisi</option>
                    <option value="field_supervisor">Saha Sorumlusu</option>
                  </select>

                  {m.role !== 'org_owner' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleRoleChange(m.id, 'org_owner')}
                    >
                      <ShieldCheck className="h-4 w-4 text-green-700" />
                      <span>Tam Yetkili Yap</span>
                    </Button>
                  ) : null}

                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => handleRemoveMember(m.id, m.full_name || 'Üye')}
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Çıkar</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 2. Firma Ayarları */}
      <Card>
        <h2 className="mb-3 text-lg font-bold text-gray-900">
          İK Firma Ayarları (Ad, Davet Kodu & İstenen Belgeler)
        </h2>
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="İK / Taşeron Firma Adı"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              required
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-semibold text-gray-800">İK Davet Kodu</label>
              <div className="flex gap-2">
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  required
                  className="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white px-3.5 font-mono text-base font-bold text-gray-900"
                />
                <Button type="button" variant="secondary" onClick={generateCode} title="Yeni Kod">
                  <RefreshCw className="h-4 w-4" />
                </Button>
                <Button type="button" variant="secondary" onClick={handleCopyCode} title="Kopyala">
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-2 text-sm font-semibold text-gray-800">
              Çalışanlardan İstenecek Belgeler
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_DOC_TYPES.map((dt) => {
                const active = docTypes.includes(dt);
                return (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => toggleDocType(dt)}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-green-300 bg-green-50 text-green-900'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {active ? <Check className="h-4 w-4 text-green-700" /> : null}
                    <span>{DOC_TYPE_LABELS[dt]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <Button type="submit" disabled={savingSettings}>
              {savingSettings ? 'Kaydediliyor...' : 'Ayarları Kaydet'}
            </Button>
          </div>
        </form>
      </Card>

      {/* 3. Bağlı Fabrikalar */}
      <Card>
        <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <h2 className="text-lg font-bold text-gray-900">
            Bağlı Olduğu Fabrikalar ({orgLinks.length})
          </h2>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSelectedFactoryId(factories[0]?.id || '');
              setLinkOpen(true);
            }}
          >
            <Link2 className="h-4 w-4" />
            <span>Fabrikaya Bağla</span>
          </Button>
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
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-800"
                >
                  <span>{fac ? `${fac.name} (${fac.code})` : lnk.factory_id}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await unlinkHrFromFactory(org.id, lnk.factory_id);
                        toast.success('Fabrika bağlantısı kaldırıldı.');
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Bağlantı kaldırılamadı.');
                      }
                    }}
                    title="Bağlantıyı Kaldır"
                    className="rounded p-1 text-red-700 hover:bg-red-50 hover:text-red-900"
                  >
                    <Unlink className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 4. Kayıtlı Yevmiyeciler */}
      <Card>
        <h2 className="mb-3 text-lg font-bold text-gray-900">
          Bu İK&apos;ya Kayıtlı Yevmiyeciler ({orgWorkers.length})
        </h2>
        {orgWorkers.length === 0 ? (
          <p className="text-sm text-gray-500">Henüz bu İK koduna katılmış yevmiyeci yok.</p>
        ) : (
          <div className="max-h-[300px] divide-y divide-gray-200 overflow-y-auto pr-2">
            {orgWorkers.map((w) => (
              <div key={w.id} className="flex items-center justify-between py-2.5 text-sm">
                <div>
                  <div className="font-bold text-gray-900">{w.worker_name}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <PhoneLink phone={w.worker_phone} />
                    <span>• Fabrika: {w.assigned_factory_name || 'Atanmadı'}</span>
                  </div>
                </div>
                <Badge tone={w.is_currently_active ? 'success' : 'neutral'}>
                  {w.is_currently_active ? 'Aktif İK' : 'Pasif'}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={addMemberOpen}
        title="İK Ekibine Üye / Yönetici Ekle"
        onClose={() => setAddMemberOpen(false)}
      >
        <form onSubmit={handleAddMember} className="space-y-4">
          <p className="text-xs text-gray-600">
            Kullanıcının sisteme kayıtlı e-posta veya telefon bilgisini girin; rolü hemen atanır.
          </p>
          <Input
            label="E-posta"
            type="email"
            placeholder="ornek@firma.com"
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            required={!memberPhone.trim()}
          />
          <Input
            label="Telefon (Opsiyonel)"
            placeholder="05XX XXX XX XX"
            value={memberPhone}
            onChange={(e) => setMemberPhone(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Yetki Rolü</label>
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as HrRole)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
            >
              <option value="org_owner">Tam Yetkili Yönetici (Firma Sahibi)</option>
              <option value="hr_manager">İK Yöneticisi</option>
              <option value="field_supervisor">Saha Sorumlusu</option>
            </select>
          </div>
          <Button type="submit" fullWidth disabled={addingMember}>
            {addingMember ? 'Ekleniyor...' : 'Ekibe Ekle'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={linkOpen}
        title="İK Firmasını Fabrikaya Bağla"
        onClose={() => setLinkOpen(false)}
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
