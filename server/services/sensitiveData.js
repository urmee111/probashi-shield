// Masks personal identifiers (email, Bangladeshi phone, passport, NID and other long ID numbers) before text
// reaches a log, a decision trace or an AI model. Bangla digits are read as ASCII digits first, so "০১৭…" is
// caught too. Masking is one-way: the original is never kept alongside the masked copy.
const maskRules = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/(?:\+?88[\s-]?)?0?[\s-]?1[3-9](?:[\s-]?\d){8}\b/g, '[phone]'],
  // Bangladeshi passports: two letters and seven digits (machine-readable), or one letter and eight (e-passport).
  [/\b(?:[A-Z]{2}\d{7}|[A-Z]\d{8})\b/g, '[passport]'],
  // NID numbers are 10, 13 or 17 digits; any run of 10 to 17 digits is treated as an ID number.
  [/\b\d{10,17}\b/g, '[id number]'],
];

function toAsciiDigits(text) {
  return text.replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09E6));
}

function maskText(text) {
  if (typeof text !== 'string') return text;
  return maskRules.reduce((masked, [pattern, label]) => masked.replace(pattern, label), toAsciiDigits(text));
}

// Masks every string inside a JSON-like value; numbers, booleans and keys are left alone.
function maskDeep(value) {
  if (typeof value === 'string') return maskText(value);
  if (Array.isArray(value)) return value.map(maskDeep);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, maskDeep(item)]));
  }
  return value;
}

module.exports = { maskText, maskDeep, maskRules };
