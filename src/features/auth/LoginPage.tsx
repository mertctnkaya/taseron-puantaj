import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { formatTrPhoneDisplay } from '@/lib/smsOtp';

export function LoginPage() {
  const { signInWithPhone, signInWithEmail, signInAsDemoRole, isDemoMode } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'phone') {
        await signInWithPhone(phone, password);
      } else {
        await signInWithEmail(email, password);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f3f4f6] px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-white">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Taşeron Puantaj</h1>
          <p className="mt-1 text-sm text-gray-600">
            Fabrika, İK ve Yevmiyeci Yönetim Sistemi
          </p>
        </div>

        <Card>
          <div className="mb-5 grid grid-cols-2 gap-2 rounded-lg bg-gray-100 p-1">
            <button
              type="button"
              onClick={() => setMode('phone')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors ${
                mode === 'phone' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
              }`}
            >
              <Phone className="h-4 w-4" />
              <span>Telefon ile</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('email')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-md text-sm font-semibold transition-colors ${
                mode === 'email' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600'
              }`}
            >
              <Mail className="h-4 w-4" />
              <span>E-posta ile</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'phone' ? (
              <Input
                label="Telefon Numarası"
                type="tel"
                inputMode="tel"
                placeholder="05XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(formatTrPhoneDisplay(e.target.value))}
                required
              />
            ) : (
              <Input
                label="E-posta Adresi"
                type="email"
                inputMode="email"
                placeholder="ornek@mail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            )}

            <Input
              label="Şifre"
              type={showPass ? 'text' : 'password'}
              placeholder="Şifrenizi girin"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  aria-label="Şifreyi göster"
                  className="flex h-10 w-10 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100"
                >
                  {showPass ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              }
            />

            {error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
                {error}
              </div>
            ) : null}

            <Button type="submit" fullWidth disabled={submitting}>
              {submitting ? 'Giriş Yapılıyor...' : 'Giriş Yap'}
            </Button>
          </form>

          <div className="mt-5 border-t border-gray-200 pt-4 text-center">
            <p className="text-sm text-gray-600">
              Hesabınız yok mu?{' '}
              <Link to="/register" className="font-bold text-slate-800 underline">
                Hemen Kayıt Olun
              </Link>
            </p>
          </div>
        </Card>

        {isDemoMode ? (
          <Card className="bg-gray-50">
            <p className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-500">
              Önizleme Modu — Tek Tıkla Test Girişi
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  signInAsDemoRole('super_admin');
                  navigate('/founder-console');
                }}
              >
                Kurucu Paneli
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  signInAsDemoRole('hr');
                  navigate('/hr');
                }}
              >
                İK Paneli
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  signInAsDemoRole('worker');
                  navigate('/worker');
                }}
              >
                Çalışan Ekranı
              </Button>
            </div>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
