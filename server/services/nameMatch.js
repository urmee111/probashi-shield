// Tolerant comparison of organisation names and job titles across documents.
// It must not turn a spelling or transliteration difference into a fraud finding, so it has four outcomes:
//   same          equal once case, punctuation, digits and legal-form words are normalised
//   variant       probably the same (a typo, plural, extra word or close transliteration): ask a person
//   incomparable  written in different scripts (for example Bangla and English): ask a person
//   different     no plausible match: a warning, still for a person to confirm
const legalForms = new Set(['ltd', 'limited', 'pvt', 'private', 'co', 'company', 'corp', 'corporation', 'inc', 'llc',
  'plc', 'sdn', 'bhd', 'the', 'and', 'of', 'bd']);

function normalize(value) {
  return typeof value === 'string'
    ? value.normalize('NFKC').replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09E6)).toLowerCase()
    : '';
}

function tokens(value) {
  return normalize(value).replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/u).filter(token => token && !legalForms.has(token))
    .map(token => (token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token));
}

function nameKey(value) {
  return tokens(value).join(' ');
}

function script(value) {
  if (/[ঀ-৿]/u.test(value)) return 'bengali';
  if (/[a-z]/i.test(normalize(value))) return 'latin';
  return 'other';
}

function distance(a, b) {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length];
}

function similarity(a, b) {
  const longest = Math.max(a.length, b.length);
  return longest ? 1 - distance(a, b) / longest : 1;
}

function compareNames(left, right) {
  const [a, b] = [nameKey(left), nameKey(right)];
  if (!a || !b) return null;
  if (a === b) return 'same';
  if (script(a) !== script(b)) return 'incomparable';
  if (similarity(a, b) >= 0.8) return 'variant';
  return covers(tokens(left), tokens(right)) || covers(tokens(right), tokens(left)) ? 'variant' : 'different';
}

// Trade words that many agencies share. They never distinguish one name from another on their own.
const genericWords = new Set(['agency', 'recruiting', 'recruitment', 'recruiter', 'overseas', 'manpower', 'international',
  'intl', 'placement', 'service', 'employment', 'travel', 'consultant', 'consultancy', 'enterprise', 'group', 'work', 'worker']);

// Every distinctive word of one name closely matches a word of the other ("Padma Recruiting Agency" and
// "Demo Padma Recruitment", or "Meghna" and "Megna").
function covers(words, other) {
  const distinctive = words.filter(word => !genericWords.has(word));
  const required = distinctive.length ? distinctive : words;
  return required.length > 0 && required.every(word => other.some(candidate => word === candidate
    || (Math.min(word.length, candidate.length) >= 4 && similarity(word, candidate) >= 0.75)));
}

// Groups claims ({ value, documentIds }) and reports whether they disagree, and how strongly.
function compareClaims(claims) {
  const list = [...claims];
  let outcome = null;
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const result = compareNames(list[i].value, list[j].value);
      if (result === 'different') return 'different';
      if (result && result !== 'same') outcome = 'review';
    }
  }
  return outcome;
}

module.exports = { compareNames, compareClaims, nameKey };
