import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { FounderLayout } from '@/features/founder/FounderLayout';
import { FounderDashboardPage } from '@/features/founder/FounderDashboardPage';
import { FactoriesPage } from '@/features/founder/FactoriesPage';
import { HrOrganizationsPage } from '@/features/founder/HrOrganizationsPage';
import { HrOrganizationDetailPage } from '@/features/founder/HrOrganizationDetailPage';
import { WorkersOverviewPage } from '@/features/founder/WorkersOverviewPage';
import { MasterStopsPage } from '@/features/founder/MasterStopsPage';
import { HrLayout } from '@/features/hr/HrLayout';
import { HrDashboardPage } from '@/features/hr/HrDashboardPage';
import { HrShiftsPage } from '@/features/hr/HrShiftsPage';
import { HrShuttlesPage } from '@/features/hr/HrShuttlesPage';
import { HrWorkersPage } from '@/features/hr/HrWorkersPage';
import { HrChatPage } from '@/features/hr/HrChatPage';
import { HrSettingsPage } from '@/features/hr/HrSettingsPage';
import { WorkerLayout } from '@/features/worker/WorkerLayout';
import { WorkerHomePage } from '@/features/worker/WorkerHomePage';
import { WorkerShuttlePage } from '@/features/worker/WorkerShuttlePage';
import { WorkerChatPage } from '@/features/worker/WorkerChatPage';
import { WorkerSettingsPage } from '@/features/worker/WorkerSettingsPage';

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
        <Route path="hr-orgs/:orgId" element={<HrOrganizationDetailPage />} />
        <Route path="workers" element={<WorkersOverviewPage />} />
        <Route path="stops" element={<MasterStopsPage />} />
      </Route>

      <Route path="/hr" element={<HrLayout />}>
        <Route index element={<HrDashboardPage />} />
        <Route path="shifts" element={<HrShiftsPage />} />
        <Route path="shuttles" element={<HrShuttlesPage />} />
        <Route path="workers" element={<HrWorkersPage />} />
        <Route path="chat" element={<HrChatPage />} />
        <Route path="settings" element={<HrSettingsPage />} />
      </Route>

      <Route path="/worker" element={<WorkerLayout />}>
        <Route index element={<WorkerHomePage />} />
        <Route path="shuttle" element={<WorkerShuttlePage />} />
        <Route path="chat" element={<WorkerChatPage />} />
        <Route path="settings" element={<WorkerSettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
