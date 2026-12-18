import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MessageSquareWarning, ShieldAlert, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import api, { apiError } from '@/api';
import { useAuth } from '@/auth';
import { COUNTRIES } from '@/data/officialGuide';
import { formatBdt, formatNumber } from '@/format';
import { useI18n } from '@/i18n';
import CheckYourself from '@/components/CheckYourself';
import { TraceDetails } from '@/components/DecisionTrace';
import { TextArea } from '@/components/safety';
import { AgencyStatusBadge, ErrorAlert, Field, PageHeader, Spinner, SwitchRow, Tone } from '@/components/shared';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

// Synthetic examples, so the check can be tried without a real message.
const EXAMPLES = {
  bn: 'মালয়েশিয়া যেতে চান? ১০০% ভিসা গ্যারান্টি! খরচ মাত্র ৪,৫০,০০০ টাকা, আজই অগ্রিম ৫০ হাজার বিকাশে পাঠান ০১৭০০০০০০০০। পাসপোর্ট জমা দিন।',
  banglish: 'Bhai Malaysia te factory job, beton 1,20,000 taka mashe. Interview chara, visa confirm. Khoroch 3 lakh, advance 50k bkash e. Taratari seat limited. Whatsapp 01800000000',
  legit: 'Demo Padma Recruitment (DEMO-RL-001) invites applications for plantation work in Malaysia. Salary 45,000 BDT per month. Total fee 78,000 BDT as per BMET rules, paid at the office against a receipt.',
};
const levelStyle = {
  high: { icon: ShieldAlert, className: 'bg-[#7F3129] text-[#FBE8E4]' },
  medium: { icon: MessageSquareWarning, className: 'bg-gold/20 text-foreground' },
  low: { icon: ShieldCheck, className: 'bg-pass text-cream' },
};
const severityTone = { high: 'red', medium: 'amber', low: 'muted' };

function scamTrace(result) {
  const steps = [{ stage: 'detect', code: 'scamIndicators', params: { count: result.indicators.length } }];
  for (const check of result.licences) steps.push({ stage: 'verify', code: 'licenceChecked', params: { licence: check.licence, status: check.status } });
  if (result.checks.cap != null && result.checks.fee != null) {
    steps.push({ stage: 'verify', code: 'scamFeeChecked', params: { fee: result.checks.fee, cap: result.checks.cap, country: result.checks.destination } });
  }
  steps.push({ stage: 'rule', code: 'scamRules' });
  if (result.ai.used) steps.push({ stage: 'rule', code: 'scamAiRule' });
  steps.push({ stage: 'decide', code: `scamLevel.${result.level}` });
  steps.push({ stage: 'act', code: 'scamNotStored' });
  return steps;
}

function Result({ result }) {
  const { user } = useAuth();
  const { lang, t } = useI18n();
  const style = levelStyle[result.level];
  const Icon = style.icon;
  const { checks } = result;
  const country = COUNTRIES.find(entry => entry.name === checks.destination)?.label[lang === 'bn' ? 1 : 0] ?? checks.destination;
  return (
    <Card className="animate-in fade-in-0 gap-0 py-0" aria-live="polite">
      <div className={cn('flex items-center gap-3 rounded-t-xl px-5 py-4', style.className)}>
        <Icon className="size-6 shrink-0" aria-hidden="true" />
        <div>
          <h2 className="font-semibold">{t(`scam.level.${result.level}`)}</h2>
          <p className="text-sm opacity-90">{t(`scam.levelHint.${result.level}`)}</p>
        </div>
      </div>
      <CardContent className="space-y-5 py-5">
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t('scam.indicators', { count: result.indicators.length })}</h3>
          {result.indicators.length === 0 && <p className="text-sm text-muted-foreground">{t('scam.none')}</p>}
          <ul className="space-y-3">
            {result.indicators.map(item => (
              <li key={`${item.code}-${item.source}`} className="rounded-lg border border-foreground/8 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Tone tone={severityTone[item.severity]}>{t(`scam.severity.${item.severity}`)}</Tone>
                  <span className="text-sm font-semibold">{t(`scam.code.${item.code}`, {}, item.code)}</span>
                  {item.source === 'ai' && <Tone tone="blue">{t('scam.fromAi')}</Tone>}
                </div>
                {item.evidence && <p className="mt-1.5 text-[13px] text-muted-foreground">“{item.evidence}”</p>}
              </li>
            ))}
          </ul>
        </section>
        {(result.licences.length > 0 || checks.fee != null || checks.salary != null) && (
          <section className="grid gap-3 sm:grid-cols-2">
            {result.licences.map(check => (
              <div key={check.licence} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-3 text-sm">
                <span><code className="text-xs">{check.licence}</code>{check.agencyName ? ` · ${check.agencyName}` : ''}</span>
                <AgencyStatusBadge status={check.status} />
              </div>
            ))}
            {checks.fee != null && (
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                {t('scam.feeLine', { fee: formatBdt(checks.fee) })}
                {checks.cap != null && <span className="block text-muted-foreground">{t('scam.capLine', { cap: formatBdt(checks.cap), country, multiple: formatNumber(checks.feeMultiple) })}</span>}
              </div>
            )}
            {checks.salary != null && (
              <div className="rounded-lg bg-muted/50 p-3 text-sm">
                {t('scam.salaryLine', { salary: formatBdt(checks.salary) })}
                {checks.salaryCeiling != null && <span className="block text-muted-foreground">{t('scam.ceilingLine', { ceiling: formatBdt(checks.salaryCeiling), country })}</span>}
              </div>
            )}
          </section>
        )}
        {result.positives.length > 0 && (
          <ul className="space-y-1 text-sm">
            {result.positives.map(code => <li key={code} className="flex items-center gap-2"><CheckCircle2 className="size-4 text-pass" aria-hidden="true" />{t(`scam.positive.${code}`)}</li>)}
          </ul>
        )}
        <section className="rounded-lg border border-foreground/10 p-4 text-sm">
          <h3 className="mb-1 font-semibold">{t('scam.whatNow')}</h3>
          <p>{t(result.level === 'low' ? 'scam.adviceLow' : 'scam.adviceRisk')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} to="/directory">{t('scam.openDirectory')}</Link>
            {result.level !== 'low' && <Link className={buttonVariants({ size: 'sm', variant: 'outline' })} to="/risk">{t('scam.report')}</Link>}
          </div>
          <CheckYourself country={checks.destination} />
        </section>
        {result.ai.requested && result.ai.status === 'unavailable' && <p className="text-xs text-muted-foreground">{t('scam.aiUnavailable')}</p>}
        <TraceDetails steps={scamTrace(result)} />
        <p className="text-xs text-muted-foreground">{t(user ? 'scam.privacy' : 'scam.privacyPublic')}</p>
      </CardContent>
    </Card>
  );
}

