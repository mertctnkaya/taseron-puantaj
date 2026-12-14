import { Link } from 'react-router-dom';

interface LegalFooterLinksProps {
  compact?: boolean;
  className?: string;
}

export function LegalFooterLinks({ compact = false, className = '' }: LegalFooterLinksProps) {
  const linkClass =
    'text-gray-600 transition-colors hover:text-gray-900 underline-offset-2 hover:underline';

  return (
    <nav
      aria-label="Yasal ve bilgilendirme bağlantıları"
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${className}`}
    >
      <Link to="/kvkk" className={linkClass}>
        {compact ? 'KVKK' : 'KVKK Aydınlatma Metni'}
      </Link>
      <span aria-hidden="true" className="text-gray-400">
        ·
      </span>
      <Link to="/gizlilik" className={linkClass}>
        {compact ? 'Gizlilik' : 'Gizlilik Politikası'}
      </Link>
      <span aria-hidden="true" className="text-gray-400">
        ·
      </span>
      <Link to="/sss" className={linkClass}>
        S.S.S.
      </Link>
    </nav>
  );
}
