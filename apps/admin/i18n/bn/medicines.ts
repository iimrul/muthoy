// Bengali for "Add medicines from a sheet" on a pharmacy's page
// (components/pharmacies/MedicineUploadCard.tsx, lib/medicineUploadPresentation.ts).
//
// Key = the exact English sentence passed to `t(...)`; value = its Bengali.
// The rules are in ./index.ts and are checked by lib/adminI18n.test.ts.

export const medicines: Record<string, string> = {
  // ── the card ──
  'Add medicines from a sheet': 'শিট থেকে ওষুধ যোগ করুন',
  'Add medicines': 'ওষুধ যোগ করুন',
  'The list goes straight into this pharmacy’s stock. The owner does not have to press anything.':
    'তালিকার সব ওষুধ সরাসরি এই ফার্মেসির স্টকে ঢুকে যাবে। মালিককে কিছু চাপতে হবে না।',
  'Download this pharmacy’s sheet': 'এই ফার্মেসির শিট ডাউনলোড করুন',
  'The pharmacy’s name is in its last column. Leave it there: it keeps the sheet from going into another pharmacy.':
    'শেষ কলামে ফার্মেসির নাম লেখা আছে। সেটি মুছবেন না: এর কারণেই শিট ভুল করে অন্য ফার্মেসিতে যায় না।',
  'Download the sheet': 'শিট ডাউনলোড করুন',
  'Fill it in at the pharmacy': 'ফার্মেসিতে গিয়ে পূরণ করুন',
  'One line for each medicine and batch. Count single pieces, not strips or boxes. Both prices are for one piece. The expiry date may stay blank.':
    'প্রতিটি ওষুধ ও ব্যাচের জন্য এক লাইন। পাতা বা বক্স নয়, খুচরা পিস গুনুন। দুই দামই এক পিসের। মেয়াদ খালি রাখা যায়।',
  'Save it as CSV and upload it': 'CSV হিসেবে সেভ করে আপলোড করুন',
  'In Excel: File, Save As, “CSV UTF-8”. In Google Sheets: File, Download, “Comma Separated Values (.csv)”.':
    'Excel-এ: File, Save As, “CSV UTF-8”। Google Sheets-এ: File, Download, “Comma Separated Values (.csv)”।',
  'There is no undo. Check the pharmacy’s name before you upload.':
    'একবার যোগ হলে ফেরত নেওয়া যায় না। আপলোডের আগে ফার্মেসির নাম মিলিয়ে নিন।',
  'This pharmacy already has {count} medicines. A batch it already has stays as it is. Before you upload, ask the owner to open the app with internet, so that nothing is added twice.':
    'এই ফার্মেসিতে আগে থেকেই {count}টি ওষুধ আছে। যে ব্যাচ আগে থেকে আছে তা যেমন আছে তেমনই থাকবে। আপলোডের আগে মালিককে ইন্টারনেট চালু রেখে অ্যাপটি খুলতে বলুন, যাতে কোনো কিছু দুইবার যোগ না হয়।',
  'This pharmacy’s medicines could not be read. Load the page again.':
    'এই ফার্মেসির ওষুধের তথ্য পড়া যায়নি। পাতাটি আবার লোড করুন।',

  // ── how the sheet is read ──
  'How the sheet is read': 'শিট কীভাবে পড়া হয়',
  'Columns may be in any order, with names in English or Bangla. A column with an unknown name is not read.':
    'কলাম যেকোনো ক্রমে থাকতে পারে, নাম ইংরেজি বা বাংলায়। অচেনা নামের কলাম পড়া হয় না।',
  'A strength column is added to the name, the way the app keeps it. A column about a box or a strip, such as Price/Box, is not read.':
    'মাত্রার কলাম থাকলে তা নামের সাথে জুড়ে যায়, অ্যাপেও সেভাবেই থাকে। বক্স বা পাতার কলাম, যেমন Price/Box, পড়া হয় না।',
  'The same name, generic, company and kind is the same medicine. One the pharmacy already has keeps its own unit, alert level and barcode, and gets the new batches.':
    'একই নাম, জেনেরিক, কোম্পানি ও ধরন মানে একই ওষুধ। ফার্মেসিতে আগে থেকে থাকা ওষুধের একক, সতর্কতার সীমা ও বারকোড বদলায় না, শুধু নতুন ব্যাচ যোগ হয়।',
  'Two lines with the same batch, date and prices are counted together. With another date or price, the second gets a number such as B1-2.':
    'একই ব্যাচ, তারিখ ও দামের দুই লাইন একসাথে গোনা হয়। তারিখ বা দাম আলাদা হলে দ্বিতীয়টি B1-2-এর মতো আলাদা নম্বর পায়।',
  'Kinds: {kinds}. Short forms such as Tab and Cap are read too.':
    'ধরন: {kinds}। Tab, Cap-এর মতো ছোট রূপও পড়া হয়।',
  'A blank unit means piece. A blank alert level means the pharmacy’s own level.':
    'একক খালি থাকলে piece ধরা হয়। সতর্কতার সীমা খালি থাকলে ফার্মেসির নিজের সীমা চলে।',
  'Total lines, and lines that name no medicine, are left out. One sheet holds up to {lines} lines.':
    'যোগফলের লাইন আর ওষুধের নাম ছাড়া লাইন বাদ যায়। এক শিটে সর্বোচ্চ {lines}টি লাইন রাখা যায়।',

  // ── choosing and sending ──
  'Choose the filled sheet': 'পূরণ করা শিট বেছে নিন',
  'Choose another file': 'অন্য ফাইল বেছে নিন',
  'Choose the corrected sheet': 'ঠিক করা শিট বেছে নিন',
  'Chosen file: {file}': 'বেছে নেওয়া ফাইল: {file}',
  'Upload for {pharmacy}': '{pharmacy}-এর জন্য আপলোড করুন',
  'Add it as it is': 'যেমন আছে তেমনই যোগ করুন',
  'Working… A long sheet can take a minute. Keep this page open.':
    'কাজ চলছে… বড় শিটে এক মিনিট লাগতে পারে। পাতাটি খোলা রাখুন।',
  'This is the first sheet for this pharmacy. If it has mistakes you get a list of them and nothing is added. The next upload goes in, even with mistakes.':
    'এটি এই ফার্মেসির প্রথম শিট। ভুল থাকলে ভুলের তালিকা দেখাবে, কিছু যোগ হবে না। পরের আপলোড ভুল থাকলেও ঢুকে যাবে।',
  'A sheet was uploaded for this pharmacy before, so this one goes in even with mistakes.':
    'এই ফার্মেসিতে আগে একবার শিট আপলোড হয়েছে, তাই এবারেরটি ভুল থাকলেও ঢুকে যাবে।',

  // ── what an answer means ──
  'Nothing was added. Mistakes found: {count}': 'কিছু যোগ হয়নি। ভুল পাওয়া গেছে {count}টি',
  'Fix them in the sheet and upload it again, or add it as it is. Either way the next upload goes in, and the pharmacy can correct the rest later in its app.':
    'শিটে ঠিক করে আবার আপলোড করুন, অথবা যেমন আছে তেমনই যোগ করুন। পরের আপলোড ঢুকে যাবেই; বাকি ভুল দোকানদার পরে অ্যাপে ঠিক করতে পারবেন।',
  'Added to {pharmacy}. New medicines: {medicines}. Batches: {batches}.':
    '{pharmacy}-এ যোগ হয়েছে। নতুন ওষুধ {medicines}টি, ব্যাচ {batches}টি।',
  'The pharmacy sees them the next time its app is open with internet.':
    'ইন্টারনেট চালু রেখে অ্যাপ খুললেই ফার্মেসি এগুলো দেখতে পাবে।',
  'If it uses more than one phone, open the app on each of them with internet today. If one stops updating, sign out on it and sign in again.':
    'একাধিক ফোনে চললে আজই প্রতিটি ফোনে ইন্টারনেট চালু রেখে অ্যাপ খুলুন। কোনো ফোনে আপডেট আসা বন্ধ হলে সেটিতে লগআউট করে আবার লগইন করুন।',
  'Batches it already had, left as they were: {count}. Lines: {lines}':
    'আগে থেকেই ছিল, তাই যেমন ছিল তেমনই আছে: {count}টি ব্যাচ। লাইন: {lines}',
  'Mistakes in what was added: {count}. Correct them in the app. Do not upload a corrected sheet: a changed name or batch number would add that stock a second time.':
    'যা যোগ হয়েছে তাতে ভুল আছে {count}টি। এগুলো অ্যাপে ঠিক করুন। ঠিক করা শিট আবার আপলোড করবেন না: নাম বা ব্যাচ নম্বর বদলালে সেই স্টক দ্বিতীয়বার যোগ হবে।',
  'This sheet is already in {pharmacy}. Nothing was added a second time.':
    'এই শিট আগেই {pharmacy}-এ যোগ হয়েছে। দ্বিতীয়বার কিছু যোগ হয়নি।',
  'Nothing was added or changed': 'কিছু যোগ বা বদল হয়নি',
  'Everything that was read from this sheet is already in {pharmacy}. Change stock or prices in the app.':
    'এই শিট থেকে যা যা পড়া গেছে, সব আগে থেকেই {pharmacy}-এ আছে। স্টক বা দাম বদলাতে হলে অ্যাপে বদলান।',
  'Mistakes in this sheet: {count}. Check those lines in the app. Do not upload a corrected sheet: a changed name or batch number would add that stock a second time.':
    'এই শিটে ভুল আছে {count}টি। ওই লাইনগুলো অ্যাপে মিলিয়ে দেখুন। ঠিক করা শিট আবার আপলোড করবেন না: নাম বা ব্যাচ নম্বর বদলালে সেই স্টক দ্বিতীয়বার যোগ হবে।',
  'It stopped part way. New medicines added: {medicines}. Batches added: {batches}.':
    'মাঝপথে থেমে গেছে। নতুন ওষুধ যোগ হয়েছে {medicines}টি, ব্যাচ {batches}টি।',
  'Upload the same file again. What is already in is not added twice.':
    'একই ফাইল আবার আপলোড করুন। যা ঢুকে গেছে তা দ্বিতীয়বার যোগ হবে না।',
  'The sheet was not added': 'শিট যোগ হয়নি',
  'It is not known whether the sheet went in': 'শিটটি ঢুকেছে কি না জানা যায়নি',

  // ── why a sheet is refused ──
  'This pharmacy is closed, so nothing can be added to it.':
    'এই ফার্মেসি বন্ধ করা হয়েছে, তাই এখানে কিছু যোগ করা যাবে না।',
  'Because of its plan this pharmacy can only look at its data now. Nothing can be added until the plan is active again.':
    'প্ল্যানের কারণে এই ফার্মেসি এখন শুধু দেখতে পারে। প্ল্যান আবার চালু না হওয়া পর্যন্ত কিছু যোগ করা যাবে না।',
  'This pharmacy has no owner account yet, so nothing can be added to it.':
    'এই ফার্মেসির এখনো মালিকের অ্যাকাউন্ট নেই, তাই এখানে কিছু যোগ করা যাবে না।',
  'There is no medicine in this file.': 'এই ফাইলে কোনো ওষুধ নেই।',
  'This is an Excel file. Save it as CSV first. In Excel: File, Save As, “CSV UTF-8”.':
    'এটি Excel ফাইল। আগে CSV হিসেবে সেভ করুন। Excel-এ: File, Save As, “CSV UTF-8”।',
  'This file is not a CSV sheet. In Excel: File, Save As, “CSV UTF-8”.':
    'এটি CSV শিট নয়। Excel-এ: File, Save As, “CSV UTF-8”।',
  'This is the list of mistakes, not the sheet. Upload the corrected sheet.':
    'এটি ভুলের তালিকা, শিট নয়। ঠিক করা শিটটি আপলোড করুন।',
  'This file is larger than {size} MB. Split it into two sheets.':
    'ফাইলটি {size} MB-এর চেয়ে বড়। দুই ভাগ করে আপলোড করুন।',
  'This sheet has more than {lines} lines. Split it into two sheets.':
    'এই শিটে {lines}টির বেশি লাইন আছে। দুই ভাগ করে আপলোড করুন।',
  'A quotation mark (") in this file is never closed, so the file cannot be read. Save it as CSV again from Excel or Google Sheets.':
    'ফাইলের একটি উদ্ধৃতি চিহ্ন (") বন্ধ করা নেই, তাই ফাইলটি পড়া যাচ্ছে না। Excel বা Google Sheets থেকে আবার CSV হিসেবে সেভ করুন।',
  'The column names were not found. The sheet needs a line with names such as name, stock and sale_price. The downloaded sheet has it.':
    'কলামের নাম পাওয়া যায়নি। শিটে name, stock, sale_price-এর মতো নামের একটি লাইন থাকতে হবে। ডাউনলোড করা শিটে তা আছে।',
  'No line of this sheet names a medicine.': 'এই শিটের কোনো লাইনে ওষুধের নাম নেই।',
  'This sheet was made for {pharmacy}. Download this pharmacy’s own sheet and use that.':
    'এই শিট {pharmacy}-এর জন্য তৈরি। এই ফার্মেসির নিজের শিট ডাউনলোড করে সেটি ব্যবহার করুন।',
  'Your admin role may not add medicines to a pharmacy.':
    'আপনার অ্যাডমিন ভূমিকায় ফার্মেসিতে ওষুধ যোগ করার অনুমতি নেই।',
  'The file has changed since you chose it. Choose it again.':
    'বেছে নেওয়ার পর ফাইলটি বদলে গেছে। আবার বেছে নিন।',
  'Something went wrong on the server. Upload the same file again: what is already in is not added twice.':
    'সার্ভারে সমস্যা হয়েছে। একই ফাইল আবার আপলোড করুন: যা ঢুকে গেছে তা দ্বিতীয়বার যোগ হবে না।',
  'No answer came back. Check the connection and upload the same file again: what is already in is not added twice.':
    'কোনো উত্তর আসেনি। ইন্টারনেট দেখে একই ফাইল আবার আপলোড করুন: যা ঢুকে গেছে তা দ্বিতীয়বার যোগ হবে না।',

  // ── notes about the sheet ──
  'Lines without a sale price: {count}': 'বিক্রির দাম নেই এমন লাইন {count}টি',
  'Without a price the app would sell them for nothing. Set it in the sheet or, later, in the app. Lines: {lines}':
    'দাম না থাকলে অ্যাপে এগুলো শূন্য টাকায় বিক্রি হয়ে যেতে পারে। শিটে, অথবা পরে অ্যাপে দাম বসিয়ে দিন। লাইন: {lines}',
  'Without a price the app would sell them for nothing. Set it in the app. Lines: {lines}':
    'দাম না থাকলে অ্যাপে এগুলো শূন্য টাকায় বিক্রি হয়ে যেতে পারে। অ্যাপে দাম বসিয়ে দিন। লাইন: {lines}',
  'Dates like 05/06/2027 were read as day, month, year: 5 June 2027. To be sure, write the year first, like 2027-12-31.':
    '05/06/2027-এর মতো তারিখ দিন, মাস, বছর হিসেবে পড়া হয়েছে: 5 জুন 2027। নিশ্চিত হতে বছর আগে লিখুন, যেমন 2027-12-31।',
  'Dates like 05/06/2027 were read as month, day, year: 6 May 2027. To be sure, write the year first, like 2027-12-31.':
    '05/06/2027-এর মতো তারিখ মাস, দিন, বছর হিসেবে পড়া হয়েছে: 6 মে 2027। নিশ্চিত হতে বছর আগে লিখুন, যেমন 2027-12-31।',
  'Most common mistakes': 'যে ভুলগুলো সবচেয়ে বেশি',
  '{column}: {problem} Number of lines: {count}': '{column}: {problem} এমন লাইন মোট {count}টি',

  // ── the list of mistakes ──
  'Mistakes, line by line': 'লাইন ধরে ধরে ভুলের তালিকা',
  'Showing the first {shown} of {total}. The downloaded list has all of them.':
    '{total}টির মধ্যে প্রথম {shown}টি দেখানো হচ্ছে। ডাউনলোড করা তালিকায় সব কটি আছে।',
  'Showing the first {shown} of {total}. The downloaded list has the first {sent}.':
    '{total}টির মধ্যে প্রথম {shown}টি দেখানো হচ্ছে। ডাউনলোড করা তালিকায় প্রথম {sent}টি আছে।',
  'Download this list': 'এই তালিকা ডাউনলোড করুন',
  Line: 'লাইন',
  Column: 'কলাম',
  'Column name': 'কলামের নাম',
  'In the sheet': 'শিটে যা আছে',
  'What is wrong': 'কী ভুল',
  'What goes in': 'যা ঢুকবে',
  'What went in': 'যা ঢুকেছে',
  'Read as': 'যা পড়া হয়েছে',
  'Medicine name': 'ওষুধের নাম',
  Strength: 'মাত্রা',
  'Generic name': 'জেনেরিক নাম',
  Company: 'কোম্পানি',
  Kind: 'ধরন',
  'Batch number': 'ব্যাচ নম্বর',
  'Expiry date': 'মেয়াদ',
  Stock: 'স্টক',
  'Purchase price': 'কেনা দাম',
  'Sale price': 'বিক্রির দাম',
  Unit: 'একক',
  'Alert level': 'সতর্কতার সীমা',
  Barcode: 'বারকোড',
  'Whole line': 'পুরো লাইন',
  Pack: 'প্যাক',
  'Unknown name': 'অচেনা নাম',
  'No name': 'নাম নেই',
  '(empty)': '(খালি)',
  'Left empty': 'খালি',
  'Left out': 'বাদ',
  'Not read': 'পড়া হয় না',
  'Read as it is': 'যেমন আছে তেমনই পড়া হয়',
  'The generic name': 'জেনেরিক নামটি',
  'The pharmacy’s own level': 'ফার্মেসির নিজের সীমা',
  'The sheet does not have this column.': 'শিটে এই কলাম নেই।',
  'This column is blank on every line.': 'এই কলাম সব লাইনেই খালি।',
  'This column is about a pack such as a box or a strip, so it is not read. Stock and prices must be for one piece.':
    'এই কলাম বক্স বা পাতার মতো প্যাকের হিসাবে লেখা, তাই পড়া হয় না। স্টক ও দাম এক পিসের হতে হবে।',
  'The panel does not know this column name, so the column is not read.':
    'প্যানেল এই কলামের নাম চেনে না, তাই কলামটি পড়া হয় না।',
  'An earlier column is for the same thing, so this one is not read.':
    'আগের একটি কলাম একই জিনিসের জন্য, তাই এটি পড়া হয় না।',
  'No medicine is named on this line.': 'এই লাইনে কোনো ওষুধের নাম নেই।',
  'This looks like a total, not a medicine.': 'এটি যোগফল মনে হচ্ছে, ওষুধ নয়।',
  'There is no column name above this cell. A comma inside another cell may have pushed the line to the right.':
    'এই ঘরের উপরে কোনো কলামের নাম নেই। অন্য কোনো ঘরের ভেতরের কমা লাইনটিকে ডানে সরিয়ে দিয়ে থাকতে পারে।',
  'Some letters were lost when the file was saved. Save it again as “CSV UTF-8”.':
    'ফাইল সেভ করার সময় কিছু অক্ষর হারিয়ে গেছে। আবার “CSV UTF-8” হিসেবে সেভ করুন।',
  'This is longer than {limit} characters, so the end is cut off.':
    'এটি {limit} অক্ষরের বেশি, তাই শেষের অংশ বাদ যায়।',
  'This is still the text of the example. Write the real one.':
    'এখানে এখনো নমুনা লাইনের লেখা রয়ে গেছে। আসলটি লিখুন।',
  'This only says “the same as above”. Write it out on this line.':
    'এখানে শুধু “উপরের মতোই” বোঝানো হয়েছে। এই লাইনে পুরোটা লিখুন।',
  'The spreadsheet shows an error here, not a value. If it is #####, make the column wider and save the sheet again.':
    'শিটে এখানে আসল লেখার বদলে এরর দেখাচ্ছে। ##### থাকলে কলামটি চওড়া করে শিট আবার সেভ করুন।',
  'There is no medicine name, so the generic name is used.':
    'ওষুধের নাম নেই, তাই জেনেরিক নাম ব্যবহার হয়।',
  'There is no generic name.': 'জেনেরিক নাম নেই।',
  'There is no company name.': 'কোম্পানির নাম নেই।',
  'This looks like {about}, which this medicine already has. If they are the same company, the medicine will be listed twice.':
    'এটি {about}-এর মতো দেখাচ্ছে, যা এই ওষুধে আগে থেকেই আছে। একই কোম্পানি হলে ওষুধটি তালিকায় দুইবার থাকবে।',
  'The company looks like another one of the same medicine.':
    'কোম্পানির নাম একই ওষুধের আরেকটি কোম্পানির নামের মতো দেখাচ্ছে।',
  'The app does not know this kind. Write one such as tablet, capsule or syrup. It cannot be changed in the app later.':
    'অ্যাপ এই ধরন চেনে না। tablet, capsule বা syrup-এর মতো কিছু লিখুন। পরে অ্যাপে এটি বদলানো যায় না।',
  'This medicine comes in more than one kind here, and the line does not say which. Write it there. It cannot be changed in the app later.':
    'এই ওষুধ এখানে একাধিক ধরনের আছে, কিন্তু কোনটি তা লাইনে লেখা নেই। লাইনে লিখে দিন। পরে অ্যাপে এটি বদলানো যায় না।',
  'There is no batch number.': 'ব্যাচ নম্বর নেই।',
  'Excel has changed this batch number and the real one is lost. Type it again as text.':
    'Excel এই ব্যাচ নম্বর বদলে ফেলেছে, আসল নম্বর আর নেই। টেক্সট হিসেবে আবার লিখুন।',
  'Line {about} has the same batch number with another date or price, so this one gets a number of its own.':
    '{about} নম্বর লাইনে একই ব্যাচ নম্বর আছে, কিন্তু তারিখ বা দাম আলাদা। তাই এটি আলাদা নম্বর পায়।',
  'The same batch number is on another line with another date or price.':
    'একই ব্যাচ নম্বর অন্য লাইনেও আছে, কিন্তু তারিখ বা দাম আলাদা।',
  'This date cannot be read. Write it like 2027-12-31.':
    'এই তারিখ পড়া যাচ্ছে না। এভাবে লিখুন: 2027-12-31।',
  'The year is missing. Write the date like 2027-12-31.':
    'বছর লেখা নেই। তারিখ এভাবে লিখুন: 2027-12-31।',
  'It is not clear which part is the year. Check the date.':
    'কোন অংশটি বছর তা স্পষ্ট নয়। তারিখটি মিলিয়ে দেখুন।',
  'This medicine has already expired.': 'এই ওষুধের মেয়াদ শেষ হয়ে গেছে।',
  'This date is very far away. Check the year.': 'তারিখটি অনেক দূরের। বছরটি মিলিয়ে দেখুন।',
  'There is no number here.': 'এখানে কোনো সংখ্যা নেই।',
  'This cannot be read as a number. Write it like 120.': 'এটি সংখ্যা হিসেবে পড়া যাচ্ছে না। এভাবে লিখুন: 120।',
  'Stock cannot be below 0.': 'স্টক 0-এর কম হতে পারে না।',
  'This number is too large for one batch.': 'এক ব্যাচের জন্য এই সংখ্যা অনেক বড়।',
  'Stock is counted in whole pieces, so what is after the point is dropped.':
    'স্টক পুরো পিসে গোনা হয়, তাই দশমিকের পরের অংশ বাদ যায়।',
  'Only the number is read. Count single pieces, not strips or boxes.':
    'শুধু সংখ্যাটি নেওয়া হয়। পাতা বা বক্স নয়, খুচরা পিস গুনে লিখুন।',
  'Line {about} has the same medicine, batch, date and prices, so the two are counted together.':
    '{about} নম্বর লাইনে একই ওষুধ, ব্যাচ, তারিখ ও দাম আছে, তাই দুটি একসাথে গোনা হয়।',
  'The same medicine, batch, date and prices are on another line.':
    'একই ওষুধ, ব্যাচ, তারিখ ও দাম অন্য লাইনেও আছে।',
  'The price is blank or 0.': 'দাম খালি অথবা 0।',
  'This cannot be read as a price. Write it like 12.50.': 'এটি দাম হিসেবে পড়া যাচ্ছে না। এভাবে লিখুন: 12.50।',
  'A price cannot be below 0.': 'দাম 0-এর কম হতে পারে না।',
  'This price is too large.': 'এই দাম অস্বাভাবিক বেশি।',
  'There are three digits after the point. If this was meant as thousands, write it without the point.':
    'দশমিকের পরে তিনটি অঙ্ক আছে। হাজারের হিসাব হলে দশমিক ছাড়া লিখুন।',
  'The purchase price is higher than the sale price.': 'কেনা দাম বিক্রির দামের চেয়ে বেশি।',
  'This is a pack. Stock and prices must be for one piece.':
    'এটি প্যাকের একক। স্টক ও দাম এক পিসের হতে হবে।',
  'This number cannot be used as an alert level.': 'এই সংখ্যা সতর্কতার সীমা হিসেবে ব্যবহার করা যায় না।',
  'Excel has changed this barcode and the real number is lost. Type it again as text.':
    'Excel এই বারকোড বদলে ফেলেছে, আসল নম্বর আর নেই। টেক্সট হিসেবে আবার লিখুন।',
  'A 0 at the front may be missing. Compare it with the box.':
    'সামনের একটি 0 বাদ পড়ে থাকতে পারে। বক্সের সাথে মিলিয়ে দেখুন।',
  'Line {about} has this barcode on another medicine.': '{about} নম্বর লাইনে অন্য একটি ওষুধে এই বারকোড আছে।',
  'The same barcode is on another medicine.': 'একই বারকোড অন্য একটি ওষুধেও আছে।',
};
