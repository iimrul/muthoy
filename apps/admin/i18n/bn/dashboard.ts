// Bengali for the Dashboard (app/page.tsx and the card of five checks it
// renders, components/DashboardChecks.tsx).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const dashboard: Record<string, string> = {
  // ── the hero ──
  Overview: 'সারসংক্ষেপ',
  'All pharmacies together — today, {date}.': 'সব ফার্মেসির মোট হিসাব — আজ, {date}।',
  'Updated {time}': 'সর্বশেষ আপডেট {time}',

  // ── the tiles: one short sentence under each figure ──
  'Deleted pharmacies are not counted.': 'মুছে ফেলা ফার্মেসি গোনা হয়নি।',
  '{count} new in the last {days} days': 'গত {days} দিনে নতুন {count}টি',
  // 2026-12-15: how many owners those pharmacies belong to.
  'These pharmacies belong to 1 owner.': 'এই ফার্মেসিগুলোর মালিক 1 জন।',
  'These pharmacies belong to {count} owners.': 'এই ফার্মেসিগুলোর মালিক {count} জন।',
  // ...and how many of them no owner account is linked to yet.
  '1 pharmacy has no owner account yet.': '1টি ফার্মেসির এখনো মালিকের অ্যাকাউন্ট নেই।',
  '{count} pharmacies have no owner account yet.': '{count}টি ফার্মেসির এখনো মালিকের অ্যাকাউন্ট নেই।',
  'Shown once 5 or more pharmacies have sold today.':
    'আজ 5টি বা তার বেশি ফার্মেসি বিক্রি করলে এটি দেখানো হবে।',
  'Pharmacies that sold something today.': 'আজ যেসব ফার্মেসি অন্তত একটি বিক্রি করেছে।',
  'Subscriptions that are running right now.': 'এই মুহূর্তে চালু থাকা সাবস্ক্রিপশন।',
  'Accounts on the free trial right now.': 'এখন ফ্রি ট্রায়ালে থাকা অ্যাকাউন্ট।',
  'Paid at least once. They may not be paying now.':
    'অন্তত একবার পেমেন্ট করেছে। এখন পেমেন্ট না-ও করতে পারে।',
  'Paid-plan features are on. {count} were given free by an admin.':
    'পেইড প্ল্যানের সুবিধা চালু আছে। এর মধ্যে {count}টি অ্যাডমিন বিনা পেমেন্টে দিয়েছেন।',
  // The owners-on-a-paid-plan tile counts owner accounts, not pharmacies.
  'Counted once per owner, however many pharmacies they have.':
    'মালিকের যতগুলো ফার্মেসিই থাকুক, একজন মালিককে একবারই গোনা হয়।',
  'What Muthoy expects to earn each month from subscriptions.':
    'সাবস্ক্রিপশন থেকে Muthoy প্রতি মাসে যে আয় আশা করে।',
  'Not shown yet, to protect the privacy of each pharmacy.':
    'প্রতিটি ফার্মেসির গোপনীয়তা রক্ষার জন্য এটি এখনো দেখানো হচ্ছে না।',
  'What the pharmacies sold today, after refunds.': 'ফেরত বাদ দিয়ে আজ ফার্মেসিগুলোর মোট বিক্রি।',
  'Pharmacy sales are what the pharmacies sold, after refunds. They are not the income of Muthoy.':
    'ফার্মেসির বিক্রি মানে ফেরত বাদ দিয়ে ফার্মেসিগুলো যা বিক্রি করেছে। এটি Muthoy-এর আয় নয়।',
  'Your account is not allowed to see the subscription income of Muthoy.':
    'আপনার অ্যাকাউন্টের Muthoy-এর সাবস্ক্রিপশন আয় দেখার অনুমতি নেই।',

  // ── a platform with no pharmacy yet ──
  'No pharmacy has joined yet': 'এখনো কোনো ফার্মেসি যুক্ত হয়নি',
  'The numbers on this page will fill in when the first pharmacy registers in the app.':
    'প্রথম ফার্মেসি অ্যাপে নিবন্ধন করলে এই পৃষ্ঠার সংখ্যাগুলো আসতে শুরু করবে।',

  // ── the five checks ──
  'Needs your attention': 'যেগুলোতে নজর দেওয়া দরকার',
  '{count} of {total} checks need attention. A 0 means that check is clear.':
    '{total}টি চেকের মধ্যে {count}টিতে নজর দরকার। 0 মানে ওই চেকে কোনো সমস্যা নেই।',
  'How each check is counted': 'প্রতিটি চেক কীভাবে গোনা হয়',
  // The five labels lib/adminDashboard.ts owns (the card calls `t(alert.label)`).
  'Subscriptions expiring within 7 days': '7 দিনের মধ্যে মেয়াদ শেষ হবে এমন সাবস্ক্রিপশন',
  'Accounts past due or in grace': 'বকেয়া বা অতিরিক্ত সময়ে থাকা অ্যাকাউন্ট',
  'Pharmacies with no billing account': 'বিলিং অ্যাকাউন্ট নেই এমন ফার্মেসি',
  'Payment orders open past expiry': 'সময় পেরিয়ে যাওয়া অসম্পূর্ণ পেমেন্ট',
  'Provider events rejected': 'পেমেন্ট সেবার গ্রহণ না হওয়া বার্তা',
  'Plans that end in the next {days} days. Remind these pharmacies to renew.':
    'আগামী {days} দিনের মধ্যে যেসব প্ল্যানের মেয়াদ শেষ হবে। এই ফার্মেসিগুলোকে নবায়নের কথা মনে করিয়ে দিন।',
  'Payment is late. These accounts will lose paid features soon.':
    'পেমেন্ট দেরি হয়েছে। এই অ্যাকাউন্টগুলো শিগগিরই পেইড সুবিধা হারাবে।',
  'Registered more than {hours} hours ago, but billing is still not set up.':
    '{hours} ঘণ্টার বেশি আগে নিবন্ধন করেছে, কিন্তু বিলিং এখনো চালু হয়নি।',
  'Payments that were started but never finished, and their time has run out.':
    'যেসব পেমেন্ট শুরু হয়েছিল কিন্তু শেষ হয়নি, আর সময়ও পেরিয়ে গেছে।',
  'Payment messages the server could not accept. Each may be a payment that was not counted.':
    'পেমেন্ট সেবার যেসব বার্তা সার্ভার গ্রহণ করতে পারেনি। প্রতিটি হয়তো এমন একটি পেমেন্ট, যা গোনা হয়নি।',

  // ── the two 30-day charts ──
  'New pharmacies, last {days} days': 'নতুন ফার্মেসি, গত {days} দিন',
  'How many pharmacies joined each day.': 'প্রতিদিন কতটি ফার্মেসি যুক্ত হয়েছে।',
  '{count} new pharmacies in the last {days} days.': 'গত {days} দিনে {count}টি নতুন ফার্মেসি।',
  '1 new pharmacy in the last {days} days.': 'গত {days} দিনে 1টি নতুন ফার্মেসি।',
  'No new pharmacy in the last {days} days.': 'গত {days} দিনে কোনো নতুন ফার্মেসি নেই।',
  'New pharmacies': 'নতুন ফার্মেসি',
  'No pharmacy has joined yet. This chart will start to fill when the first one registers.':
    'এখনো কোনো ফার্মেসি যুক্ত হয়নি। প্রথমটি নিবন্ধন করলে এই চার্ট ভরতে শুরু করবে।',
  'Pharmacies selling each day, last {days} days': 'প্রতিদিন বিক্রি করা ফার্মেসি, গত {days} দিন',
  'How many pharmacies sold something each day.': 'প্রতিদিন কতটি ফার্মেসি কিছু বিক্রি করেছে।',
  'Busiest day: {count} pharmacies sold on {date}.':
    'সবচেয়ে ব্যস্ত দিন: {date} তারিখে {count}টি ফার্মেসি বিক্রি করেছে।',
  'Days when fewer than 5 pharmacies sold are hidden for privacy.':
    'যেসব দিনে 5টির কম ফার্মেসি বিক্রি করেছে, সেই দিনগুলো গোপনীয়তার জন্য লুকানো থাকে।',
  'Pharmacies selling': 'বিক্রি করা ফার্মেসি',
  '1 day is hidden.': '1 দিন লুকানো আছে।',
  '{count} days are hidden.': '{count} দিন লুকানো আছে।',
  'No pharmacy has recorded a sale yet.': 'এখনো কোনো ফার্মেসি বিক্রি রেকর্ড করেনি।',

  // ── subscriptions, one bar split by state ──
  'Subscriptions by status': 'অবস্থা অনুযায়ী সাবস্ক্রিপশন',
  'How many subscriptions are in each state.': 'প্রতিটি অবস্থায় কতটি সাবস্ক্রিপশন আছে।',
  '{count} subscriptions in total.': 'মোট {count}টি সাবস্ক্রিপশন।',
  '1 subscription in total.': 'মোট 1টি সাবস্ক্রিপশন।',
  'No subscription has been created yet.': 'এখনো কোনো সাবস্ক্রিপশন তৈরি হয়নি।',

  // ── the newest pharmacies ──
  'Newest pharmacies': 'সবচেয়ে নতুন ফার্মেসি',
  'The most recently registered pharmacies.': 'সবচেয়ে সম্প্রতি নিবন্ধন করা ফার্মেসিগুলো।',
  'All pharmacies': 'সব ফার্মেসি',
  'No pharmacy has registered yet, so there is nothing recent to show.':
    'এখনো কোনো ফার্মেসি নিবন্ধন করেনি, তাই দেখানোর মতো নতুন কিছু নেই।',
  'Not set up': 'চালু হয়নি',
};
