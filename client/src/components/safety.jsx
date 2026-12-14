import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import api from '@/api';
import { useI18n } from '@/i18n';
import { ErrorAlert, Field, Spinner, Tone } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

export function useSafetyData(path, interval = 0, version = '') {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const active = useRef(null);
  const reload = useCallback(async () => {
    if (!path) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    try {
      const { data } = await api.get(path, { signal: request.signal });
      if (!request.signal.aborted) setState({ data, error: null, loading: false });
    } catch (error) {
      if (!request.signal.aborted) setState({ data: null, error, loading: false });
    }
  }, [path]);
  useEffect(() => {
    reload();
    const timer = interval ? window.setInterval(reload, interval) : null;
    return () => {
      active.current?.abort();
      if (timer) window.clearInterval(timer);
    };
  }, [reload, interval, version]);
  return { ...state, reload };
}

export function useSafetyAction() {
  const [feedback, setFeedback] = useState({ busy: false, error: null, notice: null });
  async function run(action, notice) {
    setFeedback({ busy: true, error: null, notice: null });
    try {
      const result = await action();
      setFeedback({ busy: false, error: null, notice });
      return result;
    } catch (error) {
      setFeedback({ busy: false, error, notice: null });
      return undefined;
    }
  }
  return { ...feedback, run };
}

export function SafetyFeedback({ loading, error, notice }) {
  const { t } = useI18n();
  const code = error?.response?.data?.code;
  if (error) return <ErrorAlert error={{ message: t(`s.${code}`, {}, t('s.error')) }} />;
  if (loading) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner />{t('s.loading')}</p>;
  if (notice) return <p role="status" className="text-sm text-pass">{t(`s.${notice}`)}</p>;
  return null;
}

export function SafetyStatus({ value }) {
  const { t } = useI18n();
  const tones = { corroborated: 'green', accepted: 'green', resolved: 'green', rejected: 'red', action_required: 'amber',
    pending: 'amber', blocked: 'red', waiting: 'amber', eligible: 'green', approved: 'green', revoked: 'red', answered: 'green' };
  return <Tone tone={tones[value]}>{t(`s.${value}`)}</Tone>;
}

export function TextArea({ id, ...props }) {
  return <textarea id={id} rows={3} className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" {...props} />;
}

export function Choice({ id, options, selected = '', ...props }) {
  const { t } = useI18n();
  return (
    <NativeSelect id={id} className="w-full" name={id} defaultValue={selected} required {...props}>
      <NativeSelectOption value="" disabled>{t('s.choose')}</NativeSelectOption>
      {options.map(option => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
    </NativeSelect>
  );
}

export function saveDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const element = document.createElement('a');
  element.href = url;
  element.download = name;
  element.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EvidenceBox({ path, files, canUpload, canRemove, reload }) {
  const { t } = useI18n();
  const { busy, error, notice, run } = useSafetyAction();
  const [confirmId, setConfirmId] = useState(null);
  async function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await run(async () => {
      await api.post(path, data);
      form.reset();
      await reload();
    }, 'fileSaved');
  }
  async function download(id) {
    await run(async () => {
      const { data, headers } = await api.get(`${path}/${id}`, { responseType: 'blob' });
      const extension = headers['content-disposition']?.match(/\.(png|jpg|pdf)"?$/)?.[1];
      saveDownload(data, `evidence-${id}${extension ? `.${extension}` : ''}`);
    });
  }
  async function remove(id) {
    if (confirmId !== id) return setConfirmId(id);
    await run(async () => {
      await api.delete(`${path}/${id}`);
      setConfirmId(null);
      await reload();
    }, 'removedFile');
  }
  return (
    <section className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">{t('s.evidence')}</h3>
      {!!files.length && <ul className="space-y-2">{files.map(file => {
        const id = file.id ?? file;
        return <li key={id} className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => download(id)}>
            <Download aria-hidden="true" />{t('s.file', { id })}
          </Button>
          {canRemove && <Button size="sm" variant={confirmId === id ? 'destructive' : 'ghost'} disabled={busy} onClick={() => remove(id)}>
            {confirmId === id ? t('s.confirmRemoveFile') : t('s.removeFile', { id })}
          </Button>}
          {confirmId === id && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmId(null)}>{t('common.cancel')}</Button>}
        </li>;
      })}</ul>}
      {canUpload && files.length < 3 && <form onSubmit={upload} className="space-y-2">
        <Field id={`evidence-${path}`} label={t('s.addFile')} hint={t('s.fileHint')}>
          <Input id={`evidence-${path}`} name="file" type="file" accept="image/png,image/jpeg,application/pdf" required />
        </Field>
        <Button type="submit" size="sm" variant="outline" disabled={busy}>{t('s.addFile')}</Button>
      </form>}
      <SafetyFeedback error={error} notice={notice} loading={busy} />
    </section>
  );
}

export function RiskSignals({ signals }) {
  const { t } = useI18n();
  if (!signals?.length) return null;
  return (
    <details className="mt-2 max-w-prose whitespace-normal rounded border border-gold/30 bg-gold/10 p-2 text-xs text-amber-fg">
      <summary className="cursor-pointer font-semibold"><ShieldAlert className="mr-1 inline size-3" aria-hidden="true" />
        {t('s.publicRisk', { count: signals.reduce((total, row) => total + row.report_count, 0) })}
      </summary>
      <p className="mt-1">{t('s.publicRiskHint')}</p>
      <ul className="mt-1 space-y-1">
        {signals.map(row => <li key={`${row.agency_id}-${row.corridor_id}-${row.visa_category}-${row.pattern}`}>
          {[row.country, t(`s.${row.visa_category}`), t(`s.${row.pattern}`), row.report_count].filter(Boolean).join(' · ')}
        </li>)}
      </ul>
    </details>
  );
}
