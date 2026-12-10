import { Link } from 'react-router-dom';
import { ShieldX } from 'lucide-react';
import { formatDate } from '@/format';
import { useI18n } from '@/i18n';
import { buttonVariants } from '@/components/ui/button';

// Shown while the journey's agency is not verified in the registry: what changed, when, why and from which
// source, and what the worker should do now. The latest licence alert supplies the date, reason and source.
export default function LicenceNotice({ journey, alerts }) {
  const { t } = useI18n();
  if (!journey.agency_status || journey.agency_status === 'verified' || journey.overall_status === 'completed') return null;
  const latest = (alerts ?? []).find(alert => alert.action === 'AGENCY_LICENCE_ALERT' && alert.details?.to === journey.agency_status);
  const status = t(`agency.${journey.agency_status}`, {}, journey.agency_status);
  return (
    <section className="flex flex-wrap items-start gap-4 rounded-[18px] border-2 border-brick/60 bg-card p-5 sm:px-7" role="alert" aria-labelledby="licence-title">
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brick/12"><ShieldX className="size-6 text-brick" aria-hidden="true" /></span>
      <div className="min-w-[220px] flex-[1_1_320px] space-y-1.5">
        <h2 id="licence-title" className="text-lg leading-tight font-bold">{t('licence.noticeTitle', { status })}</h2>
        <p className="text-sm">
          {t('licence.noticeBody', { agency: journey.agency_name, licence: journey.agency_license, status })}
          {latest && ` ${t('licence.noticeSince', { date: formatDate(latest.created_at, true), source: t(`licence.source.${latest.details.source}`, {}, latest.details.source) })}`}
        </p>
        {latest?.details?.reason && <p className="text-sm text-muted-foreground">{t('licence.noticeReason', { reason: latest.details.reason })}</p>}
        <p className="text-sm font-semibold">{t('licence.noticeAction')}</p>
      </div>
      <Link className={buttonVariants({ variant: 'outline', className: 'h-11 self-center' })} to="/complaints">{t('licence.noticeComplaint')}</Link>
    </section>
  );
}
