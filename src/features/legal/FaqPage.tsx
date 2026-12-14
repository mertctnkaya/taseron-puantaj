import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { PublicInfoShell } from '@/components/layout/PublicInfoShell';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

interface FaqItem {
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'Telefon numaramı diğer çalışanlar görebilir mi?',
    answer:
      'Hayır. Cep telefonu numaranız hiçbir zaman diğer çalışanlara gösterilmez ve fabrika sohbetinde yalnızca adınız görünür. Telefonunuz yalnızca katıldığınız İK yöneticileri ve servis biniş takibi için ilgili şoför tarafından görülür.',
  },
  {
    question: "T.C. kimlik numaramı, IBAN'ımı veya belgelerimi paylaşmak zorunlu mu?",
    answer:
      'Kayıt olurken kimlik veya IBAN girmeniz gerekmez. Ödeme ve yasal evrak süreçleri için sonradan eklediğiniz bilgileri ise Ayarlar ekranından istediğiniz zaman yalnızca seçtiğiniz İK firmalarına açabilir veya kapatabilirsiniz.',
  },
  {
    question: 'Birden fazla İK firmasına katılabilir miyim?',
    answer:
      'Evet. Farklı İK firmalarının davet kodlarıyla kayıt olabilirsiniz; ancak aynı anda yalnızca bir İK firmanız aktif olur. Ayarlar ekranından aktif İK firmanızı dilediğiniz zaman değiştirebilirsiniz.',
  },
  {
    question: 'Servis durağım listede yoksa ne yapmalıyım?',
    answer:
      "Çalışan Ayarlar ekranındaki “Durağım Listede Yok / İK'ya Bildir” butonunu kullanabilirsiniz. Haritadan yer veya yakın bir dükkan/cadde seçerek İK yöneticinize doğrudan durak talebi gönderebilirsiniz.",
  },
  {
    question: 'Vardiyaya gelemeyeceksem ne zaman bildirmeliyim?',
    answer:
      'Her vardiya kartında İK tarafından belirlenen son iptal saati açıkça yazar. Bu saatten önce “Gelmiyorum” seçerseniz servis planlaması bozulmaz ve geç iptal sayılmazsınız.',
  },
  {
    question: 'Servis gecikmesi ve yeni vardiya bildirimlerini nasıl açarım?',
    answer:
      'Giriş yaptıktan sonra üstte çıkan “Bildirimleri Aç” butonuna veya Ayarlar sayfasındaki Anlık Bildirimler kartına basarak izin verebilirsiniz. Bu sayede şoför gecikme duyuruları ve yeni vardiyalar telefonunuza anında ulaşır.',
  },
  {
    question: 'Kayıtlı verilerimi nasıl indirir veya hesabımı nasıl silerim?',
    answer:
      'Ayarlar sayfasının en altındaki KVKK Haklarım bölümünden tüm verilerinizi tek tıkla indirebilir veya kalıcı hesap silme talebiyle kişisel verilerinizi sistemden kaldırabilirsiniz.',
  },
];

export function FaqPage() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <PublicInfoShell>
      <div className="space-y-5">
        <div className="space-y-2">
          <Badge tone="neutral">Yardım Merkezi</Badge>
          <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">Sıkça Sorulan Sorular</h1>
          <p className="text-base text-gray-600">
            Kayıt, gizlilik, servis kullanımı ve vardiya süreçleri hakkında en sık sorulan sorular.
          </p>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <Card key={item.question}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left"
                >
                  <span className="text-base font-bold text-gray-900">{item.question}</span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-gray-500 transition-transform duration-150 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen ? (
                  <p className="mt-3 border-t border-gray-200 pt-3 text-base text-gray-700">
                    {item.answer}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      </div>
    </PublicInfoShell>
  );
}
