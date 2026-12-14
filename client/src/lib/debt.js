// How long a migration loan takes to repay. Interest is charged every month on what is still owed, including the
// months before the first salary; unpaid interest is added to the loan. Plain arithmetic, no model and no server.
const MAX_MONTHS = 600;

// "৪,৫০,০০০" or "450,000" → 450000; blank or anything else → null.
export function readNumber(value) {
  const text = String(value ?? '').replace(/[০-৯]/g, digit => '০১২৩৪৫৬৭৮৯'.indexOf(digit)).replace(/[,\s]/g, '');
  return /^\d{1,9}(\.\d{1,2})?$/.test(text) ? Number(text) : null;
}

// ratePeriod: 'month' or 'year'. months counts from the day of borrowing; null means the loan is never repaid.
export function repayLoan({ loan, rate, ratePeriod, salary, living, wait, contract }) {
  const monthly = rate / 100 / (ratePeriod === 'year' ? 12 : 1);
  const left = salary - living;
  let owed = loan;
  let interest = 0;
  let owedAtFirstSalary = loan;
  let month = 0;
  while (owed > 0 && month < MAX_MONTHS) {
    month += 1;
    const charge = owed * monthly;
    if (month > wait) {
      if (month === wait + 1) owedAtFirstSalary = owed;
      // What is left after living costs does not even cover the interest, so the debt only grows.
      if (left <= charge) return { months: null, left, interest: null, monthlyCharge: charge, level: 'trap' };
    }
    interest += charge;
    owed += charge - (month > wait ? left : 0);
  }
  if (owed > 0) return { months: null, left, interest: null, monthlyCharge: owedAtFirstSalary * monthly, level: 'trap' };
  const abroad = Math.max(month - wait, 0);
  return {
    months: month, left, interest: Math.round(interest), monthlyCharge: owedAtFirstSalary * monthly,
    // Past the end of the contract there may be no salary to pay with; past half of it, little is saved.
    level: abroad > contract ? 'trap' : abroad > contract / 2 ? 'tight' : 'ok',
  };
}
