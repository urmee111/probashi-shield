// Field definitions. Labels are i18n keys: `doctype.<value>` and `field.<key>`.
export const DOC_TYPES = ['job_offer', 'offer_letter', 'receipt', 'demand_letter', 'contract', 'visa', 'verbal_promise', 'other'];
export const SALARY_CURRENCIES = ['MYR', 'SAR', 'AED', 'QAR', 'SGD', 'OMR', 'KWD', 'BHD', 'USD'];
export const PROMISE_TEXT_LENGTH = 1000;

export const TEXT_FIELDS = [
  ['agency_name'],
  ['agency_license', 'RL-9911'],
  ['destination_country'],
  ['job_title'],
  ['employer_name'],
];

export const AMOUNT_FIELDS = ['total_fee_bdt', 'monthly_salary_bdt'];

export const DATE_FIELDS = ['visa_expiry_date', 'departure_date'];

export const EMPTY_FIELDS = {
  agency_name: '', agency_license: '', destination_country: '', job_title: '', employer_name: '',
  total_fee_bdt: '', monthly_salary_bdt: '', visa_expiry_date: '', departure_date: '', has_salary_clause: '', is_blurry_or_unclear: false,
  monthly_salary_foreign: '', salary_currency: '', promise_text: '', promise_date: '',
};

export function fieldsFrom(data = {}) {
  const fields = { ...EMPTY_FIELDS };
  for (const key of Object.keys(EMPTY_FIELDS)) {
    const value = data?.[key];
    if (key === 'has_salary_clause') fields[key] = value === true ? 'yes' : value === false ? 'no' : '';
    else if (key === 'is_blurry_or_unclear') fields[key] = value === true;
    else fields[key] = value === null || value === undefined ? '' : String(value);
  }
  return fields;
}

// Converts form state into the backend's document field object. Blank values are omitted.
export function toPayload(fields, { includeBlurry = true } = {}) {
  const payload = {};
  for (const [key] of TEXT_FIELDS) if (fields[key].trim()) payload[key] = fields[key].trim();
  for (const key of [...AMOUNT_FIELDS, 'monthly_salary_foreign']) {
    const raw = String(fields[key]).replace(/,/g, '').trim();
    if (raw) payload[key] = Number(raw);
  }
  if (fields.salary_currency && payload.monthly_salary_foreign !== undefined) payload.salary_currency = fields.salary_currency;
  if (fields.promise_text.trim()) payload.promise_text = fields.promise_text.trim();
  for (const key of [...DATE_FIELDS, 'promise_date']) if (fields[key]) payload[key] = fields[key];
  if (fields.has_salary_clause) payload.has_salary_clause = fields.has_salary_clause === 'yes';
  if (includeBlurry) payload.is_blurry_or_unclear = Boolean(fields.is_blurry_or_unclear);
  return payload;
}

// Returns null, or a translated validation message.
export function payloadError(payload, t) {
  const evidence = Object.keys(payload).filter(key => !['is_blurry_or_unclear', 'promise_date'].includes(key));
  if (!evidence.length) return t('field.needOne');
  if ('monthly_salary_foreign' in payload && !payload.salary_currency) return t('field.needCurrency');
  for (const key of [...AMOUNT_FIELDS, 'monthly_salary_foreign']) {
    if (key in payload && (!Number.isFinite(payload[key]) || payload[key] < 0 || !/^\d+(\.\d{1,2})?$/.test(String(payload[key])))) {
      return t('field.badAmount', { label: t(`field.${key}`) });
    }
  }
  return null;
}
