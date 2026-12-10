import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import api, { apiError } from '@/api';
import { formatDate } from '@/format';
import { notify } from '@/lib/notify';
import { useI18n } from '@/i18n';
import { AgencyStatusBadge, ErrorAlert, Field, Spinner } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const STATUSES = ['verified', 'flagged', 'suspended', 'revoked'];

// Changing a licence runs the threat response on every journey before departure, so the form states the reach
// (how many active journeys roll back or recover) and asks for a second click before it applies.
function StatusEditor({ agency, onSaved, onCancel }) {
  const { t } = useI18n();
  const [status, setStatus] = useState(agency.status === 'suspended' ? 'verified' : 'suspended');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const restoring = status === 'verified';
  const reasonValid = reason.trim().length >= 10;

  async function submit(event) {
    event.preventDefault();
    if (status === agency.status) return setError({ message: t('licence.same') });
    if (!reasonValid) return setError({ message: t('licence.reasonShort') });
    if (!confirming) { setError(null); return setConfirming(true); }
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/agencies/${agency.id}/status`, { status, reason: reason.trim() });
      notify({
        variant: restoring ? 'success' : 'warning',
        title: t('licence.applied', { name: agency.name, status: t(`agency.${status}`) }),
        body: t(restoring ? 'licence.appliedRestored' : 'licence.appliedRolledBack', { count: data.event.journeysAffected }),
      });
      onSaved();
    } catch (failure) {
      setError(apiError(failure));
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-gold/35 bg-gold/6 p-4" aria-label={t('licence.editTitle', { name: agency.name })}>
      <p className="text-sm font-semibold">{t('licence.editTitle', { name: agency.name })}</p>
      <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <Field id="licence-status" label={t('licence.newStatus')}>
          <NativeSelect id="licence-status" className="w-full" value={status} onChange={event => { setStatus(event.target.value); setConfirming(false); }}>
            {STATUSES.filter(option => option !== agency.status).map(option => (
              <NativeSelectOption key={option} value={option}>{t(`agency.${option}`)}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id="licence-reason" label={t('licence.reason')} hint={t('licence.reasonHint')}>
          <Input id="licence-reason" value={reason} maxLength={500} required aria-invalid={reason !== '' && !reasonValid}
            onChange={event => { setReason(event.target.value); setConfirming(false); }} />
        </Field>
      </div>
      {confirming && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-brick/40 bg-brick/8 p-3 text-sm">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-brick" aria-hidden="true" />
          {t(restoring ? 'licence.confirmRestore' : 'licence.confirmRollback', { count: agency.active_journeys })}
        </p>
      )}
      <ErrorAlert error={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant={confirming && !restoring ? 'destructive' : 'default'} disabled={busy}>
          {busy && <Spinner />}{t(confirming ? 'licence.confirm' : 'licence.apply')}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

export default function AgencyLicencesCard({ onSaved }) {
  const { t } = useI18n();
  const [agencies, setAgencies] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/agencies');
      setAgencies(data.agencies);
      setError(null);
    } catch (failure) {
      setError(apiError(failure));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const editingAgency = agencies?.find(agency => agency.id === editing);

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>{t('licence.title')}</CardTitle>
        <CardDescription>{t('licence.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ErrorAlert error={error} />
        {!agencies && !error && <div className="flex justify-center py-6"><Spinner className="size-5" /></div>}
        {agencies && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('licence.agency')}</TableHead><TableHead>{t('licence.status')}</TableHead>
                <TableHead className="text-right">{t('licence.active')}</TableHead><TableHead>{t('licence.lastChange')}</TableHead>
                <TableHead><span className="sr-only">{t('licence.change')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {agencies.map(agency => (
                <TableRow key={agency.id} className={editing === agency.id ? 'bg-gold/6' : ''}>
                  <TableCell className="text-sm font-medium">{agency.name}<span className="block text-xs font-normal text-muted-foreground">{agency.license_no}</span></TableCell>
                  <TableCell><AgencyStatusBadge status={agency.status} /></TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{agency.active_journeys}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {agency.last_change
                      ? t('licence.changeLine', { date: formatDate(agency.last_change.createdAt, true), status: t(`agency.${agency.last_change.to}`), count: agency.last_change.journeysAffected })
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setEditing(agency.id)} aria-label={t('licence.editTitle', { name: agency.name })}>{t('licence.change')}</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {editingAgency && (
          <StatusEditor
            key={editingAgency.id} agency={editingAgency} onCancel={() => setEditing(null)}
            onSaved={async () => { setEditing(null); await load(); onSaved?.(); }}
          />
        )}
      </CardContent>
    </Card>
  );
}
