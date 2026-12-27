// Bengali for the insight pages (app/analytics, app/maps, app/reports).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const insight: Record<string, string> = {
  // ── /analytics
  'Are pharmacies using Muthoy more or less? Pick a period to compare.':
    'ফার্মেসিগুলো কি Muthoy আগের চেয়ে বেশি না কম ব্যবহার করছে? তুলনা করতে একটি সময়কাল বেছে নিন।',
  'Analytics is switched off': 'বিশ্লেষণ বন্ধ আছে',
  'Analytics is switched off in Settings. Nothing is hidden by this page itself.':
    'সেটিংসে বিশ্লেষণ বন্ধ করা আছে। এই পৃষ্ঠা নিজে কিছু লুকায়নি।',
  'Open Settings': 'সেটিংস খুলুন',
  'The settings store could not be read, so analytics was not loaded. Analytics has not been switched off.':
    'সেটিংস পড়া যায়নি, তাই বিশ্লেষণ লোড করা হয়নি। বিশ্লেষণ বন্ধ করা হয়নি।',
  'These dates cannot be used': 'এই তারিখগুলো ব্যবহার করা যাবে না',
  'Choose a start date before the end date, at most {days} days apart.':
    'শেষের তারিখের আগে একটি শুরুর তারিখ বেছে নিন, দুটির মধ্যে সর্বোচ্চ {days} দিন।',
  '{from} to {to}': '{from} থেকে {to}',
  'Until {date}': '{date} পর্যন্ত',
  'All time': 'শুরু থেকে এখন পর্যন্ত',
  'No trial has been granted yet, so there is nothing to compare.':
    'এখনো কাউকে ট্রায়াল দেওয়া হয়নি, তাই তুলনা করার মতো কিছু নেই।',
  'Too few trials so far to show this safely.':
    'এখনো খুব কম ট্রায়াল হয়েছে, তাই এটি নিরাপদে দেখানো যাচ্ছে না।',
  '{count} of {total} trial accounts went on to pay.':
    '{total}টি ট্রায়াল অ্যাকাউন্টের মধ্যে {count}টি পরে পেমেন্ট করেছে।',
  'Some days are hidden, so no total is shown.': 'কিছু দিন লুকানো আছে, তাই মোট দেখানো হচ্ছে না।',
  'Joined in this period.': 'এই সময়কালে যুক্ত হয়েছে।',
  'Subscriptions started': 'শুরু হওয়া সাবস্ক্রিপশন',
  'Some months are hidden, so no total is shown.': 'কিছু মাস লুকানো আছে, তাই মোট দেখানো হচ্ছে না।',
  'Started in this period.': 'এই সময়কালে শুরু হয়েছে।',
  'Sales recorded': 'রেকর্ড হওয়া বিক্রি',
  'Sales rung up in this period. Refunds are not sales.':
    'এই সময়কালে হওয়া বিক্রি। ফেরত বিক্রি হিসেবে গোনা হয় না।',
  'A figure built from fewer than 5 pharmacies is hidden, because it would describe one pharmacy.':
    '5টির কম ফার্মেসি থেকে তৈরি কোনো সংখ্যা লুকানো থাকে, কারণ তা একটি ফার্মেসির কথাই বলে দেবে।',
  'At most {days} days. Leave both dates empty for all time.':
    'সর্বোচ্চ {days} দিন। শুরু থেকে সব দেখতে দুটি তারিখই খালি রাখুন।',
  'Pharmacies selling each day': 'প্রতিদিন বিক্রি করা ফার্মেসি',
  'No sale has been recorded in this period yet.': 'এই সময়কালে এখনো কোনো বিক্রি রেকর্ড হয়নি।',
  'New pharmacies each day': 'প্রতিদিন নতুন ফার্মেসি',
  'Days when fewer than 5 pharmacies joined are hidden for privacy.':
    'যেসব দিনে 5টির কম ফার্মেসি যুক্ত হয়েছে, গোপনীয়তার জন্য সেগুলো লুকানো।',
  '{count} new pharmacies in this period.': 'এই সময়কালে {count}টি নতুন ফার্মেসি।',
  'No pharmacy joined in this period.': 'এই সময়কালে কোনো ফার্মেসি যুক্ত হয়নি।',
  'Pharmacy sales volume, by month': 'মাস অনুযায়ী ফার্মেসির বিক্রির সংখ্যা',
  'How many sales the pharmacies rang up each month. A refund is not a sale.':
    'প্রতি মাসে ফার্মেসিগুলো কতগুলো বিক্রি করেছে। ফেরত বিক্রি নয়।',
  'Months when fewer than 5 pharmacies sold are hidden for privacy.':
    'যেসব মাসে 5টির কম ফার্মেসি বিক্রি করেছে, গোপনীয়তার জন্য সেগুলো লুকানো।',
  'Busiest month: {count} sales in {month}.': 'সবচেয়ে ব্যস্ত মাস: {month}-এ {count}টি বিক্রি।',
  Month: 'মাস',
  '1 month is hidden.': '1 মাস লুকানো আছে।',
  '{count} months are hidden.': '{count} মাস লুকানো আছে।',
  '1 plan is hidden.': '1টি প্ল্যান লুকানো আছে।',
  '{count} plans are hidden.': '{count}টি প্ল্যান লুকানো আছে।',
  'Subscription growth, by month': 'মাস অনুযায়ী নতুন সাবস্ক্রিপশন',
  'New subscriptions that started each month. A renewal is not a new start.':
    'প্রতি মাসে শুরু হওয়া নতুন সাবস্ক্রিপশন। নবায়ন নতুন শুরু নয়।',
  'Months with fewer than 5 new accounts are hidden for privacy.':
    'যেসব মাসে 5টির কম নতুন অ্যাকাউন্ট, গোপনীয়তার জন্য সেগুলো লুকানো।',
  '{count} subscriptions started in this period.': 'এই সময়কালে {count}টি সাবস্ক্রিপশন শুরু হয়েছে।',
  'No subscription has started yet.': 'এখনো কোনো সাবস্ক্রিপশন শুরু হয়নি।',
  'Recorded cancellations, by month': 'মাস অনুযায়ী রেকর্ড হওয়া বাতিল',
  'Subscriptions marked as cancelled in each month.': 'প্রতি মাসে বাতিল হিসেবে চিহ্নিত সাবস্ক্রিপশন।',
  'Months with fewer than 5 cancelling accounts are hidden for privacy.':
    'যেসব মাসে 5টির কম অ্যাকাউন্ট বাতিল করেছে, গোপনীয়তার জন্য সেগুলো লুকানো।',
  '{count} cancellations recorded in this period.': 'এই সময়কালে {count}টি বাতিল রেকর্ড হয়েছে।',
  'No cancellation is recorded.': 'কোনো বাতিল রেকর্ড হয়নি।',
  'Pharmacies by plan': 'প্ল্যান অনুযায়ী ফার্মেসি',
  'How many pharmacies are on each plan.': 'কোন প্ল্যানে কতগুলো ফার্মেসি আছে।',
  'Plans with fewer than 5 pharmacies are hidden for privacy.':
    'যেসব প্ল্যানে 5টির কম ফার্মেসি, গোপনীয়তার জন্য সেগুলো লুকানো।',
  '{count} pharmacies across all plans.': 'সব প্ল্যান মিলিয়ে {count}টি ফার্মেসি।',
  'Muthoy’s own subscription income is on the billing pages, not here.':
    'Muthoy-এর নিজের সাবস্ক্রিপশন আয় বিলিং পৃষ্ঠায় আছে, এখানে নয়।',
  'How each chart is counted': 'প্রতিটি চার্ট কীভাবে গোনা হয়',

  // ── components/NetSalesTrend (the pharmacies' sales after refunds, a chart).
  //    `{caption}` is the metric caption, already in Bengali from ./common.ts.
  //    The pharmacies' money is বিক্রি, never আয়.
  '{caption}, by month': 'মাস অনুযায়ী {caption}',
  '{caption}, by day': 'দিন অনুযায়ী {caption}',
  'Refund-subtracted takings across pharmacies, in taka. This is the pharmacies’ own money, not Muthoy’s — Muthoy’s own figures are on the billing page.':
    'ফেরত বাদ দিয়ে সব ফার্মেসির বিক্রি, টাকায়। এটি ফার্মেসিগুলোর নিজের টাকা, Muthoy-এর নয় — Muthoy-এর নিজের হিসাব বিলিং পৃষ্ঠায় আছে।',
  Taka: 'টাকা',
  // The analytics page's empty sentence for that chart.
  'No sale has been recorded in this range, so there is no sales series.':
    'এই সময়ে কোনো বিক্রি রেকর্ড হয়নি, তাই চার্টে দেখানোর কিছু নেই।',

  // ── /maps
  'Where pharmacies are. A pharmacy is shown only with its owner’s agreement.':
    'ফার্মেসিগুলো কোথায় আছে। মালিক রাজি থাকলেই কেবল একটি ফার্মেসি দেখানো হয়।',
  'The map is switched off': 'মানচিত্র বন্ধ আছে',
  'The map is switched off in Settings. Nothing is hidden by this page itself.':
    'সেটিংসে মানচিত্র বন্ধ করা আছে। এই পৃষ্ঠা নিজে কিছু লুকায়নি।',
  'The settings store could not be read, so the map was not loaded. The map has not been switched off.':
    'সেটিংস পড়া যায়নি, তাই মানচিত্র লোড করা হয়নি। মানচিত্র বন্ধ করা হয়নি।',
  'This filter cannot be used': 'এই ফিল্টার ব্যবহার করা যাবে না',
  'Clear the filters and choose again.': 'ফিল্টার রিসেট করে আবার বেছে নিন।',
  '1 pharmacy registered': '1টি ফার্মেসি নিবন্ধিত',
  '{count} pharmacies registered': '{count}টি ফার্মেসি নিবন্ধিত',
  '{count} match the filters': 'ফিল্টারের সাথে মেলে {count}টি',
  'Filter the map': 'মানচিত্র ফিল্টার করুন',
  'Any district': 'যেকোনো জেলা',
  'Subscription status': 'সাবস্ক্রিপশনের অবস্থা',
  'No subscription': 'সাবস্ক্রিপশন নেই',
  'Pharmacy map': 'ফার্মেসির মানচিত্র',
  'Each dot is one pharmacy whose owner agreed to share its location.':
    'প্রতিটি বিন্দু একটি ফার্মেসি, যার মালিক লোকেশন জানাতে রাজি হয়েছেন।',
  'Loading the pharmacy map…': 'ফার্মেসির মানচিত্র লোড হচ্ছে…',
  'Pharmacy map showing 1 location.': 'ফার্মেসির মানচিত্র, 1টি লোকেশন দেখানো হচ্ছে।',
  'Pharmacy map showing {count} locations.': 'ফার্মেসির মানচিত্র, {count}টি লোকেশন দেখানো হচ্ছে।',
  'The map could not be loaded.': 'মানচিত্র লোড করা যায়নি।',
  '1 location is plotted.': '1টি লোকেশন দেখানো হয়েছে।',
  '{count} locations are plotted.': '{count}টি লোকেশন দেখানো হয়েছে।',
  '1 further pharmacy has a coordinate but no consent record, and is not shown.':
    'আরও 1টি ফার্মেসির লোকেশন আছে কিন্তু মালিকের সম্মতি নেই, তাই দেখানো হয়নি।',
  '{count} further pharmacies have a coordinate but no consent record, and are not shown.':
    'আরও {count}টি ফার্মেসির লোকেশন আছে কিন্তু মালিকের সম্মতি নেই, তাই দেখানো হয়নি।',
  'The map is not switched on yet': 'মানচিত্র এখনো চালু হয়নি',
  'No pharmacy has shared its location yet': 'এখনো কোনো ফার্মেসি লোকেশন জানায়নি',
  'A map provider has to be approved first. Until then no map is loaded and no location is sent anywhere.':
    'আগে একটি মানচিত্র সেবাদাতা অনুমোদন করতে হবে। ততদিন কোনো মানচিত্র লোড হয় না এবং কোনো লোকেশন কোথাও পাঠানো হয় না।',
  'A pharmacy appears here only after its owner agrees to share its location.':
    'মালিক লোকেশন জানাতে রাজি হলেই কেবল একটি ফার্মেসি এখানে দেখা যায়।',
  '1 pharmacy has a coordinate on record and is being withheld.':
    '1টি ফার্মেসির লোকেশন রেকর্ডে আছে, কিন্তু তা দেখানো হচ্ছে না।',
  '{count} pharmacies have a coordinate on record and are being withheld.':
    '{count}টি ফার্মেসির লোকেশন রেকর্ডে আছে, কিন্তু তা দেখানো হচ্ছে না।',
  'No pharmacy has a coordinate on record, so nothing is being withheld. Nothing in the mobile app captures one today.':
    'কোনো ফার্মেসির লোকেশন রেকর্ডে নেই, তাই কিছুই লুকানো হচ্ছে না। মোবাইল অ্যাপ এখন লোকেশন সংগ্রহ করে না।',
  'Map key': 'মানচিত্রের রঙের অর্থ',
  'Plan: {plan}': 'প্ল্যান: {plan}',
  'Zoom in': 'বড় করে দেখুন',
  'Zoom out': 'ছোট করে দেখুন',
  'Pharmacies by district': 'জেলা অনুযায়ী ফার্মেসি',
  '{count} districts have pharmacies.': '{count}টি জেলায় ফার্মেসি আছে।',
  '{district} has the most pharmacies: {count}.': 'সবচেয়ে বেশি ফার্মেসি {district} জেলায়: {count}টি।',
  'Every registered pharmacy, whatever the filters above. Select a district to see its pharmacies.':
    'ওপরের ফিল্টার যা-ই হোক, সব নিবন্ধিত ফার্মেসি। কোনো জেলার ফার্মেসিগুলো দেখতে জেলাটি বেছে নিন।',
  'No district given': 'জেলা দেওয়া নেই',
};
