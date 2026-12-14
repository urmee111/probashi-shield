import { cn } from '@/lib/utils';
import { formatBdt, formatDate } from '@/format';
import { useI18n } from '@/i18n';
import { safetyTimeline } from '@/lib/timeline';
import { SafetyFeedback, useSafetyData } from '@/components/safety';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const dot = { danger: 'bg-brick', soon: 'bg-gold', ok: 'bg-pass', info: 'bg-ink-fg' };

// Every coming date of this journey in one list. Only the worker's own view has documents, so the visa and flight
// dates are missing for staff.
export default function SafetyTimeline({ journeyId, steps, ownDocuments }) {
  const { t } = useI18n();
  const version = steps.map(step => `${step.status}${step.due_at ?? ''}`).join(',');
  const payments = useSafetyData(`/journeys/${journeyId}/payments`, 30_000, version);
  const documents = useSafetyData(ownDocuments ? '/documents/my' : null);
  const events = safetyTimeline({ steps, milestones: payments.data?.milestones, documents: documents.data?.documents });

  function when({ kind, days }) {
    if (days == null) return t('timeline.noDate');
    if (days === 0) return t('timeline.today');
    if (days < 0) return t('timeline.ago', { days: -days });
    return t(kind === 'departure' ? 'timeline.until' : 'timeline.left', { days });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t('timeline.title')}</CardTitle>
        <CardDescription>{t(ownDocuments ? 'timeline.description' : 'timeline.descriptionStaff')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SafetyFeedback error={payments.error || documents.error} />
        {!events.length && <p className="text-sm text-muted-foreground">{t('timeline.empty')}</p>}
        {events.length > 0 && <ol aria-label={t('timeline.title')} className="space-y-4 border-l-2 border-foreground/12 pl-4">
          {events.map(event => (
            <li key={`${event.kind}-${event.step}-${event.date}`} className="relative text-sm">
              <span className={cn('absolute top-1.5 -left-[22px] size-2.5 rounded-full', dot[event.level])} aria-hidden="true" />
              <p className="font-medium">
                {t(`timeline.${event.kind}`, { step: t(`step.${event.step}`, {}, ''), amount: formatBdt(event.amount) })}
              </p>
              <p className="text-xs text-muted-foreground">{event.date && `${formatDate(event.date)} · `}{when(event)}</p>
              {event.level === 'danger' && <p className="text-xs font-medium text-brick">
                {t(event.kind === 'payment' ? 'timeline.dontPay' : event.beforeDeparture && event.days >= 0 ? 'timeline.beforeFlight' : 'timeline.passed')}
              </p>}
              {event.kind === 'payment' && event.level === 'soon' && <p className="text-xs text-amber-fg">{t('timeline.waitToPay')}</p>}
            </li>
          ))}
        </ol>}
      </CardContent>
    </Card>
  );
}
