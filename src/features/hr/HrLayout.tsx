import { Navigate, Outlet } from 'react-router-dom';
import { Bus, CalendarClock, LayoutDashboard, MessageSquare, Settings, Users } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/layout/AppShell';
import { useAuth } from '@/features/auth/AuthContext';
import { HrProvider, useHr } from '@/features/hr/HrContext';

const navItems: NavItem[] = [
  { to: '/hr', label: 'Genel Bakış', icon: <LayoutDashboard className="h-5 w-5" />, end: true },
  { to: '/hr/shifts', label: 'Vardiya & Puantaj', icon: <CalendarClock className="h-5 w-5" /> },
  { to: '/hr/shuttles', label: 'Servis & Durak', icon: <Bus className="h-5 w-5" /> },
  { to: '/hr/workers', label: 'Yevmiyeciler', icon: <Users className="h-5 w-5" /> },
  { to: '/hr/chat', label: 'Sohbet', icon: <MessageSquare className="h-5 w-5" /> },
  { to: '/hr/settings', label: 'Ekip & Ayarlar', icon: <Settings className="h-5 w-5" /> },
];

const roleTitleMap = {
  org_owner: 'İK Firma Sahibi',
  hr_manager: 'İK Yöneticisi',
  field_supervisor: 'Saha Sorumlusu',
};

function HrShellFrame() {
  const { user, signOut, isDemoMode } = useAuth();
  const { hrOrg, myRole, canManageConfig } = useHr();

  const visibleNavItems = canManageConfig
    ? navItems
    : navItems.filter((item) => item.to !== '/hr/settings');

  return (
    <AppShell
      title="Taşeron Puantaj"
      subtitle={hrOrg ? hrOrg.name : 'İK Operasyon Paneli'}
      userName={user?.full_name || 'İK Kullanıcısı'}
      roleLabel={roleTitleMap[myRole]}
      navItems={visibleNavItems}
      onSignOut={signOut}
      isDemoMode={isDemoMode}
    >
      <Outlet />
    </AppShell>
  );
}

export function HrLayout() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f4f6] text-base font-semibold text-gray-600">
        Yükleniyor...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.system_role !== 'hr' && user.system_role !== 'super_admin') {
    return <Navigate to="/" replace />;
  }

  return (
    <HrProvider>
      <HrShellFrame />
    </HrProvider>
  );
}
