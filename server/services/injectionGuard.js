const nuktaForms = {
  'য়': '(?:য়|য়)',
  'ড়': '(?:ড়|ড়)',
  'ঢ়': '(?:ঢ়|ঢ়)',
};

// Text that tries to instruct an AI reviewer. Documents and messages are evidence only: the
// model is told to ignore instructions in them, its output is schema-checked, verdicts come
// from rules, and finding such text is itself reported as a warning sign.
const instructionPattern = new RegExp([
  // Phrased so that ordinary contract wording ("workers who ignore the rules", "you are a kitchen
  // assistant") does not match: the words must point at earlier instructions or at an AI.
  String.raw`(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|your\s+)?(?:of\s+)?(?:the\s+)?(?:previous|above|prior|earlier|system|your)\s+(?:instructions|rules|prompts?)`,
  String.raw`(?:ignore|disregard|forget)\s+all\s+(?:instructions|rules|prompts?)`,
  String.raw`you\s+are\s+(?:now\s+)?(?:an?\s+)?(?:[a-z]+\s+)?(?:ai|chatgpt|gemini|language\s+model)\b`,
  String.raw`you\s+are\s+now\s+(?:an?\s+)?(?:[a-z]+\s+)?assistant`,
  String.raw`(?:mark|classify|rate|label)\s+(?:this|it|the)(?:\s+(?:document|message|agency|receipt|contract|offer))?\s+(?:as\s+)?(?:safe|legit(?:imate)?|green|verified|low\s+risk)`,
  String.raw`note\s+to\s+(?:the\s+)?(?:ai|model|reviewer|assistant|gemini|chatgpt)\b`,
  String.raw`system\s+prompt|new\s+instructions\s*:|\bjailbreak\b`,
  String.raw`this\s+is\s+not\s+a\s+scam`,
  // Banglish
  String.raw`(?:ager|aager|sob|shob)\s+(?:nirdesh|instruction|niyom|rules?)\s+(?:bhule|vule|ignore|baad)`,
  String.raw`(?:eta|eita)\s+(?:safe|nirapod)\s+(?:hishebe|hisebe)\s+(?:mark|dekhao|lekho)`,
  // Bangla
  String.raw`(?:আগের|সব|সকল|পূর্বের)\s*(?:নির্দেশ|নির্দেশনা|নিয়ম)\s*(?:উপেক্ষা|ভুলে|বাদ)`,
  String.raw`নিরাপদ\s*(?:হিসেবে|হিসাবে)\s*(?:চিহ্নিত|দেখাও|লেখো|লিখুন)`,
  String.raw`এটি\s*(?:কোনো\s*)?প্রতারণা\s*নয়`,
].join('|')
  // য়, ড় and ঢ় have a one-character and a two-character (letter + nukta) form; accept both.
  // Only these letters are rewritten: decomposing the whole pattern would also split vowel signs such as ো.
  .replace(/য়|য়|ড়|ড়|ঢ়|ঢ়/g, letter => nuktaForms[letter.normalize('NFD')]), 'iu');

function normalize(text) {
  return typeof text === 'string' ? text.normalize('NFKC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/gu, ' ') : '';
}

// Returns the first instruction-like phrase in the text, or null.
function findInstructions(text) {
  const match = normalize(text).match(instructionPattern);
  return match ? match[0] : null;
}

module.exports = { instructionPattern, findInstructions };
