import { Navigate, Outlet } from 'react-router-dom';
import { Bus, Home, MessageSquare, Settings, WifiOff } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { useAuth } from '@/features/auth/AuthContext';
import { WorkerProvider, useWorker } from '@/features/worker/WorkerContext';

const navItems: NavItem[] = [
  { to: '/worker', label: 'Ana Sayfa', icon: <Home className="h-5 w-5" />, end: true },
  { to: '/worker/shuttle', label: 'Servis & Saatler', icon: <Bus className="h-5 w-5" /> },
  { to: '/worker/chat', label: 'Sohbet', icon: <MessageSquare className="h-5 w-5" /> },
  { to: '/worker/settings', label: 'Ayarlar', icon: <Settings className="h-5 w-5" /> },
];

function WorkerShellFrame() {
  const { user, signOut, isDemoMode } = useAuth();
  const { activeOrg, activeFactory, isOnline } = useWorker();

  const subtitle = activeOrg
    ? `${activeOrg.name}${activeFactory ? ` • ${activeFactory.name}` : ''}`
    : 'İK Katılım Bekleniyor';

  return (
    <AppShell
      title="Taşeron Puantaj"
      subtitle={subtitle}
      userName={user?.full_name || 'Çalışan'}
      roleLabel="Yevmiyeci"
      navItems={navItems}
      onSignOut={signOut}
      isDemoMode={isDemoMode}
    >
      {!isOnline ? (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
          <WifiOff className="h-5 w-5 shrink-0" />
          <span>
            İnternet bağlantınız yok — servis ve durak bilgileriniz çevrimdışı önbellekten
            gösteriliyor.
          </span>
        </div>
      ) : null}
      <Outlet />
    </AppShell>
  );
}

export function WorkerLayout() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
        Yükleniyor...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  return (
    <WorkerProvider>
      <WorkerShellFrame />
    </WorkerProvider>
  );
}
