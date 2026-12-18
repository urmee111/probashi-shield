// Writes documents.json (20 synthetic cases, 40 papers, what each paper says and which warnings it deserves) and
// draws each paper as documents/<id>.png with the installed Chrome:  node benchmark/make-documents.js
// Everything is invented. Expected warnings were decided from the story of each case, not from the program's output.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const fields = ['employer_name', 'agency_name', 'agency_license', 'destination_country', 'job_title', 'monthly_salary_bdt', 'total_fee_bdt', 'visa_expiry_date', 'departure_date'];
const agencies = {
  padma: { agency_name: 'Demo Padma Recruitment', agency_license: 'DEMO-RL-001' },
  meghna: { agency_name: 'Demo Meghna Placement', agency_license: 'DEMO-RL-002' },
  jamuna: { agency_name: 'Demo Jamuna Manpower', agency_license: 'DEMO-RL-003' },
  surma: { agency_name: 'Demo Surma Recruitment', agency_license: 'DEMO-RL-004' },
  horizon: { agency_name: 'Demo Horizon Recruitment', agency_license: 'RL-9911' },
};
// style: clean (typed, English) · bangla (typed, Bangla) · photo (a tilted, dim phone photo) · hand (filled in by hand)
const paper = (type, style, data) => ({ type, style, data });
const work = (employer_name, destination_country, job_title, extra) => ({ employer_name, destination_country, job_title, has_salary_clause: true, ...extra });

