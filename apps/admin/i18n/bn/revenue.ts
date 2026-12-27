// Bengali for the subscription-income page (app/revenue), the reports page
// (app/reports) and their components under components/money/.
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const revenue: Record<string, string> = {
  // ── app/revenue
  'Revenue & billing': 'আয় ও বিলিং',
  'The subscription income of Muthoy. What the pharmacies sell is counted apart.':
    'Muthoy-এর সাবস্ক্রিপশন আয়। ফার্মেসিগুলোর বিক্রি আলাদা করে গোনা হয়।',
  'See every payment': 'সব পেমেন্ট দেখুন',
  'All subscription money received so far.': 'এ পর্যন্ত পাওয়া সব সাবস্ক্রিপশনের টাকা।',
  'Plans that were cancelled in the last 90 days.': 'গত 90 দিনে যেসব প্ল্যান বাতিল করা হয়েছে।',
  'Plans that ran out without anyone cancelling.': 'কেউ বাতিল না করলেও যেসব প্ল্যানের মেয়াদ শেষ হয়েছে।',
  'Some subscriptions have no price': 'কিছু সাবস্ক্রিপশনের কোনো দাম নেই',
  '{count} subscriptions match no plan price, so they add nothing to the monthly figure.':
    '{count}টি সাবস্ক্রিপশন কোনো প্ল্যানের দামের সঙ্গে মেলে না, তাই মাসিক হিসাবে এগুলো কিছু যোগ করে না।',
  'Subscription money received each month, in taka.': 'প্রতি মাসে পাওয়া সাবস্ক্রিপশনের টাকা, টাকায়।',
  'Best month: {month}, with {amount} received.': 'সবচেয়ে ভালো মাস: {month}, পাওয়া গেছে {amount}।',
  'Taka received': 'পাওয়া টাকা',
  'No payment has been completed yet, so there is nothing to draw.':
    'এখনো কোনো পেমেন্ট সম্পন্ন হয়নি, তাই আঁকার মতো কিছু নেই।',
  'Monthly income by plan': 'প্ল্যান অনুযায়ী মাসিক আয়',
  'Which plans the monthly figure comes from.': 'মাসিক হিসাবটি কোন কোন প্ল্যান থেকে আসে।',
  '{plan} brings in the most: {amount} a month.': 'সবচেয়ে বেশি আসে {plan} থেকে: মাসে {amount}।',
  'Taka a month': 'মাসে টাকা',
  'Nobody pays for a plan right now, so there is no split to show.':
    'এখন কোনো মালিক প্ল্যানের জন্য টাকা দিচ্ছেন না, তাই ভাগ করে দেখানোর কিছু নেই।',
  // Shared with the what-if card below: owners pay, but no plan of theirs has a price.
  'Some paid plans have no price, so there is nothing to work from.':
    'কিছু পেইড প্ল্যানের কোনো দাম নেই, তাই হিসাব করার কিছু নেই।',
  'No month-by-month history of the monthly figure yet': 'মাসিক হিসাবের মাসওয়ারি ইতিহাস এখনো নেই',
  'The chart above shows money received, which is a different figure.':
    'উপরের চার্টে পাওয়া টাকা দেখানো হয়েছে, যা আলাদা একটি হিসাব।',
  'Payments by state': 'অবস্থা অনুযায়ী পেমেন্ট',
  'Every payment that was started, and where it stands now.':
    'যত পেমেন্ট শুরু হয়েছে, আর এখন সেগুলোর অবস্থা কী।',
  '{count} of {total} payments were completed.': '{total}টি পেমেন্টের মধ্যে {count}টি সম্পন্ন হয়েছে।',
  'No payment has been started yet.': 'এখনো কোনো পেমেন্ট শুরু হয়নি।',
  Payments: 'পেমেন্ট',
  'Pharmacy sales — a different kind of money': 'ফার্মেসির বিক্রি — আলাদা ধরনের টাকা',
  'This is what the pharmacies sold. It is their money, not Muthoy’s, and it is never added to the figures above.':
    'এটি ফার্মেসিগুলোর বিক্রি। এটি তাদের টাকা, Muthoy-এর নয়, আর উপরের হিসাবের সঙ্গে কখনো যোগ করা হয় না।',
  'What the pharmacies sold in total, after refunds.': 'ফেরত বাদ দিয়ে ফার্মেসিগুলোর মোট বিক্রি।',
  // The pharmacies' card (NetSalesCard), its folded line. The withheld one
  // reaches `t` through `moneyWithholdingReason`, a variable; pinned by
  // lib/netSalesProvenance.test.tsx.
  '{count} contributing pharmacies, all time. Their money, not Muthoy’s.':
    'শুরু থেকে এখন পর্যন্ত {count}টি ফার্মেসির বিক্রি মিলিয়ে এই হিসাব। এটি তাদের টাকা, Muthoy-এর নয়।',
  'Withheld: fewer than five pharmacies contributed, so the total would be those pharmacies’ own takings.':
    'দেখানো হচ্ছে না: 5টির কম ফার্মেসি থেকে এই মোট এসেছে, তাই এটি সেই ফার্মেসিগুলোর নিজের বিক্রিই বলে দিত।',
  'Online payment is not switched on yet.': 'অনলাইন পেমেন্ট এখনো চালু হয়নি।',

  // ── components/money/BillingExceptions
  'Billing checks': 'বিলিংয়ের চেক',
  'Paid, but with no payment date': 'পেমেন্ট হয়েছে, কিন্তু তারিখ নেই',
  'Paid, but no plan was given': 'পেমেন্ট হয়েছে, কিন্তু প্ল্যান চালু হয়নি',
  'Payment message with no matching payment': 'মেলানো পেমেন্ট নেই এমন পেমেন্ট-বার্তা',
  'Payment message the server refused': 'সার্ভার যে পেমেন্ট-বার্তা গ্রহণ করেনি',
  'Failed payments': 'ব্যর্থ পেমেন্ট',
  'Money arrived, but the date is missing, so it is left out of the monthly chart.':
    'টাকা এসেছে, কিন্তু তারিখ নেই, তাই মাসিক চার্টে এটি ধরা হয়নি।',
  'Money arrived and no plan was switched on for it. Check these first.':
    'টাকা এসেছে, কিন্তু এর জন্য কোনো প্ল্যান চালু হয়নি। আগে এগুলো দেখুন।',
  'The payment service sent a message about a payment Muthoy does not know.':
    'পেমেন্ট সেবা এমন একটি পেমেন্টের বার্তা পাঠিয়েছে, যা Muthoy চেনে না।',
  'The server did not accept a payment message, so it was not applied.':
    'সার্ভার একটি পেমেন্ট-বার্তা গ্রহণ করেনি, তাই সেটি কাজে লাগানো হয়নি।',
  'Payments that were started and did not go through.': 'যেসব পেমেন্ট শুরু হয়েছিল কিন্তু সম্পন্ন হয়নি।',

  // ── components/money/IncomeWhatIfCard + IncomeWhatIf. The unit is the OWNER
  //    (one plan can cover several pharmacies). "Subscription income each
  //    month now" is the run-rate caption, so it lives in ./common.ts.
  'What if more owners paid?': 'আরও মালিক টাকা দিলে কত আয় হবে?',
  'An illustration only. Nothing is saved, and it is not a forecast.':
    'এটি শুধু একটি উদাহরণ। কিছুই সেভ হয় না, আর এটি কোনো পূর্বাভাস নয়।',
  'Nothing to project yet': 'হিসাব করার মতো এখনো কিছু নেই',
  'Nobody pays for a plan right now, so there is nothing to work from. Plans an admin gave for free are not counted.':
    'এখন কোনো মালিক প্ল্যানের জন্য টাকা দিচ্ছেন না, তাই হিসাব করার কিছু নেই। অ্যাডমিনের দেওয়া ফ্রি প্ল্যান এখানে ধরা হয় না।',
  'Owners paying for a plan now': 'এখন প্ল্যানের জন্য টাকা দিচ্ছেন এমন মালিক',
  // Under that count, when some paid plans have a price and others do not.
  '1 more paid plan has no price and is not counted.': 'আরও 1টি পেইড প্ল্যানের কোনো দাম নেই, তাই সেটি গোনা হয়নি।',
  '{count} more paid plans have no price and are not counted.':
    'আরও {count}টি পেইড প্ল্যানের কোনো দাম নেই, তাই সেগুলো গোনা হয়নি।',
  'Average each owner pays a month': 'একজন মালিক গড়ে মাসে যা দেন',
  'One owner’s plan can cover several pharmacies.': 'একজন মালিকের একটি প্ল্যানে একাধিক ফার্মেসি চলতে পারে।',
  'Each extra owner is counted at today’s average.': 'প্রত্যেক বাড়তি মালিককে আজকের গড় হারে ধরা হয়েছে।',
  'Plans an admin gave for free are not counted.': 'অ্যাডমিনের দেওয়া ফ্রি প্ল্যান এখানে ধরা হয় না।',
  'More paying owners': 'আরও কতজন মালিক টাকা দেবেন',
  'Or type how many more owners (0 to {max})': 'অথবা আরও কতজন মালিক, তা লিখুন (0 থেকে {max})',
  'Each month (estimate)': 'প্রতি মাসে (আনুমানিক)',
  'Each year (estimate)': 'প্রতি বছরে (আনুমানিক)',
  'Today:': 'আজ:',
  'If 1 more owner paid:': 'আরও 1 জন মালিক টাকা দিলে:',
  'If {count} more owners paid:': 'আরও {count} জন মালিক টাকা দিলে:',

  // ── app/reports + components/money/Report*
  'Pick a report, check it here, then download it.': 'একটি রিপোর্ট বেছে নিন, এখানে দেখে নিন, তারপর ডাউনলোড করুন।',
  'Choose a report': 'একটি রিপোর্ট বেছে নিন',
  'Every report adds pharmacies together. None shows one pharmacy’s sales, customers or medicines.':
    'প্রতিটি রিপোর্ট সব ফার্মেসি মিলিয়ে হিসাব দেখায়। কোনো রিপোর্টে একটি ফার্মেসির বিক্রি, ক্রেতা বা ওষুধ দেখা যায় না।',
  Chosen: 'বেছে নেওয়া',
  'Who registered, and when.': 'কে নিবন্ধন করেছে, আর কবে।',
  'Subscriptions by plan and state': 'প্ল্যান ও অবস্থা অনুযায়ী সাবস্ক্রিপশন',
  'How many accounts are on each plan, cycle and state.':
    'প্রতিটি প্ল্যান, মেয়াদ আর অবস্থায় কতটি অ্যাকাউন্ট আছে।',
  'Subscription money received each month.': 'প্রতি মাসে পাওয়া সাবস্ক্রিপশনের টাকা।',
  'How many pharmacies are on each plan right now.': 'এই মুহূর্তে প্রতিটি প্ল্যানে কতটি ফার্মেসি আছে।',
  'Daily activity': 'প্রতিদিনের কার্যক্রম',
  'How many pharmacies sold, and how many joined, each day.':
    'প্রতিদিন কতটি ফার্মেসি বিক্রি করেছে, আর কতটি যুক্ত হয়েছে।',
  'What the pharmacies sold each month, after refunds. Not Muthoy’s money.':
    'ফেরত বাদ দিয়ে প্রতি মাসে ফার্মেসিগুলোর বিক্রি। এটি Muthoy-এর টাকা নয়।',
  'This report counts whole months. Start on the 1st and end on the last day of a month.':
    'এই রিপোর্ট পুরো মাস ধরে হিসাব করে। মাসের 1 তারিখে শুরু করুন আর মাসের শেষ দিনে শেষ করুন।',
  'This report shows things as they are today, so it takes no dates.':
    'এই রিপোর্ট আজকের অবস্থা দেখায়, তাই এতে তারিখ লাগে না।',
  'Pick the days to include, or leave the dates empty.': 'কোন দিনগুলো ধরবেন তা বেছে নিন, অথবা তারিখ খালি রাখুন।',
  'That report does not exist': 'এমন কোনো রিপোর্ট নেই',
  'Choose one of the reports above.': 'উপরের রিপোর্টগুলোর একটি বেছে নিন।',
  'Narrow it down': 'আরও নির্দিষ্ট করুন',
  'Report filters': 'রিপোর্টের ফিল্টার',
  'These dates could not be used': 'এই তারিখগুলো ব্যবহার করা যায়নি',
  'The start date must be on or before the end date. Fix the dates and try again.':
    'শুরুর তারিখ শেষ তারিখের আগে বা একই দিনে হতে হবে। তারিখ ঠিক করে আবার চেষ্টা করুন।',
  'Show the report without filters': 'ফিল্টার ছাড়া রিপোর্ট দেখুন',
  'This report cannot use these filters': 'এই রিপোর্টে এই ফিল্টারগুলো চলে না',
  'No download is offered for an incomplete read. Narrow the date range and try again.':
    'তথ্য পুরোটা পড়া না গেলে ডাউনলোড দেওয়া হয় না। তারিখের পরিসর ছোট করে আবার চেষ্টা করুন।',
  'PDF download is switched off in Settings. The CSV download still works.':
    'সেটিংসে PDF ডাউনলোড বন্ধ রাখা আছে। CSV ডাউনলোড ঠিকমতো চলছে।',
  'PDF download is unavailable: the settings could not be read. The CSV download still works.':
    'PDF ডাউনলোড এখন পাওয়া যাচ্ছে না: সেটিংস পড়া যায়নি। CSV ডাউনলোড ঠিকমতো চলছে।',
  'Small groups are hidden in every report, to protect each pharmacy.':
    'প্রতিটি ফার্মেসির সুরক্ষার জন্য প্রতিটি রিপোর্টে ছোট দলগুলো লুকানো থাকে।',
  'Download CSV': 'CSV ডাউনলোড করুন',
  'Download PDF': 'PDF ডাউনলোড করুন',
  'This report has no rows in the chosen range. That is the data, not a filter error.':
    'বেছে নেওয়া সময়ে এই রিপোর্টে কোনো সারি নেই। এটিই আসল তথ্য, ফিল্টারের ভুল নয়।',
  'Nothing to show for these filters.': 'এই ফিল্টারে দেখানোর মতো কিছু নেই।',
  '1 row. The download holds exactly this row.': '1টি সারি। ডাউনলোডে ঠিক এই সারিটিই থাকবে।',
  '{count} rows. The download holds exactly these rows.': '{count}টি সারি। ডাউনলোডে ঠিক এই সারিগুলোই থাকবে।',
  'Your role may view this report but may not export it.':
    'আপনার ভূমিকায় এই রিপোর্ট দেখা যায়, কিন্তু ডাউনলোড করা যায় না।',
  'No pharmacy sold in this range.': 'এই সময়ে কোনো ফার্মেসি বিক্রি করেনি।',
  'This report has no days in the chosen range.': 'বেছে নেওয়া সময়ে এই রিপোর্টে কোনো দিন নেই।',
  'How the pharmacies are split across the plans.': 'ফার্মেসিগুলো কোন প্ল্যানে কতটি।',
  '{count} pharmacies in this report.': 'এই রিপোর্টে {count}টি ফার্মেসি।',
  'This report has no rows for these filters.': 'এই ফিল্টারে রিপোর্টে কোনো সারি নেই।',
  'Accounts in each group': 'প্রতিটি দলে অ্যাকাউন্ট',
  'Each group is one plan, one billing cycle and one state.':
    'প্রতিটি দল মানে একটি প্ল্যান, একটি বিলিং মেয়াদ আর একটি অবস্থা।',
  'Groups with fewer than 5 accounts are hidden for privacy.':
    '5টির কম অ্যাকাউন্টের দলগুলো গোপনীয়তার জন্য লুকানো থাকে।',
  'Largest group: {group}, with {count} accounts.': 'সবচেয়ে বড় দল: {group}, {count}টি অ্যাকাউন্ট।',
  Accounts: 'অ্যাকাউন্ট',
  Group: 'দল',
  '{count} groups are hidden.': '{count}টি দল লুকানো আছে।',
  '1 group is hidden.': '1টি দল লুকানো আছে।',
  'Subscription money received each month': 'প্রতি মাসে পাওয়া সাবস্ক্রিপশনের টাকা',
  'Best month: {month}.': 'সবচেয়ে ভালো মাস: {month}।',
  'No payment was completed in this range.': 'এই সময়ে কোনো পেমেন্ট সম্পন্ন হয়নি।',

  // Report column headings and stored words, translated through a variable
  // (`t(column)`, `t(humanizeKey(cell))`); pinned by
  // lib/adminIncomePresentation.test.ts. Money headings stay English.
  Tier: 'প্ল্যানের স্তর',
  'Billing cycle': 'বিলিং মেয়াদ',
  'Verified payments': 'যাচাই হওয়া পেমেন্ট',
  'Pharmacies with recorded sales': 'বিক্রি রেকর্ড করা ফার্মেসি',
  'New registrations': 'নতুন নিবন্ধন',
  Grant: 'অ্যাডমিনের দেওয়া',
};
