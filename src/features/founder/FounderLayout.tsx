import { Navigate, Outlet } from 'react-router-dom';
import {
  Building2,
  Factory as FactoryIcon,
  FlaskConical,
  LayoutDashboard,
  MapPin,
  Users,
} from 'lucide-react';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { useAuth } from '@/features/auth/AuthContext';
import { FounderProvider } from '@/features/founder/FounderContext';

const navItems: NavItem[] = [
  { to: '/founder-console', label: 'Genel Bakış', icon: <LayoutDashboard className="h-5 w-5" />, end: true },
  { to: '/founder-console/factories', label: 'Fabrikalar', icon: <FactoryIcon className="h-5 w-5" /> },
  { to: '/founder-console/hr-orgs', label: 'İK Firmaları', icon: <Building2 className="h-5 w-5" /> },
  { to: '/founder-console/workers', label: 'Yevmiyeciler', icon: <Users className="h-5 w-5" /> },
  { to: '/founder-console/stops', label: 'Durak Havuzu', icon: <MapPin className="h-5 w-5" /> },
  { to: '/founder-console/dev-lab', label: 'Test / Dev Lab', icon: <FlaskConical className="h-5 w-5" /> },
];

export function FounderLayout() {
  const { user, loading, signOut, isDemoMode } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
        Yükleniyor...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.system_role !== 'super_admin') return <Navigate to="/" replace />;

  return (
    <FounderProvider>
      <AppShell
        title="Taşeron Puantaj"
        subtitle="Kurucu Yönetim Konsolu"
        userName={user.full_name}
        roleLabel="Kurucu (Süper Admin)"
        navItems={navItems}
        onSignOut={signOut}
        isDemoMode={isDemoMode}
      >
        <Outlet />
      </AppShell>
    </FounderProvider>
  );
}
