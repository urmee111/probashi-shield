import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatBdt, formatNumber } from '@/format';
import { useI18n } from '@/i18n';
import { readNumber, repayLoan } from '@/lib/debt';
import { Field, PageHeader } from '@/components/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

// An example to start from; the page says so.
const EXAMPLE = { loan: '300000', rate: '2', salary: '45000', living: '15000', wait: '2', contract: '24' };
const LIMITS = { rate: 100, wait: 60, contract: 120 };
const WHOLE = ['wait', 'contract'];
const styles = {
  trap: { icon: ShieldX, className: 'bg-brick text-white' },
  tight: { icon: AlertTriangle, className: 'bg-gold text-on-gold' },
  ok: { icon: CheckCircle2, className: 'bg-pass text-white' },
};

// Everything is worked out on the device; nothing typed here is sent or saved.
export default function DebtPage() {
  const { t } = useI18n();
  const [form, setForm] = useState(EXAMPLE);
  const [ratePeriod, setRatePeriod] = useState('month');
  const values = Object.fromEntries(Object.entries(form).map(([key, text]) => [key, readNumber(text)]));
  const bad = key => values[key] === null || values[key] > (LIMITS[key] ?? Infinity) || (WHOLE.includes(key) && !Number.isInteger(values[key]));
  const invalid = Object.keys(form).filter(bad);
  const result = invalid.length ? null : repayLoan({ ...values, ratePeriod });
  const style = result && styles[result.level];
  const Icon = style?.icon;

  const input = key => (
    <Field id={`debt-${key}`} label={t(`debt.${key}`)}>
      <Input id={`debt-${key}`} inputMode="decimal" autoComplete="off" value={form[key]} aria-invalid={bad(key)}
        onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} />
    </Field>
  );

  return (
    <>
      <PageHeader title={t('debt.title')} description={t('debt.description')} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle role="heading" aria-level={2}>{t('debt.yours')}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('debt.example')}</p>
            <div className="grid items-end gap-4 sm:grid-cols-2">
              {input('loan')}
              <div className="grid grid-cols-2 items-end gap-2">
                {input('rate')}
                <Field id="debt-period" label={t('debt.period')}>
                  <NativeSelect id="debt-period" className="w-full" value={ratePeriod} onChange={event => setRatePeriod(event.target.value)}>
                    <NativeSelectOption value="month">{t('debt.month')}</NativeSelectOption>
                    <NativeSelectOption value="year">{t('debt.year')}</NativeSelectOption>
                  </NativeSelect>
                </Field>
              </div>
              {input('salary')}{input('living')}{input('wait')}{input('contract')}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-0 py-0" aria-live="polite">
          {!result ? <CardContent className="py-5 text-sm">{t('debt.invalid', { fields: invalid.map(key => t(`debt.${key}`)).join(', ') })}</CardContent> : <>
            <div className={cn('flex items-center gap-3 px-5 py-4', style.className)}>
              <Icon className="size-6 shrink-0" aria-hidden="true" />
              <h2 className="font-semibold">{result.months === null ? t('debt.never') : t('debt.months', { months: result.months })}</h2>
            </div>
            <CardContent className="space-y-4 py-5">
              <p className="text-sm">{t(result.months === null ? 'debt.advice.never' : `debt.advice.${result.level}`)}</p>
              <dl className="divide-y text-sm">
                {[
                  ['debt.left', formatBdt(result.left)],
                  ['debt.charge', formatBdt(Math.round(result.monthlyCharge))],
                  result.months !== null && ['debt.interest', formatBdt(result.interest)],
                  result.months !== null && ['debt.total', formatBdt(values.loan + result.interest)],
                  result.months !== null && values.loan > 0 && ['debt.times', `${formatNumber((values.loan + result.interest) / values.loan)}×`],
                ].filter(Boolean).map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between gap-4 py-2"><dt className="text-muted-foreground">{t(key)}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">{t('debt.method')}</p>
            </CardContent>
          </>}
        </Card>
      </div>
    </>
  );
}
