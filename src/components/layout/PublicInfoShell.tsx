import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LegalFooterLinks } from '@/components/ui/LegalFooterLinks';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useAuth } from '@/features/auth/AuthContext';

interface PublicInfoShellProps {
  children: ReactNode;
}

const INFO_TABS = [
  { to: '/kvkk', label: 'KVKK Aydınlatma Metni' },
  { to: '/gizlilik', label: 'Gizlilik Politikası' },
  { to: '/sss', label: 'Sıkça Sorulan Sorular' },
];

export function PublicInfoShell({ children }: PublicInfoShellProps) {
  const { user } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-[#f3f4f6] text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-gray-900">
                Taşeron Puantaj
              </div>
              <div className="text-xs text-gray-500">Bilgilendirme &amp; Mevzuat</div>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <ThemeToggle className="h-11 w-11" />
            <Link
              to={user ? '/' : '/login'}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{user ? 'Panele Dön' : 'Giriş Yap'}</span>
            </Link>
          </div>
        </div>

        <nav
          aria-label="Bilgilendirme sayfaları"
          className="mx-auto flex max-w-3xl gap-2 overflow-x-auto px-4 pb-3"
        >
          {INFO_TABS.map((tab) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `inline-flex min-h-[44px] shrink-0 items-center rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-white'
                    : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                }`
              }
            >
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:py-8">{children}</main>

      <footer className="border-t border-gray-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-gray-500">
          <span>Taşeron Puantaj — 6698 Sayılı KVKK Uyumlu İş ve Servis Platformu</span>
          <LegalFooterLinks />
        </div>
      </footer>
    </div>
  );
}