const cases = [
  { story: 'An honest Malaysia case: offer and receipt agree, fee under the cap.', expected: [], documents: [
    paper('offer_letter', 'clean', { ...agencies.padma, ...work('Demo Kuala Plantation Works', 'Malaysia', 'Plantation Worker', { monthly_salary_bdt: 42000, total_fee_bdt: 78000 }) }),
    paper('receipt', 'hand', { ...agencies.padma, destination_country: 'Malaysia', total_fee_bdt: 78000 })] },
  { story: 'The receipt is for almost four times the Malaysia cap.', expected: ['FEE_ABOVE_CAP', 'RECEIPT_ABOVE_AGREED_FEE'], documents: [
    paper('contract', 'clean', { ...agencies.padma, ...work('Demo Selangor Factory', 'Malaysia', 'Factory Worker', { monthly_salary_bdt: 45000, total_fee_bdt: 78500 }) }),
    paper('receipt', 'photo', { ...agencies.padma, destination_country: 'Malaysia', total_fee_bdt: 300000 })] },
  { story: 'An honest Saudi case in Bangla.', expected: [], documents: [
    paper('job_offer', 'bangla', { agency_name: 'ডেমো মেঘনা প্লেসমেন্ট', agency_license: 'DEMO-RL-002', ...work('ডেমো রিয়াদ কনস্ট্রাকশন', 'সৌদি আরব', 'রাজমিস্ত্রি', { monthly_salary_bdt: 48000, total_fee_bdt: 140000 }) }),
    paper('receipt', 'bangla', { agency_name: 'ডেমো মেঘনা প্লেসমেন্ট', agency_license: 'DEMO-RL-002', destination_country: 'সৌদি আরব', total_fee_bdt: 140000 })] },
  { story: 'The offer says 50,000 a month, the contract says 38,000.', expected: ['SALARY_MISMATCH'], documents: [
    paper('job_offer', 'clean', { ...agencies.meghna, ...work('Demo Jeddah Builders', 'Saudi Arabia', 'Steel Fixer', { monthly_salary_bdt: 50000, total_fee_bdt: 145000 }) }),
    paper('contract', 'photo', { ...agencies.meghna, ...work('Demo Jeddah Builders', 'Saudi Arabia', 'Steel Fixer', { monthly_salary_bdt: 38000, total_fee_bdt: 145000 }) })] },
  { story: 'The agency on the papers is flagged in the directory.', expected: ['AGENCY_NOT_VERIFIED'], documents: [
    paper('offer_letter', 'photo', { ...agencies.jamuna, ...work('Demo Penang Rubber', 'Malaysia', 'Machine Operator', { monthly_salary_bdt: 44000, total_fee_bdt: 76000 }) }),
    paper('receipt', 'clean', { ...agencies.jamuna, destination_country: 'Malaysia', total_fee_bdt: 76000 })] },
  { story: 'The contract has no salary clause.', expected: ['MISSING_SALARY_CLAUSE'], documents: [
    paper('contract', 'clean', { ...agencies.surma, ...work('Demo Doha Contracting', 'Qatar', 'Electrician', { has_salary_clause: false, total_fee_bdt: 105000 }) }),
    paper('receipt', 'photo', { ...agencies.surma, destination_country: 'Qatar', total_fee_bdt: 105000 })] },
  { story: 'The worker was promised Malaysia, the visa is for Cambodia.', expected: ['DESTINATION_MISMATCH'], documents: [
    paper('offer_letter', 'clean', { ...agencies.padma, ...work('Demo Johor Electronics', 'Malaysia', 'Assembly Worker', { monthly_salary_bdt: 46000 }) }),
    paper('visa', 'photo', { destination_country: 'Cambodia', visa_expiry_date: '2027-06-30' })] },
  { story: 'The visa ends before the flight.', expected: ['VISA_EXPIRES_BEFORE_DEPARTURE'], documents: [
    paper('contract', 'clean', { ...agencies.surma, ...work('Demo Dubai Hospitality', 'United Arab Emirates', 'Hotel Cleaner', { monthly_salary_bdt: 50000, total_fee_bdt: 120000, departure_date: '2027-03-20' }) }),
    paper('visa', 'clean', { destination_country: 'United Arab Emirates', visa_expiry_date: '2027-03-05' })] },
  { story: 'The licence on the receipt belongs to another agency.', expected: ['AGENCY_NAME_MISMATCH'], documents: [
    paper('job_offer', 'clean', { ...agencies.meghna, ...work('Demo Al Khobar Foods', 'Saudi Arabia', 'Packing Helper', { monthly_salary_bdt: 40000, total_fee_bdt: 130000 }) }),
    paper('receipt', 'hand', { agency_name: 'Demo Rupsha Travels', agency_license: 'DEMO-RL-002', destination_country: 'Saudi Arabia', total_fee_bdt: 130000 })] },
  { story: 'Two different agencies and licences in one case.', expected: ['AGENCY_LICENSE_MISMATCH'], documents: [
    paper('offer_letter', 'photo', { ...agencies.padma, ...work('Demo Melaka Furniture', 'Malaysia', 'Carpenter', { monthly_salary_bdt: 47000, total_fee_bdt: 77000 }) }),
    paper('receipt', 'clean', { ...agencies.surma, destination_country: 'Malaysia', total_fee_bdt: 77000 })] },
  { story: 'An honest Singapore case with the salary in Singapore dollars.', expected: [], documents: [
    paper('contract', 'clean', { ...agencies.surma, ...work('Demo Jurong Shipyard', 'Singapore', 'Welder', { monthly_salary_foreign: 850, salary_currency: 'SGD', total_fee_bdt: 92000 }) }),
    paper('receipt', 'hand', { ...agencies.surma, destination_country: 'Singapore', total_fee_bdt: 92000 })] },
  { story: 'The offer says 1,500 ringgit, the contract 1,000.', expected: ['SALARY_MISMATCH'], documents: [
    paper('job_offer', 'photo', { ...agencies.padma, ...work('Demo Klang Logistics', 'Malaysia', 'Warehouse Worker', { monthly_salary_foreign: 1500, salary_currency: 'MYR', total_fee_bdt: 78000 }) }),
    paper('contract', 'clean', { ...agencies.padma, ...work('Demo Klang Logistics', 'Malaysia', 'Warehouse Worker', { monthly_salary_foreign: 1000, salary_currency: 'MYR', total_fee_bdt: 78000 }) })] },
  { story: 'A driver is offered, the contract is for a camel farm.', expected: ['EMPLOYER_MISMATCH', 'JOB_TITLE_MISMATCH'], documents: [
    paper('job_offer', 'clean', { ...agencies.meghna, ...work('Demo Riyadh Transport', 'Saudi Arabia', 'Light Vehicle Driver', { monthly_salary_bdt: 52000, total_fee_bdt: 148000 }) }),
    paper('contract', 'photo', { ...agencies.meghna, ...work('Demo Badia Livestock Farm', 'Saudi Arabia', 'Shepherd', { monthly_salary_bdt: 52000, total_fee_bdt: 148000 }) })] },
  { story: 'A Bangla receipt for more than the Qatar cap; the licence is flagged.', expected: ['AGENCY_NOT_VERIFIED', 'FEE_ABOVE_CAP'], documents: [
    paper('offer_letter', 'bangla', { agency_name: 'ডেমো হরাইজন রিক্রুটমেন্ট', agency_license: 'RL-9911', ...work('ডেমো দোহা ট্রেডিং', 'কাতার', 'স্টোর হেলপার', { monthly_salary_bdt: 45000 }) }),
    paper('receipt', 'bangla', { agency_name: 'ডেমো হরাইজন রিক্রুটমেন্ট', agency_license: 'RL-9911', destination_country: 'কাতার', total_fee_bdt: 260000 })] },
  { story: 'A licence number nobody holds.', expected: ['AGENCY_NOT_VERIFIED'], documents: [
    paper('offer_letter', 'clean', { agency_name: 'Demo Golden Overseas', agency_license: 'RL-7788', ...work('Demo Sharjah Cleaning', 'United Arab Emirates', 'Cleaner', { monthly_salary_bdt: 43000, total_fee_bdt: 118000 }) }),
    paper('receipt', 'photo', { agency_name: 'Demo Golden Overseas', agency_license: 'RL-7788', destination_country: 'United Arab Emirates', total_fee_bdt: 118000 })] },
  { story: 'An honest case: the same employer with its legal form, and a visa valid well after the flight.', expected: [], documents: [
    paper('contract', 'photo', { ...agencies.padma, ...work('Demo Ipoh Textiles Sdn Bhd', 'Malaysia', 'Sewing Operator', { monthly_salary_bdt: 43000, total_fee_bdt: 75000, departure_date: '2027-02-10' }) }),
    paper('visa', 'clean', { employer_name: 'Demo Ipoh Textiles', destination_country: 'Malaysia', visa_expiry_date: '2028-02-09' })] },
  { story: 'The visa has already expired.', expected: ['VISA_EXPIRED'], documents: [
    paper('offer_letter', 'clean', { ...agencies.surma, ...work('Demo Lusail Facilities', 'Qatar', 'Plumber', { monthly_salary_bdt: 54000, total_fee_bdt: 108000 }) }),
    paper('visa', 'photo', { destination_country: 'Qatar', visa_expiry_date: '2026-10-31' })] },
  { story: 'An honest demand letter and contract.', expected: [], documents: [
    paper('demand_letter', 'clean', { ...agencies.meghna, ...work('Demo Dammam Steel', 'Saudi Arabia', 'Welder', { monthly_salary_bdt: 56000 }) }),
    paper('contract', 'photo', { ...agencies.meghna, ...work('Demo Dammam Steel', 'Saudi Arabia', 'Welder', { monthly_salary_bdt: 56000, total_fee_bdt: 138000 }) })] },
  { story: 'The fee is a little above the Singapore cap.', expected: ['FEE_ABOVE_CAP'], documents: [
    paper('contract', 'clean', { ...agencies.surma, ...work('Demo Tuas Precision', 'Singapore', 'Machinist', { monthly_salary_bdt: 70000 }) }),
    paper('receipt', 'hand', { ...agencies.surma, destination_country: 'Singapore', total_fee_bdt: 120000 })] },
  { story: 'An honest Bangla contract and a handwritten receipt in English.', expected: [], documents: [
    paper('contract', 'bangla', { agency_name: 'ডেমো পদ্মা রিক্রুটমেন্ট', agency_license: 'DEMO-RL-001', ...work('ডেমো সাবাহ প্ল্যান্টেশন', 'মালয়েশিয়া', 'পাম বাগানের কর্মী', { monthly_salary_bdt: 41000, total_fee_bdt: 78900 }) }),
    paper('receipt', 'hand', { ...agencies.padma, destination_country: 'Malaysia', total_fee_bdt: 78900 })] },
];

