// Puts every date that matters on one journey in order: stage targets, clearances running out, visa and flight.
// Payment milestones have no date of their own, so an unsafe one takes its stage's target date, or none.
const SOON_DAYS = 30;
const DAY_MS = 86_400_000;
// The person's own calendar day by default: at 1 a.m. in Dhaka the UTC date is still yesterday.
const day = value => String(value).slice(0, 10);

export function safetyTimeline({ steps = [], milestones = [], documents = [], today = new Date().toLocaleDateString('en-CA') }) {
  const now = Date.parse(day(today));
  const events = [];
  const papers = documents.filter(doc => !doc.needs_confirmation && doc.doc_type !== 'verbal_promise');
  const dates = field => [...new Set(papers.map(doc => doc.extracted_json?.[field]).filter(Boolean))].sort();
  // The same choice as the audit: the earliest visa expiry against the latest departure.
  const visa = dates('visa_expiry_date')[0];
  const departure = dates('departure_date').at(-1);

  for (const step of steps) {
    if (step.expires_at && ['passed', 'expired'].includes(step.status)) {
      events.push({ kind: 'expiry', step: step.step_name, date: day(step.expires_at), lapsed: step.status === 'expired' });
    }
    if (step.due_at && step.status !== 'passed') events.push({ kind: 'due', step: step.step_name, date: day(step.due_at) });
  }
  if (visa) events.push({ kind: 'visa', date: visa });
  if (departure) events.push({ kind: 'departure', date: departure });

  for (const event of events) {
    event.days = Math.round((Date.parse(event.date) - now) / DAY_MS);
    const runsOut = event.kind === 'expiry' || event.kind === 'visa';
    event.beforeDeparture = Boolean(runsOut && departure && event.date < departure);
    event.level = event.kind === 'departure' ? 'info'
      : event.days < 0 || event.lapsed || event.beforeDeparture ? 'danger'
        : event.days <= SOON_DAYS ? 'soon' : 'ok';
  }
  for (const milestone of milestones) {
    if (!['blocked', 'waiting'].includes(milestone.status)) continue;
    const step = steps.find(row => row.step_order === milestone.step_order);
    const date = step?.due_at ? day(step.due_at) : null;
    events.push({
      kind: 'payment', step: step?.step_name, amount: milestone.amount_bdt, status: milestone.status, date,
      days: date && Math.round((Date.parse(date) - now) / DAY_MS), level: milestone.status === 'blocked' ? 'danger' : 'soon',
    });
  }
  // A payment without a date comes first: it can be asked for at any moment.
  return events.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}
