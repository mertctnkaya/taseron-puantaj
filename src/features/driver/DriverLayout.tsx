import { Navigate, Outlet } from 'react-router-dom';
import { Bus } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { useAuth } from '@/features/auth/AuthContext';

const navItems: NavItem[] = [
  { to: '/driver', label: 'Seferlerim', icon: <Bus className="h-5 w-5" />, end: true },
];

export function DriverLayout() {
  const { user, loading, signOut, isDemoMode } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
        Yükleniyor...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.system_role !== 'driver' && user.system_role !== 'super_admin') {
    return <Navigate to="/" replace />;
  }

  return (
    <AppShell
      title="Taşeron Puantaj"
      subtitle="Servis Şoförü Paneli"
      userName={user.full_name}
      roleLabel="Servis Şoförü"
      navItems={navItems}
      onSignOut={signOut}
      isDemoMode={isDemoMode}
    >
      <Outlet />
    </AppShell>
  );
}
