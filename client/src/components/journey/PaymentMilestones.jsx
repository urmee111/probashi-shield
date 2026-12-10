import api from '@/api';
import { useI18n } from '@/i18n';
import { formatBdt } from '@/format';
import { Choice, SafetyFeedback, SafetyStatus, useSafetyAction, useSafetyData } from '@/components/safety';
import { Field, StatusPill } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function PaymentMilestones({ journeyId, steps, canEdit }) {
  const { t, lang } = useI18n();
  const path = `/journeys/${journeyId}/payments`;
  const { data, error, loading, reload } = useSafetyData(path, 30_000, steps.map(step => step.status).join(','));
  const action = useSafetyAction();
  const stepLabel = order => t(`step.${steps.find(step => step.step_order === order)?.step_name}`);
  const choices = steps.filter(step => !data?.milestones.some(row => row.step_order === step.step_order));
  function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    action.run(async () => {
      await api.post(path, { stepOrder: Number(values.get('payment-stage')), amountBdt: values.get('amount') });
      form.reset();
      await reload();
    }, 'paymentAdded');
  }
  async function approve(id) {
    await action.run(async () => {
      await api.post(`${path}/${id}/approve`);
    }, 'paymentApproved');
    await reload();
  }
  return (
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{t('s.payments')}</CardTitle><CardDescription>{t('s.paymentIntro')}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <SafetyFeedback error={error} loading={loading} />
        {error && <Button variant="outline" onClick={reload}>{t('s.refresh')}</Button>}
        {data?.milestones.length === 0 && <p className="text-sm text-muted-foreground">{t('s.paymentEmpty')}</p>}
        {Boolean(data?.milestones.length) && <ul className="divide-y">
          {data.milestones.map(milestone => <li key={milestone.id} className="space-y-2 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{stepLabel(milestone.step_order)} · {formatBdt(milestone.amount_bdt)}</p>
              <SafetyStatus value={milestone.status} />
            </div>
            {Boolean(milestone.requirements.length) && <div>
              <p className="mb-1 text-muted-foreground">{t('s.paymentReason')}</p>
              <ul className="space-y-1">{milestone.requirements.map(row => <li key={row.stepOrder} className="flex flex-wrap items-center gap-2">
                {stepLabel(row.stepOrder)} <StatusPill status={row.status} />
              </li>)}</ul>
            </div>}
            {canEdit && milestone.status === 'eligible' && <Button variant="outline" size="sm" disabled={action.busy}
              onClick={() => approve(milestone.id)}>{t('s.paymentApprove')}</Button>}
          </li>)}
        </ul>}
        {canEdit && data && choices.length > 0 && <form onSubmit={add} className="grid gap-3 border-t pt-3 sm:grid-cols-2">
          <Field id="payment-stage" label={t('s.paymentStage')}>
            <Choice id="payment-stage" options={choices.map(step => ({ value: step.step_order, label: stepLabel(step.step_order) }))} />
          </Field>
          <Field id="payment-amount" label={t('s.paymentAmount')}>
            <Input id="payment-amount" name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" required />
          </Field>
          <div className="sm:col-span-2"><Button type="submit" disabled={action.busy}>{t('s.paymentAdd')}</Button></div>
        </form>}
        <SafetyFeedback error={action.error} loading={action.busy} notice={action.notice} />
        {Boolean(data?.history.length) && <details className="text-sm">
          <summary className="cursor-pointer font-semibold">{t('s.paymentHistory')}</summary>
          <ol className="mt-2 space-y-2 border-l border-gold/50 pl-3">{data.history.map(entry => <li key={entry.id}>
            <time dateTime={entry.created_at} className="text-xs text-muted-foreground">{new Date(entry.created_at).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB')}</time>
            <p>{stepLabel(entry.details.stepOrder)} · {t(`s.${entry.action}`)} <SafetyStatus value={entry.details.to} /></p>
          </li>)}</ol>
        </details>}
      </CardContent>
    </Card>
  );
}
