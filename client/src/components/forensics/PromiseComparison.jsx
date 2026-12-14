import { formatDate } from '@/format';
import { useI18n } from '@/i18n';
import { Tone } from '@/components/shared';

const tones = { match: 'green', broken: 'red', unclear: 'amber', not_found: 'muted' };

// What the agent said beside what the papers say, row by row.
export default function PromiseComparison({ checks }) {
  const { t } = useI18n();
  return checks.map(check => (
    <section key={check.documentId}>
      <h3 className="mb-2 text-sm font-semibold">
        {t('promise.compare', { id: check.documentId })}{check.saidOn && ` · ${t('promise.saidOn', { date: formatDate(check.saidOn) })}`}
      </h3>
      {check.rows.length ? (
        <table className="w-full text-left text-[13px] sm:text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>{['point', 'said', 'paper', 'result'].map(key => <th key={key} scope="col" className="py-1 pr-2 font-medium">{t(`promise.${key}`)}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {check.rows.map(row => (
              <tr key={row.field} className="align-top">
                <th scope="row" className="py-2 pr-2 font-normal break-words">{t(`field.${row.field}`)}</th>
                <td className="py-2 pr-2 font-medium break-words">{row.promised}</td>
                <td className="py-2 pr-2 font-medium break-words">{row.paper ? <>{row.paper} <span className="text-xs font-normal text-muted-foreground">#{row.documentId}</span></> : '—'}</td>
                <td className="py-2"><Tone tone={tones[row.result]} className="h-auto whitespace-normal">{t(`promise.result.${row.result}`)}</Tone></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="text-sm text-muted-foreground">{t('promise.noPoints')}</p>}
    </section>
  ));
}
