import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { COUNTRIES, REGISTRY } from '@/data/officialGuide';
import { formatDate } from '@/format';
import { useI18n } from '@/i18n';

const linkClass = 'inline-flex min-h-6 items-center gap-1.5 font-medium underline underline-offset-4';

// Under a result: where to confirm it without trusting this app. `country` adds that country's guide.
export default function CheckYourself({ country }) {
  const { lang, t } = useI18n();
  const place = COUNTRIES.find(entry => entry.name === country);
  return (
    <div className="mt-3 border-t border-foreground/10 pt-3 text-sm text-foreground">
      <p className="font-semibold">{t('guide.checkYourself')}</p>
      <ul className="mt-1 space-y-1">
        <li>
          <a className={linkClass} href={REGISTRY.url} target="_blank" rel="noreferrer">{t('guide.registryLink')}<ExternalLink className="size-3.5 shrink-0" aria-hidden="true" /></a>
          <span className="block text-xs text-muted-foreground">{t('guide.checked', { date: formatDate(REGISTRY.checked) })} {new URL(REGISTRY.source).hostname}</span>
        </li>
        <li><Link className={linkClass} to={place ? `/guide?${new URLSearchParams({ country })}` : '/guide'}>{place ? t('guide.forCountry', { country: place.label[lang === 'bn' ? 1 : 0] }) : t('guide.allLinks')}</Link></li>
      </ul>
    </div>
  );
}
