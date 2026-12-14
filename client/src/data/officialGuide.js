// Official links and contacts for the guide and the offline safety card.
// Rule: an entry goes in only after its number or address was read on `source`, an official site, on `checked`.
// Never copy one from a news report, blog or search result. Officers' personal mobile numbers are left out.
// Text pairs are [English, Bangla].

export const HOTLINES = {
  source: 'https://probashi.gov.bd/',
  checked: '2026-12-15',
  numbers: [
    { label: ['From Bangladesh, free', 'বাংলাদেশ থেকে, ফ্রি'], number: '16135' },
    { label: ['From abroad', 'বিদেশ থেকে'], number: '+880 9610 102030' },
  ],
};

export const REGISTRY = {
  id: 'registry',
  url: 'https://raims.oep.gov.bd/agencies',
  source: 'https://bmet.gov.bd/',
  checked: '2026-12-15',
  title: ['Is the agency licensed? BMET list', 'এজেন্সির লাইসেন্স আছে কিনা: BMET-এর তালিকা'],
  steps: [
    ['Type the RL number or the agency name in the Search box.', 'Search ঘরে RL নম্বর বা এজেন্সির নাম লিখুন।'],
    ['License Status must say Active, and the validity date must not have passed.', 'License Status-এ Active লেখা থাকতে হবে, আর মেয়াদের তারিখ পার হওয়া চলবে না।'],
    ['The name must match the one on your receipt or contract.', 'রসিদ বা চুক্তিতে লেখা নামের সাথে নামটা মিলিয়ে নিন।'],
  ],
};

// Useful whatever the destination.
export const GENERAL_LINKS = [
  REGISTRY,
  {
    id: 'complaint',
    url: 'https://employee.oep.gov.bd/employee/login-with-otp',
    source: 'https://bmet.gov.bd/',
    checked: '2026-12-15',
    title: ['Complain to the government: BMET online complaint', 'সরকারের কাছে অভিযোগ: BMET-এর অনলাইন অভিযোগ'],
    steps: [
      ['Keep photos of receipts, chats and the contract ready.', 'রসিদ, চ্যাট আর চুক্তির ছবি হাতের কাছে রাখুন।'],
      ['Sign in with your mobile number and the OTP sent to it. Never tell anyone the OTP.', 'মোবাইল নম্বর দিয়ে লগইন করুন, ফোনে একটা ওটিপি আসবে। ওটিপি কাউকে বলবেন না।'],
      ['If you are stuck, call 16135.', 'আটকে গেলে ১৬১৩৫-এ ফোন করুন।'],
    ],
  },
  {
    id: 'passport',
    url: 'https://www.epassport.gov.bd/',
    source: 'https://dip.gov.bd/',
    checked: '2026-12-15',
    title: ['Passport: the official e-Passport site', 'পাসপোর্ট: সরকারি ই-পাসপোর্ট সাইট'],
    steps: [
      ['Check that the address ends in epassport.gov.bd before typing anything.', 'কিছু লেখার আগে দেখুন ঠিকানাটা epassport.gov.bd কিনা।'],
      ['Keep your own copy of the passport. No agency may hold it to make you pay.', 'পাসপোর্টের কপি নিজের কাছে রাখুন। টাকা আদায়ের জন্য কোনো এজেন্সি পাসপোর্ট আটকে রাখতে পারে না।'],
    ],
  },
  {
    id: 'notices',
    url: 'https://probashi.gov.bd/pages/notices',
    source: 'https://probashi.gov.bd/',
    checked: '2026-12-15',
    title: ['New rules: notices of the Expatriates’ Welfare Ministry', 'নতুন নিয়ম: প্রবাসী কল্যাণ মন্ত্রণালয়ের নোটিশ'],
    steps: [
      ['When an agency says "the rule has changed", look for the notice here first.', 'এজেন্সি "নিয়ম বদলেছে" বললে আগে এখানে নোটিশটা খুঁজে দেখুন।'],
    ],
  },
];

