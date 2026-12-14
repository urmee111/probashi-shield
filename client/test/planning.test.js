import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readNumber, repayLoan } from '../src/lib/debt.js';
import { safetyTimeline } from '../src/lib/timeline.js';

const loan = { loan: 120000, rate: 0, ratePeriod: 'month', salary: 30000, living: 10000, wait: 0, contract: 24 };

test('a loan without interest is repaid in loan ÷ savings months, counted from borrowing', () => {
  assert.deepEqual(repayLoan(loan), { months: 6, left: 20000, interest: 0, monthlyCharge: 0, level: 'ok' });
  assert.equal(repayLoan({ ...loan, wait: 3 }).months, 9);
  assert.equal(repayLoan({ ...loan, loan: 0 }).months, 0);
});

test('interest grows before the first salary, and a yearly rate is a twelfth each month', () => {
  // 10% a month on 100: 110 before the first salary, 121 − 121 in the next month.
  assert.deepEqual(repayLoan({ loan: 100, rate: 10, ratePeriod: 'month', salary: 121, living: 0, wait: 1, contract: 24 }),
    { months: 2, left: 121, interest: 21, monthlyCharge: 11, level: 'ok' });
  assert.equal(repayLoan({ ...loan, rate: 24, ratePeriod: 'year' }).interest, repayLoan({ ...loan, rate: 2 }).interest);
});

test('a debt that only grows, or outlasts the contract, is a trap', () => {
  assert.equal(repayLoan({ ...loan, loan: 450000, rate: 5, salary: 30000, living: 10000 }).months, null);
  assert.equal(repayLoan({ ...loan, living: 30000 }).level, 'trap');
  assert.equal(repayLoan({ ...loan, loan: 500000 }).level, 'trap');
  assert.equal(repayLoan({ ...loan, loan: 300000 }).level, 'tight');
});

test('amounts are read in Bangla digits and with grouping', () => {
  assert.equal(readNumber('৪,৫০,০০০'), 450000);
  assert.equal(readNumber('2.5'), 2.5);
  for (const bad of ['', '-5', 'abc', '1e9', null]) assert.equal(readNumber(bad), null);
});

test('the timeline orders dates, flags what runs out before the flight, and puts undated payments first', () => {
  const events = safetyTimeline({
    today: '2026-12-15T10:00:00Z',
    steps: [
      { step_order: 2, step_name: 'medical', status: 'passed', expires_at: '2027-01-10T00:00:00Z' },
      { step_order: 3, step_name: 'police_clearance', status: 'pending', due_at: '2026-12-10T00:00:00Z' },
      { step_order: 4, step_name: 'training', status: 'passed', due_at: '2026-12-01T00:00:00Z' },
    ],
    milestones: [{ step_order: 2, amount_bdt: '25000', status: 'blocked' }, { step_order: 3, amount_bdt: '1', status: 'approved' }],
    documents: [
      { doc_type: 'visa', extracted_json: { visa_expiry_date: '2027-06-01', departure_date: '2027-01-20' } },
      { doc_type: 'visa', needs_confirmation: true, extracted_json: { visa_expiry_date: '2026-12-20' } },
      { doc_type: 'verbal_promise', extracted_json: { departure_date: '2028-01-01' } },
    ],
  });
  assert.deepEqual(events.map(({ kind, date, level }) => [kind, date, level]), [
    ['payment', null, 'danger'], ['due', '2026-12-10', 'danger'], ['expiry', '2027-01-10', 'danger'],
    ['departure', '2027-01-20', 'info'], ['visa', '2027-06-01', 'ok'],
  ]);
  assert.equal(events[2].beforeDeparture, true);
  assert.equal(events[1].days, -5);
});
