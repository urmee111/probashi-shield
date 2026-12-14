const {
  countryKey, licenseKey, normalizeText, normalizeDigits, feeBand,
} = require('./forensicsEngine');
const { evaluateJourneyState } = require('./journeyEngine');
const { assessLicence } = require('./agencyRegistry');
const { SOURCE_NAME: REGISTRY_SOURCE, SOURCE_URL: REGISTRY_URL, canonicalLicenceNo } = require('./raimsRegistry');

const languages = new Set(['auto', 'en', 'bn', 'banglish']);

const banglishMarkers = /\b(ami|apni|apnar|amar|ki|koto|taka|tk|jete|jabo|chay|chaitese|chacche|chaise|kemon|naki|hobe|ache|nai|dibo|debo|korbo|bolen|bolo|kivabe|keno|ta|ar|eta|oita|lagbe|dorkar|meyad|salam|assalam|assalamu|dhonnobad|khobor)\b/i;
const greetingPattern = /\b(hi+|hello+|hey|hlw|helo|hola|salam|assalam|assalamu|slm|good (morning|afternoon|evening)|kemon (acho|achen|asen|achhen))\b|হ্যালো|হাই|সালাম|আসসালামু|নমস্কার|শুভ (সকাল|সন্ধ্যা)|কেমন আছেন|কেমন আছো/i;
const thanksPattern = /\b(thanks?|thank you|thx|tnx|dhonnobad|dhonnobaad)\b|ধন্যবাদ/i;
const statusLabels = {
  verified: { en: 'Verified', banglish: 'Verified', bn: 'যাচাইকৃত (Verified)' },
  flagged: { en: 'Under Audit Review', banglish: 'Under Audit Review', bn: 'অডিট পর্যালোচনাধীন (Under Audit Review)' },
  revoked: { en: 'Licence Revoked (per registry)', banglish: 'Licence Revoked (registry onujayi)', bn: 'লাইসেন্স বাতিল (রেজিস্ট্রি অনুযায়ী)' },
  suspended: { en: 'Licence Suspended (per registry)', banglish: 'Licence Suspended (registry onujayi)', bn: 'লাইসেন্স স্থগিত (রেজিস্ট্রি অনুযায়ী)' },
};
const countryAliases = {
  malaysia: ['malaysia', 'malayshia', 'malaysiya', 'মালয়েশিয়া', 'মালয়েশিয়া'],
  cambodia: ['cambodia', 'kambodia', 'কম্বোডিয়া'],
  'saudi arabia': ['saudi', 'ksa', 'soudi', 'সৌদি'],
  'united arab emirates': ['uae', 'dubai', 'emirates', 'আমিরাত', 'দুবাই'],
  qatar: ['qatar', 'katar', 'কাতার'],
  singapore: ['singapore', 'singapur', 'সিঙ্গাপুর'],
};
const topics = {
  fee: /(fee|taka|tk|bdt|cost|khoroch|charge|price|lakh|lac|cap|টাকা|খরচ|ফি|লাখ)/i,
  agency: /(agency|agent|license|licence|dalal|safe|registered|এজেন্সি|লাইসেন্স|দালাল)/i,
  journey: /(journey|medical|expire|expiry|expired|meyad|flight|visa|police|training|immigration|step|freeze|frozen|payment|মেডিকেল|মেয়াদ|ফ্লাইট|ভিসা)/i,
  documents: /(document|audit|receipt|offer|contract|report|kagoj|রশিদ|কাগজ|চুক্তি)/i,
  general: /(migra|abroad|bidesh|probash|overseas|visa|job|chakri|kaj|work|salary|beton|bmet|recruit|helpline|help|sahajjo|বিদেশ|প্রবাস|চাকরি|কাজ|বেতন|ভিসা|সাহায্য|হেল্পলাইন)/i,
  passport: /(passport|পাসপোর্ট)/i,
};

