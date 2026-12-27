// Bengali for the control pages (app/admins, app/audit, app/settings).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.
// Shared words (statuses, plans, roles, verbs, the metric captions) already
// live in ./common.ts: do not repeat them here.
//
// Files: app/admins/page.tsx, app/settings/page.tsx, components/control/*,
// lib/adminControlPresentation.ts. (The Audit page's words, which /admins
// reuses for its security history, live in ./support.ts.) Migration 50 adds
// the admin-account words: app/account/password/page.tsx,
// lib/adminPasswordRules.ts, and the new sentences of app/login/page.tsx and
// of the account block in app/layout.tsx.

export const control: Record<string, string> = {
  // ── /admins: the page and its outcome banners ──
  'People who can open this panel, and what each one can do.':
    'কারা এই প্যানেল খুলতে পারেন, আর প্রত্যেকে কী করতে পারেন।',
  'Saved. The new access applies on that person’s next page.':
    'সেভ হয়েছে। ওই ব্যক্তি পরের পেজ খুললেই নতুন প্রবেশাধিকার চালু হবে।',
  'Done. That person is signed out everywhere.': 'হয়ে গেছে। ওই ব্যক্তি সব জায়গা থেকে লগআউট হয়েছেন।',
  'No admin account is set up, so nobody can use this panel.':
    'কোনো অ্যাডমিন অ্যাকাউন্ট তৈরি নেই, তাই কেউ এই প্যানেল ব্যবহার করতে পারবেন না।',
  'You can look, but not change access.': 'আপনি দেখতে পারবেন, কিন্তু প্রবেশাধিকার বদলাতে পারবেন না।',
  'The change was made, but it was not written to the activity log.':
    'পরিবর্তনটি হয়েছে, কিন্তু কার্যক্রমের লগে লেখা যায়নি।',
  'Do not try again. Tell the technical person.': 'আবার চেষ্টা করবেন না। কারিগরি দায়িত্বে থাকা ব্যক্তিকে জানান।',
  'We could not confirm the change.': 'পরিবর্তনটি হয়েছে কি না নিশ্চিত হওয়া যায়নি।',
  'Check the page below before you try again.': 'আবার চেষ্টা করার আগে নিচের পেজটি দেখে নিন।',
  'Saved.': 'সেভ হয়েছে।',

  // ── /admins: people ──
  People: 'ব্যক্তিরা',
  You: 'আপনি',
  'Limited here to': 'এখানে সীমিত করা হয়েছে',
  'Can use': 'ব্যবহার করতে পারেন',
  '{count} of {total} permissions': '{total}টির মধ্যে {count}টি অনুমতি',
  'Last seen': 'শেষ দেখা গেছে',
  'No recent activity': 'সম্প্রতি কোনো কাজ নেই',
  'Signed out everywhere': 'সব জায়গা থেকে লগআউট',
  'Signed out': 'লগআউট করা হয়েছে',
  'No access': 'প্রবেশাধিকার নেই',

  // ── /admins: the access forms ──
  'Change someone’s access': 'কারও প্রবেশাধিকার বদলান',
  'Limit a role, pause an account, or sign a person out everywhere.':
    'ভূমিকা সীমিত করুন, অ্যাকাউন্ট থামিয়ে রাখুন, বা কাউকে সব জায়গা থেকে লগআউট করুন।',
  'You are the only admin.': 'আপনিই একমাত্র অ্যাডমিন।',
  'There is nobody else to change. You cannot change your own access.':
    'বদলানোর মতো আর কেউ নেই। নিজের প্রবেশাধিকার আপনি বদলাতে পারবেন না।',
  'Limit or pause': 'সীমিত করুন বা থামান',
  'The new limit applies on that person’s next page. A role chosen here can only take away, never add.':
    'ওই ব্যক্তি পরের পেজ খুললেই নতুন সীমা চালু হবে। এখানে বেছে নেওয়া ভূমিকা শুধু কমাতে পারে, কখনো বাড়াতে পারে না।',
  Person: 'ব্যক্তি',
  'Active: can sign in': 'সক্রিয়: লগইন করতে পারবেন',
  'Paused: cannot sign in': 'থামানো: লগইন করতে পারবেন না',
  'Sign out everywhere': 'সব জায়গা থেকে লগআউট করুন',
  'Every device that person is signed in on is signed out now. They can sign in again with their password.':
    'ওই ব্যক্তি যেসব ডিভাইসে লগইন আছেন, সবগুলো থেকে এখনই লগআউট হবেন। নিজের পাসওয়ার্ড দিয়ে আবার লগইন করতে পারবেন।',
  'Yes, sign them out': 'হ্যাঁ, লগআউট করুন',

  // ── /admins: the access simulator ──
  'Try a role': 'একটি ভূমিকা যাচাই করুন',
  'Pick a role to see what a person with it can open and do.':
    'একটি ভূমিকা বেছে নিন, দেখুন সেই ভূমিকার মানুষ কী খুলতে ও করতে পারেন।',
  'Choose a role': 'ভূমিকা বেছে নিন',
  'What {role} can do': '{role} কী করতে পারেন',
  'Opens {open} of {total} pages in the menu.': 'মেনুর {total}টি পেজের মধ্যে {open}টি খুলতে পারেন।',
  Home: 'শুরু',
  Allowed: 'অনুমতি আছে',
  'Not allowed': 'অনুমতি নেই',
  'Other things it can do': 'আর যা যা করতে পারেন',
  '{count} of {total} allowed.': '{total}টির মধ্যে {count}টির অনুমতি আছে।',
  'This is a preview. It changes nothing.': 'এটি শুধু আগাম দেখা। এতে কিছুই বদলায় না।',
  'Permissions of each role': 'প্রতিটি ভূমিকার অনুমতি',
  Permission: 'অনুমতি',
  Yes: 'হ্যাঁ',
  No: 'না',

  // ── permissions in plain words (lib/adminControlPresentation.ts) ──
  'See the pharmacy list and each pharmacy': 'ফার্মেসির তালিকা ও প্রতিটি ফার্মেসি দেখা',
  'See owner accounts': 'মালিকদের অ্যাকাউন্ট দেখা',
  'See subscriptions and plans': 'সাবস্ক্রিপশন ও প্ল্যান দেখা',
  'Give a plan or change a subscription': 'প্ল্যান দেওয়া বা সাবস্ক্রিপশন বদলানো',
  'See payment orders': 'পেমেন্ট অর্ডার দেখা',
  'See income figures': 'আয়ের হিসাব দেখা',
  'See the analytics charts': 'বিশ্লেষণের চার্ট দেখা',
  'See where pharmacies are on the map': 'মানচিত্রে ফার্মেসিগুলো কোথায় তা দেখা',
  'Read support cases': 'সাপোর্ট কেস পড়া',
  'Answer and close support cases': 'সাপোর্ট কেসের উত্তর দেওয়া ও বন্ধ করা',
  'Read the panel’s activity log': 'প্যানেলের কার্যক্রমের লগ পড়া',
  'Read one pharmacy’s own activity log': 'একটি ফার্মেসির নিজের কার্যক্রমের লগ পড়া',
  'Download the activity log': 'কার্যক্রমের লগ ডাউনলোড করা',
  'See the admins and their roles': 'অ্যাডমিনদের ও তাঁদের ভূমিকা দেখা',
  'Change an admin’s role, pause or sign out an admin': 'অ্যাডমিনের ভূমিকা বদলানো, থামানো বা লগআউট করানো',
  'See the reports': 'রিপোর্ট দেখা',
  'Download reports': 'রিপোর্ট ডাউনলোড করা',
  'See the settings': 'সেটিংস দেখা',
  'Turn features on or off': 'ফিচার চালু বা বন্ধ করা',
  'Publish a money summary for good': 'টাকার সারাংশ স্থায়ীভাবে প্রকাশ করা',
  'Add medicines to a pharmacy from a sheet': 'শিট থেকে ফার্মেসিতে ওষুধ যোগ করা',

  // ── /admins: the security history ──
  'Security history': 'নিরাপত্তার ইতিহাস',
  'Role changes, sign-ins and sign-outs, newest first. Refused attempts are kept too.':
    'ভূমিকা বদল, লগইন ও লগআউট, নতুনগুলো আগে। ফিরিয়ে দেওয়া চেষ্টাগুলোও রাখা হয়।',
  'Open the activity log': 'কার্যক্রমের লগ খুলুন',
  'No role change, sign-in or sign-out has been recorded yet.':
    'এখনো কোনো ভূমিকা বদল, লগইন বা লগআউট লেখা হয়নি।',
  'Showing the {shown} most recent of {total}.': 'মোট {total}টির মধ্যে সবচেয়ে নতুন {shown}টি দেখানো হচ্ছে।',
  'Name typed: {name}': 'লেখা নাম: {name}',
  'For {name}': '{name}-এর জন্য',
  Checked: 'যাচাই',
  Action: 'কাজ',
  For: 'কার জন্য',

  // ── /settings: the page ──
  'Switch parts of the panel on or off, and check that it is set up.':
    'প্যানেলের অংশ চালু বা বন্ধ করুন, আর সব ঠিকমতো সাজানো আছে কি না দেখুন।',
  'Saved. The change applies the next time someone opens that page.':
    'সেভ হয়েছে। পরের বার কেউ ওই পেজ খুললেই পরিবর্তন চালু হবে।',
  'Nothing on this page can change the servers themselves.': 'এই পেজ থেকে সার্ভার নিজে বদলানো যায় না।',

  // ── /settings: feature switches ──
  Features: 'ফিচার',
  'Turn a part of the panel on or off for every admin.': 'সব অ্যাডমিনের জন্য প্যানেলের একটি অংশ চালু বা বন্ধ করুন।',
  'Analytics page': 'বিশ্লেষণ পেজ',
  'Charts about how pharmacies use Muthoy.': 'ফার্মেসিগুলো Muthoy কীভাবে ব্যবহার করছে তার চার্ট।',
  'Maps page': 'মানচিত্র পেজ',
  'Where pharmacies are, by district.': 'জেলা অনুযায়ী ফার্মেসিগুলো কোথায়।',
  'Report downloads as PDF': 'রিপোর্ট পিডিএফ হিসেবে ডাউনলোড',
  'Lets admins save a report as a PDF file.': 'অ্যাডমিনরা রিপোর্ট পিডিএফ ফাইল হিসেবে সেভ করতে পারেন।',
  'A switch for one part of this panel.': 'এই প্যানেলের একটি অংশের সুইচ।',
  On: 'চালু',
  Off: 'বন্ধ',
  Unclear: 'অস্পষ্ট',
  'Never changed, so it is on by default.': 'কখনো বদলানো হয়নি, তাই নিজে থেকেই চালু আছে।',
  'No record of who changed it.': 'কে বদলেছেন তার কোনো রেকর্ড নেই।',
  'Last changed by {name}.': 'শেষ বদলেছেন {name}।',
  'Last changed by {name} on {date}.': 'শেষ বদলেছেন {name}, {date} তারিখে।',
  'Turn off': 'বন্ধ করুন',
  'Turn on': 'চালু করুন',
  'Every admin loses this part of the panel until someone turns it on again.':
    'কেউ আবার চালু না করা পর্যন্ত কোনো অ্যাডমিন প্যানেলের এই অংশ পাবেন না।',
  'Every admin whose role allows it can use this part of the panel again.':
    'যাঁদের ভূমিকায় অনুমতি আছে, সেই অ্যাডমিনরা আবার এই অংশ ব্যবহার করতে পারবেন।',
  'Yes, turn it off': 'হ্যাঁ, বন্ধ করুন',
  'Yes, turn it on': 'হ্যাঁ, চালু করুন',
  'Your role can look at these, but not change them.': 'আপনার ভূমিকায় এগুলো দেখা যায়, কিন্তু বদলানো যায় না।',

  // ── /settings: messages to pharmacy owners ──
  'Messages to pharmacy owners': 'ফার্মেসির মালিকদের কাছে বার্তা',
  'What an owner would read on their phone.': 'মালিক তাঁর ফোনে যা পড়বেন।',
  'These messages are not sent yet.': 'এই বার্তাগুলো এখনো পাঠানো হয় না।',
  'Muthoy has no way to send them yet, so they cannot be changed here.':
    'Muthoy-এর এখনো এগুলো পাঠানোর ব্যবস্থা নেই, তাই এখানে বদলানো যায় না।',
  'Phone preview of this message': 'এই বার্তার ফোনে আগাম দেখা',
  Example: 'উদাহরণ',
  'Highlighted words are made-up examples.': 'চিহ্নিত শব্দগুলো বানানো উদাহরণ।',
  'Trial is ending': 'ট্রায়াল শেষ হচ্ছে',
  'For an owner whose free trial ends soon.': 'যে মালিকের ফ্রি ট্রায়াল শিগগিরই শেষ হবে।',
  'Payment not confirmed': 'পেমেন্ট নিশ্চিত হয়নি',
  'For an owner whose payment could not be checked.': 'যে মালিকের পেমেন্ট যাচাই করা যায়নি।',
  'Subscription ended': 'সাবস্ক্রিপশন শেষ',
  'For an owner whose plan has run out.': 'যে মালিকের প্ল্যানের মেয়াদ শেষ হয়েছে।',
  'A message to a pharmacy owner.': 'একজন ফার্মেসি মালিকের কাছে বার্তা।',

  // ── /settings: the system check ──
  'System check': 'সিস্টেম যাচাই',
  'Is everything the panel needs set up?': 'প্যানেলের যা যা লাগে, সব কি সাজানো আছে?',
  '{count} missing': '{count}টি নেই',
  Missing: 'নেই',
  'Not set': 'দেওয়া নেই',
  Set: 'দেওয়া আছে',
  Setting: 'সেটিং',
  'Server settings and whether each one is set': 'সার্ভারের সেটিং, আর প্রতিটি দেওয়া আছে কি না',
  'Database address': 'ডেটাবেসের ঠিকানা',
  'The panel knows where the data is.': 'তথ্য কোথায় আছে প্যানেল তা জানে।',
  'The panel does not know where the data is, so nothing loads.':
    'তথ্য কোথায় আছে প্যানেল জানে না, তাই কিছুই লোড হবে না।',
  'Database key': 'ডেটাবেসের চাবি',
  'The panel can open the data.': 'প্যানেল তথ্য খুলতে পারে।',
  'The panel cannot open the data, so nothing loads.': 'প্যানেল তথ্য খুলতে পারে না, তাই কিছুই লোড হবে না।',
  'Sign-in protection': 'লগইনের সুরক্ষা',
  'Sign-ins are protected.': 'লগইন সুরক্ষিত আছে।',
  'Sign-ins cannot be protected, so nobody can sign in.': 'লগইন সুরক্ষিত করা যাচ্ছে না, তাই কেউ লগইন করতে পারবেন না।',
  'Sign everyone out': 'সবাইকে লগআউট করানো',
  'Ready. Changing it signs every admin out.': 'প্রস্তুত। এটি বদলালে সব অ্যাডমিন লগআউট হয়ে যাবেন।',
  'Not set. This is normal.': 'দেওয়া নেই। এটি স্বাভাবিক।',
  'Admin passwords': 'অ্যাডমিনদের পাসওয়ার্ড',
  'Admin passwords are set up.': 'অ্যাডমিনদের পাসওয়ার্ড সাজানো আছে।',
  'No admin password is set up, so nobody can sign in.':
    'কোনো অ্যাডমিন পাসওয়ার্ড সাজানো নেই, তাই কেউ লগইন করতে পারবেন না।',
  'Admin roles': 'অ্যাডমিনদের ভূমিকা',
  'Every admin has a role.': 'প্রত্যেক অ্যাডমিনের একটি ভূমিকা আছে।',
  'No admin has a role, so nobody can sign in.': 'কোনো অ্যাডমিনের ভূমিকা নেই, তাই কেউ লগইন করতে পারবেন না।',
  'Map pictures': 'মানচিত্রের ছবি',
  'A map picture service is set up.': 'মানচিত্রের ছবির একটি সেবা সাজানো আছে।',
  'No map picture service is chosen yet, so the Maps page draws no map. This is expected for now.':
    'মানচিত্রের ছবির কোনো সেবা এখনো বাছাই হয়নি, তাই মানচিত্র পেজে মানচিত্র আঁকা হয় না। আপাতত এটিই প্রত্যাশিত।',
  'Other setting': 'অন্য সেটিং',
  'Set.': 'দেওয়া আছে।',
  'Not set. This is optional.': 'দেওয়া নেই। এটি ঐচ্ছিক।',

  // ── Migration 50: admin accounts on /admins ──
  'Admin accounts': 'অ্যাডমিন অ্যাকাউন্ট',
  'Admins added from this panel, and the admins set on the server.':
    'এই প্যানেল থেকে যোগ করা অ্যাডমিন, আর সার্ভারে রাখা অ্যাডমিন।',
  'Set on the server': 'সার্ভারে রাখা',
  'Set on the server; change it there.': 'সার্ভারে রাখা; বদলাতে হলে সেখানেই বদলান।',
  'No admin has been added from this panel yet.': 'এই প্যানেল থেকে এখনো কোনো অ্যাডমিন যোগ করা হয়নি।',
  'The admin accounts could not be loaded.': 'অ্যাডমিন অ্যাকাউন্টগুলো দেখানো যায়নি।',
  'Admins set on the server can still sign in. Try again shortly.':
    'সার্ভারে রাখা অ্যাডমিনরা এখনো লগইন করতে পারবেন। একটু পরে আবার চেষ্টা করুন।',
  'Turned on': 'চালু',
  'Turned off': 'বন্ধ',
  'Must choose a new password': 'নতুন পাসওয়ার্ড বেছে নিতে হবে',
  'Expired: make a new password': 'মেয়াদ শেষ: নতুন পাসওয়ার্ড তৈরি করুন',
  'Last sign-in': 'শেষ লগইন',
  'Has not signed in yet': 'এখনো লগইন করেননি',
  'Added by': 'যোগ করেছেন',
  'Plans and money pages.': 'প্ল্যান আর টাকার পেজগুলো।',
  'Pharmacies, their medicine sheets, and support notes.': 'ফার্মেসি, তাদের ওষুধের শিট আর সাপোর্টের নোট।',
  'Can only look. Cannot change anything.': 'শুধু দেখতে পারেন। কিছুই বদলাতে পারেন না।',
  'Change role': 'ভূমিকা বদলান',
  'The new role applies on that person’s next page.': 'ওই ব্যক্তি পরের পেজ খুললেই নতুন ভূমিকা চালু হবে।',
  'That person is signed out everywhere and cannot sign in. Nothing is deleted.':
    'ওই ব্যক্তি সব জায়গা থেকে লগআউট হবেন এবং লগইন করতে পারবেন না। কিছুই মুছে ফেলা হয় না।',
  'That person can sign in again with their password.': 'ওই ব্যক্তি নিজের পাসওয়ার্ড দিয়ে আবার লগইন করতে পারবেন।',
  'Yes, turn off': 'হ্যাঁ, বন্ধ করুন',
  'Yes, turn on': 'হ্যাঁ, চালু করুন',
  'Make a new password': 'নতুন পাসওয়ার্ড তৈরি করুন',
  'The panel makes a new one-time password. The old password stops working, and that person is signed out everywhere.':
    'প্যানেল একটি নতুন এককালীন পাসওয়ার্ড তৈরি করবে। পুরোনো পাসওয়ার্ড আর কাজ করবে না, আর ওই ব্যক্তি সব জায়গা থেকে লগআউট হবেন।',
  'Yes, make a new password': 'হ্যাঁ, নতুন পাসওয়ার্ড তৈরি করুন',
  'Saved. The new role applies on that person’s next page.':
    'সেভ হয়েছে। ওই ব্যক্তি পরের পেজ খুললেই নতুন ভূমিকা চালু হবে।',
  'Saved. The change applies on that person’s next page.':
    'সেভ হয়েছে। ওই ব্যক্তি পরের পেজ খুললেই পরিবর্তন চালু হবে।',

  // ── Migration 50: "Add an admin" and the one-time password ──
  'Add an admin': 'নতুন অ্যাডমিন যোগ করুন',
  'The panel makes a one-time password. The person chooses their own password the first time they sign in.':
    'প্যানেল একটি এককালীন পাসওয়ার্ড তৈরি করবে। প্রথমবার লগইন করার সময় ওই ব্যক্তি নিজের পাসওয়ার্ড বেছে নেবেন।',
  '3 to 32 small English letters or numbers, starting with a letter. It cannot be changed later.':
    '3 থেকে 32টি ছোট হাতের ইংরেজি অক্ষর বা সংখ্যা, শুরুতে একটি অক্ষর। পরে এটি বদলানো যাবে না।',
  'Name to show': 'দেখানোর নাম',
  'Optional. The person’s name, so others know who it is.':
    'না দিলেও চলবে। ব্যক্তির নাম, যাতে অন্যরা বুঝতে পারেন কে।',
  'Add admin': 'অ্যাডমিন যোগ করুন',
  'One-time password for {name}': '{name}-এর এককালীন পাসওয়ার্ড',
  'Copy this password now and give it to the person yourself. It will not be shown again. They must choose their own password the first time they sign in.':
    'পাসওয়ার্ডটি এখনই কপি করে নিজে ওই ব্যক্তিকে দিন। এটি আর দেখানো হবে না। প্রথমবার লগইন করার সময় তাঁকে নিজের পাসওয়ার্ড বেছে নিতে হবে।',
  Copy: 'কপি করুন',
  Copied: 'কপি হয়েছে',
  'Copy did not work. Select the password and copy it by hand.':
    'কপি হয়নি। পাসওয়ার্ডটি সিলেক্ট করে নিজে কপি করুন।',
  'Please wait…': 'একটু অপেক্ষা করুন…',
  'Something went wrong. Load the page again to see whether it worked.':
    'কিছু একটা সমস্যা হয়েছে। কাজটি হয়েছে কি না দেখতে পেজটি আবার খুলুন।',
  'The panel could not be reached. Check the connection and try again.':
    'প্যানেলে পৌঁছানো যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।',
  'Check the boxes and try again.': 'ঘরগুলো দেখে আবার চেষ্টা করুন।',
  'The username needs 3 to 32 small English letters or numbers, starting with a letter.':
    'ইউজারনেমে 3 থেকে 32টি ছোট হাতের ইংরেজি অক্ষর বা সংখ্যা লাগবে, শুরুতে একটি অক্ষর।',
  'The display name can have at most 80 letters, on one line.':
    'দেখানোর নামে সর্বোচ্চ 80টি অক্ষর থাকতে পারে, এক লাইনে।',
  'Choose one of the three roles.': 'তিনটি ভূমিকার একটি বেছে নিন।',
  'That username belongs to an admin set on the server. Choose another one.':
    'এই ইউজারনেমটি সার্ভারে রাখা একজন অ্যাডমিনের। অন্য একটি বেছে নিন।',
  'That username is already taken. Choose another one.': 'এই ইউজারনেমটি আগেই নেওয়া হয়েছে। অন্য একটি বেছে নিন।',
  'Your own username cannot be saved as the creator. Ask the person who runs the server to add this admin.':
    'আপনার ইউজারনেমটি তৈরিকারী হিসেবে রাখা যায় না। এই অ্যাডমিনকে যোগ করতে সার্ভার যিনি চালান তাঁকে বলুন।',
  'That account no longer exists. Load the page again.': 'এই অ্যাকাউন্টটি আর নেই। পেজটি আবার খুলুন।',
  'Your session has ended. Sign in again.': 'আপনার সেশন শেষ হয়েছে। আবার লগইন করুন।',
  'Your role cannot add or change admins.': 'আপনার ভূমিকায় অ্যাডমিন যোগ করা বা বদলানো যায় না।',
  'This request was refused. Load the page again and try again.':
    'অনুরোধটি গ্রহণ করা হয়নি। পেজটি আবার খুলে আবার চেষ্টা করুন।',

  // ── Migration 50: "Change password" (/account/password) and sign-in ──
  'Your account': 'আপনার অ্যাকাউন্ট',
  'Change password': 'পাসওয়ার্ড বদলান',
  'Choose a new password': 'নতুন পাসওয়ার্ড বেছে নিন',
  'At least {count} characters. Do not use your username.':
    'অন্তত {count}টি অক্ষর। আপনার ইউজারনেম ব্যবহার করবেন না।',
  'Current password': 'বর্তমান পাসওয়ার্ড',
  'The one-time password you were given.': 'আপনাকে দেওয়া এককালীন পাসওয়ার্ড।',
  'New password': 'নতুন পাসওয়ার্ড',
  'New password again': 'নতুন পাসওয়ার্ড আবার',
  'After the change you are signed out everywhere, and you sign in again with the new password.':
    'বদলানোর পর আপনি সব জায়গা থেকে লগআউট হবেন, তারপর নতুন পাসওয়ার্ড দিয়ে আবার লগইন করবেন।',
  'Choose your own password first.': 'আগে নিজের পাসওয়ার্ড বেছে নিন।',
  'You signed in with a one-time password. Choose your own password to go on.':
    'আপনি এককালীন পাসওয়ার্ড দিয়ে লগইন করেছেন। এগোতে নিজের পাসওয়ার্ড বেছে নিন।',
  'Your password is set on the server. Ask the person who runs the server to change it.':
    'আপনার পাসওয়ার্ড সার্ভারে রাখা আছে। এটি বদলাতে সার্ভার যিনি চালান তাঁকে বলুন।',
  'The current password is not right.': 'বর্তমান পাসওয়ার্ডটি ঠিক নয়।',
  'Too many wrong tries. Wait a few minutes, then try again.':
    'অনেকবার ভুল হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।',
  'Fill in all three boxes, then try again.': 'তিনটি ঘরই পূরণ করে আবার চেষ্টা করুন।',
  'The password was not changed. Try again shortly.': 'পাসওয়ার্ড বদলানো হয়নি। একটু পরে আবার চেষ্টা করুন।',
  'The new password must be at least {count} characters long.': 'নতুন পাসওয়ার্ডে অন্তত {count}টি অক্ষর থাকতে হবে।',
  'The new password can be at most {count} characters long.': 'নতুন পাসওয়ার্ডে সর্বোচ্চ {count}টি অক্ষর থাকতে পারে।',
  'The new password must not contain your username.': 'নতুন পাসওয়ার্ডে আপনার ইউজারনেম থাকা চলবে না।',
  'The new password must be different from your current one.': 'নতুন পাসওয়ার্ড বর্তমানটির থেকে আলাদা হতে হবে।',
  'The two new passwords are not the same.': 'নতুন পাসওয়ার্ড দুটি মেলেনি।',
  'Sign-in is unavailable right now. Try again shortly.': 'এই মুহূর্তে লগইন করা যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।',
  'Password changed. Sign in again.': 'পাসওয়ার্ড বদলানো হয়েছে। আবার লগইন করুন।',
};
