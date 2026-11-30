import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const primaryMdPath = path.join(rootDir, 'durak_envanter.md');
const legacyMdPath = path.join(rootDir, 'dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md');
const mdPath = fs.existsSync(primaryMdPath) ? primaryMdPath : legacyMdPath;
const jsonOutPath = path.join(rootDir, 'src', 'data', 'masterStops.json');
const sqlOutPath = path.join(rootDir, 'supabase', 'migrations', '0003_seed_master_stops.sql');

const AMBIGUITY_RULES = [
  { group: 'Shell', pattern: /\bshell\b/i },
  { group: 'Opet', pattern: /\bopet\b/i },
  { group: 'Durak Büfe', pattern: /durak\s*b[uü]fe/i },
  { group: 'Çınar', pattern: /[cç][iı]nar/i },
  { group: 'Kültür Merkezi', pattern: /k[uü]lt[uü]r\s*merkezi|ahmetpembeg[uü]ll[uü]/i },
  { group: 'Mezarlık', pattern: /mezarl[iı][gğk]/i },
  { group: 'PTT', pattern: /\bptt\b/i },
  { group: 'TOKİ', pattern: /\btok[iı]\b/i },
  { group: 'Keresteciler', pattern: /kerestec|sa[gğ]lamlar\s*kereste/i },
  { group: 'Petek Fırın', pattern: /petek/i },
];

function trNormalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(text, existingSlugs) {
  let base = trNormalize(text).replace(/\s+/g, '_').replace(/^_+|_+$/g, '');
  if (!base) base = 'durak';
  let candidate = base;
  let counter = 2;
  while (existingSlugs.has(candidate)) {
    candidate = `${base}_${counter++}`;
  }
  existingSlugs.add(candidate);
  return candidate;
}

