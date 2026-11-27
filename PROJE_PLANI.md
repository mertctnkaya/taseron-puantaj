# Taşeron Puantaj — Master Proje Planı (v1.1)

> **Uygulama Adı:** **Taşeron Puantaj** (`com.taseronpuantaj.app`)  
> **Durum:** v1.1 — Kullanıcı kararları işlenmiş güncel plan (yeni fikirlere açık)  
> **Hedef Platformlar:** Responsive Web (Vercel) + Native Mobil Uygulama (Android & iOS — Capacitor)  
> **Backend & Altyapı:** Supabase (PostgreSQL + RLS + Auth + Realtime + Storage + Edge Functions) + Firebase Cloud Messaging (FCM HTTP v1)  
> **Referans Veri Seti:** `dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md` (103 benzersiz durak + 6 genel bölge + 3 resmi ilan durağı + 5 fiziksel servis koridoru)

---

## 0. Alınan Temel Ürün Kararları Özeti

| Konu | Karar |
| :--- | :--- |
| **Uygulama Adı & Paket ID** | **Taşeron Puantaj** (`com.taseronpuantaj.app`) |
| **Davet Kodu Yapısı** | **Sadece İK bazlı** (`hr_organizations.invite_code`). Çalışan İK kodunu girerek İK firmasına katılır; İK birden fazla fabrikaya bağlıysa işçiyi ilgili fabrikaya atar. |
| **Çoklu İK & Aktiflik Kuralı** | Çalışan birden fazla İK firmasına kayıtlı olabilir, ancak **aynı anda yalnızca 1 İK (+ bağlı fabrikası) Aktif** olabilir; diğerleri Pasif bekler. Çalışan Ayarlar'dan aktif İK'sını değiştirebilir veya ayrılabilir. |
| **Evrak & Kimlik Profili** | Çalışan profiline sonradan **T.C. Kimlik No** ve opsiyonel belgeler (**Adli Sicil Kaydı, Nüfus Kayıt Örneği, Kimlik Ön/Arka Yüz, Sağlık Raporu, İSG Belgesi** vb.) yükleyebilir; bağlı İK yöneticileri bu belgeleri profil üzerinden **doğrudan uygulama içinde okuyabilir**. |
| **SMS OTP Stratejisi** | Başlangıçta ücretsiz **Mock / Test SMS OTP**; canlıya geçişte tek ayarla düşük maliyetli yerli SMS sağlayıcıya (**Netgsm / İleti Merkezi**) bağlanacak adaptör mimarisi. |
| **Yevmiye TL & Dinamik Saatler** | İK günlük vardiya saatlerini esnek biçimde güncelleyebilir (örn. `10:00–18:30` erken çıkış veya `08:30–20:30` mesai) ve o günün **yevmiye/mesai TL tutarını** çalışanın menüsüne anında yansıtabilir. |
| **Çoklu Servis Yönetimi** | Bir İK, aynı fabrika/vardiya için **birden fazla servis aracı/hattı** (plaka, şoför, kapasite, durak sırası ve saatleri) tanımlayabilir; her araç için düzenli metin ve Excel çıktısı alabilir. |
| **Onaylanan Ek Özellikler** | 6.1–6.12 arasındaki tüm saha özellikleri (geç iptal takibi, düzenli metin & Excel saat çıktısı, çift yönlü yoklama, waitlist, güvenilirlik & kara liste, çakışma engeli, İSG/SGK bayrakları, şeffaf puantaj & dönem kilidi, WhatsApp ayrıştırıcı, offline destek, KVKK gizliliği, saha sorumlusu rolü) plana **kesin kapsam** olarak eklendi. |

---

## 1. Problem Tanımı ve Saha Analizi

Türkiye genelinde fabrikalara günlükçü / yevmiyeci / taşeron işçi temin eden İK firmaları ve fabrika operasyon ekipleri, hâlâ **WhatsApp grupları ve manuel Excel tabloları** ile süreç yürütmeye çalışmaktadır. İncelenen gerçek WhatsApp grup kayıtları (*OPLOG Gündüz 10-22 Vardiyası*) ve 10 ayrı saha verisinden çıkarılan temel kriz noktaları şunlardır:

