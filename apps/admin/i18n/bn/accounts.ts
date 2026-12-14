// Bengali for the billing-account pages (app/accounts, app/accounts/[id]).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const accounts: Record<string, string> = {
  // Loading label (app/accounts/[id]/loading.tsx).
  'this account': 'এই অ্যাকাউন্ট',

  // The list (app/accounts/page.tsx).
  'Owner accounts and plans': 'মালিকের অ্যাকাউন্ট ও প্ল্যান',
  'One line for each shop owner. Open one to see their plan or give more days.':
    'প্রতিটি মালিকের জন্য একটি লাইন। প্ল্যান দেখতে বা মেয়াদ বাড়াতে একটি খুলুন।',
  'Owner accounts': 'মালিকের অ্যাকাউন্ট',
  'One for each owner.': 'প্রতিটি মালিকের একটি।',
  'On a paid plan': 'পেইড প্ল্যানে আছে',
  'Pro or Ultra.': 'প্রো বা আল্ট্রা।',
  'On the free plan': 'ফ্রি প্ল্যানে আছে',
  'No paid plan right now.': 'এখন কোনো পেইড প্ল্যান নেই।',
  'Ending soon': 'শীঘ্রই শেষ হবে',
  'Last day within {days} days.': 'শেষ দিন {days} দিনের মধ্যে।',
  'Plans across all owners': 'সব মালিকের প্ল্যান',
  'Each owner’s plan on record.': 'রেকর্ডে থাকা প্রতিটি মালিকের প্ল্যান।',
  '{paid} of {total} owners are on a paid plan.': '{total} জন মালিকের মধ্যে {paid} জন পেইড প্ল্যানে আছেন।',
  'No owner has an account yet.': 'এখনো কোনো মালিকের অ্যাকাউন্ট নেই।',
  'No owner has an account yet. One appears as soon as a pharmacy registers.':
    'এখনো কোনো মালিকের অ্যাকাউন্ট নেই। ফার্মেসি রেজিস্টার করলেই এখানে আসবে।',
  'All owner accounts': 'সব মালিকের অ্যাকাউন্ট',
  'Showing {shown} of {total} accounts.': '{total}টি অ্যাকাউন্টের মধ্যে {shown}টি দেখানো হচ্ছে।',
  'Show accounts': 'অ্যাকাউন্ট দেখান',
  All: 'সব',
  'Search owner accounts': 'মালিকের অ্যাকাউন্ট খুঁজুন',
  'Main shop name': 'প্রধান দোকানের নাম',
  'No account matches this view.': 'এই ফিল্টারে কোনো অ্যাকাউন্ট মেলেনি।',
  'Show all': 'সব দেখুন',
  'Owner’s main shop': 'মালিকের প্রধান দোকান',
  'Works until': 'যতদিন চলবে',
  Joined: 'যোগ দিয়েছে',
  'Account without a shop name': 'দোকানের নাম ছাড়া অ্যাকাউন্ট',
  'Shops: {shops} · People: {people}': 'দোকান: {shops} · ব্যবহারকারী: {people}',
  'Give or extend plan': 'প্ল্যান দিন বা মেয়াদ বাড়ান',

  // One account (app/accounts/[id]/page.tsx and components/accounts/).
  'Owner account': 'মালিকের অ্যাকাউন্ট',
  'What this owner can use, until when, and what you can do.':
    'এই মালিক কী ব্যবহার করতে পারেন, কতদিন, আর আপনি কী করতে পারেন।',
  'Open the pharmacy': 'ফার্মেসি খুলুন',
  'It worked, but the record of it could not be saved.': 'কাজটি হয়েছে, কিন্তু এর রেকর্ড সেভ হয়নি।',
  'Do not press it again. Tell the technical person.': 'আবার চাপবেন না। টেকনিক্যাল ব্যক্তিকে জানান।',
  'We are not sure it worked.': 'কাজটি হয়েছে কিনা নিশ্চিত নই।',
  'Look at the plan below before you try again.': 'আবার চেষ্টা করার আগে নিচে প্ল্যানটি দেখে নিন।',
  'Done. The plan was given.': 'হয়ে গেছে। প্ল্যান দেওয়া হয়েছে।',
  'The dates below are the new ones. The shop sees them the next time its phone is online.':
    'নিচের তারিখগুলো নতুন। দোকানের ফোন পরেরবার অনলাইনে এলে এগুলো দেখা যাবে।',
  'Done. Limits re-checked.': 'হয়ে গেছে। সীমা আবার মিলিয়ে নেওয়া হয়েছে।',

  'What can this pharmacy use right now?': 'এই ফার্মেসি এখন কী ব্যবহার করতে পারে?',
  'The paid plan is on.': 'পেইড প্ল্যান চালু আছে।',
  'The free trial is running.': 'ফ্রি ট্রায়াল চলছে।',
  'The payment is late. The plan is still on for now.': 'পেমেন্ট বকেয়া। প্ল্যান আপাতত চালু আছে।',
  'The paid days are over. The extra time is running.': 'পেইড দিন শেষ। অতিরিক্ত সময় চলছে।',
  'The plan was cancelled.': 'প্ল্যান বাতিল হয়েছে।',
  'The plan has ended.': 'প্ল্যানের মেয়াদ শেষ।',
  'No plan has been set up for this owner yet.': 'এই মালিকের জন্য এখনো কোনো প্ল্যান সেট হয়নি।',
  Shops: 'দোকান',
  'People using it': 'ব্যবহারকারী (জন)',
  'Last checked by the shop’s phone': 'দোকানের ফোন সর্বশেষ যাচাই করেছে',
  'Account opened': 'অ্যাকাউন্ট খোলা হয়েছে',

  'Until when?': 'কতদিন পর্যন্ত?',
  'Paid until': 'যতদিন পর্যন্ত পেইড',
  'Extra time until': 'অতিরিক্ত সময় যতদিন',
  'Free trial ends': 'ফ্রি ট্রায়াল শেষ হবে',
  '{count} days left.': 'আর {count} দিন বাকি।',
  'Ends tomorrow.': 'আগামীকাল শেষ হবে।',
  'Ends today.': 'আজ শেষ হবে।',
  'Ended {count} days ago.': '{count} দিন আগে শেষ হয়েছে।',
  'No end date is recorded for this owner yet.': 'এই মালিকের জন্য এখনো কোনো শেষ তারিখ রেকর্ডে নেই।',
  'Extra time is the 7 days after the paid days end.': 'পেইড দিন শেষ হওয়ার পরের 7 দিন হলো অতিরিক্ত সময়।',

  'What can I do?': 'আমি কী করতে পারি?',
  'Give this owner a paid plan': 'এই মালিককে পেইড প্ল্যান দিন',
  'Choose the plan and the number of days. If paid days are still left, the new days are added after them.':
    'প্ল্যান ও কত দিন তা বেছে নিন। আগের পেইড দিন বাকি থাকলে নতুন দিনগুলো তার পরে যোগ হবে।',
  'How many days?': 'কত দিন?',
  'From 1 to 366 days.': '1 থেকে 366 দিন।',
  'Why are you giving this?': 'কেন দিচ্ছেন?',
  'At least 5 letters. Saved with your name.': 'কমপক্ষে 5 অক্ষর। আপনার নামসহ সেভ থাকবে।',
  'New paid-until date': 'নতুন পেইড শেষের তারিখ',
  'Days already paid': 'আগেই পেইড দিন',
  'New days': 'নতুন দিন',
  'Extra time (7 days)': 'অতিরিক্ত সময় (7 দিন)',
  'The new days start today.': 'নতুন দিনগুলো আজ থেকে শুরু।',
  'The new days start after the days already paid.': 'নতুন দিনগুলো আগের পেইড দিনের পরে শুরু।',
  'Enter a whole number of days from 1 to 366 to see the dates.':
    'তারিখ দেখতে 1 থেকে 366 এর মধ্যে পূর্ণ সংখ্যায় দিন লিখুন।',
  'This is a preview. The server sets the final dates when you confirm.':
    'এটি আগাম দেখা। আপনি নিশ্চিত করলে সার্ভার চূড়ান্ত তারিখ ঠিক করবে।',
  'Paid until {paid}, extra time until {extra}.': '{paid} পর্যন্ত পেইড, {extra} পর্যন্ত অতিরিক্ত সময়।',
  'This changes the plan from Ultra to Pro.': 'এতে প্ল্যান আল্ট্রা থেকে প্রো হয়ে যাবে।',
  'This changes the plan from Pro to Ultra.': 'এতে প্ল্যান প্রো থেকে আল্ট্রা হয়ে যাবে।',
  'Give plan': 'প্ল্যান দিন',
  'The plan and the days above are saved with your name and reason. The shop sees them the next time its phone is online.':
    'উপরের প্ল্যান ও দিন আপনার নাম ও কারণসহ সেভ হবে। দোকানের ফোন পরেরবার অনলাইনে এলে দেখা যাবে।',
  'Yes, give the plan': 'হ্যাঁ, প্ল্যান দিন',
  'Re-check shop and staff limits': 'দোকান ও কর্মীর সীমা আবার মিলিয়ে নিন',
  'Makes this owner’s shops and staff match what the plan allows. It does not give or extend a plan.':
    'প্ল্যানে যতগুলো দোকান ও কর্মী চলে, সেই অনুযায়ী ঠিক করে দেয়। এতে প্ল্যান দেওয়া বা মেয়াদ বাড়ানো হয় না।',
  'Re-check limits': 'সীমা মিলিয়ে নিন',
  'Extra shops become view-only and extra staff are paused. Those within the limit are switched back on.':
    'বাড়তি দোকান শুধু দেখার অবস্থায় যাবে এবং বাড়তি কর্মী বন্ধ থাকবে। সীমার ভেতরের গুলো আবার চালু হবে।',
  'Yes, re-check now': 'হ্যাঁ, এখনই মিলিয়ে নিন',
  'Your role can view this page but cannot change plans.':
    'আপনার ভূমিকা দিয়ে এই পাতা দেখা যায়, কিন্তু প্ল্যান বদলানো যায় না।',
  'The phone updates its plan by itself': 'ফোন নিজেই প্ল্যান আপডেট করে',
  'The shop’s phone checks its plan whenever it goes online. There is nothing to press for that.':
    'দোকানের ফোন অনলাইনে এলেই প্ল্যান যাচাই করে নেয়। এর জন্য এখানে কিছু চাপতে হবে না।',

  'Shops on this account': 'এই অ্যাকাউন্টের দোকান',
  'No shop is linked to this owner.': 'এই মালিকের সাথে কোনো দোকান যুক্ত নেই।',
  'Shop access': 'দোকানের অবস্থা',
  'Plan history': 'প্ল্যানের ইতিহাস',
  'Newest first.': 'নতুনগুলো আগে।',
  'No paid plan has ever been given or bought.': 'এখনো কোনো পেইড প্ল্যান দেওয়া বা কেনা হয়নি।',
  '{plan}, given by an admin': '{plan}, অ্যাডমিন দিয়েছেন',
  '{plan}, paid online': '{plan}, অনলাইনে পেমেন্ট',
  'From {date}': '{date} থেকে',
  'Paid until {date}': '{date} পর্যন্ত পেইড',
  'People with access': 'যাদের প্রবেশাধিকার আছে',
  'Nobody has access yet.': 'এখনো কারো প্রবেশাধিকার নেই।',
  Manager: 'ম্যানেজার',
  Paused: 'বন্ধ আছে',
  'Other roles': 'অন্য ভূমিকা',
  'Account ID': 'অ্যাকাউন্ট আইডি',
  'Main shop ID': 'প্রধান দোকানের আইডি',
};
