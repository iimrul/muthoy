// Bengali for the pharmacy pages (app/pharmacies, app/shops/[id] and
// components/pharmacies/).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const pharmacies: Record<string, string> = {
  // ── the list: hero, filters, table ──
  'Every pharmacy registered on Muthoy. Open one to see its plan, people and support history.':
    'Muthoy-তে নিবন্ধিত সব ফার্মেসি। কোনো একটি খুললে তার প্ল্যান, মানুষজন আর সাপোর্টের ইতিহাস দেখা যাবে।',
  'Find a pharmacy': 'ফার্মেসি খুঁজুন',
  'Search by name, in Bangla or English letters, or by phone number.':
    'নাম (বাংলা বা ইংরেজি অক্ষরে) অথবা ফোন নম্বর দিয়ে খুঁজুন।',
  'Name or phone': 'নাম বা ফোন',
  'Banani, or 01712…': 'যেমন Banani, অথবা 01712…',
  'All districts': 'সব জেলা',
  'All plans': 'সব প্ল্যান',
  'Any access': 'যেকোনো অবস্থা',
  Order: 'সাজানোর ক্রম',
  'Newest first': 'নতুনগুলো আগে',
  'Oldest first': 'পুরোনো আগে',
  'Recently updated first': 'সম্প্রতি আপডেট হওয়া আগে',
  'Longest without an update first': 'অনেকদিন আপডেট না হওয়া আগে',
  'Joined between two dates': 'দুই তারিখের মধ্যে যোগ দিয়েছে',
  'This link has a filter that cannot be used.': 'এই লিংকের একটি ফিল্টার ব্যবহার করা যাচ্ছে না।',
  'Change it below, or start again with no filters.':
    'নিচে সেটি বদলান, অথবা ফিল্টার ছাড়া আবার শুরু করুন।',
  '{count} pharmacies in total': 'মোট {count}টি ফার্মেসি',
  '{count} pharmacies match': '{count}টি ফার্মেসি মিলেছে',
  '1 pharmacy matches': '1টি ফার্মেসি মিলেছে',
  '1 pharmacy in total': 'মোট 1টি ফার্মেসি',
  'Click a row to open that pharmacy. Nothing can be changed on this page.':
    'কোনো সারিতে ক্লিক করলে সেই ফার্মেসি খুলবে। এই পাতায় কিছু বদলানো যায় না।',
  pharmacies: 'ফার্মেসি',
  'Pharmacy list': 'ফার্মেসির তালিকা',
  'Open pharmacy': 'ফার্মেসি খুলুন',
  'Last update received': 'সর্বশেষ আপডেট এসেছে',
  'Working normally': 'স্বাভাবিকভাবে চলছে',
  'Limited: view only': 'সীমিত: শুধু দেখা যায়',
  'Nothing on this page. The list has {count} pharmacies.':
    'এই পাতায় কিছু নেই। তালিকায় মোট {count}টি ফার্মেসি আছে।',
  'Go to the first page': 'প্রথম পাতায় যান',
  'No pharmacy matches your search. Try fewer filters.':
    'আপনার খোঁজার সাথে কোনো ফার্মেসি মেলেনি। কম ফিল্টার দিয়ে চেষ্টা করুন।',
  'Clear all filters': 'সব ফিল্টার মুছুন',
  'No pharmacy has joined yet. One will show up here as soon as it registers.':
    'এখনো কোনো ফার্মেসি যোগ দেয়নি। কেউ নিবন্ধন করলেই এখানে দেখা যাবে।',
  // 2026-12-15: each row links to its owner (components/pharmacies/PharmacyListTable.tsx).
  'See owner': 'মালিক দেখুন',
  // What a screen reader hears for that link.
  'See owner of {pharmacy}': '{pharmacy}-এর মালিক দেখুন',

  // ── one pharmacy: hero and figures ──
  'Joined Muthoy on {date}.': '{date} তারিখে Muthoy-তে যোগ দিয়েছে।',
  'See who changed what': 'কে কী বদলেছে দেখুন',
  'Plan works until': 'প্ল্যান চলবে',
  'No end date is recorded.': 'শেষ হওয়ার কোনো তারিখ রেকর্ড করা নেই।',
  'Active staff': 'সক্রিয় কর্মী',
  'People who can use the app now.': 'যারা এখন অ্যাপ ব্যবহার করতে পারেন।',
  'Sales today': 'আজকের বিক্রি',
  'How many sales, not the taka amount.': 'কয়টি বিক্রি হয়েছে, টাকার অঙ্ক নয়।',
  'Open support cases': 'খোলা সাপোর্ট কেস',
  'No problem has been reported.': 'কোনো সমস্যা জানানো হয়নি।',
  '{done} of {total} cases are finished.': '{total}টি কেসের মধ্যে {done}টি শেষ হয়েছে।',

  // ── about, plan and billing ──
  'About this pharmacy': 'এই ফার্মেসি সম্পর্কে',
  'Owner phone': 'মালিকের ফোন',
  'Not available right now': 'এখন পাওয়া যাচ্ছে না',
  // The owner's name links to the owner's page; this is the link when the name could not be read.
  'See this owner': 'এই মালিককে দেখুন',
  'Last synced change': 'ফোন থেকে সর্বশেষ আপডেট',
  'Closed on': 'বন্ধ করা হয়েছে',
  'Plan and billing': 'প্ল্যান ও বিলিং',
  'Open the owner’s page': 'মালিকের পাতা খুলুন',
  'Plan status': 'প্ল্যানের অবস্থা',
  'Why it is limited': 'কেন সীমিত',
  'This owner has more pharmacies than the plan allows.':
    'প্ল্যানে যত ফার্মেসি চলে, এই মালিকের তার চেয়ে বেশি ফার্মেসি আছে।',
  'This pharmacy has more staff than the plan allows.':
    'প্ল্যানে যত কর্মী চলে, এই ফার্মেসিতে তার চেয়ে বেশি কর্মী আছে।',
  'No owner account yet': 'এখনো মালিকের অ্যাকাউন্ট নেই',
  'This pharmacy is not linked to an owner account yet.':
    'এই ফার্মেসি এখনো কোনো মালিকের অ্যাকাউন্টের সাথে যুক্ত নয়।',

  // ── people ──
  'Nobody is linked to this pharmacy yet.': 'এই ফার্মেসির সাথে এখনো কেউ যুক্ত নেই।',
  '{count} people are linked to this pharmacy.': 'এই ফার্মেসির সাথে {count} জন যুক্ত আছেন।',
  'People with access, by role': 'ভূমিকা অনুযায়ী যাদের প্রবেশাধিকার আছে',
  'Other role': 'অন্য ভূমিকা',
  'Added on': 'যোগ হয়েছে',

  // ── support ──
  'Support notes': 'সাপোর্ট নোট',
  'No problem has been reported for this pharmacy.': 'এই ফার্মেসির কোনো সমস্যা এখনো জানানো হয়নি।',
  '{open} open of {total}. Cases are changed on the Support page.':
    '{total}টির মধ্যে {open}টি খোলা। কেস বদলানো হয় সাপোর্ট পাতায়।',
  'Open Support': 'সাপোর্ট খুলুন',
  Problem: 'সমস্যা',
  Urgency: 'জরুরি মাত্রা',
  'Handled by': 'দায়িত্বে',
  'Last updated': 'সর্বশেষ আপডেট',
  'Reported {date}': 'জানানো হয়েছে {date}',
  'Waiting for a reply': 'উত্তরের অপেক্ষায়',
  Solved: 'সমাধান হয়েছে',
  'Notes on those cases': 'এই কেসগুলোর নোট',
  'No note has been written on these cases yet.': 'এই কেসগুলোতে এখনো কোনো নোট লেখা হয়নি।',
  'Notes are shown for the {shown} most recently updated cases of {total}. The rest are on the Support page.':
    '{total}টি কেসের মধ্যে সম্প্রতি আপডেট হওয়া {shown}টির নোট দেখানো হচ্ছে। বাকিগুলো সাপোর্ট পাতায় আছে।',
  'A case here has older notes that are not shown. The full history is on the Support page.':
    'এখানকার একটি কেসের পুরোনো নোট দেখানো হয়নি। পুরো ইতিহাস সাপোর্ট পাতায় আছে।',

  // ── location ──
  Location: 'লোকেশন',
  'Your account is not allowed to see locations.': 'আপনার অ্যাকাউন্টের লোকেশন দেখার অনুমতি নেই।',
  'Location is switched off for now': 'লোকেশন এখন বন্ধ আছে',
  'A pharmacy is shown on the map only after its owner agrees, and the app does not ask for that yet.':
    'মালিক সম্মতি দিলে তবেই ফার্মেসি মানচিত্রে দেখানো হবে; অ্যাপে এখনো সেই সম্মতি নেওয়া হয় না।',
  'A location is saved, but it stays hidden until the owner agrees.':
    'লোকেশন সেভ আছে, কিন্তু মালিকের সম্মতি না পাওয়া পর্যন্ত লুকানো থাকবে।',
  'No location is saved for this pharmacy.': 'এই ফার্মেসির কোনো লোকেশন সেভ করা নেই।',
  'Open the map': 'মানচিত্র খুলুন',
  'Saved on': 'সেভ হয়েছে',
  'Map colour for this plan': 'মানচিত্রে এই প্ল্যানের রং',
};
