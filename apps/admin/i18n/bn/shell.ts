// Bengali for the frame around every page: the sidebar and its twelve
// destinations, the green strip (language, appearance, menu), the account
// block, the sign-in page and the "not found" page.
//
// Files: app/layout.tsx, components/AdminNavigation.tsx,
// components/AppearanceControls.tsx, components/LanguageControl.tsx,
// app/login/page.tsx, app/not-found.tsx.
//
// Words shared with other pages (Pharmacies, Support, Sign in …) live in
// common.ts and are not repeated here.

export const shell: Record<string, string> = {
  // ── the frame ──
  'Skip to content': 'মূল অংশে যান',
  Sidebar: 'সাইডবার',
  'Pharmacy platform': 'ফার্মেসি প্ল্যাটফর্ম',
  'Main navigation': 'মূল মেনু',
  Menu: 'মেনু',
  Bangladesh: 'বাংলাদেশ',

  // ── the twelve destinations ("Pharmacies" and "Support" are in common.ts) ──
  Dashboard: 'ড্যাশবোর্ড',
  // 2026-12-15: one owner's pharmacies together (/accounts).
  Owners: 'মালিক',
  Subscriptions: 'সাবস্ক্রিপশন',
  Revenue: 'আয়',
  Analytics: 'বিশ্লেষণ',
  Maps: 'মানচিত্র',
  Reports: 'রিপোর্ট',
  Admins: 'অ্যাডমিন',
  Audit: 'কার্যক্রমের লগ',
  Settings: 'সেটিংস',

  // ── the group captions ──
  Business: 'ব্যবসা',
  Insight: 'তথ্য',
  Help: 'সহায়তা',
  Control: 'নিয়ন্ত্রণ',

  // ── the account block ──
  'Sign out': 'লগআউট করুন',
  'Ends this and your older sessions. Newer sign-ins remain active.':
    'এই সেশন ও আপনার আগের সেশনগুলো বন্ধ হবে। পরে করা লগইনগুলো চালু থাকবে।',

  // ── language and appearance ──
  Language: 'ভাষা',
  Appearance: 'থিম',
  System: 'ডিভাইস',
  Day: 'দিন',
  Night: 'রাত',
  'Follow your device appearance': 'আপনার ডিভাইসের থিম অনুযায়ী চলবে',
  'Use day mode': 'দিনের থিম ব্যবহার করুন',
  'Use night mode': 'রাতের থিম ব্যবহার করুন',

  // ── the sign-in page ──
  'Enter your username and password to continue.':
    'চালিয়ে যেতে আপনার ইউজারনেম ও পাসওয়ার্ড দিন।',
  Username: 'ইউজারনেম',
  Password: 'পাসওয়ার্ড',
  // The same sentence for a wrong username and a wrong password, on purpose:
  // it must not say which of the two was wrong.
  'Those credentials were not accepted.': 'ইউজারনেম বা পাসওয়ার্ড গ্রহণ করা হয়নি।',
  'You have been signed out.': 'আপনি লগআউট হয়েছেন।',
  'The browser cookie was cleared, but server sign-out could not be confirmed. Ask another administrator to revoke your sessions.':
    'এই ব্রাউজার থেকে লগআউট হয়েছে, কিন্তু সার্ভারে লগআউট নিশ্চিত করা যায়নি। অন্য একজন অ্যাডমিনকে আপনার সেশনগুলো বন্ধ করতে বলুন।',
  'You have been signed out, but the audit log could not record it. The server log holds the record. You do not need to retry sign-out.':
    'আপনি লগআউট হয়েছেন, কিন্তু কার্যক্রমের লগে তা লেখা যায়নি। সার্ভারের লগে রেকর্ড আছে। আবার লগআউট করার দরকার নেই।',
  'For the Muthoy team only.': 'শুধু Muthoy টিমের জন্য।',

  // ── the "not found" page ──
  'Not found': 'পাওয়া যায়নি',
  'This page does not exist': 'এই পৃষ্ঠাটি নেই',
  'The address may be mistyped, or the record may have been removed.':
    'ঠিকানাটি ভুল হতে পারে, অথবা তথ্যটি সরিয়ে ফেলা হয়েছে।',
  'Nothing was found at this address.': 'এই ঠিকানায় কিছু পাওয়া যায়নি।',
};
