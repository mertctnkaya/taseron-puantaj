import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';

const LoginPage = lazy(() => import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('@/features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const KvkkPage = lazy(() => import('@/features/legal/KvkkPage').then((m) => ({ default: m.KvkkPage })));
const PrivacyPage = lazy(() => import('@/features/legal/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const FaqPage = lazy(() => import('@/features/legal/FaqPage').then((m) => ({ default: m.FaqPage })));
const NotFoundPage = lazy(() => import('@/features/legal/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

const FounderLayout = lazy(() => import('@/features/founder/FounderLayout').then((m) => ({ default: m.FounderLayout })));
const FounderDashboardPage = lazy(() =>
  import('@/features/founder/FounderDashboardPage').then((m) => ({ default: m.FounderDashboardPage })),
);
const FactoriesPage = lazy(() => import('@/features/founder/FactoriesPage').then((m) => ({ default: m.FactoriesPage })));
const HrOrganizationsPage = lazy(() =>
  import('@/features/founder/HrOrganizationsPage').then((m) => ({ default: m.HrOrganizationsPage })),
);
const HrOrganizationDetailPage = lazy(() =>
  import('@/features/founder/HrOrganizationDetailPage').then((m) => ({ default: m.HrOrganizationDetailPage })),
);
const WorkersOverviewPage = lazy(() =>
  import('@/features/founder/WorkersOverviewPage').then((m) => ({ default: m.WorkersOverviewPage })),
);
const MasterStopsPage = lazy(() =>
  import('@/features/founder/MasterStopsPage').then((m) => ({ default: m.MasterStopsPage })),
);
const DevLabPage = lazy(() =>
  import('@/features/founder/DevLabPage').then((m) => ({ default: m.DevLabPage })),
);

const HrLayout = lazy(() => import('@/features/hr/HrLayout').then((m) => ({ default: m.HrLayout })));
const HrDashboardPage = lazy(() =>
  import('@/features/hr/HrDashboardPage').then((m) => ({ default: m.HrDashboardPage })),
);
const HrShiftsPage = lazy(() => import('@/features/hr/HrShiftsPage').then((m) => ({ default: m.HrShiftsPage })));
const HrShuttlesPage = lazy(() =>
  import('@/features/hr/HrShuttlesPage').then((m) => ({ default: m.HrShuttlesPage })),
);
const HrWorkersPage = lazy(() => import('@/features/hr/HrWorkersPage').then((m) => ({ default: m.HrWorkersPage })));
const HrChatPage = lazy(() => import('@/features/hr/HrChatPage').then((m) => ({ default: m.HrChatPage })));
const HrSettingsPage = lazy(() =>
  import('@/features/hr/HrSettingsPage').then((m) => ({ default: m.HrSettingsPage })),
);

const WorkerLayout = lazy(() => import('@/features/worker/WorkerLayout').then((m) => ({ default: m.WorkerLayout })));
const WorkerHomePage = lazy(() =>
  import('@/features/worker/WorkerHomePage').then((m) => ({ default: m.WorkerHomePage })),
);
const WorkerShuttlePage = lazy(() =>
  import('@/features/worker/WorkerShuttlePage').then((m) => ({ default: m.WorkerShuttlePage })),
);
const WorkerChatPage = lazy(() =>
  import('@/features/worker/WorkerChatPage').then((m) => ({ default: m.WorkerChatPage })),
);
const WorkerSettingsPage = lazy(() =>
  import('@/features/worker/WorkerSettingsPage').then((m) => ({ default: m.WorkerSettingsPage })),
);

const DriverLayout = lazy(() =>
  import('@/features/driver/DriverLayout').then((m) => ({ default: m.DriverLayout })),
);
const DriverHomePage = lazy(() =>
  import('@/features/driver/DriverHomePage').then((m) => ({ default: m.DriverHomePage })),
);

function PageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
      Yükleniyor...
    </div>
  );
}

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) {
    return <PageFallback />;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.system_role === 'super_admin') return <Navigate to="/founder-console" replace />;
  if (user.system_role === 'hr') return <Navigate to="/hr" replace />;
  if (user.system_role === 'driver') return <Navigate to="/driver" replace />;
  return <Navigate to="/worker" replace />;
}

export function App() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/" element={<RoleHomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/kvkk" element={<KvkkPage />} />
        <Route path="/gizlilik" element={<PrivacyPage />} />
        <Route path="/sss" element={<FaqPage />} />

        <Route path="/founder-console" element={<FounderLayout />}>
          <Route index element={<FounderDashboardPage />} />
          <Route path="factories" element={<FactoriesPage />} />
          <Route path="hr-orgs" element={<HrOrganizationsPage />} />
          <Route path="hr-orgs/:orgId" element={<HrOrganizationDetailPage />} />
          <Route path="workers" element={<WorkersOverviewPage />} />
          <Route path="stops" element={<MasterStopsPage />} />
          <Route path="dev-lab" element={<DevLabPage />} />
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

        <Route path="/driver" element={<DriverLayout />}>
          <Route index element={<DriverHomePage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
