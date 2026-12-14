import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, MessageCircle, Phone, Printer } from 'lucide-react';
import { COUNTRIES, GENERAL_LINKS, HOTLINES } from '@/data/officialGuide';
import { formatDate } from '@/format';
import { useI18n } from '@/i18n';
import OfflineStatus from '@/components/OfflineStatus';
import { Field, PageHeader } from '@/components/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

// Remembered so the right country's card opens without internet.
const COUNTRY_KEY = 'shottikina_guide_country';
const isCountry = name => COUNTRIES.some(country => country.name === name);

function savedCountry() {
  try { return localStorage.getItem(COUNTRY_KEY); } catch { return null; }
}

const usePick = () => {
  const { lang } = useI18n();
  return ([en, bn]) => (lang === 'bn' ? bn : en);
};

function Source({ source, checked }) {
  const { t } = useI18n();
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      {t('guide.checked', { date: formatDate(checked) })}{' '}
      <a className="underline underline-offset-2 print:no-underline" href={source} target="_blank" rel="noreferrer">{new URL(source).hostname.replace(/^www\./, '')}</a>
    </p>
  );
}

function OfficialLink({ item }) {
  const pick = usePick();
  return (
    <li className="rounded-[18px] border border-foreground/10 bg-card p-5">
      <h3 className="font-semibold">
        <a className="inline-flex min-h-6 items-center gap-2 underline underline-offset-4" href={item.url} target="_blank" rel="noreferrer">
          {pick(item.title)}<ExternalLink className="size-4 shrink-0" aria-hidden="true" />
        </a>
      </h3>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
        {item.steps.map(step => <li key={step[0]}>{pick(step)}</li>)}
      </ol>
      <Source source={item.source} checked={item.checked} />
    </li>
  );
}

function ContactRow({ label, number, extension, whatsapp }) {
  const { t } = useI18n();
  const pick = usePick();
  const digits = number.replace(/ /g, '');
  const Icon = whatsapp ? MessageCircle : Phone;
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 border-t border-foreground/10 py-1 first:border-t-0">
      <span className="text-sm">{pick(label)}</span>
      <a className="inline-flex min-h-11 items-center gap-2 font-semibold tabular-nums print:min-h-0" href={whatsapp ? `https://wa.me/${digits.slice(1)}` : `tel:${digits}`}>
        <Icon className="size-4 print:hidden" aria-hidden="true" />{number}{extension && ` ${t('guide.extension', { extension })}`}
      </a>
    </li>
  );
}

function SafetyCard({ country }) {
  const { t } = useI18n();
  const pick = usePick();
  return (
    <Card id="safety-card" className="print:border-black print:bg-white print:text-black print:shadow-none print:[&_*]:text-black">
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{t('guide.cardTitle')} · {pick(country.label)}</h2>
            <p className="text-sm text-muted-foreground print:hidden">{t('guide.cardHint')}</p>
          </div>
          <Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer />{t('guide.print')}</Button>
        </div>
        <section>
          <h3 className="text-sm font-semibold">{t('guide.hotline')}</h3>
          <ul>{HOTLINES.numbers.map(contact => <ContactRow key={contact.number} {...contact} />)}</ul>
          <Source {...HOTLINES} />
        </section>
        {country.missions.map(mission => {
          const otherSource = mission.contacts.find(contact => contact.source && contact.source !== mission.source)?.source;
          return (
            <section key={mission.name[0]}>
              <h3 className="text-sm font-semibold">{pick(mission.name)}</h3>
              {mission.address && <p className="text-sm text-muted-foreground" lang="en">{mission.address}</p>}
              <ul>{mission.contacts.map(contact => <ContactRow key={contact.number} {...contact} />)}</ul>
              <Source {...mission} />
              {otherSource && <p className="text-xs text-muted-foreground">{t('guide.wingSource')} <a className="underline underline-offset-2 print:no-underline" href={otherSource} target="_blank" rel="noreferrer">{new URL(otherSource).hostname}</a></p>}
            </section>
          );
        })}
        <section>
          <h3 className="text-sm font-semibold">{t('guide.rulesTitle')}</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {[1, 2, 3, 4].map(rule => <li key={rule}>{t(`guide.rule${rule}`)}</li>)}
          </ul>
        </section>
        {/* Filled in by hand on paper: nothing personal is typed or kept in the app. */}
        <dl className="hidden gap-4 text-sm print:grid">
          {['name', 'family', 'employer'].map(line => <div key={line} className="flex items-end gap-2"><dt>{t(`guide.write.${line}`)}</dt><dd className="h-6 flex-1 border-b border-black" /></div>)}
        </dl>
      </CardContent>
    </Card>
  );
}

export default function GuidePage() {
  const { t } = useI18n();
  const pick = usePick();
  const [params, setParams] = useSearchParams();
  const [saved] = useState(savedCountry);
  const name = [params.get('country'), saved].find(isCountry) ?? COUNTRIES[0].name;
  const country = COUNTRIES.find(entry => entry.name === name);

  function choose(event) {
    try { localStorage.setItem(COUNTRY_KEY, event.target.value); } catch { /* storage may be blocked */ }
    setParams({ country: event.target.value }, { replace: true });
  }

  return (
    <>
      <div className="print:hidden">
        <PageHeader title={t('guide.title')} description={t('guide.description')} />
        <OfflineStatus />
        <Field id="guide-country" label={t('guide.country')} className="mb-6 max-w-xs">
          <NativeSelect id="guide-country" className="w-full" value={name} onChange={choose}>
            {COUNTRIES.map(entry => <NativeSelectOption key={entry.name} value={entry.name}>{pick(entry.label)}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2 print:block">
        <SafetyCard country={country} />
        <div className="space-y-6 print:hidden">
          {(country.links.length > 0 || country.note) && (
            <section aria-labelledby="guide-country-links">
              <h2 id="guide-country-links" className="mb-3 text-lg font-bold">{t('guide.forCountry', { country: pick(country.label) })}</h2>
              {country.note && <Alert><AlertDescription className="text-foreground">{pick(country.note)}</AlertDescription></Alert>}
              <ul className="space-y-3">{country.links.map(item => <OfficialLink key={item.id} item={item} />)}</ul>
            </section>
          )}
          <section aria-labelledby="guide-general">
            <p className="mb-6 rounded-[18px] border border-gold/40 bg-gold/10 p-5 text-sm">{t('debt.teaser')} <Link className="font-semibold underline underline-offset-4" to="/debt">{t('debt.title')}</Link></p>
            <h2 id="guide-general" className="mb-3 text-lg font-bold">{t('guide.general')}</h2>
            <ul className="space-y-3">{GENERAL_LINKS.map(item => <OfficialLink key={item.id} item={item} />)}</ul>
          </section>
        </div>
      </div>
    </>
  );
}
