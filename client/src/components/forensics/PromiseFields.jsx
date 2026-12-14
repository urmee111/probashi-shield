import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useI18n } from '@/i18n';
import { canListen, listen, speechLang } from '@/lib/speech';
import { Field } from '@/components/shared';
import { TextArea } from '@/components/safety';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CurrencySalary } from './DocumentFields';
import { PROMISE_TEXT_LENGTH } from './fields';

const PLAIN = ['total_fee_bdt', 'monthly_salary_bdt', 'destination_country', 'job_title', 'agency_name'];

// What the agent said, typed or spoken, with the points an audit can compare entered by the worker. The app does not
// guess the numbers from the speech: a misheard salary would turn into false evidence.
export default function PromiseFields({ fields, onChange }) {
  const { t, lang } = useI18n();
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState(null);
  const stop = useRef(null);
  const latest = useRef(fields);
  useEffect(() => { latest.current = fields; }, [fields]);
  useEffect(() => () => stop.current?.(), []);
  const set = key => event => onChange({ ...fields, [key]: event.target.value });

  function toggle() {
    if (listening) return stop.current?.();
    setProblem(null);
    setListening(true);
    stop.current = listen({
      lang: speechLang('auto', lang),
      onText: text => onChange({ ...latest.current, promise_text: `${latest.current.promise_text} ${text}`.trim().slice(0, PROMISE_TEXT_LENGTH) }),
      onEnd: () => setListening(false),
      onError: code => setProblem(t(code === 'not-allowed' || code === 'service-not-allowed' ? 'chat.micBlocked' : 'chat.voiceError')),
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('promise.intro')}</p>
      <div className="space-y-2">
        <Field id="promise-text" label={t('promise.text')}>
          <TextArea id="promise-text" value={fields.promise_text} maxLength={PROMISE_TEXT_LENGTH} onChange={set('promise_text')} placeholder={t('promise.placeholder')} />
        </Field>
        {canListen && <Button type="button" variant="outline" size="sm" aria-pressed={listening} onClick={toggle}>
          {listening ? <MicOff /> : <Mic />}{t(listening ? 'chat.voiceStop' : 'promise.speak')}
        </Button>}
        {(listening || problem) && <p role="status" className="text-xs text-muted-foreground">{listening ? t('promise.listening') : problem}</p>}
      </div>
      <p className="text-sm font-medium">{t('promise.points')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="promise-date" label={t('promise.date')}>
          <Input id="promise-date" type="date" max={new Date().toLocaleDateString('en-CA')} value={fields.promise_date} onChange={set('promise_date')} />
        </Field>
        <CurrencySalary idPrefix="promise" fields={fields} onChange={onChange} />
        {PLAIN.map(key => (
          <Field key={key} id={`promise-${key}`} label={t(`field.${key}`)}>
            <Input id={`promise-${key}`} inputMode={key.endsWith('_bdt') ? 'decimal' : undefined} value={fields[key]} onChange={set(key)} />
          </Field>
        ))}
      </div>
    </div>
  );
}
