import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '@/api';
import { useAuth } from '@/auth';
import { useI18n } from '@/i18n';
import { Choice, EvidenceBox, SafetyFeedback, SafetyStatus, TextArea, saveDownload, useSafetyAction, useSafetyData } from '@/components/safety';
import { EmptyState, Field, PageHeader } from '@/components/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const next = {
  submitted: ['under_review'], under_review: ['action_required', 'resolved', 'rejected'],
  action_required: ['under_review', 'resolved', 'rejected'], resolved: [], rejected: [],
};

function CreateComplaint({ onCreated }) {
  const { t } = useI18n();
  const [query] = useSearchParams();
  const auditId = query.get('audit');
  const action = useSafetyAction();
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    await action.run(async () => {
      const { data } = await api.post('/complaints', { ...values, auditId });
      form.reset();
      await onCreated(data.trackingId);
    }, 'caseSaved');
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t('s.openCase')}</CardTitle>
        <CardDescription>{auditId ? t('s.auditAttached') : t('s.localCase')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3" onSubmit={submit}>
          <Field id="case-subject" label={t('s.subject')}><Input id="case-subject" name="subject" minLength={5} maxLength={120} required /></Field>
          <Field id="case-description" label={t('s.description')} hint={t('s.privacyHint')}>
            <TextArea id="case-description" name="description" minLength={10} maxLength={3000} required />
          </Field>
          <Button type="submit" disabled={action.busy}>{t('s.submitCase')}</Button>
          <p className="text-sm text-muted-foreground">{t('pack.hint')} <Link className="underline underline-offset-4" to="/evidence">{t('pack.title')}</Link></p>
          <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
        </form>
      </CardContent>
    </Card>
  );
}

function AssignCase({ path, current, reload }) {
  const { t } = useI18n();
  const staff = useSafetyData('/complaints/caseworkers');
  const action = useSafetyAction();
  function assign(event) {
    event.preventDefault();
    const assignee = new FormData(event.currentTarget).get('case-assignee');
    action.run(async () => {
      await api.patch(`${path}/assignment`, { assignee: assignee === 'none' ? null : assignee });
      await reload();
    }, 'statusSaved');
  }
  return (
    <section className="space-y-2 border-t pt-3">
      <SafetyFeedback loading={staff.loading} error={staff.error} />
      {staff.data && <form onSubmit={assign} className="space-y-2">
        <Field id="case-assignee" label={t('s.assignee')}>
          <Choice id="case-assignee" key={current ?? 'none'} selected={current ?? 'none'} options={[
            { value: 'none', label: t('s.unassigned') }, ...staff.data.caseworkers.map(worker => ({ value: worker.id, label: worker.name })),
          ]} />
        </Field>
        <Button type="submit" variant="outline" disabled={action.busy}>{t('s.assign')}</Button>
      </form>}
      <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
    </section>
  );
}

function CaseProgress({ path, status, worker, reload }) {
  const { t } = useI18n();
  const action = useSafetyAction();
  if (worker ? status !== 'action_required' : !next[status].length) return null;
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    action.run(async () => {
      if (worker) await api.post(`${path}/response`, { message: values.message });
      else await api.patch(`${path}/status`, { status: values['case-state'], message: values.message });
      form.reset();
      await reload();
    }, 'statusSaved');
  }
  return (
    <form onSubmit={submit} className="space-y-2 border-t pt-3">
      {!worker && <Field id="case-state" label={t('s.updateStatus')}>
        <Choice id="case-state" options={next[status].map(value => ({ value, label: t(`s.${value}`) }))} />
      </Field>}
      <Field id="case-message" label={t(worker ? 's.response' : 's.message')}>
        <TextArea id="case-message" name="message" minLength={5} maxLength={1000} required />
      </Field>
      <Button type="submit" disabled={action.busy}>{t(worker ? 's.sendResponse' : 's.updateStatus')}</Button>
      <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
    </form>
  );
}