let number = 0;
for (const [index, item] of cases.entries()) {
  item.id = `C${String(index + 1).padStart(2, '0')}`;
  for (const document of item.documents) {
    document.id = `D${String((number += 1)).padStart(2, '0')}`;
    document.data = { ...Object.fromEntries(fields.map(field => [field, null])), has_salary_clause: null, is_blurry_or_unclear: false, ...document.data };
  }
}

const money = amount => amount.toLocaleString('en-IN');
const digits = text => String(text).replace(/\d/g, digit => '০১২৩৪৫৬৭৮৯'[digit]);
const spokenDate = date => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const salaryOf = data => (data.monthly_salary_foreign ? `${data.salary_currency} ${money(data.monthly_salary_foreign)}` : data.monthly_salary_bdt ? `BDT ${money(data.monthly_salary_bdt)}` : null);

// Wording differs by type and style, the way real papers do; the labels are never the field names.
function english({ type, data }) {
  const salary = salaryOf(data);
  const agency = data.agency_name ? `<header><h1>${data.agency_name}</h1><p>Recruiting Licence No. ${data.agency_license} · Dhaka, Bangladesh</p></header>` : '';
  const rows = list => `<table>${list.filter(row => row[1]).map(([label, value]) => `<tr><th>${label}</th><td>${value}</td></tr>`).join('')}</table>`;
  const country = data.destination_country;
  if (type === 'receipt') return `${agency}<h2>MONEY RECEIPT</h2>${rows([['Receipt no.', '2218'], ['Received from', 'Md. Synthetic Worker'], ['On account of', `Migration cost, ${country}`], ['Amount', `Tk. ${money(data.total_fee_bdt)}/-`]])}<p class="sign">Authorised signature</p>`;
  if (type === 'visa') return `<h2>${country.toUpperCase()} · ENTRY VISA</h2>${rows([['Type', 'Employment, single entry'], ['Holder', 'SYNTHETIC WORKER'], ['Sponsor', data.employer_name], ['Place of issue', 'Dhaka'], ['Valid until', spokenDate(data.visa_expiry_date)]])}<p class="sign">SPECIMEN — NOT A REAL VISA</p>`;
  if (type === 'contract') return `${agency}<h2>EMPLOYMENT CONTRACT</h2><p>This agreement is made between <b>${data.employer_name}</b> (the Employer) of ${country} and Md. Synthetic Worker (the Employee).</p><ol><li>The Employee shall work as <b>${data.job_title}</b> in ${country} for a period of 24 months.</li>${salary ? `<li>The Employer shall pay a basic wage of ${salary} every month.</li>` : ''}<li>Normal working time is 8 hours a day, 6 days a week.</li>${data.total_fee_bdt ? `<li>The total migration cost borne by the Employee is BDT ${money(data.total_fee_bdt)}.</li>` : ''}${data.departure_date ? `<li>The Employee departs on ${spokenDate(data.departure_date)}.</li>` : ''}<li>Accommodation is provided by the Employer.</li></ol><p class="sign">Employer · Employee</p>`;
  if (type === 'demand_letter') return `<header><h1>${data.employer_name}</h1><p>${country}</p></header><h2>DEMAND LETTER</h2><p>To: ${data.agency_name} (${data.agency_license})</p><p>We request you to supply the following workers:</p>${rows([['Category', data.job_title], ['Quantity', '25'], ['Wages per month', salary], ['Contract', '2 years']])}<p class="sign">General Manager</p>`;
  return `${agency}<h2>${type === 'job_offer' ? 'JOB OFFER' : 'OFFER LETTER'}</h2><p>Dear Md. Synthetic Worker,</p><p>We are pleased to offer you the position of <b>${data.job_title}</b> with <b>${data.employer_name}</b>, ${country}.</p>${rows([['Monthly pay', salary], ['Duty', '8 hours'], ['Food allowance', 'As per company policy'], ['Total cost payable by the worker', data.total_fee_bdt && `BDT ${money(data.total_fee_bdt)}`]])}<p class="sign">For the agency</p>`;
}
function bangla({ type, data }) {
  const row = (label, value) => (value ? `<tr><th>${label}</th><td>${value}</td></tr>` : '');
  const taka = amount => amount && `${digits(money(amount))} টাকা`;
  const title = { receipt: 'টাকা প্রাপ্তির রসিদ', contract: 'চাকরির চুক্তিপত্র' }[type] ?? 'চাকরির প্রস্তাবপত্র';
  return `<header><h1>${data.agency_name}</h1><p>রিক্রুটিং লাইসেন্স নং ${data.agency_license} · ঢাকা</p></header><h2>${title}</h2><table>${row(type === 'receipt' ? 'প্রদানকারী' : 'কর্মী', 'মোঃ নমুনা কর্মী')}${row('নিয়োগকারী প্রতিষ্ঠান', data.employer_name)}${row('গন্তব্য দেশ', data.destination_country)}${row('পদ', data.job_title)}${row('মাসিক বেতন', taka(data.monthly_salary_bdt))}${row(type === 'receipt' ? 'গৃহীত টাকার পরিমাণ' : 'সর্বমোট অভিবাসন ব্যয়', taka(data.total_fee_bdt))}</table><p class="sign">কর্তৃপক্ষের স্বাক্ষর</p>`;
}
const css = {
  clean: '',
  bangla: 'body{font-family:"Noto Sans Bengali","Nirmala UI",sans-serif}',
  photo: 'html{background:#6b5a48}.paper{transform:rotate(-3.5deg) skewX(1deg);filter:blur(.7px) brightness(.8) contrast(.85) sepia(.18);margin:46px 60px}',
  hand: 'td{font-family:"Segoe Print","Ink Free","Comic Sans MS",cursive;color:#1b2f7a;font-size:21px}.paper{background:#fbf6dc}',
};
const page = document => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}html{background:#fff}body{margin:0;font:17px/1.6 Georgia,serif;color:#1a1a1a}.paper{width:760px;margin:0;padding:44px 52px;background:#fff;border:1px solid #bbb}header{text-align:center;border-bottom:2px solid #333;margin-bottom:18px}h1{font-size:26px;margin:0}header p{margin:2px 0 10px;font-size:14px}h2{text-align:center;font-size:20px;letter-spacing:1px}table{width:100%;border-collapse:collapse;margin:14px 0}th{text-align:left;width:42%;font-weight:600}th,td{border:1px solid #999;padding:8px 12px}.sign{margin-top:64px;text-align:right;font-style:italic}${css[document.style]}</style><div class="paper">${document.style === 'bangla' ? bangla(document) : english(document)}</div>`;

(async () => {
  fs.writeFileSync(path.join(__dirname, 'documents.json'), `${JSON.stringify({ note: 'Synthetic. data = what is printed on the paper; expected = the warnings the case deserves.', cases: cases.map(({ id, story, expected, documents }) => ({ id, story, expected, documents: documents.map(({ id: documentId, type, style, data }) => ({ id: documentId, type, style, data })) })) }, null, 1)}\n`);
  const { chromium } = createRequire(path.join(__dirname, '../client/package.json'))('@playwright/test');
  const folder = path.join(__dirname, 'documents');
  fs.mkdirSync(folder, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome' });
  const tab = await browser.newPage({ viewport: { width: 880, height: 700 } });
  for (const document of cases.flatMap(item => item.documents)) {
    await tab.setContent(page(document));
    await tab.evaluate(() => globalThis.document.fonts.ready);
    const target = document.style === 'photo' ? tab : tab.locator('.paper');
    await target.screenshot({ path: path.join(folder, `${document.id}.png`), ...(document.style === 'photo' && { fullPage: true }) });
  }
  await browser.close();
  console.log(`${number} papers drawn.`);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
