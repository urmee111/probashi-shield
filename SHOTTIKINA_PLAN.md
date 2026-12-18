# সত্যি কিনা (ShottiKina): উন্নয়ন পরিকল্পনা

**নতুন নাম:** সত্যি কিনা · ShottiKina
**ট্যাগলাইন:** টাকা দেওয়ার আগে যাচাই, যাত্রার শেষ পর্যন্ত পাশে।
**জমা দেওয়ার শেষ দিন:** ২৫ ডিসেম্বর ২০২৬ (GenHacks Open)

> এই ফাইলের Phase নম্বর [IMPROVEMENT_PLAN.md](IMPROVEMENT_PLAN.md)-এর Phase নম্বর থেকে আলাদা। ওই প্ল্যানের Phase 4 আর Phase 5-এর যেসব কাজ এখানে নেওয়া হয়েছে, সেগুলোর পাশে "(পুরোনো Phase X)" লেখা আছে। কাজের নিয়ম আগের মতোই: প্রতিটা Phase নিজের branch-এ হবে, PR থাকবে, আর অনুমতি ছাড়া merge বা deploy হবে না।

---

## কেন এই পরিকল্পনা

একই নামে আর একই বিষয়ে আরেকটা সাইট আগে থেকে আছে ([probashishield.com](https://www.probashishield.com/))। ওই সাইট লগইন ছাড়াই খোলে, বাংলায় শুরু হয়, আর সরকারি সাইটের লিংক হাতের কাছে রাখে। তবে ওরা শুধু নম্বরের ফরম্যাট চেক করে, আর ওদের রিপোর্ট কেউ যাচাই করে না। এই বাজারে অন্যরা কী করে:

| প্ল্যাটফর্ম | কী করে |
|---|---|
| Ami Probashi (সরকার) | BMET রেজিস্ট্রেশন, ট্রেনিং, ক্লিয়ারেন্স কার্ড, চাকরি খোঁজা |
| BMET Online Complaint Module | অফিসিয়াল অভিযোগ জমা আর মামলার অগ্রগতি দেখা |
| BdeshJaatra (IOM) | নিরাপদ অভিবাসনের তথ্য |
| SafeStep (RMMRU, Winrock) | দালালের মুখের প্রতিশ্রুতি রেকর্ড করা |
| ScamCheck (সরকার, ২০২৫) | সন্দেহজনক লিংক চেক করে, কিন্তু বাংলায় নেই আর অভিবাসনের জন্য বানানো না |

**ফাঁকটা হলো:** টাকা দেওয়ার আগে কাগজ নিজে যাচাই করে দেয়, প্রমাণ রেখে দেয়, আর সমস্যা মেটা পর্যন্ত পাশে থাকে, এমন কোনো প্ল্যাটফর্ম নেই।

**আমাদের পরিচয়:** অন্যরা বলে কোথায় যাচাই করবেন। সত্যি কিনা নিজে যাচাই করে দেয়, প্রমাণ রেখে দেয়, আর সমাধান না হওয়া পর্যন্ত পাশে থাকে।

**নাম যাচাই:** ১৪ ডিসেম্বর ওয়েবে খুঁজে "সত্যি কিনা" বা "ShottiKina" নামে কোনো অ্যাপ বা সাইট পাইনি। ডোমেইন আর ট্রেডমার্ক এখনও দেখা হয়নি, সেটা Phase 1-এর কাজ।

---

## অগ্রগতি

| Phase | কাজ | জমার আগে লাগবে? | অবস্থা |
|---|---|---|---|
| 1 | নাম বদল | হ্যাঁ | PR #13 merge হয়েছে (১৪ ডিসেম্বর); ShottiKina বানান আর বাকি নাম বদল PR #14-এ merge হয়েছে, migration চালানো হয়েছে; ট্রেডমার্ক খোঁজা বাকি (মালিক) |
| 2 | লগইন ছাড়া ব্যবহার | হ্যাঁ | শেষ: PR #15 merge হয়ে লাইভ (১৪ ডিসেম্বর); চেক গোনার টেবিলের production migration মালিক চালিয়েছেন (১৪ ডিসেম্বর) |
| 3 | বাংলা প্রথমে, Google-এ খুঁজে পাওয়া, মোবাইল | হ্যাঁ | PR #16 merge হয়ে লাইভ (১৪ ডিসেম্বর), শেষ। Lighthouse (১৫ ডিসেম্বর, মোবাইল, হোম পেজ): SEO ১০০, Accessibility ১০০, Best Practices ১০০; Performance ৪০, প্রথম লেখা আসতে ৯ সেকেন্ড, Phase 4-এর শুরুতে ঠিক করা হবে |
| 4 | সরকারি লিংক আর অফলাইন সহায়তা | হ্যাঁ | শেষ, লাইভ (১৫ ডিসেম্বর, PR #17; CI সবুজ; লাইভ হোমে Lighthouse Performance ৪০ → ৬৮) |
| 5 | নতুন ফিচার, যা অন্য কারো নেই | A, D, E আর F হ্যাঁ, B আর C সময় থাকলে | A, D, E, F শেষ, লাইভ (১৫ ডিসেম্বর, PR #18; CI সবুজ; migration মালিক চালিয়েছেন)। লাইভে একটা প্রতিশ্রুতি সেভ করে দেখা বাকি (মালিক)। B আর C শুরু হয়নি |
| 6 | প্রমাণ আর বিশ্বাসযোগ্যতা | হ্যাঁ (বাদ দেওয়া যাবে না) | প্রায় শেষ (১৮ ডিসেম্বর): PR #19 merge হয়ে লাইভ (নতুন rule, ছোট শেখানো model, নতুন ৮০টা মেসেজে একবার মাপা `final2`); Kaggle-এ dataset আর notebook public। বাকি: Devpost-এ Kaggle লিংক (জমার সময়) |
| জমা | ভিডিও, Devpost, জমা দেওয়া ([IMPROVEMENT_PLAN Phase 6](IMPROVEMENT_PLAN.md)) | হ্যাঁ | শুরু হয়নি |
| 7 | হ্যাকাথনের পরে | না | — |

**কাজের ক্রম (১৪ ডিসেম্বর মালিক ঠিক করেছেন):** এই প্ল্যানের Phase 1 থেকে 6 ক্রমানুসারে, তারপর IMPROVEMENT_PLAN-এর Phase 6 (জমা দেওয়া)। IMPROVEMENT_PLAN-এর Phase 4 আর 5-এর কাজ এখানকার Phase 4, 5 আর 6-এর ভেতরে হবে।

---

## Phase 1: নাম বদল (Rebrand)

**যা বদলাবে (modify):**
- [x] [client/src/components/Brand.jsx](client/src/components/Brand.jsx): "ProbashiShield / প্রবাসী শিল্ড" বদলে "সত্যি কিনা / ShottiKina"
- [x] লোগো: ঢালের ছবি (`ShieldMark`) বদলে নতুন চিহ্ন, যেমন ম্যাগনিফায়ারের ভেতরে প্রশ্নবোধক বা টিক চিহ্ন। নতুন চিহ্ন দিয়ে [client/public/favicon.svg](client/public/favicon.svg)-ও বদলাতে হবে *(সোনালি ম্যাগনিফায়ারের ভেতরে টিক চিহ্ন, `BrandMark`। আগের favicon-টা Vite-এর নিজের লোগো ছিল)*
- [x] [client/src/components/AppNavbar.jsx](client/src/components/AppNavbar.jsx): `aria-label`
- [x] [client/src/i18n/en.js](client/src/i18n/en.js) আর [client/src/i18n/bn.js](client/src/i18n/bn.js): `login.welcome`
- [x] [client/src/i18n/safety.js](client/src/i18n/safety.js): যে চারটা বাক্যে নাম আছে (`publicRiskHint`, `localCase`, `representIntro`, `representQueueIntro`)
- [x] [client/src/pages/ComplaintsPage.jsx](client/src/pages/ComplaintsPage.jsx): ডাউনলোড ফাইলের শিরোনাম আর নাম (`ShottiKina-<tracking>.txt`)
- [x] [client/index.html](client/index.html): `<title>` আর meta description (বাংলা অংশ Phase 3-এ)
- [x] [server/index.js](server/index.js): log বার্তা। [server/services/raimsRegistry.js](server/services/raimsRegistry.js): `USER_AGENT`। [server/services/ragAssistant.js](server/services/ragAssistant.js): উৎসের নাম আর উত্তরের লেখা
- [x] [server/routes/agencyAccounts.js](server/routes/agencyAccounts.js): কমেন্ট
- [x] ডকুমেন্টেশন: README, HACKATHON_SUBMISSION, DEPLOYMENT_RUNBOOK, docs/VIDEO_SCRIPT, docs/ProbashiShield-Documentation (html আর pdf) *(`docs/` Git-এ রাখা হয় না, তাই নতুন `ShottiKina-Documentation.html` আর `.pdf` শুধু এই কম্পিউটারে আছে। পুরোনো দুটো ফাইল মুছিনি)*
- [x] README আর জমা দেওয়ার লেখায় এক লাইনে বলা: "probashishield.com-এর সাথে এই প্রজেক্টের কোনো সম্পর্ক নেই"

**১৪ ডিসেম্বর মালিক বললেন "যতটুকু নিরাপদে করা যায়, সব জায়গায় ShottiKina":**
- [x] ইংরেজি বানান সব জায়গায় **ShottiKina**। login পেজে বড় করে **SHOTTI KINA**, নিচে সত্যি কিনা
- [x] GitHub repo: `urmee111/probashi-shield` থেকে `urmee111/shottikina`। পুরোনো লিংক GitHub নিজেই নতুনটায় পাঠিয়ে দেয়
- [x] থিমের `localStorage` key এখন `shottikina_theme`। পুরোনো `probashishield_theme` একবার পড়া হয়, তাই কারো সেটিং হারায় না
- [x] JWT issuer এখন `shottikina`। পুরোনো `probashi-shield` token-ও চলে, তাই deploy-এর সময় কেউ লগআউট হন না। token-এর মেয়াদ ১ ঘণ্টা, তাই deploy-এর এক দিন পরে পুরোনোটা সরিয়ে ফেলা যায় *(১৭ ডিসেম্বর সরানো হয়েছে)*
- [x] seed data আর production-এর corridor সারিতে "ProbashiShield proposal" লেখা বদলে "ShottiKina proposal" (safety.sql-এ একটা idempotent UPDATE)। **এতে migration ফাইল বদলেছে, তাই merge-এর আগে production migration আবার চালাতে হবে**
- [x] Vercel project-এর নাম `shottikina`, নতুন ঠিকানা `shottikina.vercel.app`, আর Render-এর `CLIENT_ORIGINS`-এ সেটা যোগ করা হয়েছে (মালিক, ১৪ ডিসেম্বর)। হ্যাকাথনের জন্য একটাই লাইভ ঠিকানা রাখতে মালিক পুরোনো `probashi-shield-two.vercel.app` সরিয়ে দিচ্ছেন। README, জমার লেখা আর GitHub-এর Website ঘরেও এখন নতুন ঠিকানা
- [ ] Render-এর API ঠিকানা (`probashi-shield.onrender.com`) Render-এ বদলানো যায় না, শুধু নতুন service বানিয়ে বা নিজের ডোমেইন দিয়ে বদলানো যায়। ব্যবহারকারীরা এটা দেখেন না, তাই আপাতত থাকছে

**যা বদলাবে না (নিরাপদ নয়):**
- ডেটাবেস schema `probashi_shield` আর `probashi_app` role। প্রতিটা query-তে এই নাম আছে। বদলালে migration আর deploy-এর মাঝের কয়েক মিনিট লাইভ সাইট বন্ধ থাকবে
- `TOKEN_KEY` (`ps_token`) আর `USER_KEY` (`ps_user`)। এগুলোতে পুরোনো নাম নেই, আর বদলালে সবাই লগআউট হয়ে যাবেন
- নভেম্বরের production fixture ([server/test/fixtures/production-2026-11-seed.sql](server/test/fixtures/production-2026-11-seed.sql))। এটা পুরোনো অবস্থার রেকর্ড, migration test এটা থেকে upgrade করে দেখে
- `client/e2e-dist/` (build output, নিজে থেকেই নতুন করে তৈরি হয়)
- এই কম্পিউটারের ফোল্ডারের নাম। VS Code আর Claude-এর memory এই path-এ বাঁধা
- সহায়কের নাম "প্রবাসী সহায়ক · Probashi Sahayak"। এটা ব্র্যান্ডের নাম না

**অন্যান্য কাজ:**
- [x] ডোমেইন পাওয়া যায় কিনা দেখা: shottikina.com / .app / .org *(১৪ ডিসেম্বর RDAP-এ তিনটাই নিবন্ধিত নয় দেখাচ্ছে, অর্থাৎ খালি মনে হয়। কেনার আগে আবার দেখতে হবে)*
- [ ] বাংলাদেশে ট্রেডমার্কের তালিকায় নামটা খোঁজা (DPDT) *(মালিকের কাজ: DPDT-র অনলাইনে খোঁজার মতো কোনো তালিকা আমি পাইনি)*

**কাজ শেষ ধরা হবে যখন:** `grep -ri "probashi ?shield\|প্রবাসী শিল্ড"` চালালে শুধু উপরের "যা বদলাবে না" তালিকার জিনিস আসে, আর সব test পাস করে।

---

## Phase 2: লগইন ছাড়া ব্যবহার (Public access)

এটাই probashishield.com-এর থেকে আমাদের সবচেয়ে বড় পিছিয়ে থাকা। এখন কেউ সাইটে এলেই লগইন পেজ দেখে ([client/src/App.jsx:27](client/src/App.jsx#L27))।

**লগইন ছাড়া যা খোলা থাকবে:** Scam check, RL নম্বর যাচাই, এজেন্সির তালিকা (Directory), দেশভিত্তিক গাইড (Phase 4)।
**লগইন লাগবে যেগুলোতে:** Forensics, Journey, Complaint, Sharing, Profile, Admin।

**Client (modify):**
- [x] `App.jsx`: লগইন না থাকলে public route গুলো খুলবে। protected route-এ গেলে `/login`-এ নিয়ে যাবে, আর লগইনের পর আগের পেজে ফিরিয়ে আনবে
- [x] Public navbar: যাচাই, এজেন্সি, গাইড, লগইন *(গাইড পেজ Phase 4-এ তৈরি হবে, তখন তার লিংক যোগ হবে)*
- [x] হোম পেজ (`/`): এক লাইনে পরিচয়, তারপর সাথে সাথে "বিজ্ঞাপন বা মেসেজ পেস্ট করুন" আর "RL নম্বর দিন" এর বাক্স

**Server (modify):**
- [x] [server/routes/scam.js](server/routes/scam.js): এখন `authenticate` বাধ্যতামূলক, আর rate limit `req.user.id` দিয়ে গোনা হয়। লগইন না থাকলেও চালানো যাবে, তখন rate limit IP দিয়ে হবে আর লগইন করা ব্যবহারকারীর চেয়ে কম থাকবে। ইনপুট যাচাই আর নম্বর লুকানো (masking) আগের মতোই থাকবে *(১৪ ডিসেম্বর: লগইন ছাড়া IP প্রতি মিনিটে ১০ বার, লগইন করলে ৩০ বার। Gemini শুধু লগইন করলে, যাতে AI quota বাইরের কেউ শেষ করতে না পারে)*
- [x] Directory-র API (`/api/directory/agencies`, `/licences/:licenceNo`) আগে থেকেই খোলা। শুধু UI-তে খুলে দিতে হবে
- [x] লগইন ছাড়া করা চেক ডেটাবেসে ব্যক্তির নামে রাখা হবে না, শুধু মোট সংখ্যা রাখা হবে *(নতুন টেবিল `public_check_counts`: দিন, ধরন, ফল আর সংখ্যা। **production migration লাগবে**; টেবিল না থাকলেও চেক চলে, শুধু গোনা হয় না)*

**Test (add):**
- [x] API test: লগইন ছাড়া scam check কাজ করে, IP অনুযায়ী rate limit-এ 429 আসে, protected API-তে 401 আসে *(`server/test/publicAccess.test.js`)*
- [x] e2e test (`client/e2e/public.spec.js`, CI-তে ডেস্কটপ আর মোবাইলে পাস): লগইন না করে RL যাচাই করা যায়, Journey-তে গেলে লগইন পেজে নিয়ে যায়

**কাজ শেষ ধরা হবে যখন:** নতুন একজন ব্যবহারকারী লগইন না করেই ১০ সেকেন্ডের মধ্যে প্রথম যাচাইয়ের ফল দেখতে পান।

---

## Phase 3: বাংলা প্রথমে, Google-এ খুঁজে পাওয়া, মোবাইল

**Modify:**
- [x] [client/src/i18n/index.jsx:13](client/src/i18n/index.jsx#L13): শুরুর ভাষা হবে বাংলা। কেউ নিজে ইংরেজি বেছে নিলে সেটাই মনে রাখা হবে। এখন ফোনের ভাষা দেখে ঠিক হয়, তাই বেশিরভাগ শ্রমিক ইংরেজি দেখেন *(আগের কোড না বাছলেও ভাষা সেভ করত, তাই নতুন key `ps_lang_choice`-এ শুধু নিজে বাছা ভাষা থাকে। আগে যাঁরা ইংরেজি বেছেছিলেন, তাঁদের একবার আবার বাছতে হবে)*
- [x] ভাষা বদলালে `document.documentElement.lang`-ও বদলাতে হবে (screen reader আর Google-এর জন্য দরকার)
- [x] [client/index.html](client/index.html): `lang="bn"`, বাংলায় meta description, Open Graph tag (Facebook বা WhatsApp-এ লিংক শেয়ার করলে প্রিভিউ দেখানোর জন্য)
- [x] `index.html`-এর `#root`-এর ভেতরে আসল বাংলা লেখা রাখা (শিরোনাম, কী করে, তিনটা ধাপ)। React চালু হলে এটা নিজে থেকেই সরে যায়। এতে নতুন dependency ছাড়াই Google লেখাগুলো পড়তে পারে

**Add:**
- [x] মোবাইলে নিচে tab bar: যাচাই · এজেন্সি · গাইড · আমার যাত্রা *(গাইড ট্যাব Phase 4-এ, পেজটা তৈরি হলে। nominee-র শেষ ট্যাব "শেয়ার করা যাত্রা"। admin, caseworker আর এজেন্সির জন্য বার নেই)*
- [x] `robots.txt` আর `sitemap.xml` (public পেজগুলোর জন্য)

**ইতিমধ্যে আছে (কিছু করতে হবে না):** বাংলা ফন্ট (`Noto Sans Bengali Variable`, [client/src/index.css:10](client/src/index.css#L10))।

**কাজ শেষ ধরা হবে যখন:** ইংরেজিতে সেট করা ফোনেও সাইট বাংলায় খোলে, Lighthouse-এর SEO আর Accessibility স্কোর ৯০-এর বেশি হয়, আর ৩৬০px চওড়া স্ক্রিনেও কিছু ভাঙে না। *(১৪ ডিসেম্বর নকল API দিয়ে Chrome-এ: ইংরেজি ফোনেও বাংলা, public পেজে axe-এ ০ সমস্যা, ৩৬০px-এ কিছু ভাঙেনি। **লাইভ হোম পেজে Lighthouse: SEO ১০০, Accessibility ১০০ (১৫ ডিসেম্বর)**)*

---

## Phase 4: সরকারি লিংক আর অফলাইন সহায়তা

**Add:**
- [x] **দেশভিত্তিক গাইড আর সরকারি লিংক।** BMET-এর এজেন্সি তালিকা, Saudi MOFA visa check, Musaned, Wafid (GCC মেডিকেল), e-Passport, প্রবাস বন্ধু কল সেন্টার, Ami Probashi, BMET-এর online complaint। প্রতিটা লিংকের সাথে থাকবে: `source_url`, কবে শেষবার যাচাই করা হয়েছে, আর বাংলায় ধাপে ধাপে নির্দেশনা। এটা IMPROVEMENT_PLAN Phase 2 Track B-এর "embassy and helpline contacts" কাজের সাথে এক *(১৫ ডিসেম্বর: `/guide` পেজ, তথ্য [client/src/data/officialGuide.js](client/src/data/officialGuide.js)-এ, ৬টা দেশ। প্রতিটা নম্বর আর ঠিকানা সরকারি সাইটে পড়ে নেওয়া। **Ami Probashi রাখা হয়নি:** এটা বেসরকারি অ্যাপ, কোনো সরকারি পেজে লিংক পাইনি। মালয়েশিয়ার ভিসা দেখার public সরকারি পেজ পাইনি, পেজে সেটা বলা আছে। রিয়াদ দূতাবাসের ফ্রি নম্বর (8001000125) শুধু খবরে পেয়েছি, তাই রাখা হয়নি। ই-পাসপোর্ট আর আমিরাতের পেজ স্বয়ংক্রিয়ভাবে পুরো খোলেনি, মালিক একবার খুলে দেখবেন)*
- [x] **অফলাইন safety card** (পুরোনো Phase 4): জরুরি নম্বর আর দূতাবাসের তথ্য, ইন্টারনেট ছাড়াও দেখা যাবে (PWA cache), প্রিন্টও করা যাবে *(`client/public/sw.js`, নতুন dependency ছাড়া। শুধু অ্যাপের নিজের ফাইল রাখে, কারো তথ্য বা API-র উত্তর রাখে না)*
- [x] Scam check বা RL যাচাইয়ের ফলাফলের নিচে "সরকারি সাইটে নিজে মিলিয়ে দেখুন" লিংক

**নিয়ম:** কোনো হটলাইন নম্বর সরকারি সাইট থেকে যাচাই না করে দেখানো হবে না। ব্লগ বা গাইড সাইট থেকে নেওয়া নম্বর চলবে না।

**কাজ শেষ ধরা হবে যখন:** প্রতিটা লিংকের পাশে যাচাইয়ের তারিখ দেখা যায়, আর airplane mode-এও safety card খোলে। *(Chrome-এ সার্ভার আর নেট দুটোই বন্ধ রেখে কার্ড খুলেছে; আসল ফোনে দেখা বাকি)*

**Performance (Phase 3-এর Lighthouse থেকে):** ধীর 4G আর ৪ গুণ ধীর CPU-তে হোম পেজে প্রথম লেখা ২.১ থেকে ১.২ সেকেন্ড, আটকে থাকা প্রায় ২.০ থেকে ১.২ সেকেন্ড, পেজ লাফানো ০.১২৫ থেকে ০.০০২ (নিজের স্ক্রিপ্টে মাপা, Lighthouse না)। লাইভ হলে মালিক আবার Lighthouse মাপবেন।

---

## Phase 5: নতুন ফিচার, যা অন্য কারো নেই

### A. দালালের প্রতিশ্রুতি মিলিয়ে দেখা (সবচেয়ে গুরুত্বপূর্ণ)
দালাল মুখে যা বলেছে (বেতন, ফি, চাকরি, দেশ), শ্রমিক সেটা লিখে বা ভয়েসে রেখে দেবেন, সাথে তারিখ থাকবে। পরে contract বা receipt আপলোড করলে audit নিজে থেকে দেখাবে কোথায় কথার সাথে কাগজ মেলে না। SafeStep শুধু রেকর্ড করে রাখে, মিলিয়ে দেখে না।
- [x] নতুন ডকুমেন্টের ধরন `verbal_promise`: forensics-এর `DOC_TYPES`-এ, server-এর ধরন যাচাইয়ে, আর i18n-এ `doctype.verbal_promise` *(১৫ ডিসেম্বর। Database-এর নিয়মও বদলেছে, তাই merge-এর আগে production migration লাগবে)*
- [x] ভয়েস দিয়ে লেখা: আগের browser speech input (Phase 3-এ বানানো) আবার ব্যবহার হবে *(১৫ ডিসেম্বর। কথা থেকে সংখ্যা নিজে ধরে নেয় না: ভুল শুনলে ভুল প্রমাণ তৈরি হবে, তাই বেতন-ফি শ্রমিক নিজে লেখেন)*
- [x] Audit rule: প্রতিশ্রুতির সাথে কাগজের বেতন, ফি বা দেশ না মিললে সেটা আলাদা finding হিসেবে দেখাবে, decision trace-এও থাকবে *(১৫ ডিসেম্বর। কাগজ মুখের কথার চেয়ে খারাপ হলেই finding; বিদেশি মুদ্রার বেতন শুধু একই মুদ্রায় মেলানো হয়। Rule version v3)*
- [x] Test: প্রতিশ্রুত বেতন ১,৫০০ রিঙ্গিত কিন্তু contract-এ ১,০০০ লেখা থাকলে finding আসে। দুটো মিললে কোনো finding আসে না *(১৫ ডিসেম্বর, `forensicsComparisons.test.js`-এ ৪টা test, ব্রাউজার test-এও একটা ধাপ)*

### B. বিজ্ঞাপনের স্ক্রিনশট যাচাই (সময় থাকলে)
- [x] Scam check-এ স্ক্রিনশট আপলোড করা যাবে, ব্যবহারকারী অনুমতি দিলে। Gemini লেখাটা পড়বে, তারপর আগের rule দিয়ে যাচাই হবে *(১৮ ডিসেম্বর, issue #22: সাইন ইন করলে; পড়া লেখা বক্সে বসে, মানুষ দেখে নিয়ে যাচাই চাপেন। WhatsApp bot-ও একই কোড ব্যবহার করে)*
- [ ] সীমাবদ্ধতা: ছবির ভেতরের নম্বর লুকানো (masking) যায় না। তাই document upload-এর মতোই আগে অনুমতি নিতে হবে, নইলে ব্যবহারকারী লেখাটা নিজে পেস্ট করবেন

### C. Azure দিয়ে বাংলা কণ্ঠ (সময় থাকলে)
- [ ] ফোনে বাংলা ভয়েস না থাকলে Azure Neural TTS-এর `bn-BD` কণ্ঠ (Nabanita বা Pradeep) দিয়ে উত্তর পড়ে শোনানো
- [ ] Server-এ একটা ছোট endpoint থাকবে, key থাকবে `.env`-এ, rate limit থাকবে। কোন লেখা পাঠানো হচ্ছে সেটা আগে masking হবে
- [ ] কথা বলে প্রশ্ন করার (speech-to-text) জন্য browser-এর সেবাই থাকবে, কারণ Azure-এ শুধু `bn-IN` পাওয়া গেছে, `bn-BD` পাওয়া যায়নি

### E. অভিবাসনের ঋণ ঝুঁকি সিমুলেটর (পুরোনো Phase 4, মালিক ১৪ ডিসেম্বর রাখতে বলেছেন)
- [x] ঋণ, সুদ, বেতন আর থাকা-খাওয়ার খরচ দিলে কোন মাসে ঋণ শোধ হবে (break-even) আর ঋণের ফাঁদের সতর্কতা দেখাবে *(১৫ ডিসেম্বর, `/debt`, লগইন লাগে না, হিসাব ফোনেই হয়)*

### F. ব্যক্তিগত নিরাপত্তা টাইমলাইন (পুরোনো Phase 4, মালিক ১৪ ডিসেম্বর রাখতে বলেছেন)
- [x] শ্রমিকের যাত্রার সামনের সময়সীমা, কাগজের মেয়াদ শেষ আর পেমেন্টের ঝুঁকি এক জায়গায় দেখানো *(১৫ ডিসেম্বর, যাত্রা পেজে; ফ্লাইটের আগে মেয়াদ শেষ হলে আলাদা সতর্কতা)*

### D. Evidence pack PDF (পুরোনো Phase 4)
- [x] Finding, decision trace, পেমেন্টের ইতিহাস, প্রযোজ্য সরকারি নিয়ম, আর দালালের প্রতিশ্রুতি বনাম কাগজের তুলনা (ফিচার A) *(১৫ ডিসেম্বর, `/evidence`। ব্রাউজারের "Save as PDF" দিয়ে, তাই বাংলা ঠিক থাকে আর ফাইল ফোনেই থাকে)*
- [x] এমনভাবে সাজানো যাতে BMET-এর online complaint module-এ সরাসরি জমা দেওয়া যায় *(১৫ ডিসেম্বর। BMET-এর লগইনের পরের ফর্ম দেখা যায়নি, তাই কোন ঘরে কী লাগে আর কত বড় ফাইল নেয়, সেটা যাচাই করা বাকি)*

**কাজ শেষ ধরা হবে যখন:** demo ভিডিওতে রহিমের গল্পে দেখানো যায়, দালাল মুখে ১,৫০০ বলেছিল কিন্তু contract-এ ১,০০০, আর সেটা evidence pack-এ চলে এসেছে।

---

## Phase 6: প্রমাণ আর বিশ্বাসযোগ্যতা (বাদ দেওয়া যাবে না)

IMPROVEMENT_PLAN Phase 5-এর সব কাজ এখানেও থাকবে। নতুন যা যোগ হবে:
- [x] **নিজেদের পরীক্ষা (benchmark)।** ৩১৯টা মেসেজ আর ৪০টা কাগজ, সব বানানো, [benchmark/](benchmark/README.md)-এ। *(১৭ ডিসেম্বর। Rule বদলানো বন্ধ করার পর লেখা ৮০টা মেসেজে rule ধরেছে ৪০টার মধ্যে ২১টা, ভুল সতর্কতা ২টা; Gemini সহ ২৯টা, ভুল ২টা। বাস্তব উদাহরণ এখনো নেই, মালিক জোগাড় করলে যোগ হবে)*
- [x] **অনুমতির ছক পরীক্ষা।** ৬৪টা API route, প্রতিটা role, একই role-এর অন্য লোক, আর লগইন ছাড়া *(১৭ ডিসেম্বর, `authorizationMatrix.test.js`)*
- [x] **Kaggle-এ প্রকাশ।** *(১৮ ডিসেম্বর: [dataset](https://www.kaggle.com/datasets/nowshinanamikaurmee/shottikina-scam-benchmark) (CC BY 4.0) আর [notebook](https://www.kaggle.com/code/nowshinanamikaurmee/shottikina-how-well-does-the-scam-check-work) public; notebook Kaggle-এ চলে final2-এর একই সংখ্যা দেয়। README আর HACKATHON_SUBMISSION-এ লিংক আছে)* লেবেল করা benchmark (synthetic আর গোপন তথ্য মুছে ফেলা বাস্তব উদাহরণ) Kaggle dataset হিসেবে, আর ফলাফলের notebook (precision, recall, F1, false positive)। notebook public লিংকে থাকবে
- [x] **বাইরের সাথে তুলনা:** *(১৭ ডিসেম্বর: ১৭,৮৮০টা বিজ্ঞাপনে rule ধরেছে ৮৬৬টার মধ্যে মাত্র ৬৯টা, ভুল সতর্কতা ৯০৪টা। সাইটে আর README-তে লেখা আছে, rule বদলানো হয়নি)* EMSCAD (Kaggle-এর fake job postings dataset)। স্পষ্ট লিখতে হবে যে এটা আমেরিকার ইংরেজি বিজ্ঞাপন, তাই এটা আমাদের আসল পরীক্ষা না, শুধু বাইরের একটা তুলনা
- [x] **"আমরা কীভাবে মাপি" পেজ।** *(১৭ ডিসেম্বর, `/method`; সংখ্যা সরাসরি ফলাফলের ফাইল থেকে আসে, পুরোনো হয়ে গেলে test ফেল করে)* প্রতিটা সংখ্যার উৎস আর সীমাবদ্ধতা লেখা থাকবে। উৎস না জানিয়ে দেওয়া পরিসংখ্যান থেকে আমাদের আলাদা করে এটাই
- [x] সাইটে স্পষ্ট লেখা *(১৭ ডিসেম্বর, প্রতিটা পেজের নিচে)*: "আমরা সরকারি প্রতিষ্ঠান নই। কোনো কাগজকে চূড়ান্তভাবে আসল বা নকল ঘোষণা করি না।"

**কাজ শেষ ধরা হবে যখন:** README আর Devpost থেকে Kaggle notebook-এর লিংক খোলে, আর সব সংখ্যা সেখান থেকে আবার চালিয়ে মেলানো যায়।

---

## Phase 7: হ্যাকাথনের পরে

- [ ] **WhatsApp বা Messenger bot:** প্রতারণা সেখানেই সবচেয়ে বেশি হয়। Meta business verification-এ সময় লাগে, তাই এখনই শুরু করা যাবে না *(১৮ ডিসেম্বর, issue #22: WhatsApp-এর কোড তৈরি, কিন্তু Meta trade licence ছাড়া business verification দেয় না, তাই test অ্যাকাউন্ট আটকে গেছে। একই যাচাই Telegram bot-এ চালু, যার জন্য কোনো যাচাই লাগে না: Render-এ শুধু `TELEGRAM_BOT_TOKEN`, DEPLOYMENT_RUNBOOK §2.8a। WhatsApp #31)*
- [ ] **বিশেষজ্ঞকে প্রশ্ন করা:** RMMRU, BRAC Migration বা WARBE-এর সাথে partnership করে। নেপালের Shuvayatra-য় এই ফিচারই ব্যবহার সবচেয়ে বাড়িয়েছিল
- [ ] **বিদেশে পৌঁছানোর পরের সহায়তা:** মালয়েশিয়া আর সৌদির হেল্পলাইন, বেতন না পেলে কী করবেন
- [ ] **একসাথে প্রতারণার ধরন খোঁজা** (পুরোনো Phase 4): একই ফোন নম্বর বারবার আসছে কিনা, কোন রুটে ফি হঠাৎ বেড়েছে

---

## যা বানাব না

- **চাকরির বাজার:** Ami Probashi আর BdeshJaatra এটা আগেই করে
- **যাচাই ছাড়া খোলা রিভিউ:** ভুয়া রিপোর্ট দিয়ে যে কোনো এজেন্সির নাম নষ্ট করা যায়। আমাদের moderation (দুটো আলাদা অ্যাকাউন্ট আর দুটো আলাদা ফাইল লাগে) আগের মতোই থাকবে
- **সরকারি রেজিস্ট্রেশন নিজে করা:** এর বদলে Ami Probashi-তে লিংক দেব

---

## উৎস

- [Ami Probashi (TBS)](https://www.tbsnews.net/bangladesh/ami-probashi-app-empowers-migrant-workers-saving-time-costs-ceo-845276) · [BMET complaint module (Prothom Alo)](https://en.prothomalo.com/bangladesh/tf29nqrz54) · [BdeshJaatra (TBS)](https://www.tbsnews.net/node/163552) · [SafeStep (Daily Star)](https://www.thedailystar.net/city/news/one-stop-info-service-migrant-workers-2001921)
- [Digital recruitment scams, ScamCheck (Global Voices)](https://globalvoices.org/2025/11/30/when-dreams-meet-digital-recruitment-scams-bangladeshi-workers-in-crisis/) · [Shuvayatra (Asia Foundation)](https://asiafoundation.org/wp-content/uploads/2016/08/The-Safe-Migration-App.pdf) · [Recruitment Advisor (ILO)](https://www.ilo.org/resource/news/new-online-ratings-help-migrant-workers-avoid-unscrupulous-recruiters)
- [Azure Speech language support](https://learn.microsoft.com/azure/ai-services/speech-service/language-support?tabs=tts) · [EMSCAD on Kaggle](https://baselight.app/u/kaggle/dataset/shivamb_real_or_fake_fake_jobposting_prediction)