const WAFID = {
  id: 'wafid',
  url: 'https://wafid.com/en/medical-status-search/',
  source: 'https://wafid.com/en/',
  checked: '2026-12-15',
  title: ['Medical test result for Gulf countries: Wafid', 'উপসাগরীয় দেশের মেডিকেল পরীক্ষার ফল: Wafid'],
  steps: [
    ['Enter the passport number and choose Bangladeshi, or enter the slip number.', 'পাসপোর্ট নম্বর দিয়ে Bangladeshi বাছুন, অথবা স্লিপ নম্বর দিন।'],
    ['The result must match what the agency or the medical centre told you.', 'এজেন্সি বা মেডিকেল সেন্টার যা বলেছে, তার সাথে ফল মিলিয়ে নিন।'],
  ],
};

// The labour wing office lines are on the Wage Earners' Welfare Board's list of wings abroad.
const WINGS = 'https://wewb.gov.bd/pages/static-pages/6922dd2c933eb65569e13cc0';
const labourWing = number => ({ label: ['Labour wing', 'শ্রম উইং'], number, source: WINGS });

// `name` matches the country names in the corridors table and the scam check.
export const COUNTRIES = [
  {
    name: 'Saudi Arabia',
    label: ['Saudi Arabia', 'সৌদি আরব'],
    missions: [
      { name: ['Embassy of Bangladesh, Riyadh', 'বাংলাদেশ দূতাবাস, রিয়াদ'], source: WINGS, checked: '2026-12-15', contacts: [labourWing('+966 11 455 0406')] },
      { name: ['Consulate General, Jeddah', 'কনস্যুলেট জেনারেল, জেদ্দা'], source: WINGS, checked: '2026-12-15', contacts: [{ ...labourWing('+966 12 689 6276'), extension: '131' }] },
    ],
    links: [
      {
        id: 'saudi-visa',
        url: 'https://visa.mofa.gov.sa/visaservices/searchvisa',
        source: 'https://visa.mofa.gov.sa/',
        checked: '2026-12-15',
        title: ['Is the visa real? Saudi Ministry of Foreign Affairs', 'ভিসা আসল কিনা: সৌদি পররাষ্ট্র মন্ত্রণালয়'],
        steps: [
          ['The page opens in Arabic. Press E (English) at the top.', 'পেজটা আরবিতে খোলে। উপরে E (English) চাপুন।'],
          ['Choose two details, such as visa number and passport number, type them and choose your nationality.', 'দুটো তথ্য বাছুন, যেমন ভিসা নম্বর আর পাসপোর্ট নম্বর। সেগুলো লিখে জাতীয়তা বাছুন।'],
          ['The name, the job and the employer must match your contract.', 'নাম, কাজ আর নিয়োগকর্তা আপনার চুক্তির সাথে মিলিয়ে নিন।'],
        ],
      },
      {
        id: 'musaned',
        url: 'https://musaned.gov.sa/en/home',
        source: 'https://musaned.gov.sa/en/home',
        checked: '2026-12-15',
        title: ['Domestic work: Musaned, the Saudi government platform', 'গৃহকর্মীর কাজ: সৌদি সরকারের প্ল্যাটফর্ম Musaned'],
        steps: [
          ['The Saudi government handles the hiring of domestic workers through Musaned.', 'সৌদি সরকার গৃহকর্মী নিয়োগের কাজ Musaned-এর মাধ্যমে করে।'],
          ['Going for household work? Ask the agency for the Musaned contract before you pay.', 'বাসার কাজে যাচ্ছেন? টাকা দেওয়ার আগে এজেন্সির কাছে Musaned চুক্তি চান।'],
        ],
      },
      WAFID,
    ],
  },
  {
    name: 'Malaysia',
    label: ['Malaysia', 'মালয়েশিয়া'],
    missions: [{
      name: ['High Commission for Bangladesh, Kuala Lumpur', 'বাংলাদেশ হাইকমিশন, কুয়ালালামপুর'],
      address: 'No 8, Lorong Yap Kwan Seng, 50450 Kuala Lumpur',
      source: 'https://kualalumpur.mofa.gov.bd/pages/static-pages/6952669a35ce18e1c05aa49d',
      checked: '2026-12-15',
      contacts: [{ label: ['Office', 'অফিস'], number: '+60 3 2604 0946' }, labourWing('+60 3 4021 2504')],
    }],
    links: [],
    note: ['We found no official page where anyone can check a Malaysian work visa. Ask the labour wing of the High Commission before you pay.', 'মালয়েশিয়ার কাজের ভিসা যে কেউ দেখে নিতে পারে, এমন কোনো সরকারি পেজ আমরা পাইনি। টাকা দেওয়ার আগে হাইকমিশনের শ্রম উইংয়ে জিজ্ঞেস করুন।'],
  },
  {
    name: 'United Arab Emirates',
    label: ['United Arab Emirates', 'সংযুক্ত আরব আমিরাত'],
    missions: [
      {
        name: ['Embassy of Bangladesh, Abu Dhabi', 'বাংলাদেশ দূতাবাস, আবুধাবি'],
        address: 'Villa 46 & 48, Al Jawwalah Street, Al Saadah Area, Abu Dhabi',
        source: 'https://abudhabi.mofa.gov.bd/pages/static-pages/6952668235ce18e1c05a9ab3',
        checked: '2026-12-15',
        contacts: [{ label: ['Office', 'অফিস'], number: '+971 2 446 5100' }, labourWing('+971 2 446 2745')],
      },
      {
        name: ['Consulate General, Dubai', 'কনস্যুলেট জেনারেল, দুবাই'],
        address: 'Villa 36 & 145, 123/3 Street, Abu Hail Road, Al Wuheida, Deira, Dubai',
        source: 'https://dubai.mofa.gov.bd/pages/static-pages/6952669935ce18e1c05aa471',
        checked: '2026-12-15',
        contacts: [
          { label: ['Office', 'অফিস'], number: '+971 4 238 8199' },
          { label: ['Labour welfare, WhatsApp messages only', 'শ্রম কল্যাণ, শুধু WhatsApp মেসেজ'], number: '+971 50 816 8253', whatsapp: true },
        ],
      },
    ],
    links: [
      {
        id: 'uae-visa',
        url: 'https://u.ae/en/information-and-services/visa-and-emirates-id/Apply-and-track-visa/track-visa-application-and-validity',
        source: 'https://u.ae/',
        checked: '2026-12-15',
        title: ['Is the visa real? UAE government portal', 'ভিসা আসল কিনা: আমিরাত সরকারের পোর্টাল'],
        steps: [
          ['Open the page and follow the link for the emirate that issued the visa. Dubai has its own.', 'পেজটা খুলে যে আমিরাত ভিসা দিয়েছে তার লিংকে যান। দুবাইয়ের লিংক আলাদা।'],
          ['The name and the visa type must match your contract. A visit visa is not a work visa.', 'নাম আর ভিসার ধরন চুক্তির সাথে মিলিয়ে নিন। ভ্রমণ ভিসা কাজের ভিসা না।'],
        ],
      },
      WAFID,
    ],
  },
  {
    name: 'Qatar',
    label: ['Qatar', 'কাতার'],
    missions: [{
      name: ['Embassy of Bangladesh, Doha', 'বাংলাদেশ দূতাবাস, দোহা'],
      source: 'https://doha.mofa.gov.bd/pages/static-pages/6952669135ce18e1c05aa177',
      checked: '2026-12-15',
      contacts: [
        { label: ['Hotline', 'হটলাইন'], number: '+974 3366 2000' },
        { label: ['Office', 'অফিস'], number: '+974 4467 1927' },
        labourWing('+974 4037 4725'),
      ],
    }],
    links: [
      {
        id: 'qatar-visa',
        url: 'https://portal.moi.gov.qa/wps/portal/MOIInternet/services/inquiries/visaservices/enquiryandprinting',
        source: 'https://portal.moi.gov.qa/wps/portal/MOIInternet/services/inquiries/visaservices',
        checked: '2026-12-15',
        title: ['Is the visa real? Qatar Ministry of Interior', 'ভিসা আসল কিনা: কাতারের স্বরাষ্ট্র মন্ত্রণালয়'],
        steps: [
          ['Search by visa number or by passport number.', 'ভিসা নম্বর বা পাসপোর্ট নম্বর দিয়ে খুঁজুন।'],
          ['The name, the job and the employer must match your contract.', 'নাম, কাজ আর নিয়োগকর্তা আপনার চুক্তির সাথে মিলিয়ে নিন।'],
        ],
      },
      WAFID,
    ],
  },
  {
    name: 'Singapore',
    label: ['Singapore', 'সিঙ্গাপুর'],
    missions: [{
      name: ['High Commission for Bangladesh, Singapore', 'বাংলাদেশ হাইকমিশন, সিঙ্গাপুর'],
      address: 'Jit Poh Building #04-00 & #10-00, 19 Keppel Road, Singapore 089058',
      source: 'https://singapore.mofa.gov.bd/pages/static-pages/6952669735ce18e1c05aa370',
      checked: '2026-12-15',
      contacts: [{ label: ['Office', 'অফিস'], number: '+65 6255 0075' }, labourWing('+65 6661 0298')],
    }],
    links: [{
      id: 'singapore-pass',
      url: 'https://www.mom.gov.sg/eservices/services/check-work-pass-and-application-status',
      source: 'https://www.mom.gov.sg/',
      checked: '2026-12-15',
      title: ['Is the work pass real? Singapore Ministry of Manpower', 'ওয়ার্ক পাস আসল কিনা: সিঙ্গাপুরের জনশক্তি মন্ত্রণালয়'],
      steps: [
        ['No login is needed. Enter your date of birth, then your FIN or passport number.', 'লগইন লাগে না। জন্মতারিখ দিন, তারপর FIN বা পাসপোর্ট নম্বর দিন।'],
        ['No FIN yet? Ask the employer or agent for your IPA letter; the FIN is on it.', 'FIN এখনো পাননি? নিয়োগকর্তা বা এজেন্টের কাছে আপনার IPA চিঠি চান, FIN সেখানে থাকে।'],
      ],
    }],
  },
  {
    name: 'Cambodia',
    label: ['Cambodia', 'কম্বোডিয়া'],
    missions: [{
      name: ['Embassy of Bangladesh, Bangkok (also serves Cambodia)', 'বাংলাদেশ দূতাবাস, ব্যাংকক (কম্বোডিয়ার দায়িত্বও এই দূতাবাসের)'],
      address: '47/8 Ekamai Soi 30, Sukhumvit 63, Bangkok 10110, Thailand',
      source: 'https://bangkok.mofa.gov.bd/pages/static-pages/695266af35ce18e1c05aac7c',
      checked: '2026-12-15',
      contacts: [
        { label: ['Hotline for Thailand and Cambodia', 'থাইল্যান্ড ও কম্বোডিয়ার হটলাইন'], number: '+66 81 870 8443' },
        { label: ['Office', 'অফিস'], number: '+66 2 390 5107' },
      ],
    }],
    links: [],
    note: ['People have been taken to Cambodia for "computer jobs" and forced into online fraud. Call 16135 before you pay or travel.', '"কম্পিউটারের কাজ" বলে কম্বোডিয়ায় নিয়ে অনেককে অনলাইন প্রতারণায় বাধ্য করা হয়েছে। টাকা দেওয়া বা রওনা হওয়ার আগে ১৬১৩৫-এ ফোন করুন।'],
  },
];