| Saha Sorunu (Gerçek Gözlem) | Operasyonel Zarar | Taşeron Puantaj Çözümü |
| :--- | :--- | :--- |
| **Tekrarlı ve başkasının adına yazılan mesajlar** *(Eda'nın Hatice Nur adına yazması, 30 dk sonra Hatice Nur'un kendini tekrar yazması)* | Şişirilmiş personel sayısı, boş servis koltuğu, fabrika nezdinde güven kaybı | Her çalışanın tekil hesabı; tek vardiya için tek katılım kaydı (`UNIQUE` kısıtı) |
| **Ad ve durağın bölünmüş/eksik/hatalı yazılması** *(`cevrekuruyemis`, `aveme`, `cevzili`, `Shell`, 2 ayrı mesaja bölme)* | İK personelinin saatlerce mesaj ayıklaması, yanlış durağa servis gitmesi | Standartlaştırılmış `master_stops` envanteri + yazım hatası/halk dili alias araması + belirsizlik bayrakları |
| **Gece geç saatte mesaj silme / son dakika iptali** *(21:51'de İK'nın "ismini silenlerden kesinti yapılacak" uyarısı)* | Eksik personel, son dakika güzergâh patlaması, çalışan-İK kavgası | Silme yerine şeffaf iptal kaydı + İptal Son Saati (Cutoff) kilidi ve `Geç İptal` işaretlemesi *(yaptırım/kesinti kararı tamamen İK'ya aittir, uygulama sadece kayıt ve bilgi verir)* |
| **Birden fazla İK sorumlusunun aynı grubu yönetmesi** *(Detay Envanter, Detay Stok Selçuk)* | Kimin kimi eklediği/güncellediği belli değil | Çoklu üyeli **İK Grubu (`hr_organizations`)**, rol bazlı yetki ve tam işlem geçmişi (Audit Log) |
| **Telefon numaralarının herkese açık olması** *(WhatsApp grubunda tüm numaraların görünmesi)* | KVKK ihlali ve çalışanlar arası gizlilik/rahatsızlık riski | Uygulama içi sohbette telefon numaraları diğer çalışanlara tamamen gizli |
| **Servis planlama, değişken saatler ve ücret karmaşası** | Şoföre yanlış liste gitmesi, erken çıkış/mesai ücretinin net olmaması, ay sonu puantaj kavgaları | Çoklu servis hattı yönetimi + düzenli Excel & metin saat çıktısı + günlük dinamik saat/yevmiye TL gösterimi |

---

## 2. Teknoloji Yığını (Tech Stack) ve Sistem Mimarisi

```mermaid
flowchart TB
    subgraph Clients["İstemci Katmanı (Tek Kod Tabanı — Taşeron Puantaj)"]
        Web["Responsive Web App\n(React + Vite + TypeScript + Tailwind CSS)\nVercel Hosting"]
        Mobile["Android & iOS Mobil App\n(Capacitor + @capacitor-firebase/messaging)"]
    end

    subgraph Backend["Supabase Platformu"]
        Auth["Supabase Auth\n(E-posta/Telefon + Şifre + 2FA)"]
        SMSHook["Send SMS Hook\n(Edge Function — Mock / Netgsm / İleti Merkezi Adaptörü)"]
        DB["PostgreSQL + pg_trgm\n(Sıkı RLS Multi-Tenant İzolasyon)"]
        RT["Supabase Realtime\n(Anlık Chat, Katılım & Vardiya Güncellemeleri)"]
        Edge["Supabase Edge Functions\n(FCM Gönderici, Signed URL, Kod Üretici)"]
        Storage["Supabase Private Storage\n(Özel Evraklar: Adli Sicil, Nüfus, Kimlik Ön/Arka)"]
    end

    subgraph External["Harici Servisler"]
        SMS["SMS Sağlayıcı\n(Faz 1: Mock OTP → Canlı: Netgsm / İleti Merkezi)"]
        FCM["Firebase Cloud Messaging\n(FCM HTTP v1 API — Yüksek Öncelikli Push)"]
    end

    Web --> Auth
    Web --> DB
    Web --> RT
    Web --> Storage
    Mobile --> Auth
    Mobile --> DB
    Mobile --> RT
    Mobile --> Storage
    Mobile <--> FCM

    Auth --> SMSHook --> SMS
    Edge --> FCM
    DB --> Edge
```

### Teknoloji Seçimleri

1. **Frontend:** `React 19` + `Vite` + `TypeScript` + `Tailwind CSS` + `TanStack Query` (veri önbellekleme ve offline/zayıf internet toleransı) + `React Router` + `Lucide Icons` + `SheetJS (xlsx)` (düzenli Excel saat/servis/puantaj çıktıları).
2. **Mobil (Capacitor):**
   - App ID: `com.taseronpuantaj.app`, App Name: `Taşeron Puantaj`
   - `@capacitor/core`, `@capacitor/android`, `@capacitor/ios`
   - `@capacitor-firebase/messaging` *(Android ve iOS'ta doğrudan gerçek FCM token üretimi)*
   - `@capacitor/app` (Android geri tuşu & deep-link), `@capacitor/status-bar`, `@capacitor/keyboard`, `@capacitor/preferences` (offline önbellek), `@capacitor/camera` *(evrak/kimlik fotoğrafı yükleme kolaylığı)*.
3. **Backend & Veritabanı:** **Supabase** (PostgreSQL + RLS + Realtime + Private Storage + Edge Functions).
   - PostgreSQL `pg_trgm` eklentisi ile durak isimleri ve alias'larda bulanık Türkçe arama.
4. **Push Bildirimleri (FCM HTTP v1):**
   - Uygulama tamamen kapalıyken (`killed` / `Doze mode`) bile ulaşması için Android `priority: "HIGH"` ve özel bildirim kanalları (`urgent_shifts`, `announcements`, `chat_messages`).
5. **SMS OTP Doğrulama (Adaptör Mimarisi):**
   - **Geliştirme / İlk Sürüm:** Ücretsiz **Mock SMS OTP** (kod veritabanı/Edge Function akışından geçer, test ortamında ekranda/konsolda gösterilir — tüm doğrulama akışı birebir gerçek gibi çalışır).
   - **Canlıya Geçiş:** `SMS_PROVIDER=netgsm` veya `iletimerkezi` env değişkeniyle kod değiştirmeden düşük maliyetli yerli SMS sağlayıcıya geçiş.

---

## 3. Kullanıcı Rolleri ve Yetki Mimarisi (3 Katmanlı Yapı)

### 3.1. Katman 1 — Kurucu / Süper Admin Paneli (Sadece Sana Özel)

> [!CAUTION]
> **Kurucu Hesap Güvenliği:** Aşağıdaki başlangıç şifresi **yalnızca ilk veritabanı seed işlemi için referanstır**. Kod tabanına (Git'e) düz metin olarak yazılmayacak; `.env` / Supabase Secrets içindeki `FOUNDER_INITIAL_PASSWORD` değişkeni üzerinden basılacak, ilk girişte mutlaka değiştirilecek ve **TOTP 2FA (Google Authenticator)** zorunlu olarak aktif edilecektir.

* **Önceden Hazır Kurucu Hesabı:**
  * **E-posta:** `m3rt7132@gmail.com`
  * **Önerilen Güçlü Başlangıç Şifresi:** `K9#mV4!pQ8@xL2$zR7&w`
  * **Erişim:** Ayrı kurucu rotası (`/founder-console`) + sunucu tarafı `auth_is_super_admin()` RLS kontrolü.

* **Kurucu Paneli Yetkileri:**
  1. **Fabrika Yönetimi:** Fabrika ekle/düzenle/pasife al; fabrika adı, il/ilçe, adres, harita konumu, varsayılan vardiya şablonları (örn. `10:00–22:00`, `08:30–18:30`, `22:00–10:00`), iptal son saati (cutoff), benzersiz **Fabrika Kodu** (`FAB-OPLOG-41`).
  2. **İK Grubu & Bağlantı Yönetimi:**
     - 3 sekme: **Fabrikaya Bağlı İK'lar** / **Boşta (Fabrikasız) İK'lar** / **Askıya Alınmış İK'lar**.
     - İK gruplarını fabrikalara bağlama ve çıkarma (Many-to-Many: bir İK birden fazla fabrikaya, bir fabrika birden fazla İK'ya bağlanabilir).
     - İK üyelerinin rollerini görüntüleme ve düzenleme.
  3. **Genel Yevmiyeci Havuzu:** Tüm kayıtlı çalışanlar, hangi İK'da aktif oldukları, arama/filtreleme, hesap askıya alma.
  4. **Global Durak Envanteri (Master Stops):** 112+ kalıcı durağın yönetimi, alias ekleme, belirsiz durakları doğrulama, İK'lardan gelen durak önerilerini genel havuza alma.
  5. **Sistem & Denetim Kayıtları (Audit Logs):** Tüm kritik değişikliklerin değiştirilemez geçmişi.

---

### 3.2. Katman 2 — İnsan Kaynakları (İK / Taşeron Firma) Tarafı

Tek paylaşılan hesap yerine **İK Grubu (`hr_organizations`)** ve altında **bireysel İK Üyeleri (`hr_members`)** bulunur.

* **Kayıt & Giriş:** Kendi mailleri + telefon + şifre ile kayıt, kayıt sırasında tek seferlik SMS OTP doğrulaması.
* **İK Bazlı Tek Davet Kodu (`hr_organizations.invite_code`):**
  - Her İK firmasının kendi benzersiz davet kodu vardır (örn. `DETAY-4821`).
  - Yevmiyeciler bu kodu girerek o İK firmasına katılır. İK firması tek fabrikaya bağlıysa çalışan otomatik o fabrikaya atanır; birden fazla fabrikaya bağlıysa İK çalışanı ilgili fabrikaya atar veya değiştirir.

* **İK İçi Rol & Yetki Matrisi:**

| Yetki / İşlem | `org_owner` (İK Firma Sahibi) | `hr_manager` (İK Operasyon Yöneticisi) | `field_supervisor` (Saha Sorumlusu / Ekipbaşı) |
| :--- | :---: | :---: | :---: |
| İK ekibine üye ekle / çıkar / rol değiştir | ✅ | ❌ | ❌ |
| İK davet kodunu yenile & istenen belge şablonunu ayarla | ✅ | ✅ | ❌ |
| Çalışan belgelerini (Adli Sicil, Nüfus, Kimlik) & TC'sini görüntüle | ✅ | ✅ | ❌ *(Gizlilik)* |
| Desteklenen durakları aç/kapat & **çoklu servis hatları** tanımla | ✅ | ✅ | ❌ |
| Vardiya aç/kapa, **dinamik saat & yevmiye TL tutarı** belirle | ✅ | ✅ | ❌ |
| Yevmiyeci ekle/çıkar/fabrika ata/kara listeye al | ✅ | ✅ | ❌ |
| Yevmiyeci durağını değiştir | ✅ | ✅ | ✅ |
| Katılım (`Geliyor/Gelmiyor`) ve Gerçek Yoklama (`Geldi/Gelmedi`) işaretle | ✅ | ✅ | ✅ |
| Günlük saat & mesai puantajını kaydet/düzenle | ✅ | ✅ | ✅ *(Kendi vardiyası)* |
| Özel Push Bildirim (FCM) gönder | ✅ | ✅ | ❌ |
| Sohbeti (Chat) aç/kapat & mesaj sil/sabitle | ✅ | ✅ | ✅ *(Kendi vardiyası)* |
| Düzenli Excel & WhatsApp metin servis/saat çıktısı al | ✅ | ✅ | ✅ *(Servis listesi)* |

* **İK Paneli Temel Modülleri:**
  1. **Çoklu Servis Hattı & Araç Yönetimi (`shuttle_routes`):**
     - Bir İK aynı fabrika/vardiya için **dilediği kadar servis aracı** tanımlayabilir (örn. *Servis 1: Darıca `41 P 5993` — 19 koltuk*, *Servis 2: Beylikbağı `41 P 1713` — 19 koltuk*, *Servis 3: Çayırova `34 PRE 60` — 27 koltuk*).
     - Her servis aracına kendi durak sırası, her duraktan geçiş saati, plaka, şoför adı ve telefonu girilir (5 hazır koridor şablonundan tek tıkla kopyalanabilir).
     - Her servis aracı için koltuk doluluk oranı (`16/19`) canlı görünür.
  2. **Desteklenen Durak Yönetimi (`hr_supported_stops`):**
     - Global durak havuzu (`master_stops`) daima korunur; İK kendi desteklediği durakları açar/kapatır veya yeni durak ekler/önerir.
  3. **Dinamik Vardiya, Saat & Yevmiye TL Yönetimi:**
     - Vardiya açarken o güne özel saat aralığı ve ücret belirlenebilir (örn. normalde `10:00–22:00` olan vardiya bugün erken çıkışlı `10:00–18:30` / `1.200 TL`, veya `08:30–18:30` yerine mesaili `08:30–20:30` / `1.500 TL + 300 TL mesai`).
     - İK gün içinde saat veya ücret güncellediğinde çalışanın menüsüne anında yansır ve isteğe bağlı push bildirimi gönderilir.
     - **Kontenjan (Kota) & Yedek Liste (Waitlist):** Vardiya kotası dolunca yeni katılanlar otomatik yedek listeye alınır; biri iptal ederse sıradaki yedek kişiye bildirim gider.
  4. **Çift Yönlü Yoklama, Geç İptal & Güvenilirlik:**
     - Akşam beyanı (`Geliyor / Gelmiyor / Yedek / Geç İptal`) ile ertesi gün gerçekleşen durum (`Geldi / Gelmedi / Yarım Gün / Geç Kaldı`) ayrı tutulur.
     - Cutoff saatinden sonra iptal edenler `Geç İptal` etiketiyle İK'ya bildirilir (yaptırım/kesinti/çıkarma kararı tamamen İK'ya aittir).
     - Her çalışanın yanında devam güvenilirlik rozeti ve tek tıkla kara liste (Blacklist) aksiyonu bulunur.
  5. **Çalışan Profili & Doğrudan Belge Okuyucu:**
     - İK, kendisine bağlı çalışanların profilinden **T.C. Kimlik No** bilgisini ve yüklenen belgeleri (**Adli Sicil, Nüfus, Kimlik Ön/Arka, Sağlık Raporu, İSG**) harici indirmeye gerek kalmadan **doğrudan uygulama içi PDF/Görsel görüntüleyicide** okuyabilir.
     - 4 hızlı evrak onay bayrağı (`Kimlik`, `SGK Girişi`, `İSG Eğitimi`, `Sağlık Raporu`) ile eksiği olan çalışanlar listede sarı uyarıyla görünür.
  6. **Düzenli Metin & Excel Saat / Servis / Puantaj Çıktısı:**
     - **Servis Listesi Çıktısı (Araç Bazlı):** Her servis aracı için durak sırasına ve biniş saatine göre dizilmiş, düzenli **Excel (`.xlsx`)** dosyası ve şoföre WhatsApp'tan atmaya hazır **temiz metin çıktısı**.
     - **Saat & Hakediş Puantaj Çıktısı:** Seçilen gün/hafta/ay için çalışan bazlı giriş-çıkış saatleri, normal saat, fazla mesai, günlük yevmiye TL, toplam hakediş ve dönem kilidi içeren muhasebeye hazır **Excel (`.xlsx`)**.
  7. **Kontrollü Sohbet (Chat) & Hedefli Push Bildirimleri (FCM):**
     - Tek tıkla açılıp kapanabilen fabrika sohbeti (+ opsiyonel otomatik kapanma saati).
     - Tüm ekibe, sadece yarın geleceklere, sadece belirli bir servis/durağa veya tek kişiye uygulama kapalıyken bile ulaşan FCM push bildirimleri.
  8. **WhatsApp Metni Yapıştır → Ayrıştır Geçiş Aracı:**
     - Uygulamaya geçiş sürecinde WhatsApp'tan gelen eski tip mesajları kopyala-yapıştır ile otomatik olarak ad-soyad, standart durak ve belirsizlik bayraklarına ayıran yardımcı araç.

---

### 3.3. Katman 3 — Yevmiyeci (Çalışan) Tarafı

30–50+ yaş ve teknolojiyle arası olmayan kullanıcılar için son derece basit, büyük butonlu, net Türkçe arayüz:

* **Kayıt & Giriş:**
  - Kayıt: Ad Soyad, Telefon (`05XX XXX XX XX`), E-posta, Şifre + tek seferlik SMS OTP doğrulaması (başlangıçta Mock OTP).
  - Giriş: Telefon + Şifre (varsayılan) veya E-posta + Şifre.
* **İK'ya Katılma & Aktif İK Yönetimi:**
  - Giriş sonrası ana ekranda **"İK Kodunu Gir ve Katıl"** kutusu (örn. `DETAY-4821`).
  - Çalışan birden fazla İK firmasına katılabilir ancak **aynı anda sadece 1 İK (+ atanmış fabrikası) Aktif** olur.
  - `Ayarlar → İK Firmalarım` ekranında kayıtlı olduğu İK'ları görür; aktif İK'yı değiştirebilir (aktif vardiyada çakışma varsa uyarır) veya bir İK'dan tamamen ayrılabilir.
* **Çalışan Ana Menüsü (4 Sade Alt Sekme):**
  1. **`Ana Sayfa` (Duyurular, Vardiya & Katılım):**
     - Üstte sabitlenmiş **İK Duyuruları** ve varsa o günün **Saat/Ücret Değişikliği Kartı** *(örn. "Bugün 10:00–18:30 erken çıkış — Yevmiye: 1.250 TL")*.
     - Dev butonlarla **Bugün & Yarın Katılım:**
       - ✅ **YARIN GELİYORUM** *(Kota doluysa "Yedek Listeye Yazıl" seçeneği)*
       - ❌ **GELMİYORUM** *(Hızlı sebep seçimi; cutoff saati geçtiyse "Son iptal saati geçti, İK'ya Geç İptal olarak bildirilecektir" uyarısı)*
       - 📅 **ŞU TARİHLERDE YOKUM** *(Tarih aralığı + sebep)*
     - O günkü durağı, servis saati ve vardiya/ücret özeti.
  2. **`Servisim & Saatler` (Servis Bilgisi + Puantaj & Kazancım):**
     - Hangi servis aracına atandığı (hat adı, plaka, şoför bilgisi, kendi durağından geçiş saati, Google Haritalar linki — **offline önbellekli**, internet yokken bile görünür).
     - **"Çalışma Saatlerim & Kazancım"**: İK'nın girdiği günlük çalışma saatleri (örn. `08:30–20:30`), fazla mesai ve o güne ait yevmiye TL tutarları + aylık toplam özet.
  3. **`Sohbet`:**
     - İK sohbeti açtıysa aktif fabrika grubunda mesajlaşma; kapattıysa bilgi bandı.
     - Diğer çalışanların telefon numaraları kesinlikle gizlidir.
  4. **`Ayarlar` (Durağım, Belgelerim & İK Listem):**
     - **Durağım:** İK'nın desteklediği duraklardan akıllı Türkçe/alias aramalı seçim (`aveme`, `gtü`, `cevzili`, `halkmar`, `castel`) + opsiyonel yedek durak + listede yoksa **"Özel Yaz / İK'ya Bildir"**.
     - **Kimlik & Belgelerim (Opsiyonel):**
       - T.C. Kimlik Numarası ekleme/güncelleme.
       - İK'nın istediği belgeleri telefondan fotoğraf çekerek veya PDF seçerek yükleme (**Adli Sicil Kaydı**, **Nüfus Kayıt Örneği**, **Kimlik Ön Yüz**, **Kimlik Arka Yüz**, **Sağlık Raporu**, **İSG Belgesi**). Yüklenen belgeyi sadece kendisi ve aktif İK yöneticileri görebilir.
     - **İK Firmalarım:** Kayıtlı İK listesi, aktif/pasif geçişi, yeni İK kodu girme, İK'dan ayrılma.

---

## 4. Durak Envanteri Analizi ve Veritabanı Entegrasyonu

`dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md` dosyasındaki tüm veriler seed scripti ile `master_stops` ve `corridor_templates` tablolarına aktarılır:

* **112 Kalıcı Global Durak:** 34 Darıca + 44 Gebze + 18 Çayırova + 7 şube/konum belirsiz (`Emin Değilim`) + 6 genel mahalle/bölge dışı (`requires_confirmation`) + 3 resmi ilan ek durağı (`Yeni Adliye`, `Yenikent`, `Şifa`).
* **5 Hazır Servis Koridoru Şablonu:** Hat 1 (Darıca), Hat 2 (Beylikbağı/Adem Yavuz/Çayırova), Hat 3 (Çayırova/Gaziler/Kavak), Hat 4 (Gebze Merkez/Köşklüçeşme), Hat 5 (Darıca/Gebze/Kirazpınar). İK birden fazla servis aracı eklerken bu şablonları tek tıkla kopyalayıp saat ve plaka düzenleyebilir.
* **Akıllı Türkçe & Fuzzy Arama:** ASCII normalizasyonu + `aliases TEXT[]` + `pg_trgm` benzerlik skoru + **10 çakışan isim grubu** (`Shell`, `Opet`, `Durak Büfe`, `Çınar`, `Kültür Merkezi`, `Mezarlık`, `PTT`, `TOKİ`, `Keresteciler`, `Petek Fırın`) için ilçe/mahalle/adres zorunlu gösterimi ve sarı uyarı rozeti.

---

## 5. Veritabanı Şeması (Supabase PostgreSQL)

```mermaid
erDiagram
    profiles ||--o{ hr_members : "İK üyesi"
    profiles ||--o{ worker_documents : "belgeleri"
    profiles ||--o{ hr_worker_memberships : "kayıtlı İK'lar"
    hr_organizations ||--o{ hr_members : "üyeler"
    hr_organizations ||--o{ hr_worker_memberships : "yevmiyeciler"
    hr_organizations ||--o{ factory_hr_links : "bağlı fabrikalar"
    factories ||--o{ factory_shifts : "vardiya şablonları"
    factories ||--o{ factory_hr_links : "hizmet veren İK'lar"
    factory_hr_links ||--o{ hr_supported_stops : "desteklenen duraklar"
    master_stops ||--o{ hr_supported_stops : "global durak"
    factory_hr_links ||--o{ shuttle_routes : "çoklu servis araçları"
    shuttle_routes ||--o{ shuttle_route_stops : "durak saat sırası"
    factory_hr_links ||--o{ shift_instances : "günlük vardiyalar"
    shift_instances ||--o{ attendance_records : "katılım + yoklama + saat + TL"
    factory_hr_links ||--o{ chat_messages : "sohbet"
    profiles ||--o{ device_tokens : "FCM tokenları"
```

### Temel Tablolar (v1.1 Güncellemeleriyle)

1. **`profiles`:** `id (UUID PK)`, `full_name`, `phone (UNIQUE, +90...)`, `phone_verified_at`, `email`, `tc_kimlik_no (TEXT NULL — şifreli/kısıtlı erişim)`, `system_role ('super_admin' | 'hr' | 'worker')`, `is_active`, `kvkk_accepted_at`, `created_at`.
2. **`worker_documents`** *(Yeni — Özel Belge Deposu)*:
   - `id`, `worker_id (FK -> profiles)`, `doc_type ('adli_sicil' | 'nufus_kayit' | 'kimlik_on' | 'kimlik_arka' | 'saglik_raporu' | 'isg_belgesi' | 'diger')`, `storage_path (Supabase Private Bucket)`, `file_name`, `mime_type`, `uploaded_at`, `verified_by_hr_id (UUID NULL)`, `verified_at`.
3. **`factories` & `factory_shifts`:** Fabrika kodu (`FAB-OPLOG-41`), adres, varsayılan vardiya şablonları, varsayılan cutoff saati.
4. **`hr_organizations`:** `id`, `name`, `invite_code (UNIQUE, örn. DETAY-4821 — sadece İK bazlı)`, `requested_doc_types (TEXT[] — İK'nın opsiyonel istediği belge tipleri)`, `status ('pending' | 'active' | 'suspended')`, `created_by`, `created_at`.
5. **`hr_members`:** `id`, `hr_org_id`, `profile_id`, `role ('org_owner' | 'hr_manager' | 'field_supervisor')`, `is_active`.
6. **`factory_hr_links`** *(Fabrika ↔ İK Çalışma Alanı)*: `id`, `factory_id`, `hr_org_id`, `is_active`, `chat_enabled`, `chat_auto_close_time`, `linked_by_admin`.
7. **`hr_worker_memberships`** *(Güncellendi — Çoklu İK Kaydı + Tek Aktif İK Kuralı)*:
   - `id`, `hr_org_id (FK -> hr_organizations)`, `worker_id (FK -> profiles)`, `assigned_workspace_id (FK -> factory_hr_links NULL — İK'nın atadığı fabrika)`, `is_currently_active (BOOLEAN default false)`, `primary_stop_id (FK -> master_stops)`, `secondary_stop_id (FK -> master_stops NULL)`, `custom_stop_text`, `assigned_shuttle_route_id (FK -> shuttle_routes NULL)`, `status ('active' | 'left' | 'removed' | 'blacklisted')`, `docs_checklist (JSONB)`, `joined_at`.
   - **Veritabanı Kısıtı (Tek Aktif İK Garantisi):**
     `CREATE UNIQUE INDEX uq_worker_single_active_hr ON hr_worker_memberships(worker_id) WHERE is_currently_active = true AND status = 'active';`
8. **`master_stops`, `hr_supported_stops`, `stop_requests`, `corridor_templates`:** Kalıcı 112+ durak, İK destek seçimleri, özel durak bildirimleri ve 5 hazır koridor şablonu.
9. **`shuttle_routes` & `shuttle_route_stops`** *(Çoklu Servis Araçları)*:
   - `shuttle_routes`: `id`, `workspace_id`, `name`, `plate_number`, `driver_name`, `driver_phone`, `show_driver_phone_to_workers (BOOLEAN)`, `capacity (INT)`, `is_active`.
   - `shuttle_route_stops`: `id`, `route_id`, `master_stop_id`, `stop_order (INT)`, `pickup_time (TIME)`.
10. **`shift_instances`** *(Güncellendi — Dinamik Saat & Yevmiye TL)*:
    - `id`, `workspace_id`, `factory_shift_id`, `shift_date (DATE)`, `planned_start_time (TIME)`, `planned_end_time (TIME)`, `actual_start_time (TIME NULL — erken çıkış / mesai güncellemesi)`, `actual_end_time (TIME NULL)`, `daily_wage_tl (NUMERIC(10,2) NULL)`, `overtime_hourly_wage_tl (NUMERIC(10,2) NULL)`, `schedule_note (TEXT NULL — örn. "Bugün 18:30 erken çıkış")`, `cancel_cutoff_at (TIMESTAMPTZ)`, `quota (INT NULL)`, `status ('open' | 'full' | 'closed' | 'locked')`, `created_by`.
11. **`attendance_records`** *(Katılım + Yoklama + Saat + Günlük Hakediş TL)*:
    - `id`, `shift_instance_id`, `worker_id`, `intent_status ('coming' | 'not_coming' | 'waitlist' | 'late_cancelled' | 'no_response')`, `intent_reason`, `intent_updated_at`, `override_stop_id`, `assigned_shuttle_route_id`, `actual_status ('pending' | 'present' | 'absent' | 'half_day' | 'late')`, `worked_start_time (TIME NULL)`, `worked_end_time (TIME NULL)`, `worked_hours (NUMERIC(4,2))`, `overtime_hours (NUMERIC(4,2))`, `calculated_wage_tl (NUMERIC(10,2) NULL)`, `hr_note`, `updated_by`, `UNIQUE(shift_instance_id, worker_id)`.
12. **`worker_absences`**, **`announcements`**, **`announcement_reads`**, **`chat_messages`**, **`device_tokens`**, **`notification_logs`**, **`audit_logs`**.

---

## 6. Güvenlik & KVKK Mimarisi

1. **Sıkı Multi-Tenant RLS:** Tüm tablolarda varsayılan `DENY ALL`; `auth_is_super_admin()`, `auth_is_hr_org_member()`, `auth_is_active_worker()` `SECURITY DEFINER` fonksiyonlarıyla tam izolasyon.
2. **Hassas Veri & Belge Güvenliği (T.C. Kimlik + Adli Sicil/Nüfus/Kimlik Fotoğrafları):**
   - Belgeler herkese açık bucket'ta DEĞİL, **Supabase Private Storage**'da tutulur.
   - İK yöneticisi (`org_owner` / `hr_manager`) belgeyi açmak istediğinde Edge Function yetkiyi doğrular ve yalnızca **60 saniye geçerli Signed URL** üretir; bu erişim `audit_logs`'a kaydedilir.
   - `field_supervisor` (saha sorumlusu) ve diğer işçiler kesinlikle başka bir işçinin T.C. kimliğini, telefonunu veya belgelerini göremez.
   - Bir işçi bir İK'dan ayrıldığında veya o İK'yı pasife aldığında (veya çıkarıldığında), eski İK'nın belge görüntüleme yetkisi otomatik kesilir.
3. **Rol & Puantaj Manipülasyon Koruması:** Çalışan kendi `actual_status`, `worked_hours`, `calculated_wage_tl` veya `system_role` alanlarını değiştiremez.
4. **Kurucu Hesabı Güvenliği:** Zorunlu TOTP 2FA, `.env` / Secrets yönetimi, kodda sıfır hardcoded gizli anahtar.
5. **SMS OTP & Rate Limiting:** Mock OTP modunda dahi brute-force / 60sn bekleme kuralı aktif; canlıya geçerken doğrudan Netgsm/İleti Merkezi adaptörüne bağlanır.

---

## 7. Tasarım Sistemi ve UX Prensipleri (30–50+ Yaş & Saha Dostu)

* **Nötr Gri-Beyaz Kurumsal Tema (AI-Slop Yok):** `#F3F4F6` sayfa zemini, `#FFFFFF` net çerçeveli kartlar, `#111827` koyu yüksek kontrast metin, `#1E293B` ana aksiyonlar.
* **Semantik Durum Renkleri:** Yalnızca anlam taşıyan yerlerde Yeşil (Geliyorum/Onaylı), Kırmızı (Gelmiyorum/Geç İptal/Uyarı), Amber (Beklemede/Yedek/Belirsiz Durak).
* **Büyük ve Net Kontroller:** Minimum `48px–56px` buton yüksekliği, `16px+` gövde metni, ikon + açık Türkçe metin etiketleri, çalışan tarafında en fazla 4 alt sekme.

---

## 8. Fazlandırılmış Geliştirme Yol Haritası

### Faz 1 — Çekirdek Altyapı, Auth (Mock SMS), Kurucu Paneli ve Durak Envanteri
* Vite + React + TypeScript + Tailwind kurulumu (`Taşeron Puantaj` tasarım sistemi).
* Supabase tüm tablo şemaları, tek aktif İK partial unique index'i, sıkı RLS politikaları, Private Storage belge bucket'ı, `pg_trgm` Türkçe durak arama.
* `dar_ca_gebze_ay_rova_servis_duraklar_envanteri.md` içindeki 112 durak + 5 koridor şablonunun veritabanı seed scripti.
* Kurucu hesabı (`m3rt7132@gmail.com`) seed + TOTP 2FA.
* Telefon/E-posta kayıt + Mock SMS OTP adaptörü.
* **Kurucu Paneli:** Fabrika ekle/düzenle + vardiya şablonları + fabrika kodu, İK listesi (bağlı/boşta), İK-Fabrika bağla/çıkar, genel yevmiyeci havuzu, global durak yönetimi, audit log.

### Faz 2 — İK Operasyon Paneli & Çalışan Mobil-First Deneyimi
* **İK Paneli:** İK grubu & üye/rol yönetimi (`org_owner`, `hr_manager`, `field_supervisor`), İK bazlı davet kodu, desteklenen duraklar, **çoklu servis hattı/aracı** yönetimi, dinamik vardiya + **saat/yevmiye TL** tanımlama, kontenjan & yedek liste (waitlist), çift yönlü yoklama, geç iptal takibi, güvenilirlik & kara liste, İSG/SGK evrak bayrakları ve **uygulama içi belge okuyucu**, **düzenli Excel & WhatsApp metin servis/saat çıktıları**, duyuru panosu.
* **Çalışan Tarafı:** İK koduyla katılma, **Ayarlar'dan aktif İK seçimi (tek aktif kuralı)**, Bugün/Yarın Geliyorum-Gelmiyorum (sebep + geç iptal uyarısı) + Tarih aralığında yokum, akıllı alias aramalı durak seçimi + "Özel yaz / İK'ya bildir", **Servisim & Saatler/Kazancım** (offline önbellekli), **Kimlik (TC) & Belge Yükleme**.

### Faz 3 — Kontrollü Sohbet, Push Bildirimleri, WhatsApp Ayrıştırıcı & Capacitor Mobil
* Supabase Realtime ile İK tarafından açılıp kapatılabilen fabrika sohbeti (telefon numaraları gizli).
* Firebase FCM HTTP v1 + `@capacitor-firebase/messaging` ile hedefli push bildirimleri (uygulama kapalıyken bile).
* Geçiş dönemi için **WhatsApp Metni Yapıştır → Ayrıştır** İK aracı.
* Aylık puantaj dönem kilidi ve muhasebe Excel çıktısı.
* Capacitor Android & iOS derleme (`com.taseronpuantaj.app`), Vercel üretim deploy'u ve kapsamlı RLS/güvenlik/offline doğrulama testleri.

---

## 9. Doğrulama ve Test Planı

* **Multi-Tenant RLS & Gizlilik Testi:** İK-A'nın İK-B'nin yevmiyecilerine, belgelerine, T.C. kimliklerine, sohbetine veya puantajına erişemediğinin; çalışanların birbirinin telefonunu/belgesini göremediğinin; tek aktif İK kısıtının DB seviyesinde zorlandığının testi.
* **Durak & WhatsApp Ayrıştırıcı Testi:** `aveme`, `cevzili`, `halkmar`, `gtü`, `castel`, `nülüfer`, `Shell`, `Opet` gibi gerçek verilerle doğru eşleşme ve belirsizlik uyarısı testleri.
* **Çıktı & Ücret Testi:** Çoklu servis araçları için durak-saat sıralı düzenli Excel & WhatsApp metin çıktılarının ve erken çıkış / fazla mesai dinamik TL hesaplarının doğrulanması.
* **Mobil (Capacitor) & Offline Testi:** Uygulama tamamen kapalıyken (`force close`) FCM bildirimi gelmesi, internet kesikken servis/saat bilgisinin görüntülenmesi ve 360px ekranda 30–50+ yaş kullanıcı akışı testi.
