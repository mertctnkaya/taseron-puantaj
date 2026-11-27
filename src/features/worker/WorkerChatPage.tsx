import { Lock, MessageSquare, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { useWorker } from '@/features/worker/WorkerContext';

export function WorkerChatPage() {
  const { activeFactory, chatEnabled } = useWorker();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Fabrika Sohbeti</h1>
        <p className="mt-1 text-sm text-gray-600">
          {activeFactory ? activeFactory.name : 'Aktif fabrika çalışma alanı'}
        </p>
      </div>

      <Card>
        <div className="flex flex-col items-start gap-3">
          <div className="flex items-center gap-2">
            {chatEnabled ? (
              <MessageSquare className="h-5 w-5 text-slate-700" />
            ) : (
              <Lock className="h-5 w-5 text-amber-700" />
            )}
            <h2 className="text-lg font-bold text-gray-900">
              {chatEnabled ? 'Sohbet Odası Hazır (Faz 3 Realtime)' : 'Sohbet Yönetici Tarafından Kapalı'}
            </h2>
            <Badge tone={chatEnabled ? 'success' : 'warning'}>
              {chatEnabled ? 'Açık' : 'Salt Okunur'}
            </Badge>
          </div>
          <p className="text-sm text-gray-600">
            Canlı fabrika sohbeti ve yüksek öncelikli push bildirimleri (FCM) Faz 3 kapsamında
            devreye alınacaktır. Sohbet odasında telefon numaranız diğer çalışanlara asla
            gösterilmez.
          </p>
          <div className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs font-medium text-gray-700">
            <ShieldCheck className="h-4 w-4 text-green-700" />
            <span>KVKK Korumalı: Yalnızca ad-soyad görünür, numaralar gizlidir.</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
