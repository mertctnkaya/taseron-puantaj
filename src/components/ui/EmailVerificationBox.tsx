import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, Send } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthContext';
import { isSyntheticEmail, isValidEmail } from '@/lib/smsOtp';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface EmailVerificationBoxProps {
  compact?: boolean;
  onVerified?: () => void;
}

export function EmailVerificationBox({ compact = false, onVerified }: EmailVerificationBoxProps) {
  const { user, refreshProfile } = useAuth();
  const toast = useToast();

  const currentRealEmail =
    user?.email && !isSyntheticEmail(user.email) ? user.email.trim().toLowerCase() : '';
  const isVerified = Boolean(user?.email_verified_at && currentRealEmail);

  const [emailInput, setEmailInput] = useState(currentRealEmail);
  const [otpCode, setOtpCode] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'send' | 'verify' | null>(null);

  useEffect(() => {
    if (currentRealEmail) {
      setEmailInput((prev) => prev || currentRealEmail);
    }
  }, [currentRealEmail]);

  async function extractFunctionError(err: unknown): Promise<string> {
    if (err && typeof err === 'object' && 'context' in err) {
      const ctx = (err as { context?: { json?: () => Promise<{ error?: string }> } }).context;
      if (ctx?.json) {
        try {
          const parsed = await ctx.json();
          if (parsed?.error) return parsed.error;
        } catch {
          // ignore JSON parse failure
        }
      }
    }
    return err instanceof Error ? err.message : 'İşlem başarısız oldu.';
  }

  async function handleSendCode() {
    if (busyAction) return;
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      toast.error('Lütfen geçerli bir e-posta adresi girin.');
      return;
    }
    if (isSyntheticEmail(cleanEmail)) {
      toast.error('Lütfen kendi kişisel e-posta adresinizi girin.');
      return;
    }

    setBusyAction('send');
    try {
      if (!isSupabaseConfigured || !supabase) {
        setCodeSentTo(cleanEmail);
        toast.info('Demo modunda herhangi 6 haneli kodla (örn. 123456) doğrulayabilirsiniz.');
        return;
      }

      if (cleanEmail !== currentRealEmail) {
        const { error: updateErr } = await supabase.rpc('update_my_contact_email', {
          p_email: cleanEmail,
        });
        if (updateErr) throw new Error(updateErr.message);
        await refreshProfile();
      }

      const { data, error } = await supabase.functions.invoke('send-email-otp', {
        body: { email: cleanEmail },
      });

      if (error) {
        throw new Error(await extractFunctionError(error));
      }
      const res = (data || {}) as { error?: string };
      if (res.error) {
        throw new Error(res.error);
      }

      setCodeSentTo(cleanEmail);
      toast.success(`6 haneli doğrulama kodu ${cleanEmail} adresine gönderildi.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Doğrulama kodu gönderilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyCode(e: FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    const digits = otpCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      toast.error('Lütfen e-postanıza gelen 6 haneli kodu eksiksiz girin.');
      return;
    }

    setBusyAction('verify');
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.rpc('verify_email_verification_code', {
          p_code: digits,
        });
        if (error) throw new Error(error.message);
        await refreshProfile();
      }
      setOtpCode('');
      setCodeSentTo(null);
      toast.success('E-posta adresiniz doğrulandı. Artık İK firmalarına katılabilirsiniz.');
      onVerified?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Doğrulama kodu onaylanamadı.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-3">
      {!compact ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-slate-700" />
            <span className="text-sm font-bold text-gray-900">E-posta Adresi</span>
          </div>
          {isVerified ? (
            <Badge tone="success">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Doğrulandı
            </Badge>
          ) : currentRealEmail ? (
            <Badge tone="warning">Doğrulanmadı</Badge>
          ) : (
            <Badge tone="neutral">Eklenmedi</Badge>
          )}
        </div>
      ) : null}

      <div className="space-y-2.5">
        <Input
          label={compact ? 'Doğrulanacak E-posta Adresiniz' : 'İletişim / Doğrulama E-postası'}
          type="email"
          inputMode="email"
          placeholder="ornek@mail.com"
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          required
        />

        {isVerified && emailInput.trim().toLowerCase() === currentRealEmail ? (
          <p className="text-xs text-gray-500">
            Doğrulama tarihi:{' '}
            {user?.email_verified_at
              ? new Date(user.email_verified_at).toLocaleString('tr-TR')
              : 'Onaylı'}
          </p>
        ) : null}

        {!isVerified || emailInput.trim().toLowerCase() !== currentRealEmail ? (
          <Button
            type="button"
            variant={compact ? 'primary' : 'secondary'}
            fullWidth
            disabled={busyAction !== null}
            onClick={() => void handleSendCode()}
          >
            <Send className="h-4 w-4" />
            <span>
              {busyAction === 'send'
                ? 'Kod Gönderiliyor...'
                : codeSentTo === emailInput.trim().toLowerCase()
                  ? 'Doğrulama Kodunu Tekrar Gönder'
                  : '6 Haneli Doğrulama Kodu Gönder'}
            </span>
          </Button>
        ) : null}
      </div>

      {codeSentTo || (!isVerified && currentRealEmail && compact) ? (
        <form onSubmit={handleVerifyCode} className="space-y-2 pt-1">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              placeholder="6 haneli kod"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              className="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white px-3 font-mono text-base tracking-widest"
              required
            />
            <Button type="submit" disabled={busyAction !== null}>
              {busyAction === 'verify' ? 'Doğrulanıyor...' : 'Kodu Onayla'}
            </Button>
          </div>
          {codeSentTo ? (
            <p className="text-xs text-gray-600">
              Kod <strong>{codeSentTo}</strong> adresine gönderildi (10 dk geçerli; spam klasörünü de
              kontrol edin).
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
