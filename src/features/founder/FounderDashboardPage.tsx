import { Link } from 'react-router-dom';
import { Building2, Factory, MapPin, Route, Users } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { useFounder } from '@/features/founder/FounderContext';

export function FounderDashboardPage() {
  const { factories, hrOrgs, links, stops, corridors, workers } = useFounder();

  const linkedOrgIds = new Set(links.filter((l) => l.is_active).map((l) => l.hr_org_id));
  const pendingOrgs = hrOrgs.filter((o) => o.status !== 'suspended' && !linkedOrgIds.has(o.id));
  const ambiguousCount = stops.filter((s) => s.is_ambiguous || s.confidence === 'uncertain').length;

  const stats = [
    {
      label: 'Aktif Fabrika',
      value: factories.filter((f) => f.is_active).length,
      sub: `Toplam ${factories.length} fabrika`,
      to: '/founder-console/factories',
      icon: <Factory className="h-6 w-6 text-slate-700" />,
    },
    {
      label: 'İK Firmaları',
      value: hrOrgs.length,
      sub: `${pendingOrgs.length} boşta / fabrika bekliyor`,
      to: '/founder-console/hr-orgs',
      icon: <Building2 className="h-6 w-6 text-slate-700" />,
    },
    {
      label: 'Kayıtlı Yevmiyeci',
      value: workers.length,
      sub: `${workers.filter((w) => w.is_active).length} aktif hesap`,
      to: '/founder-console/workers',
      icon: <Users className="h-6 w-6 text-slate-700" />,
    },
    {
      label: 'Global Durak Havuzu',
      value: stops.length,
      sub: `${corridors.length} servis koridoru şablonu`,
      to: '/founder-console/stops',
      icon: <MapPin className="h-6 w-6 text-slate-700" />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Kurucu Genel Bakış</h1>
        <p className="mt-1 text-sm text-gray-600">
          Tüm fabrikaları, bağlı veya boşta bekleyen İK firmalarını, yevmiyecileri ve kalıcı durak
          envanterini buradan yönetin.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((st) => (
          <Link key={st.label} to={st.to} className="block transition-transform hover:-translate-y-0.5">
            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-semibold text-gray-600">{st.label}</p>
                  <p className="mt-1 text-3xl font-bold text-gray-900">{st.value}</p>
                  <p className="mt-1 text-xs text-gray-500">{st.sub}</p>
                </div>
                <div className="rounded-lg bg-gray-100 p-2.5">{st.icon}</div>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Boşta / Fabrika Bekleyen İK'lar</h2>
            <Badge tone={pendingOrgs.length > 0 ? 'warning' : 'success'}>
              {pendingOrgs.length} Kayıt
            </Badge>
          </div>
          {pendingOrgs.length === 0 ? (
            <p className="text-sm text-gray-600">
              Şu anda fabrikaya bağlanmamış boşta İK firması yok.
            </p>
          ) : (
            <ul className="divide-y divide-gray-200">
              {pendingOrgs.map((org) => (
                <li key={org.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-semibold text-gray-900">{org.name}</div>
                    <div className="text-xs text-gray-500">
                      Davet Kodu: <span className="font-mono font-bold">{org.invite_code}</span>
                    </div>
                  </div>
                  <Link
                    to="/founder-console/hr-orgs"
                    className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-gray-50"
                  >
                    Fabrikaya Bağla
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Durak Envanteri & Koridorlar</h2>
            <Badge tone="neutral">{ambiguousCount} Belirsiz/Genel</Badge>
          </div>
          <ul className="space-y-2.5 text-sm text-gray-700">
            {corridors.map((c) => (
              <li key={c.slug} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <Route className="h-4 w-4 text-slate-600" />
                  <span className="font-semibold text-gray-900">{c.name}</span>
                </div>
                <span className="text-xs text-gray-500">
                  {c.sample_plate ? `${c.sample_plate} • ` : ''}
                  {c.stops.length} durak
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