const staticFacts = [
  {
    id: 'fee-cap-law',
    topics: ['fee'],
    source: 'Overseas Employment and Migrants Act 2013 (Bangladesh)',
    url: 'https://bdlaws.minlaw.gov.bd/act-1131/chapter-1809.html',
    text: {
      en: 'Bangladesh can prescribe a maximum migration cost. Check the current rule for your destination before paying.',
      banglish: 'Bangladesh sarkar migration khoroch er shima thik korte pare. Payment er age apnar destination er current niyom check korun.',
      bn: 'বাংলাদেশ সরকার অভিবাসন ব্যয়ের সীমা নির্ধারণ করতে পারে। টাকা দেওয়ার আগে গন্তব্যের বর্তমান নিয়ম যাচাই করুন।',
    },
  },
  {
    id: 'licence-check',
    topics: ['agency'],
    source: 'BMET recruiting-agency licensing (RL numbers)',
    url: 'https://bmet.gov.bd/',
    text: {
      en: 'Only BMET-licensed recruiting agencies may recruit. Check the RL licence number before paying and get an official receipt for every payment.',
      banglish: 'Shudhu BMET licence-dhari agency recruit korte pare. Taka deyar age RL licence number check korun ar protiti payment er official receipt nin.',
      bn: 'শুধু BMET লাইসেন্সধারী এজেন্সি কর্মী পাঠাতে পারে। টাকা দেওয়ার আগে RL লাইসেন্স নম্বর যাচাই করুন এবং প্রতিটি পেমেন্টের অফিসিয়াল রশিদ নিন।',
    },
  },
  {
    id: 'passport-retention',
    topics: ['passport'],
    source: 'ILO indicators of forced labour',
    url: 'https://www.ilo.org/publications/ilo-indicators-forced-labour-1',
    text: {
      en: 'Being denied access to your passport or identity documents can be a warning sign of forced labour.',
      banglish: 'Apnar passport ba ID document onno keu atke rakhle eta forced labour er warning sign hote pare.',
      bn: 'পাসপোর্ট বা পরিচয়পত্র ব্যবহারের সুযোগ আটকে দেওয়া জোরপূর্বক শ্রমের একটি সতর্কসংকেত হতে পারে।',
    },
  },
  {
    id: 'payment-freeze',
    topics: ['journey'],
    source: 'ProbashiShield journey rules',
    text: {
      en: 'When a clearance expires, ProbashiShield blocks affected simulated payment approvals and revokes flight readiness until the required stages pass again.',
      banglish: 'Clearance er meyad sesh hole flight readiness off hoy, ar required step pass na kora porjonto affected simulated payment approve hobe na.',
      bn: 'ছাড়পত্রের মেয়াদ শেষ হলে প্রয়োজনীয় ধাপগুলো আবার পাস করা পর্যন্ত সংশ্লিষ্ট অনুশীলনের পেমেন্ট অনুমোদন স্থগিত থাকে এবং ফ্লাইট প্রস্তুতি বাতিল হয়।',
    },
  },
  {
    id: 'helpline',
    topics: [],
    always: true,
    source: 'Government expatriate welfare helpline',
    url: 'https://probashi.gov.bd/pages/static-pages/694032d735ce18e1c056340d',
    text: {
      en: 'For help or to report fraud, call the expatriate helpline 16135.',
      banglish: 'Shahajjo ba protarona report korte 16135 helpline e call korun.',
      bn: 'সহায়তা বা প্রতারণার অভিযোগের জন্য ১৬১৩৫ (16135) হেল্পলাইনে কল করুন।',
    },
  },
];

// Turns codes such as police_clearance into readable words.
function humanize(code) {
  return String(code ?? '').replace(/_/g, ' ');
}

function formatBdt(amount) {
  return `${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })} BDT`;
}

