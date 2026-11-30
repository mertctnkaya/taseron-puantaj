import { useState } from 'react';
import { Copy, Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PhoneLink } from '@/components/ui/PhoneLink';
import { useToast } from '@/components/ui/Toast';
import { useFounder } from '@/features/founder/FounderContext';
import { formatTrIbanDisplay } from '@/lib/bankUtils';
import { trNormalize } from '@/lib/turkishSearch';

export function WorkersOverviewPage() {
  const toast = useToast();
  const { workers, toggleWorkerActive } = useFounder();
  const [query, setQuery] = useState('');

  const normQ = trNormalize(query);
  const filtered = workers.filter((w) => {
    if (!normQ) return true;
    const hay = trNormalize(
      `${w.full_name} ${w.phone || ''} ${w.bank_name || ''} ${w.iban || ''} ${w.active_hr_name || ''} ${w.active_factory_name || ''} ${w.primary_stop_name || ''}`,
    );
    return hay.includes(normQ);
  });

  async function handleCopyIban(iban: string) {
    try {
      await navigator.clipboard.writeText(iban);
      toast.success('IBAN kopyalandı.');
    } catch {
      toast.error('IBAN kopyalanamadı.');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Genel Yevmiyeci Havuzu</h1>
        <p className="mt-1 text-sm text-gray-600">
          Sisteme kayıtlı tüm yevmiyecileri, aktif İK/fabrika durumlarını ve banka/hesap
          erişimlerini görüntüleyin.
        </p>
      </div>

      <Card>
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ad, telefon, banka, IBAN, İK, fabrika veya durak ara..."
            className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base text-gray-900 focus:border-slate-700 focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="py-3 pr-4">Ad Soyad</th>
                <th className="py-3 pr-4">Telefon</th>
                <th className="py-3 pr-4">Banka / IBAN</th>
                <th className="py-3 pr-4">Aktif İK & Fabrika</th>
                <th className="py-3 pr-4">Durağı</th>
                <th className="py-3 pr-4">Durum</th>
                <th className="py-3 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map((w) => (
                <tr key={w.id}>
                  <td className="py-3 pr-4 font-semibold text-gray-900">{w.full_name}</td>
                  <td className="py-3 pr-4">
                    <PhoneLink phone={w.phone} />
                  </td>
                  <td className="py-3 pr-4 text-xs text-gray-700">
                    {w.bank_name || w.iban ? (
                      <div className="space-y-0.5">
                        <div className="font-semibold text-gray-900">{w.bank_name || 'Banka'}</div>
                        {w.iban ? (
                          <button
                            type="button"
                            onClick={() => handleCopyIban(w.iban!)}
                            title="IBAN kopyala"
                            className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] text-slate-700 hover:text-slate-950 hover:underline"
                          >
                            <span>{formatTrIbanDisplay(w.iban)}</span>
                            <Copy className="h-3 w-3 shrink-0" />
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-gray-700">
                    {w.active_hr_name ? (
                      <div>
                        <div className="font-medium text-gray-900">{w.active_hr_name}</div>
                        <div className="text-xs text-gray-500">{w.active_factory_name || 'Atama bekliyor'}</div>
                      </div>
                    ) : (
                      <span className="text-gray-400">Henüz İK'ya katılmadı</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-gray-700">{w.primary_stop_name || '—'}</td>
                  <td className="py-3 pr-4">
                    <Badge tone={w.is_active ? 'success' : 'danger'}>
                      {w.is_active ? 'Aktif' : 'Askıda'}
                    </Badge>
                  </td>
                  <td className="py-3 text-right">
                    <Button
                      type="button"
                      variant={w.is_active ? 'secondary' : 'success'}
                      onClick={() => toggleWorkerActive(w.id)}
                    >
                      {w.is_active ? 'Askıya Al' : 'Aktifleştir'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
