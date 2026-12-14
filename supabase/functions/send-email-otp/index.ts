// Taşeron Puantaj — Supabase Edge Function: 6 Haneli E-posta Doğrulama Kodu Gönderici (Resend & Brevo)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_STRICT_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function isValidTargetEmail(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254 || email.includes('..')) return false;
  if (email.endsWith('@tel.taseronpuantaj.app')) return false;
  return EMAIL_STRICT_REGEX.test(email);
}

function parseFromHeader(rawFrom: string): { name: string; email: string } {
  const match = rawFrom.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim().replace(/^"|"$/g, ''), email: match[2].trim() };
  }
  return { name: 'Taşeron Puantaj', email: rawFrom.trim() };
}

function buildOtpEmailHtml(code: string, recipientEmail: string): string {
  return `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #111827; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
  <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">E-posta Doğrulama Kodunuz</h2>
  <p style="margin: 0 0 16px; font-size: 15px; line-height: 1.6; color: #374151;">
    <strong>${recipientEmail}</strong> adresini Taşeron Puantaj hesabınızda doğrulamak ve İK firmasına katılmak için aşağıdaki 6 haneli kodu uygulamaya girin:
  </p>
  <div style="margin: 22px 0; padding: 16px; background: #f3f4f6; border: 1px solid #d1d5db; border-radius: 10px; text-align: center; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a;">
    ${code}
  </div>
  <p style="margin: 0 0 8px; font-size: 13px; color: #4b5563;">
    Bu kod <strong>10 dakika</strong> boyunca geçerlidir ve yalnızca sizin hesabınız için üretilmiştir.
  </p>
  <p style="margin: 0; font-size: 12px; color: #6b7280;">
    Bu işlemi siz başlatmadıysanız lütfen bu e-postayı dikkate almayın.
  </p>
</div>`.trim();
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Yalnızca POST desteklenir.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Sunucu yapılandırması eksik.' }, 500);
  }

  const resendApiKey = Deno.env.get('RESEND_API_KEY')?.trim() || '';
  const brevoApiKey = Deno.env.get('BREVO_API_KEY')?.trim() || '';
  if (!resendApiKey && !brevoApiKey) {
    return jsonResponse(
      {
        error:
          'E-posta gönderim servisi (RESEND_API_KEY veya BREVO_API_KEY) henüz yapılandırılmamış.',
      },
      503,
    );
  }

  const authHeader = req.headers.get('Authorization') || '';
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    return jsonResponse({ error: 'Yetkilendirme tokenı eksik.' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(jwt);

  if (authError || !user) {
    return jsonResponse({ error: 'Geçersiz oturum.' }, 401);
  }

  const body = (await req.json().catch(() => null)) as { email?: unknown } | null;
  let targetEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!targetEmail) {
    const { data: prof } = await supabaseAdmin
      .from('profiles')
      .select('email')
      .eq('id', user.id)
      .single();
    targetEmail = typeof prof?.email === 'string' ? prof.email.trim().toLowerCase() : '';
    if (!targetEmail && user.email) {
      targetEmail = user.email.trim().toLowerCase();
    }
  }

  if (!isValidTargetEmail(targetEmail)) {
    return jsonResponse({ error: 'Lütfen geçerli bir kişisel e-posta adresi girin.' }, 400);
  }

  const { data: issued, error: issueError } = await supabaseAdmin.rpc(
    'issue_email_verification_code',
    {
      p_profile_id: user.id,
      p_email: targetEmail,
    },
  );

  if (issueError || !issued) {
    return jsonResponse(
      { error: issueError?.message || 'Doğrulama kodu oluşturulamadı.' },
      400,
    );
  }

  const code = String((issued as { code?: string }).code || '');
  if (code.length !== 6) {
    return jsonResponse({ error: 'Doğrulama kodu üretilemedi.' }, 500);
  }

  const subject = 'Taşeron Puantaj — E-posta Doğrulama Kodunuz';
  const html = buildOtpEmailHtml(code, targetEmail);

  if (resendApiKey) {
    const fromHeader =
      Deno.env.get('MAIL_FROM')?.trim() || 'Taşeron Puantaj <onboarding@resend.dev>';
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [targetEmail],
        subject,
        html,
      }),
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text().catch(() => '');
      return jsonResponse(
        { error: `E-posta gönderilemedi (Resend): ${errText || resendRes.status}` },
        502,
      );
    }
  } else {
    const rawFrom = Deno.env.get('MAIL_FROM')?.trim() || 'Taşeron Puantaj <noreply@taseronpuantaj.app>';
    const sender = parseFromHeader(rawFrom);
    const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: targetEmail }],
        subject,
        htmlContent: html,
      }),
    });

    if (!brevoRes.ok) {
      const errText = await brevoRes.text().catch(() => '');
      return jsonResponse(
        { error: `E-posta gönderilemedi (Brevo): ${errText || brevoRes.status}` },
        502,
      );
    }
  }

  return jsonResponse({
    ok: true,
    email: targetEmail,
    expires_in_seconds: 600,
  });
});
