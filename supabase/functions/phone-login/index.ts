// Taşeron Puantaj — Supabase Edge Function: Telefon Numarası + Şifre ile Giriş (Kullanıcı Numaralandırma Korumalı)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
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
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    return jsonResponse({ error: 'Sunucu yapılandırması eksik.' }, 500);
  }

  const body = (await req.json().catch(() => null)) as {
    phone?: unknown;
    password?: unknown;
    captchaToken?: unknown;
  } | null;

  const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const captchaToken = typeof body?.captchaToken === 'string' ? body.captchaToken.trim() : '';

  if (!phone || !password) {
    return jsonResponse({ error: 'Telefon numarası ve şifre zorunludur.' }, 400);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: resolvedEmail, error: resolveError } = await supabaseAdmin.rpc(
    'resolve_login_email_by_phone',
    { p_phone: phone },
  );

  if (resolveError) {
    return jsonResponse({ error: 'Giriş kontrolü sırasında hata oluştu.' }, 500);
  }

  const loginEmail = typeof resolvedEmail === 'string' ? resolvedEmail.trim() : '';
  if (!loginEmail) {
    return jsonResponse({ error: 'Telefon numarası veya şifre hatalı.' }, 401);
  }

  const supabaseAuth = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: signInData, error: signInError } = await supabaseAuth.auth.signInWithPassword({
    email: loginEmail,
    password,
    options: captchaToken ? { captchaToken } : undefined,
  });

  if (signInError || !signInData.session) {
    const msg = (signInError?.message || '').toLowerCase();
    if (msg.includes('captcha')) {
      return jsonResponse(
        { error: 'Güvenlik doğrulaması geçersiz. Lütfen robot doğrulamasını yenileyip deneyin.' },
        400,
      );
    }
    return jsonResponse({ error: 'Telefon numarası veya şifre hatalı.' }, 401);
  }

  return jsonResponse({
    session: {
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
    },
  });
});
