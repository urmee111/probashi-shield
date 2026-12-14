import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import OfficialLicenceCheck from '@/components/OfficialLicenceCheck';
import { buttonVariants } from '@/components/ui/button';
import { ScamChecker } from './ScamCheckPage';

// The first screen without signing in: what this is in one line, then both checks, ready to use.
export default function HomePage() {
  const { t } = useI18n();
  return (
    <>
      <header className="mb-6 max-w-[720px]">
        <h1 className="text-[clamp(24px,3.4vw,38px)] leading-tight font-bold">{t('home.title')}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">{t('home.body')}</p>
      </header>
      <ScamChecker beside={<OfficialLicenceCheck />} />
      <p className="mt-8 rounded-[18px] border border-gold/40 bg-gold/10 p-5 text-sm">{t('debt.teaser')} <Link className="font-semibold underline underline-offset-4" to="/debt">{t('debt.title')}</Link></p>
      <section className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-foreground/10 bg-card p-5" aria-labelledby="home-account">
        <div className="min-w-0 max-w-[640px]">
          <h2 id="home-account" className="font-semibold">{t('home.accountTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('home.accountBody')}</p>
        </div>
        <Link className={buttonVariants()} to="/login">{t('home.accountAction')}</Link>
      </section>
    </>
  );
}
