import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Mail, Phone, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { LegalFooterLinks } from '@/components/ui/LegalFooterLinks';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { TenantSwitchButton } from '@/components/ui/TenantSwitchButton';
import { useToast } from '@/components/ui/Toast';
import { isTurnstileEnabled, TurnstileWidget } from '@/components/ui/TurnstileWidget';
import { getRememberSession } from '@/lib/supabase';
import { formatTrPhoneDisplay, isValidEmail, isValidTrPhone } from '@/lib/smsOtp';

export function LoginPage() {
  const { signInWithPhone, signInWithEmail, signInAsDemoRole, isDemoMode } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [rememberMe, setRememberMe] = useState(getRememberSession);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (mode === 'phone' && !isValidTrPhone(phone)) {
      toast.error('Lütfen 05XX ile başlayan geçerli bir cep telefonu numarası girin.');
      return;
    }
    if (mode === 'email' && !isValidEmail(email)) {
      toast.error('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }
    if (isTurnstileEnabled && !captchaToken) {
      toast.error('Lütfen güvenlik (robot) doğrulamasını tamamlayın.');
      return;
    }
    setSubmitting(true);
    try {
      const opts = {
        captchaToken: captchaToken || undefined,
        rememberMe,
      };
      if (mode === 'phone') {
        await signInWithPhone(phone, password, opts);
      } else {
        await signInWithEmail(email, password, opts);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setCaptchaToken('');
      setCaptchaResetKey((k) => k + 1);
      toast.error(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#f3f4f6] px-4 py-8">
      <ThemeToggle className="fixed right-4 top-4 z-40 h-11 w-11" />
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
          <TenantSwitchButton />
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

            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-gray-700 select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300"
              />
              <span>Bu cihazda oturumu açık tut</span>
            </label>

            <TurnstileWidget
              onVerify={setCaptchaToken}
              onExpire={() => setCaptchaToken('')}
              resetKey={captchaResetKey}
            />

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

        <LegalFooterLinks className="justify-center pt-1" />
      </div>
    </div>
  );
}
