import { useCallback, useEffect, useState } from 'react';
import { FlaskConical, ScanSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import api, { apiError } from '@/api';
import { useAuth } from '@/auth';
import { notify } from '@/lib/notify';
import { useI18n } from '@/i18n';
import AuditResultCard from '@/components/forensics/AuditResultCard';
import DocumentList from '@/components/forensics/DocumentList';
import RiskSimulator from '@/components/forensics/RiskSimulator';
import UploadPanel from '@/components/forensics/UploadPanel';
import { EmptyState, ErrorAlert, PageHeader, Spinner } from '@/components/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { RiskSignals } from '@/components/safety';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';

export default function ForensicsPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const isWorker = user.role === 'worker';
  const [documents, setDocuments] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(isWorker);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!isWorker) return;
    try {
      const { data } = await api.get('/documents/my');
      setDocuments(data.documents);
      const latest = data.auditHistory[0];
      setReport(current => current ?? (latest ? { auditId: latest.id, ...latest.report } : null));
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setLoading(false);
    }
  }, [isWorker]);

  useEffect(() => { load(); }, [load]);

  async function seedDemo() {
    setBusy('seed');
    try {
      const { data } = await api.post('/documents/seed-demo-case');
      notify({
        variant: 'success',
        title: data.inserted ? t('forensics.demoLoaded', { count: data.inserted }) : t('forensics.demoExisting'),
        body: t('forensics.demoBody'),
      });
      await load();
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setBusy(null);
    }
  }

  async function runAudit() {
    setBusy('audit');
    try {
      const { data } = await api.post('/documents/audit');
      setReport(data);
      notify({ variant: data.feeVerdict === 'Red' ? 'danger' : 'info', title: t('forensics.auditDone', { id: data.auditId }), body: t('forensics.auditVerdict', { verdict: data.feeVerdict ? t(`verdict.${data.feeVerdict}`) : t('common.notAssessed') }) });
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader title={t('forensics.title')} description={t('forensics.description')}>
        {isWorker && (
          <>
            {import.meta.env.VITE_DEMO_MODE === 'true' && <Button variant="outline" onClick={seedDemo} disabled={Boolean(busy)}>
              {busy === 'seed' ? <Spinner /> : <FlaskConical />}{t('forensics.loadDemo')}
            </Button>}
            <Button onClick={runAudit} disabled={Boolean(busy) || !documents.length}>
              {busy === 'audit' ? <Spinner /> : <ScanSearch />}{t('forensics.runAudit')}
            </Button>
          </>
        )}
      </PageHeader>
      <ErrorAlert error={error} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {loading ? (
            // Holds the space: the saved result sits above the documents and would push them down on arrival.
            <Skeleton className="h-svh rounded-xl" />
          ) : isWorker ? (
            <>
              <AuditResultCard report={report} />
              {report?.auditId && <div className="space-y-3">
                <p className="text-sm text-muted-foreground">{t('s.fixtures')}</p>
                <RiskSignals signals={report.riskSignals} />
                <div className="flex flex-wrap gap-2">
                  <Link className={buttonVariants()} to={`/complaints?audit=${report.auditId}`}>{t('s.openCase')}</Link>
                  <Link className={buttonVariants({ variant: 'outline' })} to="/evidence">{t('pack.title')}</Link>
                  <Link className={buttonVariants({ variant: 'outline' })}
                    to={`/risk?${new URLSearchParams({ agency: report.agency?.agencyId ?? report.agencyChecks?.find(check => check.agencyId)?.agencyId ?? '', corridor: report.corridor?.id ?? '' })}`}>{t('s.saveReport')}</Link>
                  <Link className={buttonVariants({ variant: 'outline' })} to="/pathways">{t('nav.pathways')}</Link>
                </div>
              </div>}
              <Card>
                <CardHeader>
                  <CardTitle>{t('forensics.docsTitle')}</CardTitle>
                  <CardDescription>{t('forensics.docsDescription')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <DocumentList documents={documents} onChanged={load} />
                  <Separator />
                  <UploadPanel onUploaded={load} />
                </CardContent>
              </Card>
            </>
          ) : (
            <EmptyState title={t('forensics.workerOnly')}>{t('forensics.workerOnlyBody')}</EmptyState>
          )}
        </div>
        <aside className="lg:sticky lg:top-20"><RiskSimulator /></aside>
      </div>
    </>
  );
}
