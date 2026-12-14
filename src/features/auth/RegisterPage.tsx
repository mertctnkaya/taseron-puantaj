import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { LegalFooterLinks } from '@/components/ui/LegalFooterLinks';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { TenantSwitchButton } from '@/components/ui/TenantSwitchButton';
import { useToast } from '@/components/ui/Toast';
import { isTurnstileEnabled, TurnstileWidget } from '@/components/ui/TurnstileWidget';
import { formatTrPhoneDisplay, isValidEmail, isValidTrPhone } from '@/lib/smsOtp';

export function RegisterPage() {
  const { registerUser } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [kvkkAccepted, setKvkkAccepted] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (firstName.trim().length < 2) {
      toast.error('Lütfen adınızı eksiksiz yazın.');
      return;
    }
    if (lastName.trim().length < 2) {
      toast.error('Lütfen soyadınızı eksiksiz yazın.');
      return;
    }
    if (!isValidTrPhone(phone)) {
      toast.error('Lütfen 05XX ile başlayan geçerli bir cep telefonu numarası girin.');
      return;
    }
    if (email.trim() && !isValidEmail(email)) {
      toast.error('Lütfen geçerli bir e-posta adresi girin (veya boş bırakın).');
      return;
    }
    if (password.length < 8) {
      toast.error('Şifreniz en az 8 karakter olmalıdır.');
      return;
    }
    if (!kvkkAccepted) {
      toast.error('Devam etmek için KVKK aydınlatma metnini onaylamalısınız.');
      return;
    }
    if (isTurnstileEnabled && !captchaToken) {
      toast.error('Lütfen güvenlik (robot) doğrulamasını tamamlayın.');
      return;
    }

    setSubmitting(true);
    try {
      const cleanFirst = firstName.trim();
      const cleanLast = lastName.trim();
      await registerUser({
        firstName: cleanFirst,
        lastName: cleanLast,
        fullName: `${cleanFirst} ${cleanLast}`,
        phone,
        email,
        password,
        role: 'worker',
        captchaToken: captchaToken || undefined,
      });
      toast.success('Hesabınız başarıyla oluşturuldu.');
      navigate('/', { replace: true });
    } catch (err) {
      setCaptchaToken('');
      setCaptchaResetKey((k) => k + 1);
      toast.error(err instanceof Error ? err.message : 'Kayıt oluşturulamadı.');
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
          <h1 className="text-2xl font-bold text-gray-900">Yeni Hesap Oluştur</h1>
          <p className="mt-1 text-sm text-gray-600">Hızlı ve güvenli çalışan kaydı</p>
        </div>

        <Card>
          <TenantSwitchButton />
          <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="Ad"
                  placeholder="Örn. Ahmet"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
                <Input
                  label="Soyad"
                  placeholder="Örn. Yılmaz"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                />
              </div>

              <Input
                label="Cep Telefonu"
                type="tel"
                inputMode="tel"
                placeholder="05XX XXX XX XX"
                value={phone}
                onChange={(e) => setPhone(formatTrPhoneDisplay(e.target.value))}
                hint="Giriş yaparken ve İK ile servis koordinasyonu için kullanılır."
                required
              />

              <Input
                label="E-posta Adresi (Opsiyonel)"
                type="email"
                inputMode="email"
                placeholder="ornek@mail.com (isteğe bağlı)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                hint="Şimdi boş bırakabilirsiniz; İK firmasına katılmadan önce içeriden e-posta ekleyip 6 haneli kodla doğrulamanız gerekir."
              />

              <Input
                label="Şifre Belirle"
                type={showPass ? 'text' : 'password'}
                placeholder="En az 8 karakter"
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

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={kvkkAccepted}
                  onChange={(e) => setKvkkAccepted(e.target.checked)}
                  className="mt-1 h-5 w-5 rounded border-gray-300"
                />
                <span>
                  <Link
                    to="/kvkk"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="font-bold text-gray-900 underline decoration-2 underline-offset-2 transition-opacity hover:opacity-80"
                  >
                    KVKK Aydınlatma Metni
                  </Link>{' '}
                  kapsamında telefon numaramın diğer çalışanlara gizli tutularak yalnızca servis ve
                  puantaj organizasyonu amacıyla işlenmesini onaylıyorum.
                </span>
              </label>

              <TurnstileWidget
                onVerify={setCaptchaToken}
                onExpire={() => setCaptchaToken('')}
                resetKey={captchaResetKey}
              />

              <Button type="submit" fullWidth disabled={submitting}>
                {submitting ? 'Kayıt Oluşturuluyor...' : 'Kayıt Ol'}
              </Button>
            </form>

          <div className="mt-5 border-t border-gray-200 pt-4 text-center">
            <p className="text-sm text-gray-600">
              Zaten hesabınız var mı?{' '}
              <Link to="/login" className="font-bold text-slate-800 underline">
                Giriş Yapın
              </Link>
            </p>
          </div>
        </Card>

        <LegalFooterLinks className="justify-center pt-1" />
      </div>
    </div>
  );
}
