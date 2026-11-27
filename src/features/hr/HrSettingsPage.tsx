import { useState, type FormEvent } from 'react';
import { FileCheck, Plus, RefreshCw, Users } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useHr } from '@/features/hr/HrContext';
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
  const {
    hrOrg,
    myRole,
    regenerateInviteCode,
    updateRequestedDocTypes,
    updateMemberRole,
    addHrMember,
  } = useHr();

  const [addOpen, setAddOpen] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberRole, setMemberRole] = useState<HrRole>('hr_manager');

  const isOwner = myRole === 'org_owner';
  const requestedSet = new Set(hrOrg?.requested_doc_types || []);

  async function toggleDocRequirement(docType: DocType) {
    const next = new Set(requestedSet);
    if (next.has(docType)) next.delete(docType);
    else next.add(docType);
    await updateRequestedDocTypes(Array.from(next));
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    await addHrMember(memberName, memberEmail, memberPhone, memberRole);
    setAddOpen(false);
    setMemberName('');
    setMemberEmail('');
    setMemberPhone('');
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
          <Button type="button" variant="secondary" onClick={() => regenerateInviteCode()}>
            <RefreshCw className="h-4 w-4" />
            <span>Yeni Kod Üret</span>
          </Button>
        </div>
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
                <p className="text-xs text-gray-500">
                  {member.email} {member.phone ? `• ${member.phone}` : ''}
                </p>
              </div>
              <select
                disabled={!isOwner}
                value={member.role}
                onChange={(e) => updateMemberRole(member.id, e.target.value as HrRole)}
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
          <Button type="submit" fullWidth>
            Ekibe Ekle
          </Button>
        </form>
      </Modal>
    </div>
  );
}
