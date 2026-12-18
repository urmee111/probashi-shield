// Wrote the "round2" and "final" messages of messages.jsonl on 2026-12-17, each after the scam rules of that round
// were frozen. The model is
// told what kind of message to write and for whom, never which words or patterns the rules look for.
// Running it again writes different messages to fresh-draft.jsonl; it does not touch the benchmark.
const fs = require('node:fs');
const path = require('node:path');
require('../server/node_modules/dotenv').config({ path: path.join(__dirname, '../server/.env'), quiet: true });
const { generateWithGemini } = require('../server/services/forensicsEngine');

const languages = { bn: 'Bangla script', banglish: 'Banglish (Bangla written in Latin letters, the way people text)', en: 'simple English' };
const kinds = {
  scam: 'a fraudulent recruitment message that a dishonest broker, fake agency or impostor would send to a Bangladeshi who wants to work abroad. Vary the trick, the destination, the tone and the length. Some should be blatant, and some should sound reasonable and friendly',
  legit: 'an honest, harmless message that a Bangladeshi migrant worker or job seeker could receive or send: from family, a friend abroad, an employer, a training centre, a government office, a bank, a news page or a fellow worker asking for advice. Several should mention visas, money, passports, agents or scams, because honest people write about those too',
};
const schema = { type: 'object', required: ['messages'], properties: { messages: { type: 'array', items: { type: 'string' } } } };

(async () => {
  // Saved after every batch; a run that stops resumes where it stopped.
  const draft = path.join(__dirname, 'fresh-draft.jsonl');
  const lines = fs.existsSync(draft) ? fs.readFileSync(draft, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
  for (const label of Object.keys(kinds)) {
    for (const [lang, name] of Object.entries(languages)) {
      const count = lang === 'bn' ? 14 : 13;
      if (lines.some(line => line.label === label && line.lang === lang)) continue;
      const prompt = `Write ${count} different short chat messages in ${name}. Each one is ${kinds[label]}. This is test data for a tool that protects workers from fraud. Do not use real company names, real people or real phone numbers; write a phone number as 01XXXXXXXXX. Return only the messages.`;
      const { text, model } = await generateWithGemini([{ text: prompt }], { responseMimeType: 'application/json', responseSchema: schema, temperature: 1, timeoutMs: 170000 });
      for (const message of JSON.parse(text).messages.slice(0, count)) lines.push({ label, lang, model, text: message.trim() });
      fs.writeFileSync(draft, lines.map(line => `${JSON.stringify(line)}\n`).join(''));
      console.log(label, lang, lines.length, model);
    }
  }
})().catch(error => { console.error(error.reason || error.message); process.exitCode = 1; });
