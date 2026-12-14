#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT_DIR, 'supabase', 'migrations');
const DIST_DIR = path.join(ROOT_DIR, 'supabase', 'dist-provision');

const args = process.argv.slice(2);
const bundleOnly = args.includes('--bundle-only');
const dbUrlIndex = args.indexOf('--db-url');
const dbUrl = dbUrlIndex >= 0 ? args[dbUrlIndex + 1] : process.env.TENANT_DB_URL || '';

if (!fs.existsSync(MIGRATIONS_DIR)) {
  console.error('Hata: supabase/migrations klasörü bulunamadı.');
  process.exit(1);
}

const migrationFiles = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((name) => /^\d{4}_.*\.sql$/i.test(name))
  .sort((a, b) => a.localeCompare(b, 'en'));

if (migrationFiles.length === 0) {
  console.error('Hata: Çalıştırılacak SQL migrasyon dosyası bulunamadı.');
  process.exit(1);
}

if (bundleOnly || !dbUrl) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const parts = migrationFiles.map((fileName) => {
    const content = fs.readFileSync(path.join(MIGRATIONS_DIR, fileName), 'utf8').trim();
    return `-- ============================================================\n-- MIGRATION: ${fileName}\n-- ============================================================\n${content}\n`;
  });
  const outPath = path.join(DIST_DIR, 'full-tenant-schema.sql');
  fs.writeFileSync(outPath, parts.join('\n'), 'utf8');
  console.log(
    `[provision-tenant] ${migrationFiles.length} migrasyon tek dosyada birleştirildi -> ${path.relative(ROOT_DIR, outPath)}`,
  );
  if (!dbUrl) {
    console.log(
      '[provision-tenant] İpucu: Doğrudan uzak veritabanına basmak için --db-url "postgresql://..." parametresi verin.',
    );
    process.exit(0);
  }
}

console.log(`[provision-tenant] ${migrationFiles.length} migrasyon hedef DB üzerine uygulanıyor...`);
for (const fileName of migrationFiles) {
  const fullPath = path.join(MIGRATIONS_DIR, fileName);
  console.log(`  -> ${fileName}`);
  execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', fullPath], {
    stdio: 'inherit',
  });
}

const seedScript = path.join(ROOT_DIR, 'scripts', 'parse-stops-inventory.mjs');
if (fs.existsSync(seedScript)) {
  console.log('[provision-tenant] Durak envanteri kontrolü için scripts/parse-stops-inventory.mjs hazır.');
}
console.log('[provision-tenant] Dedicated müşteri veritabanı kurulumu başarıyla tamamlandı.');
