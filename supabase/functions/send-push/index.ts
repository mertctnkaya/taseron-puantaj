// Taşeron Puantaj — Supabase Edge Function: FCM HTTP v1 Push Gönderici
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface ResolveResult {
  allowed: boolean;
  error?: string;
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  tokens?: string[];
}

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

function getServiceAccount(): ServiceAccount | null {
  const rawJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Partial<ServiceAccount>;
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          project_id: parsed.project_id,
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      return null;
    }
  }

  const projectId = Deno.env.get('FIREBASE_PROJECT_ID');
  const clientEmail = Deno.env.get('FIREBASE_CLIENT_EMAIL');
  const privateKey = Deno.env.get('FIREBASE_PRIVATE_KEY');
  if (projectId && clientEmail && privateKey) {
    return {
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n'),
    };
  }

  return null;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      iat: now,
      exp: now + 3600,
    }),
  );

  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const signatureBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signatureBuffer))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth token hatası (${tokenRes.status}): ${errText}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error('Google OAuth access_token dönmedi.');
  }
  return tokenData.access_token;
}

function isPermanentInvalidTokenError(status: number, errorBody: string): boolean {
  if (status === 404) return true;
  return (
    errorBody.includes('UNREGISTERED') ||
    errorBody.includes('INVALID_ARGUMENT') && errorBody.includes('registration token')
  );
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
    return jsonResponse({ error: 'Supabase ortam değişkenleri eksik.' }, 500);
  }

  const serviceAccount = getServiceAccount();
  if (!serviceAccount) {
    return jsonResponse(
      { error: 'Firebase Service Account secret (FIREBASE_SERVICE_ACCOUNT_JSON) tanımlı değil.' },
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

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const event = typeof body?.event === 'string' ? body.event.trim() : '';
  if (!event) {
    return jsonResponse({ error: 'Bildirim olayı (event) belirtilmeli.' }, 400);
  }

  const { data: resolved, error: resolveError } = await supabaseAdmin.rpc('resolve_push_targets', {
    p_caller_id: user.id,
    p_event: event,
    p_payload: body || {},
  });

  if (resolveError) {
    return jsonResponse({ error: resolveError.message }, 500);
  }

  const target = (resolved || {}) as ResolveResult;
  if (!target.allowed) {
    return jsonResponse({ error: target.error || 'Yetkisiz bildirim isteği.' }, 403);
  }

  const tokens = Array.isArray(target.tokens) ? target.tokens.filter(Boolean) : [];
  if (tokens.length === 0) {
    return jsonResponse({ sent: 0, failed: 0, totalTokens: 0 });
  }

  try {
    const accessToken = await getGoogleAccessToken(serviceAccount);
    const fcmEndpoint = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

    const title = target.title || 'Taşeron Puantaj';
    const msgBody = target.body || '';
    const targetUrl = target.url || '/';
    const tag = target.tag || 'taseron-puantaj';

    let sent = 0;
    let failed = 0;
    const invalidTokens: string[] = [];

    const CHUNK_SIZE = 20;
    for (let i = 0; i < tokens.length; i += CHUNK_SIZE) {
      const chunk = tokens.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map(async (fcmToken) => {
          try {
            const res = await fetch(fcmEndpoint, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                message: {
                  token: fcmToken,
                  notification: {
                    title,
                    body: msgBody,
                  },
                  data: {
                    title,
                    body: msgBody,
                    url: targetUrl,
                    tag,
                  },
                  webpush: {
                    headers: {
                      Urgency: 'high',
                    },
                    fcm_options: {
                      link: targetUrl,
                    },
                  },
                },
              }),
            });

            if (res.ok) {
              sent += 1;
              return;
            }

            failed += 1;
            const errBody = await res.text().catch(() => '');
            if (isPermanentInvalidTokenError(res.status, errBody)) {
              invalidTokens.push(fcmToken);
            }
          } catch {
            failed += 1;
          }
        }),
      );
    }

    if (invalidTokens.length > 0) {
      await supabaseAdmin
        .from('device_tokens')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in('fcm_token', invalidTokens);
    }

    return jsonResponse({
      sent,
      failed,
      totalTokens: tokens.length,
      deactivated: invalidTokens.length,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Push gönderiminde sunucu hatası.' },
      500,
    );
  }
});