// Caseworker inbox: journey rollbacks and recoveries for the workers behind the caseworker's open, assigned cases.
function CaseworkerInbox({ onChange }) {
  const { t, lang } = useI18n();
  const inbox = useSafetyData('/complaints/notifications', 25_000);
  const action = useSafetyAction();
  const date = value => new Date(value).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB');
  const describe = entry => t(`s.${entry.kind}`, {
    steps: entry.details.expiredSteps?.map(step => t(`step.${step}`, {}, step)).join(', ') || t('s.aStage'),
    count: entry.details.reopenedCount ?? 0,
    agency: entry.details.agencyName ?? '',
    status: entry.details.to ? t(`agency.${entry.details.to}`, {}, entry.details.to) : '',
    effect: entry.details.response === 'rolled_back' ? t('s.licenceRolledBack') : entry.details.response === 'restored' ? t('s.licenceRestored') : '',
  });
  const update = (request, notice) => action.run(async () => {
    await request();
    await inbox.reload();
    onChange?.();
  }, notice);
  const unread = inbox.data?.unread ?? 0;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle role="heading" aria-level={2}>
          {t('s.inbox')} {unread > 0 && <span className="ml-1 rounded-full bg-brick px-2 py-0.5 text-xs text-white">{t('s.unread', { count: unread })}</span>}
        </CardTitle>
        {unread > 0 && <Button size="sm" variant="outline" disabled={action.busy}
          onClick={() => update(() => api.post('/complaints/notifications/read-all'), 'markedRead')}>{t('s.markAllRead')}</Button>}
      </CardHeader>
      <CardContent className="space-y-2">
        <SafetyFeedback loading={inbox.loading} error={inbox.error || action.error} notice={action.notice} />
        {inbox.data?.notifications.length === 0 && <EmptyState title={t('s.inboxEmpty')} />}
        <ul className="divide-y" aria-live="polite">
          {inbox.data?.notifications.map(entry => (
            <li key={entry.id} className={`space-y-1 py-2 text-sm ${entry.read_at ? 'text-muted-foreground' : ''}`}>
              <p className={entry.read_at ? '' : 'font-semibold'}>{describe(entry)}</p>
              <p className="break-words text-xs">{entry.subject} · <time dateTime={entry.created_at}>{date(entry.created_at)}</time></p>
              <div className="flex flex-wrap gap-2">
                <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} to={`/complaints/${entry.tracking_id}`}>{t('s.open')}</Link>
                <Button size="sm" variant="ghost" disabled={action.busy}
                  onClick={() => update(() => api.patch(`/complaints/notifications/${entry.id}`, { read: !entry.read_at }))}>
                  {t(entry.read_at ? 's.markUnread' : 's.markRead')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function CaseDetails({ tracking, role, restored }) {
  const { t, lang } = useI18n();
  const path = `/complaints/${tracking}`;
  const { data, error, loading, reload } = useSafetyData(path, 25_000);
  const worker = role === 'worker';
  const date = value => new Date(value).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB');
  if (!data) return <SafetyFeedback error={error} loading={loading} />;
  const { complaint, timeline, evidence } = data;
  const findings = complaint.findings;
  const findingText = findings ? t('s.finding', {
    fee: findings.feeVerdict ? t(`verdict.${findings.feeVerdict}`) : t('common.notAssessed'), count: findings.mismatchCount,
  }) : null;
  const eventText = entry => [t(`s.${entry.action}`), entry.details?.to && t(`s.${entry.details.to}`), entry.details?.message].filter(Boolean).join(' · ');
  function download() {
    const lines = [
      `সত্যি কিনা · ShottiKina · ${t('s.cases')}`, t('s.localCase'),
      `${t('s.tracking')} ${complaint.tracking_id}`, date(complaint.created_at), t(`s.${complaint.status}`),
      '', complaint.subject, complaint.description, '', findingText, findings?.needsConfirmation ? t('s.confirmation') : null,
      `${t('s.evidence')} (${evidence.length})`, '', t('s.timeline'),
      ...timeline.map(entry => `${date(entry.created_at)} · ${eventText(entry)}`),
    ].filter(value => value != null);
    saveDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `ShottiKina-${complaint.tracking_id}.txt`);
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="break-words">{complaint.subject}</CardTitle>
        <CardDescription className="break-all">{t('s.tracking')} · {complaint.tracking_id}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {restored && <SafetyFeedback notice="caseSaved" />}
        <SafetyStatus value={complaint.status} />
        <p className="break-words whitespace-pre-wrap text-sm">{complaint.description}</p>
        {findings && <section className="rounded border bg-muted/40 p-3 text-sm">
          <h3 className="font-semibold">{t('s.auditFindings')}</h3>
          <p>{findingText}</p>{findings.needsConfirmation && <p>{t('s.confirmation')}</p>}
        </section>}
        {role === 'admin' && <AssignCase path={path} current={complaint.assigned_to} reload={reload} />}
        <CaseProgress path={path} status={complaint.status} worker={worker} reload={reload} />
        <EvidenceBox path={`${path}/evidence`} files={evidence} canUpload={worker && Boolean(next[complaint.status].length)}
          canRemove={worker} reload={reload} />
        <section className="border-t pt-3">
          <h3 className="font-semibold">{t('s.timeline')}</h3>
          <ol className="mt-2 space-y-3 border-l border-gold/50 pl-3">
            {timeline.map(entry => <li key={entry.id} className="break-words text-sm"><time dateTime={entry.created_at} className="text-xs text-muted-foreground">{date(entry.created_at)}</time><p>{eventText(entry)}</p></li>)}
          </ol>
        </section>
        {worker && <Button variant="outline" onClick={download}>{t('s.summary')}</Button>}
      </CardContent>
    </Card>
  );
}

export default function ComplaintsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const { tracking } = useParams();
  const [query, setQuery] = useSearchParams();
  const selected = tracking ?? query.get('case');
  const list = useSafetyData('/complaints', 25_000);
  const worker = user.role === 'worker';
  return (
    <>
      <PageHeader title={t('s.cases')} description={t(worker ? 's.aboutCase' : 's.staffCases')}>
        <Button variant="outline" onClick={list.reload}>{t('s.refresh')}</Button>
      </PageHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="space-y-5">
          {worker && !tracking && <CreateComplaint onCreated={async id => {
            setQuery({ case: id, created: '1' });
            await list.reload();
          }} />}
          {user.role === 'caseworker' && <CaseworkerInbox onChange={list.reload} />}
          <Card>
            <CardHeader><CardTitle role="heading" aria-level={2}>{t('s.caseList')}</CardTitle></CardHeader>
            <CardContent>
              <SafetyFeedback loading={list.loading} error={list.error} />
              {list.data?.complaints.length === 0 && <EmptyState title={t('s.noCases')} />}
              <ul className="divide-y">
                {list.data?.complaints.map(entry => <li key={entry.tracking_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0 space-y-1"><p className="break-words font-medium">{entry.subject}</p><SafetyStatus value={entry.status} /></div>
                  <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} aria-current={selected === entry.tracking_id ? 'page' : undefined}
                    to={`/complaints/${entry.tracking_id}`}>{t('s.open')}</Link>
                </li>)}
              </ul>
            </CardContent>
          </Card>
        </div>
        {selected && <CaseDetails key={selected} tracking={selected} role={user.role} restored={query.get('created') === '1'} />}
      </div>
    </>
  );
}