// Reads the text of a screenshot with Gemini, after explicit consent, into the message box for the person to look
// over before checking. Numbers in a picture cannot be hidden first; pasting the text is the private way.
function ScreenshotReader({ onText }) {
  const { t } = useI18n();
  const [file, setFile] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const known = new Set(['consentRequired', 'screenshotUnreadable', 'invalidScreenshot']);

  async function read() {
    if (!file) return setError({ message: t('scam.shot.choose') });
    if (file.size > 5 * 1024 * 1024) return setError({ message: t('scam.shot.tooBig') });
    if (!consent) return setError({ message: t('scam.shot.consent') });
    const form = new FormData();
    form.append('allowExternalProcessing', 'true');
    form.append('file', file);
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/scam/screenshot', form);
      if (!data.text) return setError({ message: t('scam.shot.error.screenshotUnreadable') });
      onText(data.text);
      setFile(null);
      setConsent(false);
    } catch (failure) {
      const problem = apiError(failure);
      const code = problem.data?.code;
      setError(known.has(code) ? { message: t(`scam.shot.error.${code}`) } : problem);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3 rounded-[14px] border border-foreground/10 p-3">
      <legend className="px-1 text-sm font-medium">{t('scam.shot.title')}</legend>
      <Field id="scam-shot" label={t('scam.shot.file')}>
        <input id="scam-shot" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:min-h-9 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:text-secondary-foreground"
          onChange={event => { setFile(event.target.files?.[0] ?? null); setConsent(false); setError(null); }} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={consent} onChange={event => setConsent(event.target.checked)} />
        {t('scam.shot.consent')}
      </label>
      <ErrorAlert error={error} className="mb-0" />
      <Button type="button" variant="outline" size="sm" className="min-h-9" disabled={busy} onClick={read}>{busy && <Spinner />}{t('scam.shot.read')}</Button>
    </fieldset>
  );
}

// The message box and its result. `beside` fills the second column until there is a result, then follows it.
export function ScamChecker({ beside }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [fromShot, setFromShot] = useState(false);

  async function check(event) {
    event.preventDefault();
    if (Array.from(text.trim()).length < 10) return setError({ message: t('scam.tooShort') });
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/scam/check', { text, useAi });
      setResult(data);
    } catch (failure) {
      setError(apiError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>{t('scam.pasteTitle')}</CardTitle>
          <CardDescription>{t('scam.pasteHint')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={check} className="space-y-4">
            <Field id="scam-text" label={t('scam.message')}>
              <TextArea id="scam-text" rows={beside ? 4 : 8} maxLength={4000} value={text} onChange={event => { setText(event.target.value); setFromShot(false); }} />
            </Field>
            {fromShot && <p className="text-sm text-muted-foreground" role="status">{t('scam.shot.done')}</p>}
            {/* A fixed grid on phones: wrapping by text width would move the page when the web font arrives. */}
            <div className="grid grid-cols-2 justify-items-start gap-2 sm:flex" role="group" aria-label={t('scam.examples')}>
              {Object.keys(EXAMPLES).map(key => (
                <Button key={key} type="button" size="sm" variant="ghost" onClick={() => { setText(EXAMPLES[key]); setResult(null); }}>{t(`scam.example.${key}`)}</Button>
              ))}
            </div>
            {user && (
              <>
                <SwitchRow id="scam-ai" label={t('scam.useAi')} checked={useAi} onChange={setUseAi} />
                <p className="text-xs text-muted-foreground">{t('scam.useAiHint')}</p>
              </>
            )}
            {user
              ? <ScreenshotReader onText={value => { setText(value); setResult(null); setFromShot(true); }} />
              : <p className="text-xs text-muted-foreground">{t('scam.shot.signIn')}</p>}
            <ErrorAlert error={error} />
            <Button type="submit" className="h-11 w-full" disabled={busy}>{busy && <Spinner />}{t('scam.check')}</Button>
          </form>
        </CardContent>
      </Card>
      <div className="min-w-0 space-y-6">
        {result && <Result result={result} />}
        {beside}
        {!result && !beside && (
          <p className="rounded-[18px] border border-dashed border-foreground/15 p-8 text-center text-sm text-muted-foreground">{t('scam.empty')}</p>
        )}
      </div>
    </div>
  );
}

export default function ScamCheckPage() {
  const { t } = useI18n();
  return (
    <div>
      <PageHeader title={t('scam.title')} description={t('scam.description')} />
      <ScamChecker />
    </div>
  );
}
