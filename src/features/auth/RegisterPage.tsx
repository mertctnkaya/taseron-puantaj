import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useToast } from '@/components/ui/Toast';
import { formatTrPhoneDisplay, sendMockOtp, smsMode, verifyMockOtp } from '@/lib/smsOtp';

export function RegisterPage() {
  const { registerUser, checkRegistrationAvailable } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [selectedRole, setSelectedRole] = useState<'worker' | 'driver'>('worker');
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [kvkkAccepted, setKvkkAccepted] = useState(false);

  const [otpCode, setOtpCode] = useState('');
  const [mockHintCode, setMockHintCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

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
    if (phone.replace(/\D/g, '').length < 10) {
      toast.error('Lütfen geçerli bir cep telefonu numarası girin (05XX...).');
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

    setSubmitting(true);
    try {
      await checkRegistrationAvailable(email, phone);
      const res = await sendMockOtp(phone);
      setMockHintCode(res.devCode);
      setCooldown(res.cooldownSec);
      setStep('otp');
      toast.info('Doğrulama kodu oluşturuldu.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'SMS doğrulama kodu gönderilemedi.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendOtp() {
    try {
      const res = await sendMockOtp(phone);
      setMockHintCode(res.devCode);
      setCooldown(res.cooldownSec);
      toast.info('Yeni doğrulama kodu gönderildi.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Kod tekrar gönderilemedi.');
    }
  }

  async function handleOtpSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await verifyMockOtp(phone, otpCode);
      const cleanFirst = firstName.trim();
      const cleanLast = lastName.trim();
      await registerUser({
        firstName: cleanFirst,
        lastName: cleanLast,
        fullName: `${cleanFirst} ${cleanLast}`,
        phone,
        email,
        password,
        role: selectedRole,
      });
      toast.success('Hesabınız başarıyla oluşturuldu.');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Doğrulama başarısız.');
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
          <p className="mt-1 text-sm text-gray-600">
            Tek seferlik telefon doğrulaması ile güvenli kayıt
          </p>
        </div>

        <Card>
          {step === 'form' ? (
            <form onSubmit={handleFormSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-gray-800">Hesap Türü</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRole('worker')}
                    className={`min-h-[44px] cursor-pointer rounded-lg border px-3 text-sm font-semibold ${
                      selectedRole === 'worker'
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    Yevmiyeci Çalışan
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRole('driver')}
                    className={`min-h-[44px] cursor-pointer rounded-lg border px-3 text-sm font-semibold ${
                      selectedRole === 'driver'
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    Servis Şoförü
                  </button>
                </div>
                {selectedRole === 'driver' ? (
                  <p className="text-xs text-gray-600">
                    İK yöneticinizin araç kartına yazdığı cep telefonu ile kayıt olun; seferleriniz
                    otomatik açılır.
                  </p>
                ) : null}
              </div>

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
                hint="Kayıt sırasında tek seferlik SMS doğrulaması yapılır."
                required
              />

              <Input
                label="E-posta Adresi"
                type="email"
                inputMode="email"
                placeholder="ornek@mail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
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
                  KVKK Aydınlatma Metni kapsamında telefon numaramın diğer çalışanlara gizli
                  tutularak yalnızca servis ve puantaj organizasyonu amacıyla işlenmesini
                  onaylıyorum.
                </span>
              </label>

              <Button type="submit" fullWidth disabled={submitting}>
                {submitting ? 'Kod Gönderiliyor...' : 'SMS Doğrulama Kodu Gönder'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleOtpSubmit} className="space-y-4">
              <button
                type="button"
                onClick={() => setStep('form')}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-gray-900"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Bilgilere Geri Dön</span>
              </button>

              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3.5 text-sm text-gray-800">
                <strong>{phone}</strong> numarasına 6 haneli doğrulama kodu gönderildi.
              </div>

              {smsMode === 'mock' && mockHintCode ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
                  <strong>Ücretsiz Mock SMS Modu:</strong> Test doğrulama kodunuz:{' '}
                  <span className="font-mono text-base font-bold tracking-wider">
                    {mockHintCode}
                  </span>
                </div>
              ) : null}

              <Input
                label="6 Haneli Doğrulama Kodu"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />

              <Button type="submit" variant="success" fullWidth disabled={submitting}>
                <CheckCircle2 className="h-5 w-5" />
                <span>{submitting ? 'Doğrulanıyor...' : 'Doğrula ve Kaydı Tamamla'}</span>
              </Button>

              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled={cooldown > 0}
                onClick={handleResendOtp}
              >
                {cooldown > 0 ? `Tekrar Gönder (${cooldown} sn)` : 'Kodu Tekrar Gönder'}
              </Button>
            </form>
          )}

          <div className="mt-5 border-t border-gray-200 pt-4 text-center">
            <p className="text-sm text-gray-600">
              Zaten hesabınız var mı?{' '}
              <Link to="/login" className="font-bold text-slate-800 underline">
                Giriş Yapın
              </Link>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
