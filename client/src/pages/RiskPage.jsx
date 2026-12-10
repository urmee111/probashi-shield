import { useSearchParams } from 'react-router-dom';
import api from '@/api';
import { useAuth } from '@/auth';
import { useI18n } from '@/i18n';
import { Choice, EvidenceBox, SafetyFeedback, SafetyStatus, TextArea, useSafetyAction, useSafetyData } from '@/components/safety';
import { EmptyState, Field, PageHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const visas = ['work', 'visit', 'student', 'other', 'unknown'];
const patterns = ['overcharge', 'fake_documents', 'contract_switch', 'passport_retention', 'other'];

function CreateReport({ reload }) {
  const { t } = useI18n();
  const [search] = useSearchParams();
  const agencies = useSafetyData('/agencies');
  const corridors = useSafetyData('/corridors');
  const action = useSafetyAction();
  const directoryError = agencies.error || corridors.error;
  const ready = agencies.data && corridors.data;
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    action.run(async () => {
      await api.post('/risk', values);
      form.reset();
      await reload();
    }, 'reportSaved');
  }
  return (
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{t('s.saveReport')}</CardTitle></CardHeader>
      <CardContent>
        <SafetyFeedback loading={agencies.loading || corridors.loading} error={directoryError} />
        {directoryError && <Button variant="outline" onClick={() => { agencies.reload(); corridors.reload(); }}>{t('s.refresh')}</Button>}
        {ready && <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <Field id="agencyId" label={t('s.agency')}>
            <Choice id="agencyId" selected={search.get('agency') ?? ''} options={agencies.data.agencies.map(a => ({ value: a.id, label: `${a.name} · ${a.license_no}` }))} />
          </Field>
          <Field id="corridorId" label={t('s.destination')}>
            <Choice id="corridorId" selected={search.get('corridor') ?? ''} options={corridors.data.corridors.map(c => ({ value: c.id, label: c.country }))} />
          </Field>
          <Field id="visaCategory" label={t('s.visa')}>
            <Choice id="visaCategory" options={visas.map(value => ({ value, label: t(`s.${value}`) }))} />
          </Field>
          <Field id="pattern" label={t('s.pattern')}>
            <Choice id="pattern" options={patterns.map(value => ({ value, label: t(`s.${value}`) }))} />
          </Field>
          <div className="sm:col-span-2"><Field id="risk-narrative" label={t('s.narrative')} hint={t('s.privacyHint')}>
            <TextArea id="risk-narrative" name="narrative" minLength={10} maxLength={2000} required />
          </Field></div>
          <div className="space-y-2 sm:col-span-2">
            <Button type="submit" disabled={action.busy}>{t('s.saveReport')}</Button>
            <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
          </div>
        </form>}
      </CardContent>
    </Card>
  );
}

function Report({ report, admin, agency, reload }) {
  const { t } = useI18n();
  const action = useSafetyAction();
  const id = `outcome-${report.id}`;
  function review(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    action.run(async () => {
      await api.patch(`/risk/${report.id}`, { status: body[id], reason: body.reason });
      form.reset();
      await reload();
    }, 'reviewed');
  }
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle role="heading" aria-level={3}>{report.agency_name} · {report.country}</CardTitle>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <SafetyStatus value={report.status} /> {t(`s.${report.pattern}`)} · {t(`s.${report.visa_category}`)}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="break-words whitespace-pre-wrap text-sm">{report.narrative}</p>
        {admin && <p className="text-xs text-muted-foreground">{t('s.related', { count: report.related_count })}</p>}
        <EvidenceBox path={`/risk/${report.id}/evidence`} files={report.attachments} canUpload={!admin && !agency && report.status === 'pending'}
          canRemove={!admin && !agency} reload={reload} />
        {admin && <form onSubmit={review} className="space-y-2 border-t pt-3" key={report.status}>
          <Field id={id} label={t('s.saveReview')}>
            <Choice id={id} options={['pending', 'corroborated', 'dismissed'].filter(value => value !== report.status)
              .map(value => ({ value, label: t(`s.${value}`) }))} />
          </Field>
          <Field id={`reason-${report.id}`} label={t('s.reviewReason')}>
            <TextArea id={`reason-${report.id}`} name="reason" minLength={10} maxLength={500} required />
          </Field>
          <Button type="submit" size="sm" disabled={action.busy}>{t('s.saveReview')}</Button>
        </form>}
        <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
      </CardContent>
    </Card>
  );
}

export default function RiskPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const agency = user.role === 'agency';
  const canCreate = user.role === 'worker';
  const { data, error, loading, reload } = useSafetyData('/risk');
  return (
    <>
      <PageHeader title={t('s.risk')} description={t(admin ? 's.riskReview' : agency ? 's.riskReview' : 's.riskIntro')}>
        <Button variant="outline" onClick={reload}>{t('s.refresh')}</Button>
      </PageHeader>
      <div className="space-y-6">
        {canCreate && <CreateReport reload={reload} />}
        <section aria-labelledby="risk-recent" className="space-y-3">
          <h2 id="risk-recent" className="font-heading text-lg font-semibold">{t('s.reportList')}</h2>
          <SafetyFeedback loading={loading} error={error} />
          {data?.reports.length === 0 && <EmptyState title={t('s.noReports')} />}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {data?.reports.map(report => <Report key={report.id} report={{ ...report, attachments: [] }} admin={admin} agency={agency} reload={reload} />)}
          </div>
        </section>
      </div>
    </>
  );
}
