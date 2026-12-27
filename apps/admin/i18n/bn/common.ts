// Bengali for words and sentences that appear on MORE THAN ONE page: the kit's
// own labels, statuses, plans, roles, months, the five fixed error sentences
// and the metric captions.
//
// Look here FIRST. If a sentence is already in this file, use the same English
// key and do not repeat it in an area file — the same English must read the
// same in Bengali everywhere (lib/adminI18n.test.ts checks it).
//
// Style: simple Bangladeshi Bengali, polite imperative, Latin digits 0-9.
// A `{name}` in a key must appear, spelled the same, in its translation.

export const common: Record<string, string> = {
  // ── the glossary: one English word, one Bengali word, everywhere ──
  Pharmacy: 'ফার্মেসি',
  Pharmacies: 'ফার্মেসি',
  Admin: 'অ্যাডমিন',
  Subscription: 'সাবস্ক্রিপশন',
  Plan: 'প্ল্যান',
  Payment: 'পেমেন্ট',
  Paid: 'পেইড',
  Role: 'ভূমিকা',
  Access: 'প্রবেশাধিকার',
  Status: 'অবস্থা',
  District: 'জেলা',
  Owner: 'মালিক',
  Staff: 'কর্মী',
  Sale: 'বিক্রি',
  Refund: 'ফেরত',
  Case: 'কেস',
  Phone: 'ফোন',
  Today: 'আজ',
  Yesterday: 'গতকাল',
  Search: 'খুঁজুন',
  Filter: 'ফিল্টার',
  Reset: 'রিসেট',
  Save: 'সেভ করুন',
  Cancel: 'বাতিল',
  View: 'দেখুন',
  Details: 'বিস্তারিত',
  Preview: 'আগাম দেখুন',
  'All clear': 'সব ঠিক আছে',
  'Needs attention': 'নজর দিন',

  // ── the kit's own labels ──
  'What counts here?': 'এখানে কী গোনা হয়?',
  'Technical details': 'কারিগরি বিবরণ',
  'Show numbers': 'সংখ্যাগুলো দেখুন',
  'Hidden for privacy': 'গোপনীয়তার জন্য লুকানো',
  'Try again': 'আবার চেষ্টা করুন',
  'Sign in': 'লগইন করুন',
  'Go to the dashboard': 'ড্যাশবোর্ডে যান',
  Unknown: 'অজানা',
  Refresh: 'রিফ্রেশ করুন',
  Date: 'তারিখ',

  // ── charts (components/charts/ChartPanel.tsx) ──
  Period: 'সময়কাল',
  'Nothing to draw yet: every value in this period is hidden.':
    'এখনো আঁকার মতো কিছু নেই: এই সময়ের সব মান গোপনীয়তার জন্য লুকানো।',
  // A MONEY chart's note on its hidden periods; its reason follows it (the
  // "Withheld: …" sentences below). A "bucket" is one row of the chart's table.
  '1 bucket was withheld.': '1টি সময়কালের হিসাব লুকানো আছে।',
  '{count} buckets were withheld.': '{count}টি সময়কালের হিসাব লুকানো আছে।',
  // Its floor reasons, and the title on a hidden cell. They reach `t` through
  // a variable once publication is revision-safe (until then the money reason
  // is the fixed "Withheld: this figure could change…" below), so
  // lib/netSalesProvenance.test.tsx reads them from ChartPanel.tsx and pins them here.
  'Fewer than five pharmacies contributed to it.': 'এই হিসাবে 5টির কম ফার্মেসি অংশ নিয়েছে।',
  'Fewer than five pharmacies contributed to them.': 'এই হিসাবগুলোতে 5টির কম ফার্মেসি অংশ নিয়েছে।',
  'Withheld: fewer than five pharmacies contributed.': 'দেখানো হচ্ছে না: এতে 5টির কম ফার্মেসি অংশ নিয়েছে।',

  // ── filter row, table and pager ──
  Filters: 'ফিল্টার',
  Apply: 'ফিল্টার করুন',
  Clear: 'রিসেট',
  From: 'শুরুর তারিখ',
  To: 'শেষ তারিখ',
  'Table results': 'ফলাফলের তালিকা',
  Pagination: 'পৃষ্ঠা বদল',
  'Showing {first}–{last} of {total} {noun}': 'মোট {total} {noun}, দেখানো হচ্ছে {first}–{last}',
  'Page {page} of {pages}': 'পৃষ্ঠা {page} / {pages}',
  Previous: 'আগের',
  Next: 'পরের',

  // ── the pharmacy table ──
  'Shop name': 'দোকানের নাম',
  Registered: 'নিবন্ধনের তারিখ',
  'Commercial status': 'ব্যবহারের অবস্থা',
  'No pharmacies have registered yet.': 'এখনো কোনো ফার্মেসি নিবন্ধন করেনি।',

  // ── the activity-history note ──
  'Complete history': 'সম্পূর্ণ ইতিহাস',
  'Not the full history.': 'এটি পুরো ইতিহাস নয়।',
  // The one sentence lib/adminAuditStore.ts hands the note when the saved
  // history could not be read. lib/adminI18n.test.ts pins this key to it.
  'The durable audit log could not be read, so this view shows only the actions this server process has recorded since it started — not the platform’s history. Another instance, or this one after a restart, will show something different. Gate E4-H (migration 35 applied to the hosted project) is what makes this view complete.':
    'সংরক্ষিত কার্যক্রমের লগ পড়া যায়নি, তাই এখানে শুধু এই সার্ভার চালু হওয়ার পর থেকে রেকর্ড হওয়া কাজগুলো দেখানো হচ্ছে — এটি প্ল্যাটফর্মের পুরো ইতিহাস নয়। অন্য সার্ভারে, অথবা এই সার্ভার আবার চালু হলে, ভিন্ন তালিকা দেখা যাবে। Gate E4-H (হোস্ট করা প্রজেক্টে migration 35 চালু করা) সম্পন্ন হলে এই তালিকা সম্পূর্ণ হবে।',

  // ── statuses (the words lib/adminViews.ts `statusLabel` returns) ──
  Trial: 'ট্রায়াল',
  Active: 'সক্রিয়',
  'Past due': 'বকেয়া',
  Grace: 'অতিরিক্ত সময়',
  Canceled: 'বাতিল হয়েছে',
  Expired: 'মেয়াদ শেষ',
  Created: 'তৈরি হয়েছে',
  Pending: 'অপেক্ষায়',
  Verified: 'যাচাই হয়েছে',
  Failed: 'ব্যর্থ',
  'Read-only': 'শুধু দেখা যাবে',
  Received: 'পাওয়া গেছে',
  Rejected: 'গ্রহণ করা হয়নি',

  // ── plans (the words `tierLabel` returns) ──
  Free: 'ফ্রি',
  Pro: 'প্রো',
  Ultra: 'আল্ট্রা',

  // ── roles (lib/adminPresentation.ts `roleLabel`) ──
  'Super admin': 'সুপার অ্যাডমিন',
  Billing: 'বিলিং',
  Support: 'সাপোর্ট',
  'Read only': 'শুধু দেখা',

  // ── months, for "8 Dec 2026" -> "8 ডিসেম্বর 2026" ──
  Jan: 'জানুয়ারি',
  Feb: 'ফেব্রুয়ারি',
  Mar: 'মার্চ',
  Apr: 'এপ্রিল',
  May: 'মে',
  Jun: 'জুন',
  Jul: 'জুলাই',
  Aug: 'আগস্ট',
  Sep: 'সেপ্টেম্বর',
  Oct: 'অক্টোবর',
  Nov: 'নভেম্বর',
  Dec: 'ডিসেম্বর',

  // ── relative time ──
  'just now': 'এইমাত্র',
  '{count} min ago': '{count} মিনিট আগে',
  '{count} hr ago': '{count} ঘণ্টা আগে',
  yesterday: 'গতকাল',
  '{count} days ago': '{count} দিন আগে',

  // ── when a page cannot be shown: the headline over the fixed sentence ──
  'You are signed out': 'আপনি লগআউট হয়ে গেছেন',
  'This page is not open to you': 'এই পৃষ্ঠাটি আপনার জন্য খোলা নয়',
  'Setup is not finished': 'সেটআপ শেষ হয়নি',
  'This page did not load': 'এই পৃষ্ঠাটি লোড হয়নি',
  'Something went wrong': 'কিছু একটা সমস্যা হয়েছে',

  // ── the five fixed sentences of lib/errors.ts `toDisplayMessage` ──
  'Your admin session has ended. Sign in again.':
    'আপনার অ্যাডমিন সেশন শেষ হয়ে গেছে। আবার লগইন করুন।',
  'Your admin role does not have access to this page.':
    'আপনার অ্যাডমিন ভূমিকায় এই পৃষ্ঠায় প্রবেশাধিকার নেই।',
  'This admin panel is not configured yet. See apps/admin/README.md for the server environment it needs.':
    'এই অ্যাডমিন প্যানেল এখনো সেটআপ করা হয়নি। সার্ভারে কী কী লাগবে তা apps/admin/README.md ফাইলে লেখা আছে।',
  'Could not load data from Supabase. The server log has the details.':
    'ডেটাবেস থেকে তথ্য লোড করা যায়নি। বিস্তারিত সার্ভারের লগে আছে।',
  'Something went wrong loading this page. The server log has the details.':
    'এই পৃষ্ঠা লোড করার সময় কিছু একটা সমস্যা হয়েছে। বিস্তারিত সার্ভারের লগে আছে।',

  // ── metric captions (lib/adminMetrics.ts). The family rule holds in Bengali
  //    too: a pharmacy-sales caption says বিক্রি and never আয় or সাবস্ক্রিপশন;
  //    a subscription caption never says বিক্রি. ──
  'Subscription income each month now': 'এখন প্রতি মাসে সাবস্ক্রিপশন আয়',
  'Collected subscription payments': 'আদায় হওয়া সাবস্ক্রিপশন পেমেন্ট',
  'Collected subscription payments, by month': 'মাস অনুযায়ী আদায় হওয়া সাবস্ক্রিপশন পেমেন্ট',
  'Pharmacy sales, net of refunds': 'ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে',
  'Pharmacy sales today, net of refunds': 'আজ ফার্মেসির বিক্রি, ফেরত বাদ দিয়ে',
  'Registered pharmacies': 'নিবন্ধিত ফার্মেসি',
  'Pharmacies active today': 'আজ সক্রিয় ফার্মেসি',
  'Active subscriptions': 'সক্রিয় সাবস্ক্রিপশন',
  'Trial subscriptions': 'ট্রায়াল সাবস্ক্রিপশন',
  'Accounts that have ever paid': 'যেসব অ্যাকাউন্ট কখনো পেমেন্ট করেছে',
  'Owners on a paid plan now, including admin-given plans': 'এখন পেইড প্ল্যানে থাকা মালিক, অ্যাডমিনের দেওয়া প্ল্যানসহ',
  'Trial to paid conversion': 'ট্রায়াল থেকে পেইড হওয়ার হার',
  'Recorded cancellations': 'রেকর্ড হওয়া বাতিল',
  'Expired without cancellation': 'বাতিল না করেই মেয়াদ শেষ',

  // ── components/NetSalesCard and the words the dashboard hands it. The
  //    "Withheld: …" sentences reach `t` through a variable (lib/adminSuppression.ts
  //    and app/page.tsx), so lib/netSalesProvenance.test.tsx pins them here.
  'This figure is unavailable: the value reaching this card was not produced by the refund-net calculation, so it is not shown. This is a defect, not an empty state — please report it.':
    'এই হিসাবটি দেখানো যাচ্ছে না: এই কার্ডে যে সংখ্যা এসেছে, তা ফেরত বাদ দেওয়ার হিসাব থেকে তৈরি হয়নি, তাই দেখানো হচ্ছে না। এটি একটি ত্রুটি, খালি অবস্থা নয় — দয়া করে জানিয়ে দিন।',
  'Withheld: this figure could change as offline pharmacies sync, and a changed figure would disclose the difference. Publication needs immutable snapshots.':
    'দেখানো হচ্ছে না: অফলাইনে থাকা ফার্মেসিগুলো সিঙ্ক করলে এই হিসাব বদলাতে পারে, আর হিসাব বদলালে সেই পার্থক্যটুকু প্রকাশ পেয়ে যাবে। দেখাতে হলে হিসাবের এমন একটি কপি রাখতে হবে, যা পরে আর বদলাবে না।',
  'Withheld: fewer than five pharmacies recorded a sale on this business date.':
    'দেখানো হচ্ছে না: এই দিনে 5টির কম ফার্মেসি বিক্রি রেকর্ড করেছে।',
  'Withheld: fewer than five pharmacies recorded a refund on this business date.':
    'দেখানো হচ্ছে না: এই দিনে 5টির কম ফার্মেসি ফেরত রেকর্ড করেছে।',
  'All shops · {date} (Asia/Dhaka) · {reason}': 'সব ফার্মেসি · {date} (বাংলাদেশ সময়) · {reason}',
  'All shops · {date} (Asia/Dhaka) · gross {gross} less refunds {refunds}':
    'সব ফার্মেসি · {date} (বাংলাদেশ সময়) · মোট বিক্রি {gross}, ফেরত {refunds} বাদ দিয়ে',

  // ── loading: "Loading the dashboard…" -> "ড্যাশবোর্ড লোড হচ্ছে…" ──
  'Loading {label}…': '{label} লোড হচ্ছে…',
  'the dashboard': 'ড্যাশবোর্ড',
  'the pharmacy list': 'ফার্মেসির তালিকা',
  'the subscriptions': 'সাবস্ক্রিপশন',
  'the payment orders': 'পেমেন্টের তালিকা',
  'the billing figures': 'বিলিংয়ের হিসাব',
  'the analytics': 'বিশ্লেষণ',
  'the map': 'মানচিত্র',
  'the reports': 'রিপোর্ট',
  'the support queue': 'সাপোর্টের কেস',
  'the admin directory': 'অ্যাডমিনদের তালিকা',
  'the audit log': 'কার্যক্রমের লগ',
  'the settings': 'সেটিংস',
  'the page': 'পৃষ্ঠা',
  'this pharmacy': 'এই ফার্মেসির তথ্য',
  'the sign-in page': 'লগইন পৃষ্ঠা',
  // ── shared by several pages (moved here 2026-12-14 so each has ONE home) ──
  Actions: 'কাজ',
  'Extra time until {date}': '{date} পর্যন্ত অতিরিক্ত সময়',
  'Any status': 'যেকোনো অবস্থা',
  Account: 'অ্যাকাউন্ট',
  When: 'কখন',
  Who: 'কে',
  Result: 'ফলাফল',
  Done: 'হয়েছে',
  Refused: 'অনুমতি মেলেনি',
  Ready: 'প্রস্তুত',
  'Open this pharmacy': 'এই ফার্মেসি দেখুন',
  'Support cases': 'সাপোর্ট কেস',
  Closed: 'বন্ধ',
  Low: 'কম',
  Normal: 'সাধারণ',
  High: 'বেশি',
  Urgent: 'খুব জরুরি',
  'Open a case': 'নতুন কেস খুলুন',
};
