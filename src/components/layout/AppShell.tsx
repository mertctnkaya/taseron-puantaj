import { useEffect, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { LogOut, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { LegalFooterLinks } from '@/components/ui/LegalFooterLinks';
import { PushPromptBanner } from '@/components/ui/PushNotificationCard';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useToast } from '@/components/ui/Toast';
import { syncExistingPushToken } from '@/lib/pushNotifications';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

interface AppShellProps {
  title: string;
  subtitle: string;
  userName: string;
  roleLabel: string;
  navItems: NavItem[];
  onSignOut: () => void;
  isDemoMode?: boolean;
  children: ReactNode;
}

export function AppShell({
  title,
  subtitle,
  userName,
  roleLabel,
  navItems,
  onSignOut,
  isDemoMode = false,
  children,
}: AppShellProps) {
  const toast = useToast();

  useEffect(() => {
    if (isDemoMode) return;
    let cancelled = false;
    let cleanup: () => void = () => {};

    void syncExistingPushToken(({ title, body }) => {
      toast.info(body ? `${title}: ${body}` : title);
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [isDemoMode, toast]);

  return (
    <div className="flex min-h-screen flex-col bg-[#f3f4f6] text-gray-900 md:h-screen md:flex-row md:overflow-hidden">
      {/* Masaüstü Sol Menü */}
      <aside className="hidden w-68 shrink-0 flex-col border-r border-gray-200 bg-white md:flex">
        <div className="border-b border-gray-200 px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-base font-bold text-gray-900">{title}</div>
                <div className="text-xs text-gray-500">{subtitle}</div>
              </div>
            </div>
            <ThemeToggle />
          </div>
          {isDemoMode ? (
            <div className="mt-3">
              <Badge tone="warning">Önizleme / Demo Modu</Badge>
            </div>
          ) : null}
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[48px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-white'
                    : 'text-gray-700 hover:bg-gray-100'
                }`
              }
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-gray-200 p-4">
          <div className="mb-3">
            <div className="text-sm font-bold text-gray-900">{userName}</div>
            <div className="text-xs text-gray-500">{roleLabel}</div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            <span>Çıkış Yap</span>
          </button>
          <LegalFooterLinks compact className="mt-3 justify-center" />
        </div>
      </aside>

      {/* Mobil Üst Başlık */}
      <header className="safe-top flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 md:hidden">
        <div>
          <div className="text-base font-bold text-gray-900">{title}</div>
          <div className="text-xs text-gray-500">
            {userName} • {roleLabel}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle className="h-11 w-11" />
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Çıkış Yap"
            className="flex h-11 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-semibold text-gray-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            <span>Çıkış</span>
          </button>
        </div>
      </header>

      {/* Ana İçerik */}
      <main className="flex-1 overflow-y-auto px-4 py-5 pb-24 md:px-8 md:py-6 md:pb-8">
        <div className="mx-auto max-w-6xl">
          {!isDemoMode ? <PushPromptBanner /> : null}
          {children}
          <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-4 pb-2 text-xs text-gray-500">
            <span>Taşeron Puantaj</span>
            <LegalFooterLinks />
          </footer>
        </div>
      </main>

      {/* Mobil Alt Gezinme */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white md:hidden">
        {navItems.slice(0, 5).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex flex-1 flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold transition-colors ${
                isActive ? 'text-slate-900' : 'text-gray-500 hover:text-gray-900'
              }`
            }
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
