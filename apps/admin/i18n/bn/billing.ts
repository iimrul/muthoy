// Bengali for the subscription and payment-order pages (app/subscriptions,
// app/payments).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.

export const billing: Record<string, string> = {
  // ── /subscriptions: hero and summary
  'Who is on a trial, who pays, and whose plan ends soon.':
    'কে ট্রায়ালে আছে, কে টাকা দিচ্ছে, আর কার প্ল্যান শিগগির শেষ হবে।',
  'Payment orders': 'পেমেন্ট অর্ডার',
  'On trial': 'ট্রায়ালে আছে',
  'Trying Muthoy free for now.': 'এখন ফ্রিতে Muthoy ব্যবহার করে দেখছে।',
  Paying: 'টাকা দিচ্ছে',
  'Paid plan is on.': 'পেইড প্ল্যান চালু আছে।',
  'Paid plan is on. Plus {count} given free by an admin.':
    'পেইড প্ল্যান চালু আছে। এ ছাড়া {count}টি অ্যাডমিন ফ্রিতে দিয়েছেন।',
  'In extra time': 'অতিরিক্ত সময়ে আছে',
  'Payment is late. Paid features stay on for a short time.':
    'পেমেন্ট দেরিতে। অল্প কিছুদিন পেইড সুবিধা চালু থাকবে।',
  Ended: 'শেষ হয়েছে',
  'No paid features now.': 'এখন কোনো পেইড সুবিধা নেই।',
  'Counted from the {count} subscriptions on this page of the list.':
    'তালিকার এই পাতার {count}টি সাবস্ক্রিপশন থেকে গোনা হয়েছে।',
  'Counted from every subscription that matches these filters.':
    'এই ফিল্টারের সাথে মেলে এমন সব সাবস্ক্রিপশন থেকে গোনা হয়েছে।',
  'Counted from every subscription on the platform.': 'প্ল্যাটফর্মের সব সাবস্ক্রিপশন থেকে গোনা হয়েছে।',
  'None of them needs attention now.': 'এখন এগুলোর কোনোটিতে নজর দেওয়ার দরকার নেই।',
  '{count} need attention: payment is late, or the plan ends within {days} days. They are marked in the list.':
    '{count}টিতে নজর দিন: পেমেন্ট দেরিতে, অথবা {days} দিনের মধ্যে প্ল্যান শেষ হবে। তালিকায় এগুলো চিহ্নিত করা আছে।',
  'What these pharmacies can use now': 'এই ফার্মেসিগুলো এখন কী ব্যবহার করতে পারে',
  'Each subscription by its access status. A status has the same colour on every page.':
    'প্রবেশাধিকারের অবস্থা অনুযায়ী প্রতিটি সাবস্ক্রিপশন। প্রতিটি অবস্থার রং সব পাতায় একই।',
  '{count} of {total} are paying now.': '{total}টির মধ্যে {count}টি এখন টাকা দিচ্ছে।',

  // ── /subscriptions: notes, filters, list
  'Some paid orders have no payment time': 'কিছু পেইড অর্ডারে পেমেন্টের সময় নেই',
  '{count} paid orders have no confirmation time, so they are not in the renewal counts.':
    '{count}টি পেইড অর্ডারে নিশ্চিত হওয়ার সময় নেই, তাই এগুলো নবায়নের হিসাবে ধরা হয়নি।',
  'See them under billing exceptions': 'বিলিংয়ের ব্যতিক্রমে এগুলো দেখুন',
  'All subscriptions': 'সব সাবস্ক্রিপশন',
  'Soonest date first. Rows that need attention are marked.':
    'যার তারিখ সবচেয়ে কাছে, সেটি আগে। যেগুলোতে নজর দিতে হবে, সেগুলো চিহ্নিত।',
  'Filter subscriptions': 'সাবস্ক্রিপশন ফিল্টার করুন',
  'Any plan': 'যেকোনো প্ল্যান',
  'Billing period': 'বিলের মেয়াদ',
  'Any period': 'যেকোনো মেয়াদ',
  Monthly: 'মাসিক',
  Annual: 'বার্ষিক',
  'Admin grant': 'অ্যাডমিনের দেওয়া',
  'That page is past the end of the list. There are {count} subscriptions in total.':
    'এই পাতাটি তালিকার শেষের পরে। মোট সাবস্ক্রিপশন {count}টি।',
  'No subscription matches these filters.': 'এই ফিল্টারের সাথে কোনো সাবস্ক্রিপশন মেলেনি।',
  'Show all subscriptions': 'সব সাবস্ক্রিপশন দেখুন',
  subscriptions: 'সাবস্ক্রিপশন',
  'That filter could not be used': 'এই ফিল্টারটি ব্যবহার করা যায়নি',
  'Nothing was loaded. Change the filter and try again.':
    'কিছুই লোড করা হয়নি। ফিল্টার বদলে আবার চেষ্টা করুন।',

  // ── /subscriptions: the table
  'Time left': 'বাকি সময়',
  'Next billing': 'পরের বিল',
  'Billed amount': 'প্ল্যানের দাম',
  Renewals: 'নবায়ন',
  'Started {date}': 'শুরু {date}',
  'Access now:': 'এখনকার প্রবেশাধিকার:',
  'Ends within a day': 'এক দিনের মধ্যে শেষ হবে',
  'Ends in 1 day': '1 দিন পরে শেষ হবে',
  'Ends in {count} days': '{count} দিন পরে শেষ হবে',
  'Ended within the last day': 'গত এক দিনের মধ্যে শেষ হয়েছে',
  'Ended 1 day ago': '1 দিন আগে শেষ হয়েছে',
  'Ended {count} days ago': '{count} দিন আগে শেষ হয়েছে',
  '{left} of {total} days left in this cycle': 'এই মেয়াদের {total} দিনের মধ্যে {left} দিন বাকি',
  'Paid through {date}': '{date} পর্যন্ত টাকা দেওয়া',
  'No charge': 'কোনো চার্জ নেই',
  'latest {date}': 'সর্বশেষ {date}',
  // lib/adminSubscriptionViews.ts nextBillingBasisLabel()
  'end of the paid cycle': 'টাকা দেওয়া মেয়াদের শেষ',
  'end of the trial': 'ট্রায়ালের শেষ',
  'end of the grace period': 'অতিরিক্ত সময়ের শেষ',
  'admin grant ends, nothing is billed': 'অ্যাডমিনের দেওয়া প্ল্যান শেষ, কোনো বিল হয় না',
  'nothing scheduled': 'কিছু ঠিক করা নেই',

  // ── /subscriptions: the two notes under the list
  'Lifecycle overrides are unavailable': 'সাবস্ক্রিপশন হাতে বদলানোর ব্যবস্থা নেই',
  'Nothing on this page changes a trial, a status or a payment. It only shows them.':
    'এই পাতা থেকে ট্রায়াল, অবস্থা বা পেমেন্ট বদলানো যায় না। এখানে শুধু দেখা যায়।',
  'To give a pharmacy Pro or Ultra for some days, open its account page and use the plan grant.':
    'কোনো ফার্মেসিকে কিছুদিনের জন্য প্রো বা আল্ট্রা দিতে, তার অ্যাকাউন্টের পাতা খুলে প্ল্যান দেওয়ার ব্যবস্থা ব্যবহার করুন।',
  'Change history': 'পরিবর্তনের ইতিহাস',
  'Subscription, payment and account actions, newest first.':
    'সাবস্ক্রিপশন, পেমেন্ট আর অ্যাকাউন্টের কাজ, নতুনগুলো আগে।',
  'No subscription, payment or account action has been recorded yet.':
    'সাবস্ক্রিপশন, পেমেন্ট বা অ্যাকাউন্টের কোনো কাজ এখনো লেখা হয়নি।',
  What: 'কী',

  // ── /payments
  'Every payment a pharmacy started, newest first.': 'ফার্মেসিগুলো যত পেমেন্ট শুরু করেছে, নতুনগুলো আগে।',
  'All orders': 'সব অর্ডার',
  'Every order ever started.': 'এ পর্যন্ত শুরু হওয়া সব অর্ডার।',
  'The payment company confirmed these.': 'পেমেন্ট কোম্পানি এগুলো নিশ্চিত করেছে।',
  'Still open': 'এখনো খোলা',
  'Started, not finished yet.': 'শুরু হয়েছে, এখনো শেষ হয়নি।',
  '{count} of them ran out of time.': 'এর মধ্যে {count}টির সময় শেষ হয়ে গেছে।',
  'Not paid': 'টাকা দেওয়া হয়নি',
  'Failed, cancelled, or closed after the time ran out.': 'ব্যর্থ, বাতিল হয়েছে, অথবা সময় শেষ হওয়ায় বন্ধ।',
  'Online payment is switched off': 'অনলাইন পেমেন্ট বন্ধ আছে',
  'No payment company is connected, so no pharmacy can pay online now. The orders here are old records.':
    'কোনো পেমেন্ট কোম্পানি যুক্ত নেই, তাই এখন কোনো ফার্মেসি অনলাইনে টাকা দিতে পারে না। এখানের অর্ডারগুলো পুরোনো রেকর্ড।',
  'No payment order has been created yet.': 'এখনো কোনো পেমেন্ট অর্ডার তৈরি হয়নি।',
  'Where the orders stand': 'অর্ডারগুলোর অবস্থা',
  'Each order by its state. A state has the same colour on every page.':
    'অবস্থা অনুযায়ী প্রতিটি অর্ডার। প্রতিটি অবস্থার রং সব পাতায় একই।',
  '{count} of {total} orders were paid.': '{total}টি অর্ডারের মধ্যে {count}টির টাকা দেওয়া হয়েছে।',
  'What each state means': 'কোন অবস্থার কী মানে',
  'All payment orders': 'সব পেমেন্ট অর্ডার',
  'Newest first. The amount is what the order was for, not money received.':
    'নতুনগুলো আগে। টাকার অঙ্কটি অর্ডারের দাম, হাতে পাওয়া টাকা নয়।',
  'Order amount': 'অর্ডারের দাম',
  'Provider messages': 'পেমেন্ট কোম্পানির বার্তা',
  '1 message': '1টি বার্তা',
  '{count} messages': '{count}টি বার্তা',
  'Latest:': 'সর্বশেষ:',
  'Time ran out': 'সময় শেষ',
  'Stale order': 'সময় পেরোনো অর্ডার',
  'Mark expired': 'মেয়াদ শেষ হিসেবে চিহ্নিত করুন',
  'Closes this order. It was never paid.': 'এই অর্ডারটি বন্ধ হবে। এর টাকা কখনো দেওয়া হয়নি।',
  'That did not work': 'কাজটি হয়নি',
  'Done, but not written to the log': 'কাজ হয়েছে, কিন্তু লগে লেখা যায়নি',
  // lib/adminOutcomes.ts: the three outcome sentences /payments can show
  'Payment order marked expired.': 'পেমেন্ট অর্ডারটি মেয়াদ শেষ হিসেবে চিহ্নিত হয়েছে।',
  'That action could not be confirmed. Check its current state before retrying. The server log has the details.':
    'কাজটি নিশ্চিত করা যায়নি। আবার চেষ্টার আগে এর এখনকার অবস্থা দেখে নিন। বিস্তারিত সার্ভারের লগে আছে।',
  'The change WAS applied, but it could not be written to the audit log. Do not retry this submission. The server log holds the record.':
    'পরিবর্তনটি হয়েছে, কিন্তু কার্যক্রমের লগে লেখা যায়নি। আবার জমা দেবেন না। রেকর্ডটি সার্ভারের লগে আছে।',
  // lib/adminBillingPresentation.ts paymentStateMeaning()
  'A payment was started, but the pharmacy did not go on to pay.':
    'পেমেন্ট শুরু হয়েছিল, কিন্তু ফার্মেসি টাকা দেয়নি।',
  'Waiting for the payment company to confirm it.': 'পেমেন্ট কোম্পানির নিশ্চিত করার অপেক্ষায়।',
  'Paid. The payment company confirmed the money.': 'টাকা দেওয়া হয়েছে। পেমেন্ট কোম্পানি তা নিশ্চিত করেছে।',
  'The payment did not go through.': 'পেমেন্টটি সম্পন্ন হয়নি।',
  'Stopped before it was paid: the pharmacy cancelled it, or another payment of theirs went through first.':
    'টাকা দেওয়ার আগেই থামানো হয়েছে: ফার্মেসি নিজে বাতিল করেছে, অথবা তাদের আরেকটি পেমেন্ট আগে সম্পন্ন হয়েছে।',
  'Not paid in time, so the order was closed.': 'সময়মতো টাকা না আসায় অর্ডারটি বন্ধ হয়েছে।',
  'This state has no plain description yet.': 'এই অবস্থার সহজ ব্যাখ্যা এখনো লেখা হয়নি।',
};
