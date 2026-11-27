import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { FounderLayout } from '@/features/founder/FounderLayout';
import { FounderDashboardPage } from '@/features/founder/FounderDashboardPage';
import { FactoriesPage } from '@/features/founder/FactoriesPage';
import { HrOrganizationsPage } from '@/features/founder/HrOrganizationsPage';
import { WorkersOverviewPage } from '@/features/founder/WorkersOverviewPage';
import { MasterStopsPage } from '@/features/founder/MasterStopsPage';
import { AppShell } from '@/components/layout/AppShell';
import { Card } from '@/components/ui/Card';
import { Building2, Clock, Home } from 'lucide-react';

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
        Yükleniyor...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.system_role === 'super_admin') return <Navigate to="/founder-console" replace />;
  if (user.system_role === 'hr') return <Navigate to="/hr" replace />;
  return <Navigate to="/worker" replace />;
}

function Phase2Placeholder({ role }: { role: 'hr' | 'worker' }) {
  const { user, signOut, isDemoMode } = useAuth();
  if (!user) return <Navigate to="/login" replace />;

  const title = role === 'hr' ? 'İK Operasyon Paneli' : 'Çalışan Ekranı';
  return (
    <AppShell
      title="Taşeron Puantaj"
      subtitle={title}
      userName={user.full_name}
      roleLabel={role === 'hr' ? 'İK Yöneticisi' : 'Yevmiyeci'}
      navItems={[
        {
          to: role === 'hr' ? '/hr' : '/worker',
          label: 'Ana Sayfa',
          icon: <Home className="h-5 w-5" />,
          end: true,
        },
      ]}
      onSignOut={signOut}
      isDemoMode={isDemoMode}
    >
      <Card>
        <div className="flex items-start gap-3">
          {role === 'hr' ? (
            <Building2 className="mt-0.5 h-6 w-6 text-slate-700" />
          ) : (
            <Clock className="mt-0.5 h-6 w-6 text-slate-700" />
          )}
          <div>
            <h1 className="text-xl font-bold text-gray-900">{title} — Faz 2 Hazırlığı</h1>
            <p className="mt-1 text-sm text-gray-600">
              Faz 1 kapsamında kimlik doğrulama, veritabanı şeması, 111 durak envanteri ve Kurucu
              Yönetim Paneli tamamlandı. Faz 2 ile {title.toLowerCase()} modülleri eklenecektir.
            </p>
          </div>
        </div>
      </Card>
    </AppShell>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<RoleHomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route path="/founder-console" element={<FounderLayout />}>
        <Route index element={<FounderDashboardPage />} />
        <Route path="factories" element={<FactoriesPage />} />
        <Route path="hr-orgs" element={<HrOrganizationsPage />} />
        <Route path="workers" element={<WorkersOverviewPage />} />
        <Route path="stops" element={<MasterStopsPage />} />
      </Route>

      <Route path="/hr" element={<Phase2Placeholder role="hr" />} />
      <Route path="/worker" element={<Phase2Placeholder role="worker" />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
