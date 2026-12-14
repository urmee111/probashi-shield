import { useState } from 'react';
import { AlertTriangle, BadgeCheck } from 'lucide-react';
import api, { apiError } from '@/api';
import { formatDate } from '@/format';
import { useI18n } from '@/i18n';
import CheckYourself from '@/components/CheckYourself';
import { ErrorAlert, Spinner } from '@/components/shared';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

// Checks a licence number against the official BMET RAIMS registry (latest daily snapshot on the server).
export default function OfficialLicenceCheck() {
  const { t } = useI18n();
  const [licenceNo, setLicenceNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);

  async function check(event) {
    event.preventDefault();
    const value = licenceNo.trim();
    if (!value) return;
    setBusy(true);
    try {
      const { data } = await api.get(`/directory/licences/${encodeURIComponent(value)}`);
      setOutcome({ licence: data.licence });
    } catch (failure) {
      const problem = apiError(failure);
      setOutcome(problem.data?.code === 'licenceNotListed' ? { notListed: problem.data } : { error: problem });
    } finally {
      setBusy(false);
    }
  }

  const licence = outcome?.licence;
  return (
    <Card>
      <CardHeader><CardTitle>{t('lic.title')}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('lic.body')}</p>
        <form onSubmit={check} className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Input aria-label={t('lic.label')} placeholder="RL1234" value={licenceNo} maxLength={20} onChange={event => setLicenceNo(event.target.value)} />
          <Button type="submit" disabled={busy || !licenceNo.trim()}>{busy && <Spinner />}{t('lic.check')}</Button>
        </form>
        <div aria-live="polite">
          {outcome?.error && <ErrorAlert error={outcome.error} />}
          {outcome?.notListed && (
            <Alert variant="destructive">
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>{t('lic.notListed', { licenceNo: outcome.notListed.licenceNo })}</AlertTitle>
              <AlertDescription>{t('lic.notListedBody')} {t('lic.source', { date: formatDate(outcome.notListed.checkedAt, true) })}</AlertDescription>
            </Alert>
          )}
          {licence && (
            <Alert variant={licence.verified ? 'default' : 'destructive'}>
              {licence.verified ? <BadgeCheck aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
              <AlertTitle>{licence.licenceNo} · {licence.registryName} · {licence.registryStatus}</AlertTitle>
              <AlertDescription>
                <p>{licence.verified ? t('lic.ok') : licence.expired ? t('lic.expired') : t('lic.notOk', { status: licence.registryStatus })}</p>
                {licence.validUntil && <p>{t('lic.validUntil', { date: formatDate(licence.validUntil) })}</p>}
                {licence.expiryWarning && <p className="font-medium">{t('lic.expiresSoon', { days: licence.expiresInDays })}</p>}
                {licence.stale && <p className="font-medium">{t('lic.stale')}</p>}
                <p className="text-muted-foreground">{t('lic.source', { date: formatDate(licence.checkedAt, true) })}</p>
              </AlertDescription>
            </Alert>
          )}
          {outcome && <CheckYourself />}
        </div>
      </CardContent>
    </Card>
  );
}
