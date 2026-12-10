import { cn } from '@/lib/utils';
import { formatDate, titleCase } from '@/format';
import { useI18n } from '@/i18n';
import { EmptyState, Spinner, Tone } from '@/components/shared';

const tone = {
  NOMINEE_ALERT_DISPATCHED: 'muted', PAYMENT_FROZEN: 'red', STEP_EXPIRED_ROLLBACK: 'amber', STEP_FAILED_ROLLBACK: 'amber',
  FLIGHT_READINESS_REVOKED: 'red', PAYMENT_UNFROZEN: 'green', FLIGHT_READY: 'green', JOURNEY_CREATED: 'muted',
  STEP_OVERDUE: 'amber', CLEARANCE_VALIDITY_OVERRIDDEN: 'muted', AGENCY_LICENCE_ALERT: 'red',
};
const dot = { muted: 'bg-muted-foreground', red: 'bg-brick', amber: 'bg-gold', green: 'bg-pass' };

const stepLabel = (name, t) => t(`step.${name}`, {}, titleCase(name ?? ''));

// Server reasons name steps as "step 2 (medical)"; pull those out so the text can be rebuilt in any language.
function stepsIn(text, t, lang) {
  const names = [...String(text ?? '').matchAll(/\((\w+)\)/g)].map(match => stepLabel(match[1], t));
  return names.length ? names.join(lang === 'bn' ? ' ও ' : ' and ') : null;
}

// Rebuild known alerts from their structured details; untranslated free text is only shown in English.
function describe(alert, t, lang) {
  const details = alert.details ?? {};
  const english = details.message || details.reason || null;
  switch (alert.action) {
    case 'STEP_EXPIRED_ROLLBACK':
      return t('alerts.stepExpired', { step: stepLabel(details.stepName, t), count: details.reopenedSteps?.length ?? 0 });
    case 'STEP_FAILED_ROLLBACK':
      return t('alerts.failedRollback', { count: details.reopenedSteps?.length ?? 0 });
    case 'PAYMENT_FROZEN': {
      const steps = stepsIn(details.reason, t, lang);
      return steps ? t('alerts.frozen', { steps }) : lang === 'bn' ? null : english;
    }
    case 'PAYMENT_UNFROZEN':
      return t('alerts.unfrozen');
    case 'NOMINEE_ALERT_DISPATCHED': {
      const id = alert.entity_id ?? details.message?.match(/Journey (\d+)/)?.[1] ?? '';
      if (details.reason === 'overdue') return t('alerts.nomineeOverdue', { id });
      if (details.reason === 'agency_licence') return t('alerts.nomineeLicence', { id });
      if (details.reason === 'agency_restored') return t('alerts.nomineeLicenceRestored', { id });
      // Older alerts carried only a message or the journey status.
      const recovered = details.reason ? details.reason === 'recovered'
        : /recovered/i.test(details.message ?? '') || (!!details.status && details.status !== 'blocked_recovery');
      return t(recovered ? 'alerts.nomineeRecovered' : 'alerts.nomineeBlocked', { id });
    }
    case 'STEP_OVERDUE':
      return t('alerts.overdue', { step: stepLabel(details.stepName, t), date: formatDate(details.dueAt) });
    case 'AGENCY_LICENCE_ALERT': {
      const source = t(`licence.source.${details.source}`, {}, details.source ?? '');
      return details.to === 'verified'
        ? t('alerts.licenceRestored', { agency: details.agencyName ?? '', source })
        : t('alerts.licence', { agency: details.agencyName ?? '', status: t(`agency.${details.to}`, {}, details.to ?? ''), source, reason: details.reason ?? '' });
    }
    case 'CLEARANCE_VALIDITY_OVERRIDDEN':
      return t('alerts.override', { step: stepLabel(details.stepName, t), date: formatDate(details.to), reason: details.reason ?? '' });
    default:
      return lang === 'bn' ? null : english;
  }
}

// A dashed timeline: one dot per event, coloured by what the event means.
export default function AlertFeed({ alerts = [] }) {
  const { t, lang } = useI18n();
  if (alerts === null) return <div className="flex justify-center py-6"><Spinner className="size-5" /></div>;
  if (!alerts.length) return <EmptyState title={t('alerts.empty')}>{t('alerts.emptyBody')}</EmptyState>;
  return (
    <div className="max-h-[360px] overflow-y-auto pr-1">
      <ol className="flex flex-col gap-4 border-l-2 border-dashed border-foreground/16 pl-[18px]">
        {alerts.map(alert => {
          const text = describe(alert, t, lang);
          const kind = alert.action === 'AGENCY_LICENCE_ALERT' && alert.details?.to === 'verified' ? 'green' : tone[alert.action] ?? 'muted';
          return (
            <li key={alert.id} className="relative">
              <span className={cn('absolute top-[5px] -left-[24px] size-[9px] rounded-full', dot[kind])} aria-hidden="true" />
              <Tone tone={kind} className="h-auto px-2 py-0.5 text-[10.5px] font-bold">{t(`action.${alert.action}`, {}, titleCase(alert.action.toLowerCase()))}</Tone>
              <time className="mt-1 block text-[11px] text-muted-foreground" dateTime={alert.created_at}>{formatDate(alert.created_at, true)}</time>
              {text && <p className="mt-1 text-[12.5px] leading-normal">{text}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
