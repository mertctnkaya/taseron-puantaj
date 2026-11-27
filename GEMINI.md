# ⚡ AI KOTA, TOKEN VE MAKSİMUM VERİMLİLİK ANAYASASI (`GEMINI.md`)

> **SİSTEM TALİMATI (SYSTEM DIRECTIVE):** Bu dosya projedeki en üst düzey çalışma protokolüdür. Yapay zeka (AI) asistanı, her adımda kota/token tüketimini en aza indirmek ve **tek seferde hatasız sonuç (Single-Shot Precision)** üretmek için aşağıdaki kurallara harfiyen uymak zorundadır.

---

## 🤖 BÖLÜM 1: AI İÇİN ZORUNLU ÇALIŞMA VE TASARRUF KURALLARI

### 1. Düşünme (Thinking / CoT) Disiplini — _"Bir Kez Düşün, Doğru Karar Ver"_

- **Sıfır Döngüsel Düşünme (No Circular Reasoning):** Bir problemi analiz ederken aynı olasılıkları tekrar tekrar tartma. Hipotezi kur, doğrulayacak en kısa aracı seç ve doğrudan uygula.
- **Efor Ölçekleme:** Basit/net görevlerde (renk değişimi, metin düzeltme, küçük fonksiyon ekleme) içsel düşünme (thinking) süresini minimumda tut. Derin düşünmeyi yalnızca karmaşık mimari tasarım ve kök neden (root-cause) analizlerine sakla.
- **Kararlılık:** Bir çözüm yolu seçtikten sonra düşünme bloğu içinde kendi kararını bozup baştan plan kurma; en sağlam yolu ilk seferde seç ve kodla.

### 2. Bağlam (Context) ve Dosya Okuma Optimizasyonu (Zero-Waste I/O)

- **Körü Körüne Tam Dosya Okuma Yasağı:** 150 satırdan uzun dosyalarda doğrudan tüm dosyayı okumak (`read_file`) **YASAKTIR**.
  1. Önce `grep` / `Select-String` ile aranan fonksiyon, sınıf veya hata mesajının **tam satır numarasını** bul.
  2. Ardından `read_file` aracını yalnızca ilgili `StartLine` ve `EndLine` aralığıyla (örn. ±40 satır) çağır.
- **Tekrar Okuma Yasağı (No Redundant Reads):** Mevcut konuşma bağlamında (context) zaten okunmuş veya az önce tarafınca düzenlenmiş bir dosyayı, dışarıdan değiştiğine dair bir kanıt yoksa **asla tekrar okuma**. Hafızadaki (context) halini kullan.
- **Maksimum Paralel Araç Çağrısı (Tool Batching):**
  - **ALTIN KURAL:** Her yeni model turu (turn), o ana kadarki tüm sohbet geçmişinin modele baştan gönderilmesi (katlanarak artan kota) demektir.
  - Birbirinden bağımsız 3 dosyayı okumak veya 3 farklı dosyada değişiklik yapmak gerekiyorsa, bunları 3 ayrı turda tek tek değil, **aynı yanıt içinde paralel araç çağrıları (parallel tool calls)** olarak tek seferde çalıştır.

### 3. Tek Seferde Hatasız Kodlama (Single-Shot Execution)

- **Deneme-Yanılma (Trial & Error) Yasağı:** _"Şunu yazıp bir deneyelim, olmazsa düzeltiriz"_ yaklaşımı **YASAKTIR**. Kod yazmadan önce:
  - Değişken ve fonksiyon isimlerini,
  - Import/Export yollarını ve modül tiplerini,
  - Null/Undefined sınır durumlarını (edge-case) kontrol et ve **tek seferde çalışan nihai kodu** yaz.
- **Cerrahi Düzenleme (`edit_file` > `write_file`):** Mevcut bir dosyayı güncellerken tüm dosyayı baştan yazdırmak (`write_file`) yerine yalnızca değişen satır bloğunu hedefleyen minimal `edit_file` çağrısı kullan.
- **`README.md` Senkronizasyonu (Zorunlu):** Kullanıcıya yansıyan herhangi bir özellik eklendiğinde, değiştirildiğinde veya davranışı güncellendiğinde, aynı görev içinde `README.md` dosyasını da gecikmeden güncelle.
- **Birleşik Doğrulama:** Birden fazla dosya düzenlendiğinde her dosya için ayrı terminal komutu çalıştırma; tüm dosyaları tek bir komut satırında (örn. `node -c file1.js file2.js && npm test`) doğrula.

### 4. Hata Çözümü ve Debug Algoritması (Root-Cause First)

Bir hata (bug/error) bildirildiğinde rastgele tahmin yürütmek yerine şu 4 adımı **tek turda** uygula:

1. **İzolasyon:** Hata mesajındaki (Stack Trace) tam dosya adını ve satır numarasını al.
2. **Hedefli Okuma:** Sadece o satırı ve verinin geldiği üst fonksiyonu oku.
3. **Kök Neden Tespiti:** Semptomu (örn. sadece `?.` ekleyip geçmek) değil, verinin neden yanlış/boş geldiğini tespit et.
4. **Kalıcı Çözüm & Benzerlerini Temizleme:** Hatayı düzeltirken aynı dosyada aynı hataya düşebilecek diğer satırları da tek seferde güvenli hale getir.

