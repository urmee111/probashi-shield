import { useEffect, useState } from 'react';
import { GitCommitVertical } from 'lucide-react';
import api from '@/api';
import { formatBdt, formatDate, formatNumber } from '@/format';
import { useI18n } from '@/i18n';
import { Spinner, Tone } from '@/components/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// A decision as a chain a person can follow: what was detected, which source was checked, which rule applied,
// what was decided and what the system did. Steps are { stage, code, params }; the text comes from the
// dictionary, so every trace reads in English or Bangla.
const STAGES = ['detect', 'verify', 'rule', 'decide', 'act'];
const stageTone = { detect: 'amber', verify: 'blue', rule: 'muted', decide: 'red', act: 'green' };
const stepOrders = ['agency_verification', 'medical', 'police_clearance', 'training', 'immigration_clearance', 'visa', 'flight'];

function formatParams(params, t) {
  const stepLabel = name => t(`step.${name}`, {}, name);
  const out = {};
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined) out[key] = '—';
    else if (key === 'step') out[key] = stepLabel(value);
    else if (key === 'steps') out[key] = value.map(order => stepLabel(stepOrders[order - 1] ?? String(order))).join(', ');
    else if (key === 'verdict') out[key] = t(`verdict.${value}`, {}, value);
    else if (key === 'field') out[key] = t(`field.${value}`, {}, value.replace(/_/g, ' '));
    else if (['status', 'from', 'to'].includes(key)) out[key] = t(`agency.${value}`, {}, t(`s.${value}`, {}, value));
    else if (key === 'source') out[key] = t(`licence.source.${value}`, {}, t(`trace.source.${value}`, {}, value));
    else if (['expiredAt', 'dueAt', 'effectiveDate'].includes(key)) out[key] = formatDate(value);
    else if (['fee', 'cap', 'salary', 'budget'].includes(key)) out[key] = formatBdt(value);
    else if (['multiple', 'score'].includes(key)) out[key] = formatNumber(value, key === 'score' ? 1 : 2);
    else out[key] = String(value);
  }
  return out;
}

function describeStep(step, t) {
  const key = step.code === 'registryChecked' && !step.params?.official ? 'registryCheckedDemo' : step.code;
  return t(`trace.${key}`, formatParams(step.params, t), step.code);
}

export function DecisionTrace({ steps }) {
  const { t } = useI18n();
  const ordered = [...steps].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
  return (
    <ol className="flex flex-col gap-3 border-l-2 border-foreground/12 pl-4">
      {ordered.map((step, index) => (
        <li key={`${step.stage}-${step.code}-${index}`} className="relative">
          <GitCommitVertical className="absolute top-0.5 -left-[25px] size-4 bg-card text-muted-foreground" aria-hidden="true" />
          <Tone tone={stageTone[step.stage]} className="h-auto px-2 py-0.5 text-[10.5px] font-bold uppercase">{t(`trace.stage.${step.stage}`)}</Tone>
          <p className="mt-1 text-[13px] leading-normal">{describeStep(step, t)}</p>
        </li>
      ))}
    </ol>
  );
}

// A trace behind a disclosure, for results whose verdict already sits above it.
export function TraceDetails({ steps, className }) {
  const { t } = useI18n();
  if (!steps?.length) return null;
  return (
    <details className={className}>
      <summary className="cursor-pointer text-sm font-medium">{t('trace.show')}</summary>
      <div className="mt-3"><DecisionTrace steps={steps} /></div>
    </details>
  );
}

// The journey's automated decisions, newest first; the newest one is open.
export function JourneyTrace({ journeyId, refreshKey }) {
  const { t } = useI18n();
  const [decisions, setDecisions] = useState(null);
  useEffect(() => {
    let live = true;
    api.get(`/journeys/${journeyId}/trace`)
      .then(({ data }) => { if (live) setDecisions(data.decisions); })
      .catch(() => { if (live) setDecisions([]); });
    return () => { live = false; };
  }, [journeyId, refreshKey]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('trace.title')}</CardTitle>
        <CardDescription>{t('trace.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {decisions === null && <div className="flex justify-center py-4"><Spinner className="size-5" /></div>}
        {decisions?.length === 0 && <p className="text-sm text-muted-foreground">{t('trace.empty')}</p>}
        {decisions?.map((decision, index) => (
          <details key={decision.id} open={index === 0} className="rounded-lg border border-foreground/8 p-3">
            <summary className="cursor-pointer text-sm">
              <span className="font-semibold">{t(`trace.kind.${decision.kind}`, {}, decision.kind)}</span>
              <span className="text-muted-foreground"> · {formatDate(decision.at, true)} · {t(`trace.actor.${decision.actor}`, {}, decision.actor)}</span>
            </summary>
            <div className="mt-3"><DecisionTrace steps={decision.steps} /></div>
          </details>
        ))}
      </CardContent>
    </Card>
  );
}
