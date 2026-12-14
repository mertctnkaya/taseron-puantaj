import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Home, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LegalFooterLinks } from '@/components/ui/LegalFooterLinks';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useAuth } from '@/features/auth/AuthContext';

export function NotFoundPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f3f4f6] px-4 py-10 text-gray-900">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-end">
          <ThemeToggle />
        </div>

        <Card>
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-white">
              <ShieldAlert className="h-7 w-7" />
            </div>

            <div className="flex justify-center">
              <Badge tone="warning">Hata 404</Badge>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold text-gray-900">Sayfa Bulunamadı</h1>
              <p className="text-base text-gray-600">
                Ulaşmaya çalıştığınız adres mevcut değil veya taşınmış olabilir.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs text-gray-600 break-all">
              {location.pathname}
            </div>

            <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
              <Link
                to={user ? '/' : '/login'}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border border-slate-800 bg-slate-800 px-4 py-2.5 text-base font-semibold text-white transition-colors hover:bg-slate-900"
              >
                <Home className="h-4 w-4" />
                <span>{user ? 'Ana Sayfaya Dön' : 'Giriş Ekranına Dön'}</span>
              </Link>

              <Button
                type="button"
                variant="secondary"
                onClick={() => navigate(-1)}
                className="sm:w-auto"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Önceki Sayfa</span>
              </Button>
            </div>
          </div>
        </Card>

        <LegalFooterLinks className="justify-center" />
      </div>
    </div>
  );
}
