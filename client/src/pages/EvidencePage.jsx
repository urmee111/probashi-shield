import { useEffect, useState } from 'react';
import { ExternalLink, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import api, { apiError } from '@/api';
import { useAuth } from '@/auth';
import { formatBdt, formatDate, formatNumber } from '@/format';
import { useI18n } from '@/i18n';
import { auditTrace } from '@/lib/trace';
import { GENERAL_LINKS } from '@/data/officialGuide';
import { DecisionTrace } from '@/components/DecisionTrace';
import { describeMismatch } from '@/components/forensics/AuditResultCard';
import PromiseComparison from '@/components/forensics/PromiseComparison';
import { EmptyState, ErrorAlert, PageHeader, Spinner } from '@/components/shared';
import { Button, buttonVariants } from '@/components/ui/button';

const COMPLAINT = GENERAL_LINKS.find(link => link.id === 'complaint');

function Section({ title, children }) {
  return <section className="space-y-2 border-t pt-4"><h2 className="font-bold break-after-avoid">{title}</h2>{children}</section>;
}

function Facts({ rows }) {
  return (
    <dl className="space-y-1 text-sm">
      {rows.filter(([, value]) => value).map(([label, value]) => (
        <div key={label} className="grid gap-x-6 sm:grid-cols-[14rem_1fr] print:grid-cols-[14rem_1fr]">
          <dt className="text-muted-foreground">{label}</dt><dd className="font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// The latest audit and what stands behind it, laid out to be saved as a PDF by the browser's own print dialog: it
// shapes Bangla correctly, and the file never leaves the worker's device.
export default function EvidencePage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let live = true;
    async function load() {
      const [{ data: papers }, { data: { journeys } }] = await Promise.all([api.get('/documents/my'), api.get('/journeys')]);
      const payments = await Promise.all(journeys.map(async ({ journey, steps }) => {
        const { data } = await api.get(`/journeys/${journey.id}/payments`);
        return { journey, steps, ...data };
      }));
      if (live) setState({ ...papers, payments: payments.filter(entry => entry.milestones.length) });
    }
    load().catch(failure => { if (live) setState({ error: apiError(failure) }); });
    return () => { live = false; };
  }, []);

  if (state.loading) return <div className="flex min-h-svh justify-center py-16"><Spinner className="size-6" /></div>;
  if (state.error) return <ErrorAlert error={state.error} />;
  const [audit] = state.auditHistory;
  if (!audit) {
    return (
      <>
        <PageHeader title={t('pack.title')} description={t('pack.description')} />
        <EmptyState title={t('pack.empty')}><Link className="underline underline-offset-4" to="/forensics">{t('forensics.title')}</Link></EmptyState>
      </>
    );
  }

  const { report } = audit;
  const { corridor } = report;
  const promises = state.documents.filter(doc => doc.doc_type === 'verbal_promise' && doc.extracted_json?.promise_text);
  // Papers added after the audit are not in its findings.
  const stale = state.documents.some(doc => doc.created_at > audit.created_at);
  const stepName = (steps, order) => t(`step.${steps.find(step => step.step_order === order)?.step_name}`);

  return (
    <>
      <div className="print:hidden">
        <PageHeader title={t('pack.title')} description={t('pack.description')}>
          <Button onClick={() => window.print()}><Printer />{t('pack.save')}</Button>
        </PageHeader>
        {stale && <p className="mb-4 rounded-md bg-gold/10 px-3 py-2 text-sm text-amber-fg">{t('pack.stale')} <Link className="underline underline-offset-4" to="/forensics">{t('forensics.title')}</Link></p>}
        <div className="mb-6 rounded-lg border p-4 text-sm">
          <h2 className="font-semibold">{t('pack.howTitle')}</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5">{[1, 2, 3].map(step => <li key={step}>{t(`pack.how${step}`)}</li>)}</ol>
          <a className={buttonVariants({ variant: 'outline', className: 'mt-3' })} href={COMPLAINT.url} target="_blank" rel="noreferrer">{t('pack.bmet')}<ExternalLink aria-hidden="true" /></a>
        </div>
      </div>

      <article aria-label={t('pack.title')} className="space-y-5 rounded-xl border bg-card p-5 sm:p-8 print:border-0 print:bg-white print:p-0 print:text-black print:[&_*]:text-black">
        <header>
          <p className="text-xl font-bold">{t('pack.heading')}</p>
          <p className="text-sm text-muted-foreground">সত্যি কিনা · ShottiKina · {t('audit.label')} #{audit.id} · {formatDate(audit.created_at, true)}</p>
          <p className="mt-2 text-sm">{t('pack.notice')}</p>
        </header>

        <Section title={t('pack.who')}>
          <Facts rows={[
            [t('pack.name'), user.name], [t('field.agency_name'), report.agency?.agencyName],
            [t('field.agency_license'), report.agencyLicenseClaimed], [t('audit.destination'), report.destinationCountry],
          ]} />
        </Section>

        <Section title={t('audit.discrepancies', { count: report.mismatches?.length ?? 0 })}>
          <p className="text-sm font-medium">{t(`audit.${report.feeVerdict ?? 'unknown'}`)}</p>
          {report.mismatches?.length ? <ol className="list-decimal space-y-1 pl-5 text-sm">
            {report.mismatches.map((mismatch, index) => {
              const [title, detail] = describeMismatch(mismatch, t);
              return <li key={`${mismatch.code}-${index}`}><span className="font-medium">{title}</span>{detail && `: ${detail}`}</li>;
            })}
          </ol> : <p className="text-sm">{t('audit.noneFound')}</p>}
        </Section>

        {report.promiseChecks?.length > 0 && <Section title={t('pack.promises')}>
          <PromiseComparison checks={report.promiseChecks} />
          {promises.map(doc => (
            <blockquote key={doc.id} className="border-l-2 pl-3 text-sm break-words">
              <p>“{doc.extracted_json.promise_text}”</p>
              <footer className="text-xs text-muted-foreground">#{doc.id} · {t('pack.written', { date: formatDate(doc.created_at, true) })}</footer>
            </blockquote>
          ))}
        </Section>}

        <Section title={t('pack.fee')}>
          <Facts rows={[
            [t('audit.charged'), report.chargedFeeBdt != null && formatBdt(report.chargedFeeBdt)],
            [t('audit.cap'), corridor && formatBdt(corridor.max_legal_fee_bdt)],
            [t('pack.times'), report.overchargeMultiple != null && `${formatNumber(report.overchargeMultiple)}×`],
            [t('pack.rule'), corridor && (corridor.rule_source || t('audit.noSource'))],
            [t('pack.ruleDate'), corridor?.effective_date && formatDate(corridor.effective_date)],
          ]} />
          <p className="text-xs text-muted-foreground">{t('pack.ruleNote')}</p>
        </Section>

        <Section title={t('pack.payments')}>
          {!state.payments.length && <p className="text-sm">{t('s.paymentEmpty')}</p>}
          {state.payments.map(({ journey, steps, milestones, history }) => (
            <div key={journey.id} className="text-sm">
              <p className="font-medium">#{journey.id} · {journey.country} · {journey.agency_name}</p>
              <ul className="list-disc pl-5">{milestones.map(row => <li key={row.id}>{stepName(steps, row.step_order)} · {formatBdt(row.amount_bdt)} · {t(`s.${row.status}`)}</li>)}</ul>
              {history.length > 0 && <ol className="mt-1 pl-5 text-xs text-muted-foreground">{history.map(row => <li key={row.id}>{formatDate(row.created_at, true)} · {stepName(steps, row.details.stepOrder)} · {t(`s.${row.action}`)} · {t(`s.${row.details.to}`)}</li>)}</ol>}
            </div>
          ))}
        </Section>

        <Section title={t('pack.documents')}>
          <ul className="space-y-1 text-sm">{state.documents.map(doc => (
            <li key={doc.id}>#{doc.id} · {t(`doctype.${doc.doc_type}`)} · {formatDate(doc.created_at)}<br /><code className="text-[10px] break-all text-muted-foreground">SHA-256 {doc.file_hash}</code></li>
          ))}</ul>
          <p className="text-xs text-muted-foreground">{t('pack.attach')}</p>
        </Section>

        <Section title={t('trace.show')}><DecisionTrace steps={auditTrace({ ...report, auditId: audit.id })} /></Section>

        {/* Filled in by hand: the app does not keep a phone number or passport number. */}
        <dl className="hidden gap-4 border-t pt-4 text-sm print:grid">
          {['phone', 'passport', 'sign'].map(line => <div key={line} className="flex items-end gap-2"><dt>{t(`pack.write.${line}`)}</dt><dd className="h-6 flex-1 border-b border-black" /></div>)}
        </dl>
      </article>
    </>
  );
}