function detectLanguage(message, requested) {
  if (requested !== 'auto') return requested;
  if (/[ঀ-৿]/u.test(message)) return 'bn';
  return banglishMarkers.test(message) ? 'banglish' : 'en';
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentions(text, alias) {
  if (/[ঀ-৿]/u.test(alias)) return text.includes(alias.normalize('NFKC'));
  return new RegExp(`(^|[^a-z])${escapeRegex(alias)}([^a-z]|$)`, 'i').test(text);
}

// Quoted amounts such as "450000", "4,50,000", "4.5 lakh", or "450k".
function extractAmounts(text) {
  const amounts = [];
  const pattern = /(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(lakh|lac|lakhs|লাখ|k|hazar|হাজার)?\s*(taka|tk|bdt|টাকা|৳)?/giu;
  for (const [, digits, unit, currency] of text.matchAll(pattern)) {
    let value = Number(digits.replace(/,/g, ''));
    const scale = unit?.toLowerCase();
    if (scale === 'lakh' || scale === 'lac' || scale === 'lakhs' || scale === 'লাখ') value *= 100_000;
    else if (scale === 'k' || scale === 'hazar' || scale === 'হাজার') value *= 1_000;
    // A bare number counts only if it is large; years such as 2022 need a currency word or unit.
    const moneyContext = Boolean(unit || currency) || value >= 10_000;
    if (moneyContext && Number.isFinite(value) && value >= 1_000 && value <= 100_000_000) amounts.push(value);
  }
  return amounts;
}

async function retrieveRows(db, userId) {
  const [corridors, agencies, documents, audits, journeys] = await Promise.all([
    db.query(`SELECT id, country, country_code, job_category, max_legal_fee_bdt, min_expected_salary_bdt,
                     max_expected_salary_bdt, corridor_risk_level, rule_source,
                     to_char(effective_date, 'YYYY-MM-DD') AS effective_date
              FROM probashi_shield.corridors ORDER BY id`),
    db.query('SELECT id, name, license_no, status FROM probashi_shield.agencies ORDER BY id'),
    // Every user-scoped query filters on the authenticated user's ID only.
    db.query(`SELECT id, document_type, extraction_status, extracted_data, created_at
              FROM probashi_shield.documents WHERE worker_id = $1
              ORDER BY created_at DESC, id DESC LIMIT 20`, [userId]),
    db.query(`SELECT ac.id, ac.result, to_char(ac.created_at, 'YYYY-MM-DD') AS created_at, ac.details->>'feeVerdict' AS fee_verdict,
                     ac.details->'overchargeMultiple' AS overcharge_multiple,
                     ac.details->'chargedFeeBdt' AS charged_fee_bdt,
                     ac.details->>'destinationCountry' AS destination_country,
                     ac.details->'fraudRisk'->'fraudProbability' AS fraud_probability,
                     ac.details->'fraudRisk'->>'riskTier' AS risk_tier
              FROM probashi_shield.audit_checks ac
              JOIN probashi_shield.documents d ON d.id = ac.document_id
              WHERE d.worker_id = $1
              ORDER BY ac.created_at DESC, ac.id DESC LIMIT 5`, [userId]),
    db.query(`SELECT j.id, j.overall_status, j.flight_ready, j.payment_frozen, j.corridor_id, c.country,
                     COALESCE(json_agg(json_build_object(
                       'step_order', s.step_order, 'step_name', s.step_name, 'status', s.status,
                       'completed_at', s.completed_at, 'expires_at', s.expires_at, 'retry_count', s.retry_count
                     ) ORDER BY s.step_order) FILTER (WHERE s.id IS NOT NULL), '[]') AS steps
              FROM probashi_shield.journeys j
              JOIN probashi_shield.corridors c ON c.id = j.corridor_id
              LEFT JOIN probashi_shield.journey_steps s ON s.journey_id = j.id
              WHERE j.worker_id = $1
              GROUP BY j.id, c.country
              ORDER BY j.created_at DESC, j.id DESC LIMIT 5`, [userId]),
  ]);
  return {
    corridors: corridors.rows,
    agencies: agencies.rows,
    documents: documents.rows,
    audits: audits.rows,
    journeys: journeys.rows,
  };
}

// RL numbers in the question, looked up in the latest good snapshot of the official BMET RAIMS registry.
// Returns null when there is nothing to look up or the registry has not been synced; the answer then falls
// back to the directory alone.
async function retrieveOfficialLicences(db, message) {
  const licenceNos = [...new Set([...normalizeDigits(message).matchAll(/\bRL[\s-]?\d{1,6}\b/gi)]
    .map(([value]) => canonicalLicenceNo(value)).filter(Boolean))].slice(0, 5);
  if (!licenceNos.length) return null;
  const { rows: [snapshot] } = await db.query(
    `SELECT fetched_at FROM probashi_shield.registry_snapshots
     WHERE source = 'raims' AND outcome = 'ok' ORDER BY id DESC LIMIT 1`,
  );
  if (!snapshot) return null;
  const { rows } = await db.query(
    `SELECT licence_no, name, status, valid_until::text AS valid_until FROM probashi_shield.registry_licences
     WHERE licence_no = ANY($1::text[])`, [licenceNos],
  );
  const checkedAt = new Date(snapshot.fetched_at).toISOString();
  return {
    checkedAt,
    found: rows.map(row => ({ ...row, ...assessLicence(row) })),
    notListed: licenceNos.filter(no => !rows.some(row => row.licence_no === no)),
  };
}

function matchContext(message, rows) {
  const text = normalizeDigits(normalizeText(message)).toLowerCase();
  const active = Object.fromEntries(Object.entries(topics).map(([name, pattern]) => [name, pattern.test(text)]));

  const countries = new Set();
  for (const corridor of rows.corridors) {
    const key = countryKey(corridor.country);
    const aliases = [corridor.country.toLowerCase(), ...(countryAliases[key] ?? [])];
    if (aliases.some(alias => mentions(text, alias))) countries.add(key);
  }

  const licensePattern = /[A-Za-z]{1,6}(?:-[A-Za-z]{1,6})*-?\d{2,6}/g;
  const licenseMatches = [...normalizeDigits(message).matchAll(licensePattern)]
    .map(([value]) => ({ raw: value.toUpperCase(), key: licenseKey(value) }));
  const licenseCandidates = licenseMatches.map(({ key }) => key);
  const genericWords = new Set(['demo', 'recruitment', 'placement', 'manpower', 'agency', 'overseas']);
  const agencies = rows.agencies.filter((agency) => {
    if (licenseCandidates.includes(licenseKey(agency.license_no))) return true;
    return agency.name.toLowerCase().split(/\s+/).some(word => word.length > 4 && !genericWords.has(word) && mentions(text, word));
  });
  // Keep the licence as the worker typed it (RL-1234), not the normalized key.
  const unknownLicenses = licenseMatches
    .filter(({ key }) => !rows.agencies.some(agency => licenseKey(agency.license_no) === key) && /^[A-Z]+\d+$/.test(key))
    .map(({ raw }) => raw);

  // Licence numbers such as RL-9911 are not amounts.
  const amounts = extractAmounts(text.replace(licensePattern, ' '));
  const quotedFee = amounts.length ? Math.max(...amounts) : null;
  if (!countries.size && (quotedFee !== null || active.fee)) {
    const fallback = rows.audits[0]?.destination_country ?? rows.journeys[0]?.country;
    if (fallback) countries.add(countryKey(fallback));
  }
  const corridors = rows.corridors.filter(corridor => countries.has(countryKey(corridor.country)));

  const offTopic = !Object.values(active).some(Boolean) && !corridors.length && !agencies.length
    && !unknownLicenses.length && quotedFee === null;
  return { active, corridors, agencies, unknownLicenses, quotedFee, offTopic };
}

function buildContext(rows, match, now = new Date(), official = null) {
  const items = [];
  const citations = [];
  // Every citation carries the date its data is from, when there is one: a rule's effective date, the
  // registry snapshot time, or when a personal record was made.
  const cite = (type, id, label, source, url, date = null) => citations.push({ type, id, label, source, url, date });

  for (const corridor of match.corridors) {
    const cap = corridor.max_legal_fee_bdt === null ? null : Number(corridor.max_legal_fee_bdt);
    const item = {
      kind: 'corridor',
      country: corridor.country,
      jobCategory: corridor.job_category,
      legalFeeCapBdt: cap,
      legalFeeCapText: cap === null ? null : formatBdt(cap),
      salaryRangeBdt: corridor.min_expected_salary_bdt === null ? null
        : `${formatBdt(corridor.min_expected_salary_bdt)} to ${formatBdt(corridor.max_expected_salary_bdt)} per month`,
      riskLevel: corridor.corridor_risk_level,
      ruleSource: corridor.rule_source,
      effectiveDate: corridor.effective_date,
    };
    if (match.quotedFee !== null && cap > 0) {
      item.quotedFeeBdt = match.quotedFee;
      item.quotedFeeText = formatBdt(match.quotedFee);
      item.overchargeMultiple = Number((match.quotedFee / cap).toFixed(2));
      item.feeVerdict = feeBand(match.quotedFee, cap);
    }
    items.push(item);
    cite('corridor', corridor.id, `${corridor.country}${corridor.job_category ? ` (${corridor.job_category})` : ''} fee cap`,
      corridor.rule_source, undefined, corridor.effective_date ?? null);
  }

  for (const agency of match.agencies) {
    items.push({
      kind: 'agency', name: agency.name, licenseNo: agency.license_no, status: agency.status,
      displayStatus: statusLabels[agency.status]?.en ?? agency.status,
    });
    cite('agency', agency.id, `${agency.name} (${agency.license_no})`, 'ProbashiShield agency registry (synthetic demo data)');
  }
  if (official) {
    const date = official.checkedAt.slice(0, 10);
    for (const licence of official.found) {
      items.push({ kind: 'official_licence', licenseNo: licence.licence_no, name: licence.name, registryStatus: licence.status,
        validUntil: licence.validUntil, verified: licence.verified, expired: licence.expired, expiryWarning: licence.expiryWarning,
        expiresInDays: licence.expiresInDays, checkedDate: date });
      cite('registry', licence.licence_no, `${licence.licence_no} (${licence.name}): ${licence.status}`, REGISTRY_SOURCE, REGISTRY_URL, official.checkedAt);
    }
    for (const licenseNo of official.notListed) {
      items.push({ kind: 'official_not_listed', licenseNo, checkedDate: date });
      cite('registry', licenseNo, `${licenseNo}: not listed`, REGISTRY_SOURCE, REGISTRY_URL, official.checkedAt);
    }
  }
  // The official registry answers for any RL number it covers; the generic "not found" is for the rest.
  const officiallyAnswered = new Set([...(official?.found.map(l => l.licence_no) ?? []), ...(official?.notListed ?? [])]);
  for (const license of match.unknownLicenses.filter(no => !officiallyAnswered.has(canonicalLicenceNo(no)))) {
    items.push({ kind: 'agency_not_found', licenseNo: license, displayStatus: 'Not found in registry' });
  }

  // Personal records are shared only when the question is about documents or the journey.
  const wantsPersonal = match.active.documents || match.active.journey;
  // For fee questions about a named country, only that country's audit is relevant.
  const askedCountries = new Set(match.corridors.map(corridor => countryKey(corridor.country)));
  const relevantAudit = audit => wantsPersonal || !askedCountries.size || askedCountries.has(countryKey(audit.destination_country));
  if (wantsPersonal || match.active.fee) {
    for (const audit of rows.audits.slice(0, 1).filter(relevantAudit)) {
      items.push({
        kind: 'my_audit', auditId: audit.id, result: audit.result, feeVerdict: audit.fee_verdict,
        overchargeMultiple: audit.overcharge_multiple == null ? null : Number(Number(audit.overcharge_multiple).toFixed(2)),
        chargedFeeBdt: audit.charged_fee_bdt,
        destinationCountry: audit.destination_country, fraudProbability: audit.fraud_probability, riskTier: audit.risk_tier,
      });
      cite('audit_check', audit.id, `Your document audit #${audit.id}`, 'Your ProbashiShield audit', undefined, audit.created_at ?? null);
    }
  }
  if (wantsPersonal && match.active.documents) {
    items.push({
      kind: 'my_documents',
      count: rows.documents.length,
      needsConfirmation: rows.documents.filter(doc => doc.extraction_status === 'needs_confirmation').map(doc => doc.id),
    });
  }
  if (wantsPersonal) {
    for (const row of rows.journeys.slice(0, 2)) {
      const { journey, recoveryPlan } = evaluateJourneyState(row, row.steps, now);
      items.push({
        kind: 'my_journey', journeyId: row.id, country: row.country, overallStatus: humanize(journey.overall_status),
        flightReady: journey.flight_ready, paymentFrozen: journey.payment_frozen,
        blockedBySteps: recoveryPlan.blockedBySteps, nextRequiredAction: recoveryPlan.nextRequiredAction,
        paymentFrozenReason: recoveryPlan.paymentFrozenReason,
      });
      cite('journey', row.id, `Your journey #${row.id} (${row.country})`, 'Your ProbashiShield journey');
    }
  }
  // The fee-cap overview only helps general or fee questions (not, say, passport retention).
  if (!items.length && (match.active.general || match.active.fee)) {
    items.push({
      kind: 'corridor_overview',
      corridors: rows.corridors.map(corridor => ({
        country: corridor.country,
        legalFeeCapText: corridor.max_legal_fee_bdt === null ? 'not recorded' : formatBdt(corridor.max_legal_fee_bdt),
        riskLevel: corridor.corridor_risk_level,
        ruleSource: corridor.rule_source,
      })),
    });
    for (const corridor of rows.corridors) cite('corridor', corridor.id, `${corridor.country} fee cap`, corridor.rule_source, undefined, corridor.effective_date ?? null);
  }

  const facts = staticFacts.filter(fact => fact.always || fact.topics.some(topic => match.active[topic])
    || (fact.id === 'licence-check' && (match.agencies.length || official)));
  for (const fact of facts) cite('static', fact.id, fact.text.en, fact.source, fact.url);
  return { items, facts, citations };
}

const phrases = {
  greeting: {
    en: 'Hello! I am Probashi Sahayak. I can check whether a recruitment fee is legal, verify an agency licence, and explain your journey status. Try asking: "Is 450,000 taka for Malaysia legal?" or "Is agency RL-9911 safe?"',
    banglish: 'Hello! Ami Probashi Sahayak. Recruitment fee legal kina, agency licence thik ache kina, ar apnar journey er obostha bolte pari. Jemon jiggesh korun: "Malaysia jete 450000 taka chaitese, thik ache?" ba "RL-9911 agency ki safe?"',
    bn: 'স্বাগতম! আমি প্রবাসী সহায়ক। রিক্রুটমেন্ট ফি বৈধ কিনা, এজেন্সির লাইসেন্স ঠিক আছে কিনা এবং আপনার যাত্রার অবস্থা জানাতে পারি। যেমন জিজ্ঞেস করুন: "মালয়েশিয়া যেতে কত টাকা লাগে?" বা "RL-9911 এজেন্সি কি নিরাপদ?"',
  },
  thanks: {
    en: 'You are welcome! Ask me any time about fees, agencies, or your journey.',
    banglish: 'Apnake shagotom! Fee, agency ba journey niye jekono shomoy jiggesh korun.',
    bn: 'আপনাকে স্বাগতম! ফি, এজেন্সি বা যাত্রা নিয়ে যেকোনো সময় জিজ্ঞেস করুন।',
  },
  offTopic: {
    en: 'I can only help with safe labour migration: recruitment fees, agency licences, your documents, and your pre-departure journey.',
    banglish: 'Ami shudhu nirapod probash niye shahajjo korte pari: recruitment fee, agency licence, apnar document ar journey.',
    bn: 'আমি শুধু নিরাপদ অভিবাসন বিষয়ে সাহায্য করতে পারি: রিক্রুটমেন্ট ফি, এজেন্সি লাইসেন্স, আপনার ডকুমেন্ট ও যাত্রা।',
  },
  cap: {
    en: (c) => `The app records a fee cap of ${c.legalFeeCapText} for ${c.country} (source: ${c.ruleSource}). Confirm the current official limit before paying.`,
    banglish: (c) => `${c.country} er jonno app e fee cap ${c.legalFeeCapText} (source: ${c.ruleSource}). Payment er age official shima verify korun.`,
    bn: (c) => `${c.country}-এর জন্য অ্যাপে নথিভুক্ত ফি সীমা ${c.legalFeeCapText} (সূত্র: ${c.ruleSource})। টাকা দেওয়ার আগে বর্তমান সরকারি সীমা যাচাই করুন।`,
  },
  noCap: {
    en: (c) => `No fee cap is recorded for ${c.country}; the corridor risk level is ${c.riskLevel}.`,
    banglish: (c) => `${c.country} er jonno kono fee cap record nei; ei corridor er risk level ${c.riskLevel}.`,
    bn: (c) => `${c.country}-এর জন্য কোনো ফি সীমা নথিভুক্ত নেই; ঝুঁকির মাত্রা ${c.riskLevel}।`,
  },
  quote: {
    en: (c) => `The quoted ${c.quotedFeeText} is ${c.overchargeMultiple}x the recorded cap (${c.feeVerdict}).`,
    banglish: (c) => `Apnar kache chawa ${c.quotedFeeText} holo app er cap er ${c.overchargeMultiple} gun (${c.feeVerdict}).`,
    bn: (c) => `আপনার কাছে চাওয়া ${c.quotedFeeText} নথিভুক্ত সীমার ${c.overchargeMultiple} গুণ (${c.feeVerdict})।`,
  },
  agency: {
    en: (a, label) => `Agency licence ${a.licenseNo} (${a.name}) is marked "${label}" in the app directory. Check its current status with BMET.`,
    banglish: (a, label) => `Agency licence ${a.licenseNo} (${a.name}) app er directory te "${label}" ache. Current status BMET e check korun.`,
    bn: (a, label) => `এজেন্সি লাইসেন্স ${a.licenseNo} (${a.name}) অ্যাপের ডিরেক্টরিতে "${label}"। বর্তমান অবস্থা বিএমইটিতে যাচাই করুন।`,
  },
  notFound: {
    en: (a) => `Licence ${a.licenseNo} was not found in the registry, so treat it as unverified.`,
    banglish: (a) => `Licence ${a.licenseNo} registry te pawa jayni, tai eta unverified dhore nin.`,
    bn: (a) => `লাইসেন্স ${a.licenseNo} রেজিস্ট্রিতে পাওয়া যায়নি, তাই এটিকে অযাচাইকৃত ধরুন।`,
  },
  official: {
    en: (l) => `BMET RAIMS public registry (copied ${l.checkedDate}): licence ${l.licenseNo} (${l.name}) is ${l.registryStatus}${l.validUntil ? `, valid until ${l.validUntil}` : ''}.${l.verified ? (l.expiryWarning ? ` It expires in ${l.expiresInDays} days.` : '') : l.expired ? ' The validity date has passed: do not pay this agency.' : ' It is not active: do not pay this agency.'}`,
    banglish: (l) => `BMET RAIMS sarkari registry (${l.checkedDate} e copy): licence ${l.licenseNo} (${l.name}) er obostha ${l.registryStatus}${l.validUntil ? `, meyad ${l.validUntil} porjonto` : ''}.${l.verified ? (l.expiryWarning ? ` ${l.expiresInDays} din por meyad sesh.` : '') : l.expired ? ' Meyad sesh hoye geche: ei agency ke taka diben na.' : ' Eta active na: ei agency ke taka diben na.'}`,
    bn: (l) => `BMET RAIMS সরকারি রেজিস্ট্রি (${l.checkedDate}-এ কপি): লাইসেন্স ${l.licenseNo} (${l.name})-এর অবস্থা ${l.registryStatus}${l.validUntil ? `, মেয়াদ ${l.validUntil} পর্যন্ত` : ''}।${l.verified ? (l.expiryWarning ? ` ${l.expiresInDays} দিনের মধ্যে মেয়াদ শেষ হবে।` : '') : l.expired ? ' মেয়াদ শেষ হয়ে গেছে: এই এজেন্সিকে টাকা দেবেন না।' : ' এটি সক্রিয় নয়: এই এজেন্সিকে টাকা দেবেন না।'}`,
  },
  officialNotListed: {
    en: (l) => `Licence ${l.licenseNo} is not in the BMET RAIMS public registry (copied ${l.checkedDate}). Treat the agency as unlicensed and do not pay.`,
    banglish: (l) => `Licence ${l.licenseNo} BMET RAIMS sarkari registry te nei (${l.checkedDate} e copy). Agency ke licence-chara dhore nin, taka diben na.`,
    bn: (l) => `লাইসেন্স ${l.licenseNo} BMET RAIMS সরকারি রেজিস্ট্রিতে নেই (${l.checkedDate}-এ কপি)। এজেন্সিকে লাইসেন্সবিহীন ধরুন, টাকা দেবেন না।`,
  },
  audit: {
    en: (a) => `Your latest audit${a.destinationCountry ? ` for ${a.destinationCountry}` : ''} gave a ${a.feeVerdict ?? 'pending'} fee verdict${a.overchargeMultiple != null ? ` at ${a.overchargeMultiple}x the cap` : ''}${a.riskTier ? ` with ${a.riskTier} fraud risk` : ''}.`,
    banglish: (a) => `Apnar shesh audit${a.destinationCountry ? ` (${a.destinationCountry})` : ''} e fee verdict ${a.feeVerdict ?? 'pending'}${a.overchargeMultiple != null ? `, cap er ${a.overchargeMultiple} gun` : ''}${a.riskTier ? `, fraud risk ${a.riskTier}` : ''}.`,
    bn: (a) => `আপনার সর্বশেষ অডিটে${a.destinationCountry ? ` (${a.destinationCountry})` : ''} ফি রায় ${a.feeVerdict ?? 'pending'}${a.overchargeMultiple != null ? `, সীমার ${a.overchargeMultiple} গুণ` : ''}${a.riskTier ? `, প্রতারণা ঝুঁকি ${a.riskTier}` : ''}।`,
  },
  journey: {
    en: (j) => `Your ${j.country} journey is ${j.overallStatus}${j.paymentFrozen ? ' and payments are frozen' : ''}.${j.nextRequiredAction ? ` Next: pass step ${j.nextRequiredAction.stepOrder} (${humanize(j.nextRequiredAction.stepName)}).` : ''}`,
    banglish: (j) => `Apnar ${j.country} journey er status ${j.overallStatus}${j.paymentFrozen ? ', payment freeze kora ache' : ''}.${j.nextRequiredAction ? ` Porer kaj: step ${j.nextRequiredAction.stepOrder} (${humanize(j.nextRequiredAction.stepName)}) pass korun.` : ''}`,
    bn: (j) => `আপনার ${j.country} যাত্রার অবস্থা ${j.overallStatus}${j.paymentFrozen ? ', পেমেন্ট স্থগিত আছে' : ''}।${j.nextRequiredAction ? ` পরের কাজ: ধাপ ${j.nextRequiredAction.stepOrder} (${humanize(j.nextRequiredAction.stepName)}) পাস করুন।` : ''}`,
  },
  overview: {
    en: (o) => `Recorded fee caps: ${o.corridors.map(c => `${c.country} ${c.legalFeeCapText}`).join('; ')}.`,
    banglish: (o) => `Recorded fee cap gulo: ${o.corridors.map(c => `${c.country} ${c.legalFeeCapText}`).join('; ')}.`,
    bn: (o) => `নথিভুক্ত ফি সীমা: ${o.corridors.map(c => `${c.country} ${c.legalFeeCapText}`).join('; ')}।`,
  },
};

function deterministicReply(context, language) {
  const lines = [];
  for (const item of context.items) {
    if (item.kind === 'corridor') {
      lines.push(item.legalFeeCapBdt === null ? phrases.noCap[language](item) : phrases.cap[language](item));
      if (item.feeVerdict) lines.push(phrases.quote[language](item));
    } else if (item.kind === 'agency') {
      lines.push(phrases.agency[language](item, statusLabels[item.status]?.[language] ?? item.status));
    } else if (item.kind === 'official_licence') {
      lines.push(phrases.official[language](item));
    } else if (item.kind === 'official_not_listed') {
      lines.push(phrases.officialNotListed[language](item));
    } else if (item.kind === 'agency_not_found') {
      lines.push(phrases.notFound[language](item));
    } else if (item.kind === 'my_audit') {
      lines.push(phrases.audit[language](item));
    } else if (item.kind === 'my_journey') {
      lines.push(phrases.journey[language](item));
    } else if (item.kind === 'corridor_overview') {
      lines.push(phrases.overview[language](item));
    }
  }
  for (const fact of context.facts) lines.push(fact.text[language]);
  return lines.join(' ');
}

// A short greeting or thank-you with nothing migration-related in it. Detected
// before any database or Gemini call, so the reply is instant.
function smallTalkIntent(message) {
  const text = normalizeDigits(normalizeText(message)).toLowerCase();
  const topical = /\d/.test(text) || Object.values(topics).some(pattern => pattern.test(text))
    || Object.entries(countryAliases).some(([country, aliases]) => [country, ...aliases].some(alias => mentions(text, alias)));
  if (topical || text.split(/\s+/).length > 6) return null;
  if (thanksPattern.test(text)) return 'thanks';
  if (greetingPattern.test(text)) return 'greeting';
  return null;
}

const salamPattern = /salam|assalam|সালাম|আসসালামু/i;
const salamReply = { en: 'Wa alaikum assalam!', banglish: 'Wa alaikum assalam!', bn: 'ওয়ালাইকুম আসসালাম!' };

function assistantReply(intent, language, message = '') {
  const helpline = staticFacts.find(fact => fact.id === 'helpline');
  const withHelpline = intent === 'offTopic';
  let reply = withHelpline ? `${phrases.offTopic[language]} ${helpline.text[language]}` : phrases[intent][language];
  // Answer a salam with a salam rather than "Hello!".
  if (intent === 'greeting' && salamPattern.test(message)) reply = reply.replace(/^(Hello!|স্বাগতম!)/, salamReply[language]);
  return {
    reply,
    mode: 'assistant',
    intent,
    citations: withHelpline ? [{ type: 'static', id: helpline.id, label: helpline.text[language], source: helpline.source, url: helpline.url }] : [],
    retrievedCount: 0,
    language,
  };
}

async function answer({ db, userId, message, language: requested = 'auto' }) {
  const language = detectLanguage(message, requested);
  const intent = smallTalkIntent(message);
  if (intent) return assistantReply(intent, language, message);
  let rows;
  let official = null;
  let degraded = false;
  try {
    [rows, official] = await Promise.all([retrieveRows(db, userId), retrieveOfficialLicences(db, message)]);
  } catch (error) {
    console.error('Assistant retrieval failed', error.code || error.name);
    rows = { corridors: [], agencies: [], documents: [], audits: [], journeys: [] };
    official = null;
    degraded = true;
  }
  const match = matchContext(message, rows);
  // Unrelated questions get a fixed scope reply; no records are shared and Gemini is not called.
  if (match.offTopic && !official) return assistantReply('offTopic', language);
  const context = buildContext(rows, match, new Date(), official);
  const base = { citations: context.citations, retrievedCount: context.items.length + context.facts.length, language };
  if (degraded) base.degraded = true;

  // Safety-critical text is rendered from typed records and vetted templates.
  // The question never leaves the service or controls the rendered policy facts.
  return { reply: deterministicReply(context, language), mode: 'deterministic_rag', ...base };
}

module.exports = { answer, languages, detectLanguage, extractAmounts, deterministicReply };
