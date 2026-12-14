import { useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import api, { apiError } from '@/api';
import { notify } from '@/lib/notify';
import { useI18n } from '@/i18n';
import { formatBdt, formatDate } from '@/format';
import { EmptyState, Spinner, Tone } from '@/components/shared';
import { Button } from '@/components/ui/button';
import DocumentFields from './DocumentFields';
import { fieldsFrom, payloadError, toPayload } from './fields';

function ConfirmEditor({ doc, onDone, onCancel }) {
  const { t } = useI18n();
  const [fields, setFields] = useState(() => fieldsFrom(doc.extracted_json));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function confirm(event) {
    event.preventDefault();
    const extractedData = toPayload(fields, { includeBlurry: false });
    const problem = payloadError(extractedData, t);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await api.patch(`/documents/${doc.id}/confirm`, { extractedData });
      notify({ variant: 'success', title: t('docs.confirmed', { id: doc.id }), body: t('docs.confirmedBody') });
      onDone();
    } catch (failure) {
      const { status, message } = apiError(failure);
      setError(`${status ?? ''} ${message}`.trim());
      setBusy(false);
    }
  }

  return (
    <form className="mt-3 space-y-3 rounded-lg border border-gold/35 bg-gold/8 p-4" onSubmit={confirm} aria-label={t('docs.confirm')}>
      <p className="text-sm font-medium">{t('docs.review')}</p>
      <DocumentFields idPrefix={`confirm-${doc.id}`} fields={fields} onChange={setFields} showBlurry={false} />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy && <Spinner />}{t('docs.confirm')}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

// Two-step delete: the trash icon arms it, a second click on "Delete?" sends it.
function DeleteButton({ doc, onDeleted }) {
  const { t } = useI18n();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/documents/${doc.id}`);
      notify({ variant: 'success', title: t('docs.deleted', { id: doc.id }), body: t('docs.deletedBody') });
      onDeleted();
    } catch (failure) {
      const { status, message } = apiError(failure);
      notify({ variant: 'danger', title: t('docs.deleteFailed', { status: status ?? '' }), body: message });
      setBusy(false);
      setArmed(false);
    }
  }

  if (!armed) {
    return (
      <Button size="icon-sm" variant="ghost" aria-label={t('docs.delete', { id: doc.id })} title={t('docs.delete', { id: doc.id })} onClick={() => setArmed(true)}>
        <Trash2 />
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <Button size="sm" variant="destructive" disabled={busy} onClick={remove} autoFocus>{busy && <Spinner />}{t('docs.deleteConfirm')}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setArmed(false)}>{t('common.cancel')}</Button>
    </span>
  );
}

export default function DocumentList({ documents, onChanged }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(null);
  if (!documents.length) return <EmptyState title={t('docs.empty')}>{t('docs.emptyBody')}</EmptyState>;

  return (
    <ul className="divide-y rounded-lg border">
      {documents.map(doc => {
        const data = doc.extracted_json ?? {};
        const summary = [data.agency_license, data.destination_country, data.total_fee_bdt != null && formatBdt(data.total_fee_bdt),
          data.monthly_salary_foreign != null && `${data.monthly_salary_foreign} ${data.salary_currency}`, data.promise_text].filter(Boolean);
        return (
          <li key={doc.id} className="p-3">
            <div className="flex items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted"><FileText className="size-4 text-muted-foreground" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">#{doc.id} · {t(`doctype.${doc.doc_type}`)}</p>
                <p className="truncate text-xs text-muted-foreground">{summary.join(' · ') || t('docs.noFields')} · {formatDate(doc.created_at)}</p>
              </div>
              {doc.needs_confirmation
                ? editing !== doc.id && <Button size="sm" variant="outline" onClick={() => setEditing(doc.id)}>{t('docs.confirmButton')}</Button>
                : <Tone tone="muted">{t(`method.${doc.extraction_method}`, {}, doc.extraction_status)}</Tone>}
              <DeleteButton doc={doc} onDeleted={onChanged} />
            </div>
            {editing === doc.id && (
              <ConfirmEditor doc={doc} onCancel={() => setEditing(null)} onDone={() => { setEditing(null); onChanged(); }} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
