import api from '@/api';
import { useI18n } from '@/i18n';
import { Choice, SafetyFeedback, SafetyStatus, TextArea, useSafetyAction, useSafetyData } from '@/components/safety';
import { EmptyState, Field } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const methods = ['licence_document', 'registered_phone', 'registered_email', 'in_person'];

function formValues(event) {
  event.preventDefault();
  return { form: event.currentTarget, values: Object.fromEntries(new FormData(event.currentTarget)) };
}

// Worker profile: ask to represent an agency, and see the decision.
export function RepresentationRequest() {
  const { t } = useI18n();
  const mine = useSafetyData('/agency-accounts/me');
  const agencies = useSafetyData('/agencies');
  const action = useSafetyAction();
  const account = mine.data?.account;
  const canRequest = mine.data && (!account || ['rejected', 'revoked'].includes(account.status));
  function submit(event) {
    const { form, values } = formValues(event);
    action.run(async () => {
      await api.post('/agency-accounts/request', values);
      form.reset();
      await mine.reload();
    }, 'representationSent');
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t('s.representTitle')}</CardTitle>
        <CardDescription>{t('s.representIntro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SafetyFeedback loading={mine.loading} error={mine.error} />
        {account && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {account.agency_name} · {account.license_no} <SafetyStatus value={account.status} />
            {account.decision_reason && <span className="text-muted-foreground">{account.decision_reason}</span>}
          </p>
        )}
        {canRequest && agencies.data && (
          <form className="space-y-3" onSubmit={submit}>
            <Field id="agencyId" label={t('s.agency')}>
              <Choice id="agencyId" options={agencies.data.agencies.map(a => ({ value: a.id, label: `${a.name} · ${a.license_no}` }))} />
            </Field>
            <Field id="statement" label={t('s.representStatement')} hint={t('s.representHint')}>
              <TextArea id="statement" name="statement" minLength={20} maxLength={1000} required />
            </Field>
            <Button type="submit" disabled={action.busy}>{t('s.representSubmit')}</Button>
          </form>
        )}
        <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
      </CardContent>
    </Card>
  );
}

function AccountRow({ account, reload }) {
  const { t } = useI18n();
  const action = useSafetyAction();
  const key = account.user_id;
  function decide(event, verb) {
    const { values } = formValues(event);
    action.run(async () => {
      await api.post(`/agency-accounts/${key}/${verb}`, values);
      await reload();
    }, 'representationDecided');
  }
  return (
    <li className="space-y-2 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {account.user_name} · {account.user_email} <SafetyStatus value={account.status} />
      </p>
      <p className="text-muted-foreground">{account.agency_name} · {account.license_no} · {t('s.registryStatus', { status: t(`s.${account.registry_status}`, {}, account.registry_status) })}</p>
      {account.statement && <p className="break-words whitespace-pre-wrap">{account.statement}</p>}
      {account.representation_method && <p className="text-xs text-muted-foreground">{t(`s.method_${account.representation_method}`)} · {account.representation_notes}</p>}
      {account.status === 'pending' && (
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={event => decide(event, 'approve')}>
          <Field id={`method-${key}`} label={t('s.representMethod')}>
            <Choice id={`method-${key}`} name="method" options={methods.map(value => ({ value, label: t(`s.method_${value}`) }))} />
          </Field>
          <Field id={`notes-${key}`} label={t('s.representNotes')}>
            <TextArea id={`notes-${key}`} name="notes" minLength={10} maxLength={1000} required />
          </Field>
          <Button type="submit" size="sm" disabled={action.busy}>{t('s.approve')}</Button>
        </form>
      )}
      {['pending', 'approved'].includes(account.status) && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => decide(event, account.status === 'pending' ? 'reject' : 'revoke')}>
          <div className="min-w-56 flex-1">
            <Field id={`reason-${key}`} label={t('s.reviewReason')}>
              <TextArea id={`reason-${key}`} name="reason" minLength={10} maxLength={500} required rows={2} />
            </Field>
          </div>
          <Button type="submit" size="sm" variant="destructive" disabled={action.busy}>
            {t(account.status === 'pending' ? 's.rejectRequest' : 's.revokeAccess')}
          </Button>
        </form>
      )}
      <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
    </li>
  );
}

