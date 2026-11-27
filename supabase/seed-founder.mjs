import { createClient } from '@supabase/supabase-js';

/**
 * Kurucu (super_admin) hesabını güvenli biçimde oluşturur / günceller.
 * Çalıştırmadan önce .env veya ortam değişkenlerini ayarlayın:
 *   VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FOUNDER_EMAIL, FOUNDER_INITIAL_PASSWORD
 */
const url = process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const founderEmail = process.env.FOUNDER_EMAIL || 'm3rt7132@gmail.com';
const founderPassword = process.env.FOUNDER_INITIAL_PASSWORD;

if (!url || !serviceKey || !founderPassword) {
  console.error(
    'Eksik ortam değişkeni! VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ve FOUNDER_INITIAL_PASSWORD tanımlı olmalıdır.',
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  const { data: usersData, error: listErr } = await admin.auth.admin.listUsers();
  if (listErr) throw listErr;

  const existing = usersData.users.find(
    (u) => u.email?.toLowerCase() === founderEmail.toLowerCase(),
  );

  let userId = existing?.id;

  if (!userId) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: founderEmail,
      password: founderPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Kurucu Yönetici', kvkk_accepted: true },
    });
    if (createErr) throw createErr;
    userId = created.user.id;
    console.log('Kurucu kullanıcı oluşturuldu:', userId);
  } else {
    console.log('Mevcut kurucu kullanıcı bulundu:', userId);
  }

  const { error: upsertErr } = await admin.from('profiles').upsert({
    id: userId,
    full_name: 'Kurucu Yönetici',
    email: founderEmail,
    system_role: 'super_admin',
    is_active: true,
    kvkk_accepted_at: new Date().toISOString(),
  });
  if (upsertErr) throw upsertErr;

  console.log(`Başarılı: ${founderEmail} hesabı super_admin olarak doğrulandı.`);
}

main().catch((err) => {
  console.error('Seed hatası:', err);
  process.exit(1);
});
