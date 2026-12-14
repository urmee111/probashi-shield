import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, TimerOff, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { apiError, probe } from '@/api';
import { useAuth } from '@/auth';
import { notify } from '@/lib/notify';
import { useI18n } from '@/i18n';
import AlertFeed from '@/components/journey/AlertFeed';
import JourneyBanner from '@/components/journey/JourneyBanner';
import LicenceNotice from '@/components/journey/LicenceNotice';
import { JourneyTrace } from '@/components/DecisionTrace';
import JourneyStepper from '@/components/journey/JourneyStepper';
import SafetyTimeline from '@/components/journey/SafetyTimeline';
import StartJourneyForm from '@/components/journey/StartJourneyForm';
import PaymentMilestones from '@/components/journey/PaymentMilestones';
import { EmptyState, ErrorAlert, PageHeader, SecurityResultCard, Spinner } from '@/components/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

function ProofCard({ title, description, buttonLabel, result, onRun }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" className="h-11 w-full text-[12.5px] font-semibold whitespace-normal" disabled={result?.loading} onClick={onRun}>
          {result?.loading && <Spinner />}{buttonLabel}
        </Button>
        <SecurityResultCard result={result} />
      </CardContent>
    </Card>
  );
}

// Full class names so Tailwind generates them.
const statusDot = { blocked_recovery: 'before:bg-brick', ready_for_flight: 'before:bg-pass', completed: 'before:bg-pass', in_progress: 'before:bg-gold' };

