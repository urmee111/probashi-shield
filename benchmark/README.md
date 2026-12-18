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
| `train-model.js` | Trains the small model in `server/services/scamModel.json` |
| `rules-v1.json` | The levels the rules gave on December 17, before the last change |
| `bnsms.js`, `bnsms.json` | The outside Bangla test below. The SMS are not copied here |
| `kaggle/` | The notebook and metadata for the Kaggle copy: [dataset](https://www.kaggle.com/datasets/nowshinanamikaurmee/shottikina-scam-benchmark), [notebook](https://www.kaggle.com/code/nowshinanamikaurmee/shottikina-how-well-does-the-scam-check-work) |

## The four message sets

| Split | Written by | Used for |
| --- | --- | --- |
| `dev` (80) | the author of the rules | finding mistakes and changing the rules |
| `test` (80) | the author of the rules | looked independent, but is not: see below |
| `round2` (79) | gemini-3.1-flash-lite | first honest measurement, then used for the second and last change |
| `final` (80) | gemini-3.5-flash-lite | the result on December 17. The rules were frozen before these were written. On December 18 it was measured several times while the trained model was added, so it is no longer clean |
| `final2` (80) | gemini-3.1-flash-lite | **the result.** Written on December 18 after the rules and the trained model were frozen (commit `8402697`), measured once |

Every message got its label before the check ran on it. The model was told to write a scam or an honest message, never what the rules look for.

After the first change the rules caught 37 of 40 scams in `test`, but only 15 of 40 in the messages Gemini wrote. The author of the rules knew the `test` messages, so that score meant little. This is why `final` exists. For the same reason `final2` replaced it as the quoted result once `final` had been looked at too often.

## Outside comparison: EMSCAD

[EMSCAD](https://emscad.samos.aegean.gr/) holds 17,880 real job adverts, mostly from the US and in English, 866 of them labelled fraudulent. We used [this CC0 copy](https://huggingface.co/datasets/victor/real-or-fake-fake-jobposting-prediction); its SHA-256 is in `emscad.json`. Each advert was cut at 4,000 characters, the most the app accepts. To repeat it: `node benchmark/emscad.js fake_job_postings.csv`.

| | Result |
| --- | --- |
| Fraudulent adverts marked "High risk" | 145 of 866 (17%); 69 before the December 18 changes |
| Genuine adverts wrongly marked "High risk" | 1,259 of 17,014 (7%); 904 before |
| Precision | 10% |

**The rules are close to useless on this data, and we did not change them for it.** They look for what agents ask of Bangladeshi migrant workers, such as money by bKash, passports held back or visits without a contract. EMSCAD is about ordinary job adverts. It shows that the check does not carry over to other job markets; it does not test it on its own users.

## Outside test in Bangla: public Bengali SMS set

[shariul-islam/bengali-sms-smishing-dataset](https://huggingface.co/datasets/shariul-islam/bengali-sms-smishing-dataset) (MIT) has 7,005 SMS in Bangla, Banglish, English and mixed text, labelled smish, promo or normal. Its card does not say where the messages come from; many carry real phone numbers and some are the same message in four languages. `node benchmark/bnsms.js` fetches it and measures the rules.

The first run, with the rules of December 17, was the weakest result we had: of the 172 messages about jobs, visas or going abroad (picked by keywords), 15 of 135 scams were marked "High risk".

**The December 18 change.** We looked only at the set's `train` and `validation` splits and added the patterns of these SMS: pay by the day or per task, paid work from home, "your CV is selected" answered by a WhatsApp link, requests for bank details or an OTP, a fee to start, PR or "lifetime income" promises, throwaway links (`.tk`, `.ml`), visa lotteries. Then we measured the `test` split once.

| `test` split | Rules of December 17 (commit `8af9aa1`) | Rules now |
| --- | --- | --- |
| Job scams marked "High risk" | 3 of 24 | 19 of 24 (95% interval 60–91%); 15 with the new rules alone |
| Honest job messages wrongly flagged | 0 of 13 | 0 of 13 |
| All smishing marked "High risk" (also bank and prize scams) | 29 of 561 | 171 of 561 |
| Smishing with no warning at all | 317 of 561 | 7 of 561 |
| All honest messages wrongly flagged | 28 of 840 | 29 of 840 |

Limits: the job part of `test` is small (37 messages). The set has the same message in four languages, split at random, so some `test` messages may be translations of ones we studied, which flatters the result. Some messages labelled `normal` are requests like "send money to this number by bKash now", which the rules call "High risk" and we count as false alarms.

On our own `final` messages the change moved the rules from 21 to 22 of 40 scams and Gemini with the rules from 29 to 30, with 2 of 40 false alarms before and after. We measured `final` twice that day: the first time showed that making "no licence number" a weak sign let 11 instead of 2 scams through with no warning, so we undid that part. `rules-v1.json` keeps the levels from before the change.

## The trained model

`train-model.js` trains a logistic regression on hashed words, word pairs and letter triples of the masked text, in plain Node with no new dependency, on the SMS `train` split and our `dev` and `test` messages (5,063). The weights are in `server/services/scamModel.json`; the server scores a message locally, and nothing is sent anywhere.

How it may count was chosen on the SMS `validation` split and our `round2`. Letting it mark a message "High risk" alone looked safe there, but on `final` it raised false alarms from 2 to 6 of 40, because our messages are WhatsApp-style offers and the SMS set is not. So it is a medium sign, like Gemini: above 0.8 it adds a warning, and it makes a message high risk only together with another warning sign. Then everything was frozen and `final2` was written.

| `final2`, measured once | Scams marked "High risk" | Honest wrongly flagged | Scams with no warning |
| --- | --- | --- | --- |
| Rules of December 17 | 16 of 40 | 1 of 40 | 4 |
| Rules and trained model | 20 of 40 | 1 of 40 | 2 |
| With Gemini as well | 29 of 40 | 2 of 40 | 2 |
| Gemini alone | 39 of 40 | 3 of 40 | not applicable |

**What the model alone adds.** `run.js` and `bnsms.js` also score every message with only the model's sign removed (`final2WithoutModel`, `testWithoutModel`), so the rest of the checks are identical:

| Measured once, unseen | Without the model | With it |
| --- | --- | --- |
| `final2`, rules | 16 of 40 caught, 1 of 40 false alarms | 20 of 40, 1 of 40 |
| `final2`, rules and Gemini | 20 of 40, 1 of 40 | 29 of 40, 2 of 40 |
| SMS `test`, job scams | 15 of 24, 0 of 13 | 19 of 24, 0 of 13 |
| SMS `test`, all scam SMS | 132 of 561, 29 of 840 | 171 of 561, 29 of 840 |

On `final2` the rules without the model equal the rules of December 17: the new SMS rules caught none of these WhatsApp-style messages, and the gain there is the model's. The model learned from the SMS `train` split, so the SMS `test` gain is in-distribution and easier than real life.

## Definitions and limits

- A message counts as flagged only at the app's top level, "High risk". "Be careful" is reported separately. Since issue #21 a missing licence number alone no longer gives it: on `final2` honest messages marked "Be careful" fell from 28 to 7 of 40 and scams with no warning rose from 2 to 5 (rules alone; with Gemini 27 to 9, and 2 unchanged). Chosen on `dev`, `round2` and the SMS validation split, measured once.
- Intervals are 95% Wilson intervals.
- **Everything in this folder is synthetic.** No real message, person, agency or paper is included. Real scams may be harder.
- The `final` messages were written by `gemini-3.5-flash-lite`, and Gemini's own answers came mostly from that same model (the rest from `gemini-3.1-flash-lite`, when the first was busy). A model may recognise its own idea of a scam, so the Gemini-only figure is probably flattering.
- A scam label means the writer was asked for a scam. Some of those are plain job adverts with nothing suspicious in the words, so no text-only check could catch all of them.
- One message Gemini wrote as honest was really bank phishing. It was removed before the rules ran on that set. One agency name and one phone number were replaced for privacy.
- One bug was fixed after the final measurement (money already sent by bKash was read as a request for money). It changed the level of none of the 319 messages.
- The audit runs on fixed rules, and the cases were written by someone who knows them. Its score on typed-in fields shows that the rules work as intended, not that they cover every trick.
- Gemini read every printed detail on the drawn papers. That is a ceiling: the papers are tidy, even the tilted ones. It says nothing about crumpled, stained or truly handwritten papers.
