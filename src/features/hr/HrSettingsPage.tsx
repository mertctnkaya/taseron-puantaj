import { useEffect, useState, type FormEvent } from 'react';
import { FileCheck, Landmark, Plus, RefreshCw, Users } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useHr } from '@/features/hr/HrContext';
import { TR_BANKS } from '@/lib/bankUtils';
import { DOC_TYPE_LABELS } from '@/lib/documentUtils';
import type { DocType, HrRole } from '@/types/database';

const ALL_DOC_TYPES: DocType[] = [
  'kimlik_on',
  'kimlik_arka',
  'adli_sicil',
  'nufus_kayit',
  'saglik_raporu',
  'isg_belgesi',
];

export function HrSettingsPage() {
  const toast = useToast();
  const {
    hrOrg,
    myRole,
    regenerateInviteCode,
    updateRequestedDocTypes,
    updatePreferredBank,
    updateMemberRole,
    addHrMember,
  } = useHr();

  const [addOpen, setAddOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberRole, setMemberRole] = useState<HrRole>('hr_manager');
  const [preferredBank, setPreferredBank] = useState(hrOrg?.preferred_bank || '');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setPreferredBank(hrOrg?.preferred_bank || '');
  }, [hrOrg?.preferred_bank]);

  const isOwner = myRole === 'org_owner';
  const requestedSet = new Set(hrOrg?.requested_doc_types || []);

  async function toggleDocRequirement(docType: DocType) {
    if (busyAction) return;
    setBusyAction(`doc-${docType}`);
    try {
      const next = new Set(requestedSet);
      if (next.has(docType)) next.delete(docType);
      else next.add(docType);
      await updateRequestedDocTypes(Array.from(next));
      toast.success('İstenen belge ayarları güncellendi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Belge ayarları güncellenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveBank(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('bank');
    try {
      await updatePreferredBank(preferredBank || null);
      toast.success(
        preferredBank
          ? `Ödeme bankası "${preferredBank}" olarak kaydedildi. Çalışanlarınız yalnızca bu bankayı seçebilecek.`
          : 'Banka kısıtı kaldırıldı; çalışanlar tüm bankalardan IBAN girebilir.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Banka ayarı kaydedilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('add-member');
    try {
      await addHrMember(memberName, memberEmail, memberPhone, memberRole);
      toast.success('Üye İK ekibine eklendi.');
      setAddOpen(false);
      setMemberName('');
      setMemberEmail('');
      setMemberPhone('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Üye eklenemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">İK Ekibi & Belge Ayarları</h1>
        <p className="mt-1 text-sm text-gray-600">
          İK grubunuzdaki yöneticilerin rollerini, davet kodunu ve çalışanlardan istenecek belgeleri
          yönetin.
        </p>
      </div>

      <Card>
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-gray-900">İK Davet Kodu</h2>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900">
              {hrOrg?.invite_code || '—'}
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={busyAction !== null}
            onClick={async () => {
              if (busyAction) return;
              setBusyAction('invite');
              try {
                const code = await regenerateInviteCode();
                toast.success(`Yeni davet kodu üretildi: ${code}`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Kod yenilenemedi.');
              } finally {
                setBusyAction(null);
              }
            }}
          >
            <RefreshCw className="h-4 w-4" />
            <span>{busyAction === 'invite' ? 'Üretiliyor...' : 'Yeni Kod Üret'}</span>
          </Button>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Landmark className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">Çalışılan Banka (Ödeme Bankası)</h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Belirli bir banka ile çalışıyorsanız buradan seçin. Seçtiğinizde çalışanlarınız IBAN
          ekranında yalnızca bu bankayı görür ve bilgilendirilir.
        </p>
        <form onSubmit={handleSaveBank} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="mb-1.5 block text-sm font-semibold text-gray-800">
              Tercih Edilen Banka
            </label>
            <select
              value={preferredBank}
              onChange={(e) => setPreferredBank(e.target.value)}
              className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white px-3 text-base text-gray-900"
            >
              <option value="">Tüm Bankalar (Çalışan serbest seçer)</option>
              {TR_BANKS.map((bank) => (
                <option key={bank} value={bank}>
                  {bank}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary" disabled={busyAction === 'bank'}>
            {busyAction === 'bank' ? 'Kaydediliyor...' : 'Banka Ayarını Kaydet'}
          </Button>
        </form>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <FileCheck className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg font-bold text-gray-900">
            Çalışanlardan İstenen Opsiyonel Belgeler
          </h2>
        </div>
        <p className="mb-4 text-sm text-gray-600">
          Seçtiğiniz belgeler çalışanın profil ekranında yükleme önerisi olarak görünür.
        </p>
        <div className="flex flex-wrap gap-2">
          {ALL_DOC_TYPES.map((dt) => {
            const active = requestedSet.has(dt);
            return (
              <button
                key={dt}
                type="button"
                onClick={() => toggleDocRequirement(dt)}
                className={`min-h-[44px] rounded-lg border px-3.5 text-sm font-semibold ${
                  active
                    ? 'border-slate-800 bg-slate-800 text-white'
                    : 'border-gray-300 bg-white text-gray-700'
                }`}
              >
                {active ? '✓ ' : ''}
                {DOC_TYPE_LABELS[dt]}
              </button>
            );
          })}
        </div>
      </Card>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-slate-700" />
            <h2 className="text-lg font-bold text-gray-900">
              İK Grubu Üyeleri ({hrOrg?.members?.length || 0})
            </h2>
          </div>
          {isOwner ? (
            <Button type="button" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Üye Ekle</span>
            </Button>
          ) : null}
        </div>

        <div className="divide-y divide-gray-100">
          {(hrOrg?.members || []).map((member) => (
            <div
              key={member.id}
              className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-gray-900">{member.full_name}</span>
                  <Badge tone="neutral">{member.role}</Badge>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span>{member.email}</span>
                  {member.phone ? <PhoneLink phone={member.phone} /> : null}
                </div>
              </div>
              <select
                disabled={!isOwner}
                value={member.role}
                onChange={async (e) => {
                  try {
                    await updateMemberRole(member.id, e.target.value as HrRole);
                    toast.success('Üye rolü güncellendi.');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Rol güncellenemedi.');
                  }
                }}
                className="min-h-[42px] rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold"
              >
                <option value="org_owner">İK Firma Sahibi (Tam Yetki)</option>
                <option value="hr_manager">İK Operasyon Yöneticisi</option>
                <option value="field_supervisor">Saha Sorumlusu (Yoklama & Saat)</option>
              </select>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={addOpen} title="İK Ekibine Üye Ekle" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleAddMember} className="space-y-4">
          <Input
            label="Ad Soyad"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            required
          />
          <Input
            label="E-posta"
            type="email"
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            required
          />
          <Input
            label="Telefon"
            value={memberPhone}
            onChange={(e) => setMemberPhone(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-semibold text-gray-800">Yetki Rolü</label>
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as HrRole)}
              className="min-h-[48px] rounded-lg border border-gray-300 bg-white px-3 text-base"
            >
              <option value="hr_manager">İK Operasyon Yöneticisi</option>
              <option value="field_supervisor">Saha Sorumlusu (Belge/TC Göremez)</option>
              <option value="org_owner">İK Firma Sahibi</option>
            </select>
          </div>
          <Button type="submit" fullWidth disabled={busyAction === 'add-member'}>
            {busyAction === 'add-member' ? 'Ekleniyor...' : 'Ekibe Ekle'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
