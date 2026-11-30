import { MessageCircle, Phone } from 'lucide-react';
import { formatLocalPhone, toTelUrl, toWhatsAppUrl } from '@/lib/phoneUtils';

interface PhoneLinkProps {
  phone: string | null | undefined;
  whatsappText?: string;
  emptyText?: string;
  className?: string;
  showCallButton?: boolean;
}

/**
 * Telefon numarasını yerel 05XXXXXXXXX formatında gösterir;
 * numaraya tıklandığında WhatsApp sohbeti açar, yanındaki ikonla doğrudan arar.
 */
export function PhoneLink({
  phone,
  whatsappText,
  emptyText = '—',
  className = '',
  showCallButton = true,
}: PhoneLinkProps) {
  const display = formatLocalPhone(phone);
  if (!display) {
    return <span className={`text-gray-400 ${className}`}>{emptyText}</span>;
  }

  const waUrl = toWhatsAppUrl(phone, whatsappText);
  const telUrl = toTelUrl(phone);

  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs ${className}`}>
      {waUrl ? (
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          title="WhatsApp ile mesaj gönder"
          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-emerald-700 transition-colors hover:text-emerald-900 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          <MessageCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{display}</span>
        </a>
      ) : telUrl ? (
        <a
          href={telUrl}
          onClick={(e) => e.stopPropagation()}
          title="Telefonla ara"
          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-slate-700 transition-colors hover:text-slate-950 hover:underline"
        >
          <Phone className="h-3.5 w-3.5 shrink-0" />
          <span>{display}</span>
        </a>
      ) : (
        <span>{display}</span>
      )}

      {showCallButton && waUrl && telUrl ? (
        <a
          href={telUrl}
          onClick={(e) => e.stopPropagation()}
          title="Telefonla ara"
          aria-label={`${display} numarasını ara`}
          className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-gray-200 bg-white text-gray-600 transition-colors hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900"
        >
          <Phone className="h-3 w-3" />
        </a>
      ) : null}
    </span>
  );
}