export default function JourneyPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [query, setQuery] = useSearchParams();
  const [journeys, setJourneys] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const detailRequest = useRef(null);
  const [loading, setLoading] = useState(true);
  const [busyStep, setBusyStep] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState(null);
  const [proof, setProof] = useState({});
  const [showStart, setShowStart] = useState(() => query.has('agency') && query.has('corridor'));

  const canCreate = user.role === 'worker' || user.role === 'admin';

  const loadList = useCallback(async (preferId) => {
    try {
      const { data } = await api.get('/journeys');
      setJourneys(data.journeys);
      setSelectedId(current => {
        const ids = data.journeys.map(entry => entry.journey.id);
        if (preferId && ids.includes(preferId)) return preferId;
        return ids.includes(current) ? current : ids[0] ?? null;
      });
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id) => {
    detailRequest.current?.abort();
    if (!id) return setDetail(null);
    const request = new AbortController();
    detailRequest.current = request;
    try {
      const { data } = await api.get(`/journeys/${id}`, { signal: request.signal });
      if (!request.signal.aborted) setDetail(data);
    } catch (failure) {
      if (request.signal.aborted) return;
      setError(apiError(failure));
      setDetail({ journey: null, failedId: id });
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => {
    loadDetail(selectedId);
    return () => detailRequest.current?.abort();
  }, [selectedId, loadDetail]);

  // Details lag the list. The list already carries steps and the recovery plan, so show that at once
  // and let only the alert feed wait for the detail call.
  const detailLoaded = selectedId != null && detail?.journey?.id === selectedId;
  const detailFailed = selectedId != null && detail?.failedId === selectedId;
  const listEntry = journeys.find(entry => entry.journey.id === selectedId);
  const view = detailLoaded ? detail : listEntry && { ...listEntry, alerts: detailFailed ? [] : null };
  const detailLoading = selectedId != null && !detailLoaded && !detailFailed && !listEntry;
  const journey = view?.journey ?? null;
  const canEdit = Boolean(journey) && (user.role === 'admin' || (user.role === 'worker' && String(journey.worker_id) === String(user.id)));
  // A 403 is only demonstrable by someone who cannot already see journey #1 (not its owner, nominee or an admin).
  const canProbeIsolation = user.role !== 'admin' && !journeys.some(entry => entry.journey.id === 1);

  async function patchStep(step, status) {
    setBusyStep(step.step_order);
    try {
      const { data } = await api.patch(`/journeys/${journey.id}/steps/${step.step_order}`, { status });
      setDetail(current => ({ ...current, ...data }));
      notify({ variant: status === 'failed' ? 'warning' : 'success', title: t('journey.stepUpdated', { step: t(`step.${step.step_name}`), status: t(`status.${status}`) }) });
      await Promise.all([loadDetail(journey.id), loadList()]);
    } catch (failure) {
      const problem = apiError(failure);
      notify({
        variant: 'danger',
        title: problem.status === 400 ? t('journey.ruleEnforced') : t('journey.rejected', { status: problem.status ?? '' }),
        body: problem.message,
        timeout: 8000,
      });
    } finally {
      setBusyStep(null);
    }
  }

  // Stage 1 is never passed by hand: ask the API to re-run the agency registry check.
  async function recheckAgency(step) {
    setBusyStep(step.step_order);
    try {
      const { data } = await api.post(`/journeys/${journey.id}/agency-check`);
      setDetail(current => ({ ...current, ...data }));
      notify({ variant: 'success', title: t('stepper.registryPassed') });
    } catch (failure) {
      const problem = apiError(failure);
      if (problem.status === 409) {
        notify({ variant: 'warning', title: t('stepper.registryRefused', { status: t(`agency.${failure.response?.data?.registry?.status}`, {}, failure.response?.data?.registry?.status ?? '') }), timeout: 8000 });
      } else {
        notify({ variant: 'danger', title: t('journey.rejected', { status: problem.status ?? '' }), body: problem.message });
      }
    } finally {
      await Promise.all([loadDetail(journey.id), loadList()]);
      setBusyStep(null);
    }
  }

  async function patchDueDate(step, dueAt) {
    setBusyStep(step.step_order);
    try {
      const { data } = await api.patch(`/journeys/${journey.id}/steps/${step.step_order}`, { dueAt });
      setDetail(current => ({ ...current, ...data }));
      notify({ variant: 'success', title: t('stepper.dueSaved') });
      await Promise.all([loadDetail(journey.id), loadList()]);
    } catch (failure) {
      const problem = apiError(failure);
      notify({ variant: 'danger', title: t('journey.rejected', { status: problem.status ?? '' }), body: problem.message });
    } finally {
      setBusyStep(null);
    }
  }

  async function simulateExpiry(stepOrder) {
    setSimulating(true);
    try {
      const { data } = await api.post(`/journeys/${journey.id}/simulate-expiry`, { stepOrder });
      setDetail(current => ({ ...current, ...data }));
      notify({
        variant: 'danger',
        title: t('journey.rolledBack', { step: t(`step.${data.simulation.stepName}`) }),
        body: t('s.journeyRolledBack', { count: data.recoveryPlan.reopenedSteps.length }),
        timeout: 8000,
      });
      await Promise.all([loadDetail(journey.id), loadList()]);
    } catch (failure) {
      const problem = apiError(failure);
      notify({ variant: 'warning', title: t('journey.simRejected', { status: problem.status ?? '' }), body: problem.message });
    } finally {
      setSimulating(false);
    }
  }

  async function runProof(key, method, url, body) {
    setProof(current => ({ ...current, [key]: { loading: true } }));
    const result = await probe(method, url, body);
    setProof(current => ({ ...current, [key]: result }));
  }

  function handleCreated(data) {
    setShowStart(false);
    setQuery({}, { replace: true });
    notify({ variant: 'success', title: t('journey.started', { id: data.journey.id }), body: t('journey.startedBody') });
    loadList(data.journey.id);
  }

  return (
    <>
      <PageHeader title={t('journey.title')} description={t('s.journeyIntro')}>
        {user.role === 'worker' && <Link className={buttonVariants({ variant: 'outline' })} to="/sharing">{t('s.sharing')}</Link>}
        {journeys.length > 0 && (
          <NativeSelect
            aria-label={t('journey.select')}
            className={cn('w-full min-w-56 sm:w-auto [&_select]:h-11 [&_select]:pl-8 [&_select]:text-[13px]',
              'before:pointer-events-none before:absolute before:top-1/2 before:left-4 before:size-2 before:-translate-y-1/2 before:rounded-full',
              statusDot[journeys.find(entry => entry.journey.id === selectedId)?.journey.overall_status] ?? 'before:bg-muted-foreground')}
            value={selectedId ?? ''} onChange={event => setSelectedId(journeys.find(entry => String(entry.journey.id) === event.target.value)?.journey.id ?? null)}
          >
            {journeys.map(({ journey: entry }) => (
              <NativeSelectOption key={entry.id} value={entry.id}>
                #{entry.id} · {entry.country} · {t(`journeyStatus.${entry.overall_status}`)}{user.role === 'admin' ? ` · ${t('journey.worker', { id: entry.worker_id })}` : ''}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
        {canCreate && (
          <Button variant={showStart ? 'ghost' : 'gold'} className="h-11 px-[18px] text-[13px]" onClick={() => setShowStart(value => !value)} aria-expanded={showStart}>
            {showStart ? <><X />{t('common.close')}</> : <><Plus />{t('journey.new')}</>}
          </Button>
        )}
      </PageHeader>
      <ErrorAlert error={error} />

      {showStart && canCreate && (
        <Card className="mb-6">
          <CardHeader><CardTitle>{t('journey.startTitle')}</CardTitle></CardHeader>
          <CardContent><StartJourneyForm isAdmin={user.role === 'admin'} onCreated={handleCreated}
            initialAgency={query.get('agency')} initialCorridor={query.get('corridor')} /></CardContent>
        </Card>
      )}

      {journey && <div className="mb-4 empty:hidden"><LicenceNotice journey={journey} alerts={view.alerts} /></div>}
      {journey && <div className="mb-7"><JourneyBanner journey={journey} recoveryPlan={view.recoveryPlan} /></div>}

      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,20rem)]">
        <div className="min-w-0 space-y-7">
          {(loading || detailLoading) && <div className="flex justify-center py-10"><Spinner className="size-6" /></div>}
          {!loading && !detailLoading && !journey && (
            <EmptyState title={t('journey.empty')}>
              {canCreate ? t('journey.emptyWorker') : t('journey.emptyNominee')}
            </EmptyState>
          )}
          {journey && (
            <>
              <Card className="sm:[--card-spacing:--spacing(7)]">
                <CardHeader>
                  <CardTitle className="text-lg">#{journey.id} · {journey.country}</CardTitle>
                  <CardDescription className="text-[12.5px]">{journey.agency_name} · {journey.agency_license}</CardDescription>
                </CardHeader>
                <CardContent>
                  <JourneyStepper
                    steps={view.steps} canEdit={canEdit} busyStep={busyStep}
                    onPass={step => patchStep(step, 'passed')} onFail={step => patchStep(step, 'failed')}
                    onDueDate={patchDueDate} onRecheck={recheckAgency}
                  />
                  {canEdit && import.meta.env.VITE_DEMO_MODE === 'true' && (
                    <div className="mt-[22px] flex flex-wrap items-center gap-x-[18px] gap-y-2 border-t border-foreground/8 pt-5">
                      <Button variant="destructive" className="h-11 rounded-[9px] text-[12.5px] font-semibold whitespace-normal" disabled={simulating} onClick={() => simulateExpiry(2)}>
                        {simulating ? <Spinner /> : <TimerOff />}{t('journey.simMedical')}
                      </Button>
                      <button type="button" className="h-11 text-[12.5px] font-semibold text-foreground underline-offset-4 hover:underline disabled:opacity-50" disabled={simulating} onClick={() => simulateExpiry(3)}>{t('journey.simPolice')}</button>
                      <p className="text-[11.5px] text-muted-foreground italic sm:ml-auto">{t('journey.tip')}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
              <SafetyTimeline key={`timeline-${journey.id}`} journeyId={journey.id} steps={view.steps} ownDocuments={user.role === 'worker' && canEdit} />
              <PaymentMilestones key={journey.id} journeyId={journey.id} steps={view.steps}
                canEdit={user.role === 'worker' && canEdit} />
              <JourneyTrace journeyId={journey.id} refreshKey={`${view.alerts?.[0]?.id ?? ''}-${journey.overall_status}-${journey.payment_frozen}`} />
            </>
          )}
        </div>

        <aside className="space-y-5" aria-label={t('journey.alerts')}>
          {journey && (
            <Card size="sm">
              <CardHeader>
                <CardTitle>{t('journey.alerts')}</CardTitle>
                <CardAction>
                  <Button variant="ghost" size="icon-sm" aria-label={t('common.refresh')} onClick={() => loadDetail(journey.id)}><RefreshCw /></Button>
                </CardAction>
              </CardHeader>
              <CardContent><AlertFeed alerts={view.alerts} /></CardContent>
            </Card>
          )}
          {import.meta.env.VITE_DEMO_MODE === 'true' && !loading && (canProbeIsolation ? (
            <ProofCard
              title={t('journey.isoTitle')} description={t('journey.isoDescription')}
              buttonLabel={t('journey.isoButton')} result={proof.isolation}
              onRun={() => runProof('isolation', 'get', '/journeys/1')}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-foreground/16 px-3.5 py-3 text-[12px] leading-snug text-muted-foreground">
              <span className="font-semibold text-foreground">{t('journey.isoTitle')}:</span> {t('journey.isoHint')}
            </p>
          ))}
        </aside>
      </div>
    </>
  );
}
