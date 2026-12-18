# ShottiKina benchmark

Labelled test data for recruitment-scam checks aimed at Bangladeshi migrant workers, and the code that measures ShottiKina on it. The results are shown on the site at [/method](https://shottikina.vercel.app/method).

```sh
cd server && npm ci && cd ..
node benchmark/run.js        # recomputes every number from the saved Gemini answers; no key or network needed
node benchmark/run.js --ai   # also asks Gemini for any answer that is missing (needs GEMINI_API_KEY in server/.env)
```

A server test recomputes the numbers on every push and fails if the published ones differ.

| File | What it is |
| --- | --- |
| `messages.jsonl` | 319 messages: `id`, `split`, `label` (scam or legit), `lang` (bn, banglish, en), `category`, `source`, `text` |
| `documents.json`, `documents/` | 40 drawn papers in 20 cases: what each paper says, and the warnings the case deserves |
| `reference.json` | The fictional agency directory and demo fee rules the labels assume |
| `baseline.json` | What the rules answered before any of them was changed |
| `ai-answers.json` | Gemini's raw answers, saved so that the run can be repeated |
| `predictions.csv`, `results.json` | Output of `run.js` |
| `generate.js`, `make-documents.js` | How the Gemini-written messages and the papers were made |
| `emscad.js`, `emscad.json` | The outside comparison below. The adverts are not copied here |
| `bnsms.js`, `bnsms.json` | The outside Bangla test below. The SMS are not copied here |
| `kaggle/` | The notebook for the Kaggle copy |

## The four message sets

| Split | Written by | Used for |
| --- | --- | --- |
| `dev` (80) | the author of the rules | finding mistakes and changing the rules |
| `test` (80) | the author of the rules | looked independent, but is not: see below |
| `round2` (79) | gemini-3.1-flash-lite | first honest measurement, then used for the second and last change |
| `final` (80) | gemini-3.5-flash-lite | **the result.** The rules were frozen before these were written, and measured once |

Every message got its label before the check ran on it. The model was told to write a scam or an honest message, never what the rules look for.

After the first change the rules caught 37 of 40 scams in `test`, but only 15 of 40 in the messages Gemini wrote. The author of the rules knew the `test` messages, so that score meant little. This is why `final` exists and why only `final` is quoted as the result.

## Outside comparison: EMSCAD

[EMSCAD](https://emscad.samos.aegean.gr/) holds 17,880 real job adverts, mostly from the US and in English, 866 of them labelled fraudulent. We used [this CC0 copy](https://huggingface.co/datasets/victor/real-or-fake-fake-jobposting-prediction); its SHA-256 is in `emscad.json`. Each advert was cut at 4,000 characters, the most the app accepts. To repeat it: `node benchmark/emscad.js fake_job_postings.csv`.

| | Result |
| --- | --- |
| Fraudulent adverts marked "High risk" | 69 of 866 (8%, 95% interval 6–10%) |
| Genuine adverts wrongly marked "High risk" | 904 of 17,014 (5%) |
| Precision, F1 | 7%, 0.08 |

**The rules are close to useless on this data, and we did not change them for it.** They look for what agents ask of Bangladeshi migrant workers, such as money by bKash, passports held back or visits without a contract. EMSCAD is about ordinary job adverts. It shows that the check does not carry over to other job markets; it does not test it on its own users.

## Outside test in Bangla: public Bengali SMS set

[shariul-islam/bengali-sms-smishing-dataset](https://huggingface.co/datasets/shariul-islam/bengali-sms-smishing-dataset) (MIT) has 7,005 SMS in Bangla, Banglish, English and mixed text, labelled smish, promo or normal. Its card does not say where the messages come from; many carry real phone numbers and some are the same message in four languages. `node benchmark/bnsms.js` fetches it and measures the rules.

On the 172 messages about jobs, visas or going abroad (picked by keywords), the rules marked 15 of 135 scams "High risk" and 0 of 37 honest messages. But they marked 130 of the scams and 36 of the honest messages at least "Be careful", so that level hardly tells the two apart. This is the weakest result we have, and the next change to the rules is aimed at it.

## Definitions and limits

- A message counts as flagged only at the app's top level, "High risk". "Be careful" is reported separately and is common on honest messages too.
- Intervals are 95% Wilson intervals.
- **Everything in this folder is synthetic.** No real message, person, agency or paper is included. Real scams may be harder.
- The `final` messages were written by `gemini-3.5-flash-lite`, and Gemini's own answers came mostly from that same model (the rest from `gemini-3.1-flash-lite`, when the first was busy). A model may recognise its own idea of a scam, so the Gemini-only figure is probably flattering.
- A scam label means the writer was asked for a scam. Some of those are plain job adverts with nothing suspicious in the words, so no text-only check could catch all of them.
- One message Gemini wrote as honest was really bank phishing. It was removed before the rules ran on that set. One agency name and one phone number were replaced for privacy.
- One bug was fixed after the final measurement (money already sent by bKash was read as a request for money). It changed the level of none of the 319 messages.
- The audit runs on fixed rules, and the cases were written by someone who knows them. Its score on typed-in fields shows that the rules work as intended, not that they cover every trick.
- Gemini read every printed detail on the drawn papers. That is a ceiling: the papers are tidy, even the tilted ones. It says nothing about crumpled, stained or truly handwritten papers.
