import { PublicInfoShell } from '@/components/layout/PublicInfoShell';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

export function PrivacyPage() {
  return (
    <PublicInfoShell>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">Gizlilik İlkeleri</Badge>
            <span className="text-xs text-gray-500">Son Güncelleme: 14 Aralık 2026</span>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Gizlilik Politikası</h1>
          <p className="text-base text-gray-600">
            Taşeron Puantaj, saha çalışanlarının ve İK ekiplerinin yalnızca iş ve servis
            organizasyonu için gerekli bilgilerini korumalı olarak işlemesini esas alır.
          </p>
        </div>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">1. Telefon ve Sohbet Gizliliği</h2>
            <p className="text-base text-gray-700">
              Uygulama içi fabrika sohbetinde ve vardiya listelerinde telefon numaranız diğer
              çalışanlarla paylaşılmaz. İletişim bilgileriniz yalnızca katıldığınız İK firmasının
              yetkili sorumluları ve servis biniş koordinasyonu için ilgili şoförle sınırlı olarak
              görüntülenir.
            </p>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">
              2. Kimlik, Banka ve Belge Paylaşım Kontrolü
            </h2>
            <p className="text-base text-gray-700">
              Sisteme yüklediğiniz özlük belgeleri, T.C. kimlik ve IBAN bilgileri korunan özel
              alanlarda saklanır ve dışarıdan doğrudan bağlantıyla erişilemez. Çalışanlar{' '}
              <strong>Ayarlar</strong> ekranından hangi İK firmasının hangi bilgiyi görebileceğini
              istediği zaman kısıtlayabilir.
            </p>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">3. Ortak Cihaz ve Oturum Güvenliği</h2>
            <p className="text-base text-gray-700">
              Giriş ekranındaki <strong>“Bu cihazda oturumu açık tut”</strong> kutusunu
              işaretlemediğinizde oturumunuz yalnızca açık tarayıcı sekmesi boyunca geçerli olur ve
              sekmeyi kapattığınızda otomatik sonlanır. Ortak telefon veya bilgisayarlardan giriş
              yaparken bu seçeneği kapalı bırakmanız önerilir.
            </p>
          </div>
        </Card>

        <Card>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900">4. Çerezler ve Bildirimler</h2>
            <p className="text-base text-gray-700">
              Platformda reklam, takip veya üçüncü taraf pazarlama çerezleri kullanılmaz. Tarayıcı
              depolama alanı yalnızca oturumunuzun sürdürülmesi, açık/koyu tema seçiminiz ve sizin
              onay verdiğiniz vardiya/servis anlık bildirimlerinin iletilmesi için kullanılır.
            </p>
          </div>
        </Card>
      </div>
    </PublicInfoShell>
  );
}