// Administrator: representation requests and decisions.
export function AgencyAccountsAdmin() {
  const { t } = useI18n();
  const { data, error, loading, reload } = useSafetyData('/agency-accounts');
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t('s.representQueue')}</CardTitle>
        <CardDescription>{t('s.representQueueIntro')}</CardDescription>
      </CardHeader>
      <CardContent>
        <SafetyFeedback loading={loading} error={error} />
        {data?.accounts.length === 0 && <EmptyState title={t('s.representNone')} />}
        <ul className="divide-y">{data?.accounts.map(account => <AccountRow key={account.user_id} account={account} reload={reload} />)}</ul>
      </CardContent>
    </Card>
  );
}

function RequestRow({ request, admin, reload }) {
  const { t } = useI18n();
  const action = useSafetyAction();
  function reply(event) {
    const { values } = formValues(event);
    action.run(async () => {
      await api.patch(`/agency-accounts/requests/${request.id}`, values);
      await reload();
    }, 'agencyRequestAnswered');
  }
  return (
    <li className="space-y-2 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {t(`s.request_${request.kind}`)} {admin && `· ${request.agency_name}`}
        <SafetyStatus value={request.status === 'open' ? 'pending' : 'answered'} />
      </p>
      <p className="break-words whitespace-pre-wrap">{request.message}</p>
      {request.response && <p className="rounded bg-muted/50 p-2 break-words whitespace-pre-wrap">{request.response}</p>}
      {admin && request.status === 'open' && (
        <form className="space-y-2" onSubmit={reply}>
          <Field id={`response-${request.id}`} label={t('s.replyLabel')}>
            <TextArea id={`response-${request.id}`} name="response" minLength={5} maxLength={2000} required rows={2} />
          </Field>
          <Button type="submit" size="sm" disabled={action.busy}>{t('s.sendReply')}</Button>
        </form>
      )}
      <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
    </li>
  );
}

// Agency dashboard and administrator queue for dispute and correction requests.
export function AgencyRequests({ admin = false }) {
  const { t } = useI18n();
  const { data, error, loading, reload } = useSafetyData('/agency-accounts/requests');
  const action = useSafetyAction();
  function submit(event) {
    const { form, values } = formValues(event);
    action.run(async () => {
      await api.post('/agency-accounts/requests', values);
      form.reset();
      await reload();
    }, 'agencyRequestSent');
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t('s.agencyRequests')}</CardTitle>
        <CardDescription>{t(admin ? 's.agencyRequestsAdmin' : 's.agencyRequestsIntro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!admin && (
          <form className="grid gap-3 sm:grid-cols-[12rem_1fr]" onSubmit={submit}>
            <Field id="kind" label={t('s.requestKind')}>
              <Choice id="kind" options={['dispute', 'correction'].map(value => ({ value, label: t(`s.request_${value}`) }))} />
            </Field>
            <Field id="agency-message" label={t('s.requestMessage')}>
              <TextArea id="agency-message" name="message" minLength={10} maxLength={2000} required />
            </Field>
            <div className="sm:col-span-2"><Button type="submit" disabled={action.busy}>{t('s.sendRequest')}</Button></div>
          </form>
        )}
        <SafetyFeedback loading={loading || action.busy} error={error || action.error} notice={action.notice} />
        {data?.requests.length === 0 && <EmptyState title={t('s.noAgencyRequests')} />}
        <ul className="divide-y">{data?.requests.map(request => <RequestRow key={request.id} request={request} admin={admin} reload={reload} />)}</ul>
      </CardContent>
    </Card>
  );
}