function stripMd(text) {
  return String(text || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .trim();
}

function extractBacktickAliases(rawCell, canonicalName) {
  const aliases = new Set();
  const matches = rawCell.matchAll(/`([^`]+)`/g);
  for (const m of matches) {
    const val = m[1].trim();
    if (val) {
      aliases.add(val);
      const norm = trNormalize(val);
      if (norm) aliases.add(norm);
    }
  }
  const canonicalNorm = trNormalize(canonicalName);
  if (canonicalNorm) aliases.add(canonicalNorm);
  return Array.from(aliases);
}

function extractMapsUrl(cell) {
  const match = cell.match(/\((https:\/\/[^)]+)\)/);
  return match ? match[1].trim() : null;
}

function parseIntCell(cell) {
  const num = parseInt(stripMd(cell), 10);
  return Number.isFinite(num) ? num : 0;
}

function detectDistrict(name, address, defaultDistrict) {
  if (defaultDistrict && defaultDistrict !== 'Belirsiz') return defaultDistrict;
  const hay = `${name} ${address}`;
  if (/darıca/i.test(hay)) return 'Darıca';
  if (/çayırova|şekerpınar|gtü/i.test(hay)) return 'Çayırova';
  if (/gebze|beylikbağı|kirazpınar|adem yavuz|mutlukent/i.test(hay)) return 'Gebze';
  if (/körfez/i.test(hay)) return 'Körfez';
  return 'Belirsiz';
}

function detectAmbiguity(name, aliases, noteText) {
  const combined = `${name} ${aliases.join(' ')} ${noteText || ''}`;
  for (const rule of AMBIGUITY_RULES) {
    if (rule.pattern.test(combined)) {
      return rule.group;
    }
  }
  return null;
}

function parseTableRows(sectionLines) {
  const rows = [];
  for (const line of sectionLines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    if (/^\|\s*:?---/.test(trimmed)) continue;
    if (/^\|\s*(Standart|Orijinal Durak|Bölge \/ Mahalle)/i.test(trimmed)) continue;
    const parts = trimmed.split('|').slice(1, -1).map((p) => p.trim());
    if (parts.length >= 5) rows.push(parts);
  }
  return rows;
}

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function sqlTextArray(arr) {
  if (!arr || arr.length === 0) return `ARRAY[]::text[]`;
  return `ARRAY[${arr.map((v) => sqlStr(v)).join(', ')}]::text[]`;
}

function main() {
  const raw = fs.readFileSync(mdPath, 'utf8');
  const lines = raw.split(/\r?\n/);

  const sections = {};
  let currentHeading = '';
  for (const line of lines) {
    if (/^#{2,3}\s+/.test(line)) {
      currentHeading = line.replace(/^#{2,3}\s+/, '').trim();
      if (!sections[currentHeading]) sections[currentHeading] = [];
    } else if (currentHeading) {
      sections[currentHeading].push(line);
    }
  }

  const existingSlugs = new Set();
  const stops = [];

  const mainSections = [
    { key: '2.1. Darıca Durakları', district: 'Darıca', stopType: 'specific_stop' },
    {
      key: '2.2. Gebze Durakları (Merkez, Beylikbağı, Kirazpınar, Mutlukent, Adem Yavuz)',
      district: 'Gebze',
      stopType: 'specific_stop',
    },
    { key: '2.3. Çayırova Durakları (GTÜ ve Şekerpınar Dahil)', district: 'Çayırova', stopType: 'specific_stop' },
    { key: '2.4. Şubesi / Konumu Halen Belirsiz Olan Duraklar (`Emin Değilim`)', district: 'Belirsiz', stopType: 'specific_stop' },
  ];

  for (const sec of mainSections) {
    const secLines = sections[sec.key] || [];
    const rows = parseTableRows(secLines);
    for (const cols of rows) {
      const canonicalName = stripMd(cols[0]);
      if (!canonicalName || /Mimar Sinan \/ Diğer Kısa Yazımlar/i.test(canonicalName)) continue;

      const aliases = extractBacktickAliases(cols[1], canonicalName);
      const uniqueWorkerCount = parseIntCell(cols[2]);
      const address = stripMd(cols[3]);
      const mapsUrl = extractMapsUrl(cols[4]);
      const notes = stripMd(cols[5] || '');
      const district = detectDistrict(canonicalName, `${address} ${notes}`, sec.district);
      const isUncertain = sec.key.startsWith('2.4') || /Emin Değilim/i.test(notes);
      const ambiguityGroup = detectAmbiguity(canonicalName, aliases, notes);

      stops.push({
        slug: slugify(canonicalName, existingSlugs),
        canonical_name: canonicalName,
        city: 'Kocaeli',
        district,
        address,
        maps_url: mapsUrl,
        aliases,
        unique_worker_count: 0,
        stop_type: sec.stopType,
        confidence: isUncertain ? 'uncertain' : 'verified',
        is_ambiguous: Boolean(ambiguityGroup) || sec.key.startsWith('2.4'),
        ambiguity_group: ambiguityGroup,
        default_corridor: null,
        notes: null,
      });
    }
  }

  // Bölüm 3: Genel Bölge / Bölge Dışı
  const generalLines = sections['3. Genel Bölge / Spesifik Durak Belirtilmeyenler ve Bölge Dışı Kayıtlar'] || [];
  for (const cols of parseTableRows(generalLines)) {
    const canonicalName = stripMd(cols[0]);
    if (!canonicalName) continue;
    const aliases = extractBacktickAliases(cols[1], canonicalName);
    const districtNote = stripMd(cols[3]);
    const mapsUrl = extractMapsUrl(cols[4]);
    const district = detectDistrict(canonicalName, districtNote, 'Belirsiz');

    stops.push({
      slug: slugify(canonicalName, existingSlugs),
      canonical_name: canonicalName,
      city: 'Kocaeli',
      district,
      address: districtNote,
      maps_url: mapsUrl,
      aliases,
      unique_worker_count: 0,
      stop_type: 'general_area',
      confidence: /Emin Değilim/i.test(districtNote) ? 'uncertain' : 'verified',
      is_ambiguous: true,
      ambiguity_group: 'Genel Bölge',
      default_corridor: null,
      notes: null,
    });
  }

  // Bölüm 5.1: Resmi İlan Ek Durakları
  const officialAdStops = [
    {
      canonical_name: 'Gebze Yeni Adliye',
      district: 'Gebze',
      address: 'Güzeller / Sultan Orhan Mah., Gebze Adliye Sarayı, 41400 Gebze/Kocaeli',
      maps_url: 'https://www.google.com/maps/search/?api=1&query=Gebze+Adliye+Sarayi+Kocaeli',
      aliases: ['yeni adliye', 'gebze yeni adliye', 'adliye'],
    },
    {
      canonical_name: 'Gebze Yenikent',
      district: 'Gebze',
      address: 'Yenikent Mah., 41400 Gebze/Kocaeli',
      maps_url: 'https://www.google.com/maps/search/?api=1&query=Yenikent+Mahallesi+Gebze+Kocaeli',
      aliases: ['yenikent', 'gebze yenikent'],
    },
    {
      canonical_name: 'Tuzla Şifa Mahallesi',
      district: 'Tuzla / Şifa',
      address: 'Şifa Mah., Tuzla/İstanbul (Çayırova–Şifa sınırı)',
      maps_url: 'https://www.google.com/maps/search/?api=1&query=Sifa+Mahallesi+Tuzla+Istanbul',
      aliases: ['sifa', 'şifa', 'sifa mahallesi', 'tuzla sifa'],
    },
  ];

  for (const adStop of officialAdStops) {
    stops.push({
      slug: slugify(adStop.canonical_name, existingSlugs),
      canonical_name: adStop.canonical_name,
      city: adStop.district.includes('Tuzla') ? 'İstanbul' : 'Kocaeli',
      district: adStop.district,
      address: adStop.address,
      maps_url: adStop.maps_url,
      aliases: adStop.aliases,
      unique_worker_count: 0,
      stop_type: 'ad_route_only',
      confidence: 'verified',
      is_ambiguous: false,
      ambiguity_group: null,
      default_corridor: null,
      notes: null,
    });
  }

  // Bölüm 5.2: 5 Fiziksel Koridor
  const corridorLines =
    sections['5.2. Excel Servis Saatlerinden Çıkarılan Gerçek Fiziksel Koridorlar (5 Ana Hat)'] || [];
  const corridors = [];
  for (let i = 0; i < corridorLines.length; i++) {
    const line = corridorLines[i].trim();
    const headerMatch = line.match(/^\d+\.\s+\*\*(Hat\s+\d+\s+[–-]\s+[^(]+)\s*\(([^)]+)\):\*\*/);
    if (headerMatch) {
      const title = headerMatch[1].trim();
      const meta = headerMatch[2].trim();
      const plateMatch = meta.match(/`([^`]+)`/);
      const timeRangeMatch = meta.match(/(\d{2}:\d{2}[–-]\d{2}:\d{2})/);
      const nextLine = (corridorLines[i + 1] || '').trim();
      const stopParts = nextLine
        .split('→')
        .map((s) => s.replace(/`/g, '').replace(/\.$/, '').trim())
        .filter(Boolean);

      const corridorStops = stopParts.map((part, idx) => {
        const m = part.match(/^(.*?)\s*\((\d{2}:\d{2})\)$/);
        const label = m ? m[1].trim() : part;
        const pickupTime = m ? m[2] : null;
        const normLabel = trNormalize(label);
        const matched = stops.find(
          (st) =>
            trNormalize(st.canonical_name) === normLabel ||
            st.aliases.some((a) => trNormalize(a) === normLabel) ||
            trNormalize(st.canonical_name).includes(normLabel),
        );
        if (matched && !matched.default_corridor) {
          matched.default_corridor = title;
        }
        return {
          stop_order: idx + 1,
          label,
          pickup_time: pickupTime,
          matched_slug: matched ? matched.slug : null,
        };
      });

      corridors.push({
        slug: trNormalize(title).replace(/\s+/g, '_'),
        name: title,
        sample_plate: plateMatch ? plateMatch[1] : null,
        time_window: timeRangeMatch ? timeRangeMatch[1] : null,
        stops: corridorStops,
      });
    }
  }

  const CLEAN_ADDRESS_OVERRIDES = {
    nenehatun_yayla_pastanesi_flormar:
      'Nenehatun Mah., Battal Gazi Cd. No:93, 41700 Darıca/Kocaeli (Flormar yanı)',
    darica_istasyon_adnan_menderes_bicir_giyim:
      'İstasyon Cd. / Adnan Menderes Cd. No:470/A, 41700 Darıca/Kocaeli',
    gebze_macka_market: 'Mustafapaşa Mah., Şht. Yılmaz Argon Cd., 41400 Gebze/Kocaeli',
    sir_market_muhtemelen_cayirova_ozgurluk:
      'Özgürlük Mah., Mehmet Akif Ersoy Cd. No:60, 41420 Çayırova/Kocaeli',
    bizim_market: 'Darıca Merkez / Çınaraltı civarı (Şube netleştirilmeli)',
    opet_sube_belirsiz:
      'Beylikbağı / Cumhuriyet Mah., 2252. Sk. No:10 civarı, 41400 Gebze/Kocaeli',
    ptt_sube_belirsiz: 'Çayırova / Darıca PTT Şubesi (Şube netleştirilmeli)',
    kultur_merkezi_hangisi_belirsiz:
      'Çayırova Prof. Dr. Necmettin Erbakan Kültür Merkezi civarı (Şube netleştirilmeli)',
    peynirci_baba_sube_belirsiz: 'Gebze Merkez Peynirci Baba Şubesi (Şube netleştirilmeli)',
    tas_firin:
      'Mustafapaşa Mah., Yeni Bağdat Cd. No:525 veya Tatlıkuyu, 41400 Gebze/Kocaeli',
    ataturk_mahallesi: 'Atatürk Mah., 41420 Çayırova/Kocaeli',
    baris_mahallesi: 'Barış Mah., Koşuyolu / Dr. Zeki Acar Cd. civarı, 41400 Gebze/Kocaeli',
    inonu_mahallesi: 'İnönü Mah., 41400 Gebze/Kocaeli',
    sekerpinar: 'Şekerpınar Mah., 41420 Çayırova/Kocaeli',
    korfez_bolge_disi: 'Körfez / Kocaeli (Bölge dışı)',
  };

  for (const s of stops) {
    if (CLEAN_ADDRESS_OVERRIDES[s.slug]) {
      s.address = CLEAN_ADDRESS_OVERRIDES[s.slug];
    }
  }

  fs.mkdirSync(path.dirname(jsonOutPath), { recursive: true });
  fs.writeFileSync(
    jsonOutPath,
    JSON.stringify({ generated_at: new Date().toISOString(), stops, corridors }, null, 2),
    'utf8',
  );

  // SQL Seed Üretimi
  const sqlLines = [
    '-- Otomatik üretildi: node scripts/parse-stops-inventory.mjs',
    '-- Kaynak: dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md',
    '',
    'INSERT INTO public.master_stops (',
    '  slug, canonical_name, city, district, address, maps_url, aliases,',
    '  unique_worker_count, stop_type, confidence, is_ambiguous, ambiguity_group,',
    '  default_corridor, notes',
    ') VALUES',
  ];

  const stopTuples = stops.map(
    (s) =>
      `  (${sqlStr(s.slug)}, ${sqlStr(s.canonical_name)}, ${sqlStr(s.city)}, ${sqlStr(s.district)}, ${sqlStr(s.address)}, ${sqlStr(s.maps_url)}, ${sqlTextArray(s.aliases)}, ${s.unique_worker_count}, ${sqlStr(s.stop_type)}, ${sqlStr(s.confidence)}, ${s.is_ambiguous}, ${sqlStr(s.ambiguity_group)}, ${sqlStr(s.default_corridor)}, ${sqlStr(s.notes)})`,
  );
  sqlLines.push(stopTuples.join(',\n'));
  sqlLines.push(
    'ON CONFLICT (slug) DO UPDATE SET',
    '  canonical_name = EXCLUDED.canonical_name,',
    '  city = EXCLUDED.city,',
    '  district = EXCLUDED.district,',
    '  address = EXCLUDED.address,',
    '  maps_url = EXCLUDED.maps_url,',
    '  aliases = EXCLUDED.aliases,',
    '  unique_worker_count = EXCLUDED.unique_worker_count,',
    '  stop_type = EXCLUDED.stop_type,',
    '  confidence = EXCLUDED.confidence,',
    '  is_ambiguous = EXCLUDED.is_ambiguous,',
    '  ambiguity_group = EXCLUDED.ambiguity_group,',
    '  default_corridor = EXCLUDED.default_corridor,',
    '  notes = EXCLUDED.notes;',
    '',
  );

  sqlLines.push('-- 5 Fiziksel Koridor Şablonu');
  sqlLines.push(
    'INSERT INTO public.corridor_templates (slug, name, sample_plate, time_window) VALUES',
  );
  sqlLines.push(
    corridors
      .map(
        (c) =>
          `  (${sqlStr(c.slug)}, ${sqlStr(c.name)}, ${sqlStr(c.sample_plate)}, ${sqlStr(c.time_window)})`,
      )
      .join(',\n'),
  );
  sqlLines.push(
    'ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, sample_plate = EXCLUDED.sample_plate, time_window = EXCLUDED.time_window;',
    '',
  );

  for (const c of corridors) {
    sqlLines.push(`DELETE FROM public.corridor_template_stops WHERE corridor_id = (SELECT id FROM public.corridor_templates WHERE slug = ${sqlStr(c.slug)});`);
    for (const cs of c.stops) {
      sqlLines.push(
        `INSERT INTO public.corridor_template_stops (corridor_id, master_stop_id, stop_order, label, pickup_time) SELECT ct.id, ms.id, ${cs.stop_order}, ${sqlStr(cs.label)}, ${cs.pickup_time ? sqlStr(cs.pickup_time) + '::time' : 'NULL'} FROM public.corridor_templates ct LEFT JOIN public.master_stops ms ON ms.slug = ${sqlStr(cs.matched_slug)} WHERE ct.slug = ${sqlStr(c.slug)};`,
      );
    }
  }

  fs.mkdirSync(path.dirname(sqlOutPath), { recursive: true });
  fs.writeFileSync(sqlOutPath, sqlLines.join('\n') + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        totalStops: stops.length,
        byType: {
          specific_stop: stops.filter((s) => s.stop_type === 'specific_stop').length,
          general_area: stops.filter((s) => s.stop_type === 'general_area').length,
          ad_route_only: stops.filter((s) => s.stop_type === 'ad_route_only').length,
        },
        corridors: corridors.length,
      },
      null,
      2,
    ),
  );
}

main();
