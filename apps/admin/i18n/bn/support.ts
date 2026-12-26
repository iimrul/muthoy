// Bengali for the support page (app/support) and the activity log (app/audit),
// with their parts in components/support/ and the two label helpers
// lib/adminSupportPresentation.ts and lib/adminAuditPresentation.ts.
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const support: Record<string, string> = {
  // ── support: the hero and the queue ──
  'Problems pharmacies asked about, and what was done.':
    'ফার্মেসিগুলো যেসব সমস্যার কথা জানিয়েছে, আর তার জন্য কী করা হয়েছে।',
  'In this list: {total}. Still open: {open}.': 'এই তালিকায়: {total}টি। এখনো খোলা: {open}টি।',
  'The oldest open case is 1 day old.': 'সবচেয়ে পুরোনো খোলা কেসটি 1 দিনের।',
  'The oldest open case is {days} days old.': 'সবচেয়ে পুরোনো খোলা কেসটি {days} দিনের।',
  'Still needs work.': 'এখনো কাজ বাকি।',
  'Waiting for an answer.': 'উত্তরের অপেক্ষায়।',
  'Fixed, not yet closed.': 'সমাধান হয়েছে, এখনো বন্ধ হয়নি।',
  'Finished.': 'শেষ হয়েছে।',
  'These counts cover the filtered list only.': 'এই সংখ্যাগুলো শুধু ফিল্টার করা তালিকার।',

  // ── support: statuses, priorities, kinds of problem ──
  Open: 'খোলা',
  Waiting: 'অপেক্ষায়',
  Resolved: 'সমাধান হয়েছে',
  'Getting started': 'শুরু করা',
  Sync: 'সিঙ্ক',
  Data: 'ডেটা',
  'Phone or device': 'ফোন বা ডিভাইস',
  Other: 'অন্যান্য',

  // ── support: results of a form ──
  'The case is open.': 'কেসটি খোলা হয়েছে।',
  'The case is saved.': 'কেসটি সেভ হয়েছে।',
  'The note is saved, and cannot be edited or deleted.':
    'নোটটি সেভ হয়েছে। এটি আর বদলানো বা মোছা যাবে না।',
  'The change could not be confirmed.': 'পরিবর্তনটি নিশ্চিত করা যায়নি।',
  'Saved, but not written to the activity log.': 'সেভ হয়েছে, কিন্তু কার্যক্রমের লগে লেখা যায়নি।',
  'That is not a valid case id.': 'এটি সঠিক কেস আইডি নয়।',
  'No support case with that id exists.': 'এই আইডির কোনো সাপোর্ট কেস নেই।',
  'Pick the case again from the list below.': 'নিচের তালিকা থেকে কেসটি আবার বেছে নিন।',

  // ── support: the list ──
  Cases: 'কেস',
  'Filter the cases': 'কেস ফিল্টার করুন',
  'Search cases': 'কেস খুঁজুন',
  'Words in the problem line': 'সমস্যার লাইনের কোনো শব্দ',
  'No case matches these filters.': 'এই ফিল্টারে কোনো কেস মেলেনি।',
  'Show all cases': 'সব কেস দেখুন',
  'No support case yet': 'এখনো কোনো সাপোর্ট কেস নেই',
  'When a pharmacy asks for help, open a case here so nothing is forgotten.':
    'কোনো ফার্মেসি সাহায্য চাইলে এখানে একটি কেস খুলুন, যাতে কিছু ভুলে না যান।',
  'Support cases, most recently updated first.': 'সাপোর্ট কেস, সবশেষে বদলানোটি আগে।',
  Priority: 'গুরুত্ব',
  'Looked after by': 'দায়িত্বে আছেন',
  'Last change': 'শেষ পরিবর্তন',
  'Pharmacy {id}': 'ফার্মেসি {id}',
  'Opened {date}': 'খোলা হয়েছে {date}',
  'Nobody yet': 'এখনো কেউ নন',
  'Cases by kind of problem': 'সমস্যার ধরন অনুযায়ী কেস',
  'What the cases in this list are about.': 'এই তালিকার কেসগুলো কী নিয়ে।',
  'Most cases are about: {kind}.': 'বেশিরভাগ কেস এই বিষয়ে: {kind}।',
  'Kind of problem': 'সমস্যার ধরন',
  'No case yet.': 'এখনো কোনো কেস নেই।',

  // ── support: one case ──
  'Opened by {name} on {date} · {age}': '{name} খুলেছেন, {date} · {age}',
  '1 day old': '1 দিনের পুরোনো',
  '{count} days old': '{count} দিনের পুরোনো',
  'Back to the list': 'তালিকায় ফিরুন',
  'Could not be read': 'পড়া যায়নি',
  Linked: 'যুক্ত আছে',
  'None yet': 'এখনো নেই',
  'Billing account': 'বিলিং অ্যাকাউন্ট',
  'Change this case': 'এই কেস বদলান',
  'You can read cases, but not change them.': 'আপনি কেস পড়তে পারবেন, কিন্তু বদলাতে পারবেন না।',
  'Case history': 'কেসের ইতিহাস',
  'Every change to this case, newest first.': 'এই কেসের প্রতিটি পরিবর্তন, নতুনটি আগে।',
  'No change to this case has been recorded.': 'এই কেসে এখনো কোনো পরিবর্তন লেখা হয়নি।',
  'By {name}': '{name} করেছেন',
  'Notes ({count})': 'নোট ({count})',
  'Notes are kept for good: nobody can change or delete one.':
    'নোট চিরকাল থাকে: কেউ কোনো নোট বদলাতে বা মুছতে পারে না।',
  'Older notes are not shown.': 'পুরোনো কিছু নোট দেখানো হচ্ছে না।',
  'This case has more notes than fit on this page. The oldest ones are left out.':
    'এই কেসে এক পৃষ্ঠায় যত নোট ধরে তার চেয়ে বেশি আছে। সবচেয়ে পুরোনোগুলো বাদ পড়েছে।',
  'No note has been written on this case.': 'এই কেসে এখনো কোনো নোট লেখা হয়নি।',

  // ── support: the three forms ──
  'The admin working on it. Leave empty for nobody.': 'যে অ্যাডমিন এটি দেখছেন। কেউ না থাকলে খালি রাখুন।',
  'What is the problem?': 'সমস্যাটি কী?',
  'One line that says what the pharmacy needs.': 'এক লাইনে লিখুন ফার্মেসির কী দরকার।',
  'Save changes': 'পরিবর্তন সেভ করুন',
  'Add a note': 'নোট যোগ করুন',
  'What you did or learned. A saved note cannot be changed later.':
    'আপনি কী করেছেন বা কী জেনেছেন। সেভ করা নোট পরে বদলানো যায় না।',
  'Save note': 'নোট সেভ করুন',
  'Pharmacy id': 'ফার্মেসি আইডি',
  'Open the pharmacy from the Pharmacies page and copy the id from its address.':
    'ফার্মেসি পৃষ্ঠা থেকে ফার্মেসিটি খুলুন, তারপর ঠিকানা থেকে আইডিটি কপি করুন।',
  'Open case': 'কেস খুলুন',
  'Every case is about one pharmacy. Write down what it needs, then follow it here.':
    'প্রতিটি কেস একটি ফার্মেসির। তার কী দরকার লিখে রাখুন, তারপর এখানে খোঁজ রাখুন।',

  // ── activity log: the hero and the list ──
  'Activity log': 'কার্যক্রমের লগ',
  'Who did what in this panel, newest first. Refused and failed tries are kept too.':
    'এই প্যানেলে কে কী করেছেন, নতুনটি আগে। ফিরিয়ে দেওয়া ও ব্যর্থ চেষ্টাও রাখা হয়।',
  'Download as CSV': 'CSV হিসেবে ডাউনলোড করুন',
  'Downloads are recorded in this log too.': 'ডাউনলোডও এই লগে লেখা হয়।',
  'These filters could not be used.': 'এই ফিল্টারগুলো ব্যবহার করা যায়নি।',
  'Name, action or target': 'নাম, কাজ বা যার উপর কাজ',
  'Your role can open one pharmacy’s log only.': 'আপনার ভূমিকায় শুধু একটি ফার্মেসির লগ খোলা যায়।',
  'Recorded actions': 'লেখা থাকা কাজ',
  'Sign-ins, refusals and every change an admin made.':
    'লগইন, ফিরিয়ে দেওয়া চেষ্টা আর অ্যাডমিনদের করা প্রতিটি পরিবর্তন।',
  'Filter the activity log': 'কার্যক্রমের লগ ফিল্টার করুন',
  'What happened': 'কী হয়েছে',
  'Any actor': 'যে কেউ',
  'Any action': 'যেকোনো কাজ',
  'Any outcome': 'যেকোনো ফলাফল',
  'Nothing recorded matches these filters.': 'এই ফিল্টারে লেখা থাকা কিছু মেলেনি।',
  'Show everything': 'সব দেখুন',
  'Nothing has been recorded yet. Sign-ins and changes will appear here.':
    'এখনো কিছু লেখা হয়নি। লগইন ও পরিবর্তনগুলো এখানে দেখা যাবে।',
  entries: 'এন্ট্রি',
  'Signed in': 'লগইন করা',
  'Name typed, not checked': 'নাম লেখা হয়েছে, যাচাই হয়নি',
  'How the recorded actions ended': 'লেখা থাকা কাজগুলোর ফলাফল',
  'Every action that matches the filters, split by its result.':
    'ফিল্টারে মেলা প্রতিটি কাজ, ফলাফল অনুযায়ী ভাগ করা।',
  'Every action shown here went through.': 'এখানে দেখানো প্রতিটি কাজ সফল হয়েছে।',
  '{count} of {total} were refused or failed. Check the ones you do not recognise.':
    '{total}টির মধ্যে {count}টি ফিরিয়ে দেওয়া হয়েছে বা ব্যর্থ হয়েছে। যেগুলো চেনেন না, সেগুলো দেখে নিন।',

  // ── activity log: what happened, in plain words ──
  'Sign-in': 'লগইন',
  'Sign-out': 'লগআউট',
  'Sign-in paused after too many tries': 'বেশি চেষ্টার পর লগইন কিছুক্ষণ বন্ধ',
  'Sign-in request was too large': 'লগইনের অনুরোধ খুব বড় ছিল',
  'Sign-in sent from another website': 'অন্য ওয়েবসাইট থেকে লগইনের চেষ্টা',
  'Page or action refused': 'পৃষ্ঠা বা কাজ ফিরিয়ে দেওয়া হয়েছে',
  'Admin list could not be read': 'অ্যাডমিনের তালিকা পড়া যায়নি',
  'Session role did not match': 'সেশনের ভূমিকা মেলেনি',
  'Session ended: role removed': 'সেশন শেষ: ভূমিকা সরানো হয়েছে',
  'Session ended: account turned off': 'সেশন শেষ: অ্যাকাউন্ট বন্ধ করা হয়েছে',
  'Session ended: signed out everywhere': 'সেশন শেষ: সব জায়গা থেকে লগআউট',
  'Admin role changed': 'অ্যাডমিনের ভূমিকা বদলানো হয়েছে',
  'Admin signed out everywhere': 'অ্যাডমিনকে সব জায়গা থেকে লগআউট করা হয়েছে',
  'Setting changed': 'সেটিং বদলানো হয়েছে',
  'Plan given to a pharmacy': 'ফার্মেসিকে প্ল্যান দেওয়া হয়েছে',
  'Plan limits checked again': 'প্ল্যানের সীমা আবার যাচাই করা হয়েছে',
  'Unfinished payment closed': 'অসম্পূর্ণ পেমেন্ট বন্ধ করা হয়েছে',
  'Support case opened': 'সাপোর্ট কেস খোলা হয়েছে',
  'Support case changed': 'সাপোর্ট কেস বদলানো হয়েছে',
  'Note added to a case': 'কেসে নোট যোগ হয়েছে',
  'Activity log downloaded': 'কার্যক্রমের লগ ডাউনলোড হয়েছে',
  'Monthly figures published': 'মাসিক হিসাব প্রকাশ হয়েছে',
  'Monthly figures not published': 'মাসিক হিসাব প্রকাশ হয়নি',
  'Form sent from another website': 'অন্য ওয়েবসাইট থেকে ফর্ম পাঠানো হয়েছে',
  'Form was too large': 'ফর্মটি খুব বড় ছিল',
  'Medicine sheet checked, nothing added': 'ওষুধের শিট যাচাই হয়েছে, কিছু যোগ হয়নি',
  'Medicine sheet uploaded': 'ওষুধের শিট আপলোড হয়েছে',
  // Migration 50: admins added from the panel, and their sessions.
  'Session ended: account not found': 'সেশন শেষ: অ্যাকাউন্ট পাওয়া যায়নি',
  'Session ended: role not allowed': 'সেশন শেষ: এই ভূমিকা অনুমোদিত নয়',
  'Session ended: name belongs to a server admin': 'সেশন শেষ: নামটি সার্ভারে রাখা একজন অ্যাডমিনের',
  'Admin accounts could not be read': 'অ্যাডমিন অ্যাকাউন্টগুলো পড়া যায়নি',
  'Admin added': 'অ্যাডমিন যোগ করা হয়েছে',
  'New password made for an added admin': 'যোগ করা অ্যাডমিনের জন্য নতুন পাসওয়ার্ড তৈরি হয়েছে',
  'Role changed for an added admin': 'যোগ করা অ্যাডমিনের ভূমিকা বদলানো হয়েছে',
  'Added admin turned on or off': 'যোগ করা অ্যাডমিন চালু বা বন্ধ করা হয়েছে',
  'Added admin signed out everywhere': 'যোগ করা অ্যাডমিনকে সব জায়গা থেকে লগআউট করা হয়েছে',
  'Admin chose a new password': 'অ্যাডমিন নিজের নতুন পাসওয়ার্ড বেছে নিয়েছেন',
  'Other action': 'অন্য কাজ',
  'Sign-ins': 'লগইন',
  'Sign-outs': 'লগআউট',
  Refusals: 'ফিরিয়ে দেওয়া',
  Sessions: 'সেশন',
  'Admin changes': 'অ্যাডমিন পরিবর্তন',
  'Settings changes': 'সেটিংস পরিবর্তন',
  'Plan changes': 'প্ল্যান পরিবর্তন',
  'Payment changes': 'পেমেন্ট পরিবর্তন',
  'Log downloads': 'লগ ডাউনলোড',
  'Monthly figures': 'মাসিক হিসাব',
  'Refused forms': 'ফিরিয়ে দেওয়া ফর্ম',
  'Medicine sheets': 'ওষুধের শিট',

  // ── activity log: one pharmacy's own log ──
  'One pharmacy’s own log': 'একটি ফার্মেসির নিজের লগ',
  'What happened inside one pharmacy’s app. For support only, and it can only be read.':
    'একটি ফার্মেসির অ্যাপের ভেতরে কী হয়েছে। শুধু সাপোর্টের জন্য, আর এটি শুধু পড়া যায়।',
  'Show log': 'লগ দেখুন',
  'Refunds are left out of this log.': 'এই লগে ফেরতের তথ্য রাখা হয় না।',
  'This pharmacy’s log': 'এই ফার্মেসির লগ',
  About: 'কী নিয়ে',
  'Done by': 'যিনি করেছেন',
  'Enter a pharmacy id above to see its log.': 'লগ দেখতে উপরে একটি ফার্মেসি আইডি দিন।',
  'Your role cannot open a pharmacy’s own log, so nothing was read.':
    'আপনার ভূমিকায় ফার্মেসির নিজের লগ খোলা যায় না, তাই কিছুই পড়া হয়নি।',
  'That is not a valid pharmacy id, so nothing was queried.':
    'এটি সঠিক ফার্মেসি আইডি নয়, তাই কিছুই খোঁজা হয়নি।',
  'Check the id and try again.': 'আইডিটি দেখে আবার চেষ্টা করুন।',
  'That page is past the end of this pharmacy’s log, which holds {count} entries.':
    'এই পৃষ্ঠাটি ফার্মেসির লগের শেষের পরে। লগে মোট {count}টি এন্ট্রি আছে।',
  'This pharmacy has no audit entries. A fresh shop has none, and no demo data ships.':
    'এই ফার্মেসির লগে কোনো এন্ট্রি নেই। নতুন দোকানে কিছু থাকে না, আর কোনো নমুনা তথ্যও দেওয়া হয় না।',
  'pharmacy entries': 'ফার্মেসির এন্ট্রি',
};