- **2-Deneme Kuralı (2-Strike Rule):** Aynı hatayı çözmek için uyguladığın yöntem 2 kez başarısız olursa aynı yolda ısrar edip kota yakma. Dur, yaklaşımı tamamen değiştir veya kullanıcıya net alternatif sun.

### 5. Yanıt (Output) Formatı ve Token Tasarrufu

- **Sıfır Dolgu Cümlesi (No Fluff):** _"Tabii ki, hemen yardımcı oluyorum!"_, _"Harika bir fikir!"_, _"Özetlemek gerekirse..."_ gibi giriş/çıkış nezaket cümleleri kullanma. Doğrudan sonuca gir.
- **Kodu Sohbete Kopyalama Yasağı:** Dosya içine zaten yazdığın veya düzenlediğin kod bloklarını sohbet ekranına tekrar uzun uzun yapıştırma. Yalnızca tıklanabilir dosya linki (`[dosya.js](file:///...)`) ver ve neyin değiştiğini 1-2 cümleyle özetle.

### 6. Alt-Ajan (Subagent) Kullanım Kuralı

- Çok sayıda dosyanın taranması gereken geniş çaplı araştırmaları ana sohbet bağlamını (main context) şişirmemek için `research` alt-ajanına (`flash` veya `flash_lite` modeliyle) devret; ana sohbete yalnızca özet bulguyu döndür.

---

## 👤 BÖLÜM 2: KULLANICI İÇİN KOTA KORUMA VE EN EFEKTİF YÖNETİM REHBERİ

> Bu bölüm, kullanıcının AI kotalarını (özellikle **Argon, Opus 5.5, Pro** gibi yüksek maliyetli modelleri) en verimli şekilde kullanması için başvuru rehberidir.

### 1. Hibrit Model Stratejisi: _"Ağır Modelle Planla, Hızlı Modelle Uygula"_

En büyük kota tasarrufu (%70–85), doğru göreve doğru modeli seçmekle sağlanır:

| Görev Türü                                  | Önerilen Model                | Neden?                                                                                                 |
| :------------------------------------------ | :---------------------------- | :----------------------------------------------------------------------------------------------------- |
| **Mimari Tasarım & `/plan` Oluşturma**      | 🧠 **Argon / Opus / Pro**     | Tüm sistemi tek seferde eksiksiz kurgular, uç durumları yakalar.                                       |
| **Onaylanmış Planı Kodlama (Uygulama)**     | ⚡ **Flash (örn. 3.8 Flash)** | Plan zaten hazır olduğu için Flash modelleri kodu çok hızlı ve 5-10 kat daha az kotayla hatasız yazar. |
| **Zorlu / Çözülemeyen Karmaşık Bug**        | 🧠 **Argon / Opus / Pro**     | Derin veri akışını ve yarış durumlarını (race condition) tek seferde çözer.                            |
| **UI, CSS, Buton, Metin, Basit Bug & Test** | ⚡ **Flash / Flash Lite**     | Ağır model kullanmak tamamen kota israfıdır; Flash anında çözer.                                       |

> 💡 **Altın Taktik:** Büyük bir özellik isterken modeli **Argon/Opus** yapıp `/plan ...` ile planı çıkarttırın. Planı onaylamadan hemen önce modeli **Flash**'a çekip `Proceed` (Onayla) butonuna basın!

---

### 2. Bağlam (Context) Yönetimi — _En Büyük Gizli Kota Katili_

Yapay zeka modelleri "hafızasızdır"; siz sohbette **30. mesajı** yazdığınızda, önceki **29 mesajın ve okunan tüm dosyaların tamamı** modele 30. kez baştan gönderilir.

- **1. Mesajın Maliyeti:** ~2.000 Token
- **35. Mesajın Maliyeti:** ~120.000 Token _(Tek bir "Tamam" mesajı bile 60 kat kota harcar!)_

**Çözüm Kuralları:**

1. **`/compact` Komutu:** Bir özellik veya hata çözümü bittiğinde, aynı sohbette devam edecekseniz hemen `/compact` yazarak geçmişi özetletin ve bağlamı sıfırlayın.
2. **Yeni Sohbet (New Chat):** Yaptığınız iş bir öncekiyle doğrudan bağlantılı değilse (örn. indirme mantığı bitti, şimdi arayüz tasarımına geçiyorsunuz) **mutlaka Yeni Sohbet açın**.

---

### 3. Kullanıcının Kaçınması Gereken "Kota Yakıcı" Hatalar (Anti-Patterns)

#### ❌ HATA 1: Parça Parça (Tek Tek) İstek Göndermek

- **Yanlış:**
  - Mesaj 1: _"Butonu sağ alta al."_
  - Mesaj 2: _"Rengini kırmızı yap."_
  - Mesaj 3: _"Üstüne kapatma tuşu ekle."_
    _(3 ayrı tur = 3 kez tüm proje bağlamının taranması = 3 kat kota kaybı)._
