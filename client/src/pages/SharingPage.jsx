import { Link } from 'react-router-dom';
import { useState } from 'react';
import api from '@/api';
import { useAuth } from '@/auth';
import { useI18n } from '@/i18n';
import { EmptyState, Field, PageHeader, StatusPill } from '@/components/shared';
import { SafetyFeedback, SafetyStatus, useSafetyAction, useSafetyData } from '@/components/safety';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function Invite({ journey, reload }) {
  const { t } = useI18n();
  const action = useSafetyAction();
  const [code, setCode] = useState(null);
  const id = `invite-${journey.id}`;
  function create(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    action.run(async () => {
      const { data } = await api.post(`/sharing/${journey.id}/invite`, { email: fields.get('email'), consent: fields.has('consent') });
      setCode(data.code);
      form.reset();
      await reload();
    });
  }
  function revoke() {
    action.run(async () => {
      await api.delete(`/sharing/${journey.id}/invite`);
      setCode(null);
      await reload();
    }, 'revokedNotice');
  }
  return (
    <Card size="sm">
      <CardHeader><CardTitle role="heading" aria-level={3}>{journey.country} · #{journey.id}</CardTitle>
        <div><SafetyStatus value={journey.status} /></div>
        {['accepted', 'pending'].includes(journey.status) && <CardDescription className="break-all">{journey.invite_email}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">
        {!['accepted', 'pending'].includes(journey.status) && <form className="space-y-3" onSubmit={create}>
          <Field id={id} label={t('s.recipient')}><Input id={id} name="email" type="email" maxLength={254} required /></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" name="consent" required />{t('s.explicit')}</label>
          <Button type="submit" disabled={action.busy}>{t('s.createCode')}</Button>
        </form>}
        {code && journey.status === 'pending' && <div role="status" className="rounded border border-gold/40 bg-gold/10 p-3 text-sm">
          <p>{t('s.codeOnce')}</p><code className="mt-2 block select-all break-all font-semibold" dir="ltr">{code}</code>
        </div>}
        {['pending', 'accepted'].includes(journey.status) && <Button variant="destructive" onClick={revoke} disabled={action.busy}>{t('s.revoke')}</Button>}
        <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
      </CardContent>
    </Card>
  );
}

export default function SharingPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const { data, reload, error, loading } = useSafetyData('/sharing', 15_000);
  const action = useSafetyAction();
  function accept(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = new FormData(form).get('code');
    action.run(async () => {
      await api.post('/sharing/accept', { code });
      form.reset();
      await reload();
    }, 'acceptedNotice');
  }
  return (
    <>
      <PageHeader title={t('s.sharing')} description={t(user.role === 'worker' ? 's.shareIntro' : 's.shareScope')}>
        <Button variant="outline" onClick={reload}>{t('s.refresh')}</Button>
      </PageHeader>
      <SafetyFeedback loading={loading} error={error} />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {user.role === 'worker' && <section className="space-y-3" aria-labelledby="outgoing">
          <h2 id="outgoing" className="font-heading text-lg font-semibold">{t('s.outgoing')}</h2>
          {data?.owned.length === 0 && <EmptyState title={t('s.noOwned')}>
            <Link className={buttonVariants({ variant: 'link' })} to="/journey">{t('nav.journey')}</Link>
          </EmptyState>}
          {data?.owned.map(journey => <Invite key={journey.id} journey={journey} reload={reload} />)}
        </section>}
        <section className="space-y-3" aria-labelledby="incoming">
          <h2 id="incoming" className="font-heading text-lg font-semibold">{t('s.incoming')}</h2>
          <Card size="sm">
            <CardHeader><CardTitle role="heading" aria-level={3}>{t('s.accept')}</CardTitle><CardDescription>{t('s.acceptHelp')}</CardDescription></CardHeader>
            <CardContent>
              <form className="space-y-2" onSubmit={accept}>
                <Field id="accept-code" label={t('s.code')}><Input id="accept-code" name="code" autoComplete="off" spellCheck={false} maxLength={60} required /></Field>
                <Button type="submit" disabled={action.busy}>{t('s.accept')}</Button>
                <SafetyFeedback loading={action.busy} error={action.error} notice={action.notice} />
              </form>
            </CardContent>
          </Card>
          {data?.shared.length === 0 && <EmptyState title={t('s.noShared')} />}
          {data?.shared.map(journey => <Card key={journey.id} size="sm">
            <CardHeader><CardTitle role="heading" aria-level={3}>{journey.country}</CardTitle><CardDescription>{t(`journeyStatus.${journey.overall_status}`)}</CardDescription></CardHeader>
            <CardContent>
              {journey.updated_since_consent && <p className="mb-2 rounded bg-gold/10 p-2 text-sm text-amber-fg">
                {t('s.rollbackNotice', { date: new Date(journey.updated_since_consent).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB') })}
              </p>}
              <ol className="space-y-2">
                {journey.steps?.map(step => <li key={step.step_order} className="flex items-center justify-between gap-2 text-sm">
                  {t(`step.${step.step_name}`)} <StatusPill status={step.status} />
                </li>)}
              </ol>
            </CardContent>
          </Card>)}
        </section>
      </div>
    </>
  );
}
