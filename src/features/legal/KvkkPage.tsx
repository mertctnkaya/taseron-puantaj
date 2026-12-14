import { PublicInfoShell } from '@/components/layout/PublicInfoShell';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

export function KvkkPage() {
  return (
    <PublicInfoShell>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">6698 Sayılı KVKK</Badge>
            <span className="text-xs text-gray-500">Son Güncelleme: 14 Aralık 2026</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">
            Kişisel Verilerin Korunması Aydınlatma Metni
          </h1>
          <p className="text-base text-gray-600">
            Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu’nun (“KVKK”) 10. maddesi
            uyarınca kişisel verilerinizin hangi amaçlarla işlendiği, kimlerle paylaşılabileceği ve
            yasal haklarınız konusunda sizi bilgilendirmek amacıyla hazırlanmıştır.
          </p>
        </div>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">1. Veri Sorumlusu ve Kapsam</h2>
            <p className="text-base text-gray-700">
              Platform üzerinden davet koduyla katıldığınız ve fiilen çalışma ilişkisi kurduğunuz
              ilgili İnsan Kaynakları / Taşeron firması (“İK Firması”), çalışanlara ait özlük,
              puantaj ve servis verileri bakımından KVKK kapsamında <strong>Veri Sorumlusu</strong>{' '}
              sıfatını taşır. Taşeron Puantaj platformu ise İK Firması adına operasyonel süreçlerin
              yürütülmesini sağlayan teknik hizmet sağlayıcı konumundadır.
            </p>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">2. İşlenen Kişisel Veriler</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-base text-gray-700">
              <li>
                <strong>Kimlik ve İletişim Bilgileri:</strong> Ad, soyad, cep telefonu numarası ve
                e-posta adresi.
              </li>
              <li>
                <strong>Servis ve Vardiya Operasyon Verileri:</strong> Seçtiğiniz biniş durağı,
                vardiyaya katılım beyanlarınız, biniş yoklaması, fiili çalışma saatleri ve günlük
                hakediş kayıtları.
              </li>
              <li>
                <strong>Tercihe Bağlı Özlük ve Ödeme Bilgileri:</strong> Kendi isteğinizle ve
                onayınızla sisteme eklediğiniz T.C. kimlik numarası, banka / IBAN bilgisi ile İSG,
                SGK veya kimlik belgeleri.
              </li>
            </ul>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">
              3. Kişisel Verilerin İşlenme Amaçları ve Hukuki Sebepler
            </h2>
            <p className="text-base text-gray-700">
              Kişisel verileriniz KVKK’nın 5. maddesinde yer alan sözleşmenin kurulması/ifası,
              hukuki yükümlülüğün yerine getirilmesi ve ilgili kişinin temel hak ve özgürlüklerine
              zarar vermemek kaydıyla meşru menfaat hukuki sebeplerine dayanarak şu amaçlarla
              işlenir:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-base text-gray-700">
              <li>Günlük servis araçlarının ve durak saatlerinin doğru planlanması,</li>
              <li>Vardiya katılım, giriş-çıkış puantajı ve hakediş ödemelerinin hazırlanması,</li>
              <li>İş sağlığı ve güvenliği ile SGK bildirim yükümlülüklerinin yerine getirilmesi,</li>
              <li>Şoför gecikme duyuruları ve vardiya bilgilendirmelerinin iletilmesi.</li>
            </ul>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">
              4. Gizlilik, Erişim Kontrolü ve Veri Paylaşımı
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-base text-gray-700">
              <li>
                <strong>Diğer Çalışanlara Kapalıdır:</strong> Cep telefonu numaranız, kimlik/IBAN
                bilgileriniz ve yüklediğiniz belgeler hiçbir zaman diğer çalışanlara gösterilmez;
                fabrika sohbetinde yalnızca adınız görünür.
              </li>
              <li>
                <strong>Kontrollü İK ve Şoför Erişimi:</strong> Telefon ve durak bilginiz yalnızca
                katıldığınız aktif İK yöneticileri ve biniş yapacağınız servis şoförü tarafından
                operasyon amacıyla görüntülenebilir.
              </li>
              <li>
                <strong>Tercihiniz Sizde:</strong> T.C. kimlik, IBAN ve belgelerinize erişimi{' '}
                <strong>Ayarlar</strong> ekranından her İK firması için ayrı ayrı dilediğiniz an
                kapatıp açabilirsiniz. Her hassas belge ve kimlik görüntülemesi denetim altına
                alınır.
              </li>
            </ul>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">
              5. Saklama Süresi ve KVKK Madde 11 Haklarınız
            </h2>
            <p className="text-base text-gray-700">
              Kişisel verileriniz çalışma ilişkiniz devam ettiği sürece ve ilgili mevzuatta öngörülen
              yasal saklama süreleri boyunca muhafaza edilir; çalışma ilişkisi sona eren çalışanların
              yasal zorunluluk dışındaki evrak ve hassas verileri belirlenen imha süresi sonunda
              silinir veya anonimleştirilir.
            </p>
            <p className="text-base text-gray-700">
              KVKK’nın 11. maddesi uyarınca verilerinizin işlenip işlenmediğini öğrenme, düzeltme
              talep etme, dışa aktarma ve silinmesini isteme haklarına sahipsiniz. Uygulamaya giriş
              yaptıktan sonra <strong>Ayarlar</strong> sayfasından tek tıkla kişisel verilerinizi{' '}
              <strong>indirebilir</strong> veya hesabınızı <strong>kalıcı olarak silebilirsiniz</strong>.
            </p>
          </div>
        </Card>
      </div>
    </PublicInfoShell>
  );
}
