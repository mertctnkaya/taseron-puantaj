import { useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useFounder } from '@/features/founder/FounderContext';
import { trNormalize } from '@/lib/turkishSearch';

export function WorkersOverviewPage() {
  const { workers, toggleWorkerActive } = useFounder();
  const [query, setQuery] = useState('');

  const normQ = trNormalize(query);
  const filtered = workers.filter((w) => {
    if (!normQ) return true;
    const hay = trNormalize(
      `${w.full_name} ${w.phone || ''} ${w.active_hr_name || ''} ${w.active_factory_name || ''} ${w.primary_stop_name || ''}`,
    );
    return hay.includes(normQ);
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Genel Yevmiyeci Havuzu</h1>
        <p className="mt-1 text-sm text-gray-600">
          Sisteme kayıtlı tüm yevmiyecileri, aktif İK/fabrika durumlarını ve hesap erişimlerini
          görüntüleyin.
        </p>
      </div>

      <Card>
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ad, telefon, İK, fabrika veya durak ara..."
            className="min-h-[48px] w-full rounded-lg border border-gray-300 bg-white pl-11 pr-4 text-base text-gray-900 focus:border-slate-700 focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-xs uppercase text-gray-500">
                <th className="py-3 pr-4">Ad Soyad</th>
                <th className="py-3 pr-4">Telefon</th>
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
                  <td className="py-3 pr-4 font-mono text-xs text-gray-700">{w.phone || '—'}</td>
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