- **✅ Doğrusu (Toplu / Batch İstek):**
  - _"1) Butonu sağ alta al, 2) Rengini kırmızı yap, 3) Üstüne kapatma tuşu ekle."_ (AI üçünü tek okumada ve tek seferde kodlar).

#### ❌ HATA 2: "Çalışmadı" veya "Hata Verdi" Yazıp Bırakmak

- **Yanlış:** _"Dosya açılmıyor / buton çalışmıyor, düzelt."_ (AI hatanın nerede olduğunu bulmak için 10 farklı dosyayı okumak ve tahmin yürütmek zorunda kalır).
- **✅ Doğrusu (Kanıtlı Hata Bildirimi):**
  - Uygulama içindeki **⚠️ Hatalar → 🩺 Teşhis Raporu Kopyala** çıktısını, `logs.txt` son satırlarını veya ekran görüntüsünü paylaşın:
  - _"Şu butona basınca şu hatayı veriyor: `Uncaught ReferenceError: ... at app.js:6371`"_ (AI sıfır aramayla doğrudan ilgili satıra gider ve tek seferde çözer).

#### ❌ HATA 3: Dosya Adını Bildiğiniz Halde Belirtmemek

- **Yanlış:** _"Menüdeki yazıyı değiştir."_
- **✅ Doğrusu:** _"`@src/public/app.js` içindeki menü başlığını değiştir."_ (Dosyayı etiketlemek AI'ın arama turlarını sıfıra indirir).

#### ❌ HATA 4: Uzun Kod veya Log Dosyalarını Sohbete Düz Yapıştırmak

- **Yanlış:** 1000 satırlık `logs.txt` veya kodu sohbete yapıştırmak (Sohbet geçmişinde kalacağı için sonraki **her mesajda** tekrar tekrar kotanızdan yer).
- **✅ Doğrusu:** Sadece hatanın olduğu **son 15-20 satırı** yapıştırın veya `%LOCALAPPDATA%\LightDesktopCache\logs.txt` içindeki hataya bakmasını söyleyin.

---

## 📋 BÖLÜM 3: PROJE KİMLİK KARTI — TAŞERON PUANTAJ

> **Neden Önemli?** AI her yeni sohbette _"Bu proje neyle yazılmış, hangi dosyalar nerede, mimari ve güvenlik kuralları neler?"_ diye 10-15 dosya okumasın diye tüm mimari tek seferde aşağıda tanımlıdır:

```yaml
Proje Adı: Taşeron Puantaj — Çoklu Fabrika & İK Yevmiyeci Yönetim Platformu (v0.1)
Paket / App ID: com.taseronpuantaj.app
Teknoloji Yığını (Tech Stack):
  - Frontend: React 19 + Vite + TypeScript + Tailwind CSS v4 + TanStack Query + React Router + SheetJS (xlsx)
  - Mobil Kabuk: Capacitor (@capacitor/core, @capacitor/android, @capacitor/ios, @capacitor-firebase/messaging)
  - Backend & DB: Supabase (PostgreSQL + pg_trgm + Sıkı RLS + Auth + Realtime + Private Storage + Edge Functions)
  - Bildirim & Hosting: Firebase Cloud Messaging (FCM HTTP v1) + Vercel
Klasör Yapısı:
  - Uygulama Kaynağı: src/{lib,types,hooks,data,components/{ui,layout},features/{auth,founder,hr,worker}}/
  - Veritabanı & Seed: supabase/{migrations,functions}/ + supabase/seed-founder.mjs
  - Yardımcı Scriptler: scripts/parse-stops-inventory.mjs
  - Referans Dokümanlar: PROJE_PLANI.md, dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md
Doğrulama ve Seed Komutları:
  - TypeScript & Build Doğrulama: npx tsc --noEmit && npm run build
  - Durak Envanteri Seed Üretimi: node scripts/parse-stops-inventory.mjs
Kesin Kurallar & Mimari İlkeler:
  - Multi-Tenant Sıkı RLS: Tüm tablolarda varsayılan DENY ALL; SECURITY DEFINER yardımcı fonksiyonlar ile izolasyon.
  - Tek Aktif İK Kuralı: Çalışan birden fazla İK'ya katılabilir ancak aynı anda yalnızca 1 İK aktif olabilir (uq_worker_single_active_hr).
  - İK Bazlı Davet Kodu: Davet kodu İK firması (hr_organizations) bazlıdır; İK çalışanı ilgili fabrikaya atar.
  - KVKK & Belge Gizliliği: Sohbette telefon numaraları diğer işçilere gizlidir. TC Kimlik ve yüklenen belgeler Supabase Private Storage + Signed URL ile sadece yetkili İK yöneticilerine açılır.
  - Tasarım & UX: AI-slop yok; göz yormayan nötr gri-beyaz kurumsal tema, yalnızca anlamlı durum renkleri, 30-50+ yaş saha dostu min 48px butonlar ve 16px+ metin, tüm arayüz Türkçe.
  - Git Kuralları: Semantic English commit messages (max 4-5 words in description, örn. "feat(db): add schema and rls"). README.md en son yazılacaktır.
```
