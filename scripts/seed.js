'use strict';
// Seeds the two synthetic cases through the same code path the API uses:
// create project, then upload each file with its source and date. Nothing is
// written to the database behind the ingestion step.
//   node scripts/seed.js            (adds the cases if the database is empty)
//   node scripts/seed.js --reset    (deletes the database first)
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('../server/db');
const { handle } = require('../server/routes');

const ROOT = path.join(__dirname, '..');
const DB = process.env.DIDRAH_DB || path.join(ROOT, 'data', 'didrah.sqlite');

// The official course package (Avaye Dasht, Pakan) is kept byte-for-byte in
// contributions/codex-2026-11-17/data/official/. Its documents carry their own
// ID, source and date, so they are uploaded with no source or date from here:
// the app reads them from each document's header table.
const OFFICIAL = 'contributions/codex-2026-11-17/data/official';
const A_DOCS = ['A01_company_brief', 'A02_brand_book_current', 'A03_product_catalog', 'A04_marketing_plan_1404', 'A05_management_report', 'A06_quality_lab_summary', 'A07_market_context', 'A08_competitors', 'A09_agency_proposal', 'A10_customer_interviews', 'A11_sales_data_dictionary', 'A12_other_paths_inputs'].map((f) => [`docs/${f}.md`, '', '']);
const CASES = [
  { org: 'آوای دشت', problem: 'برند فروش دارد ولی تمایز آن روشن نیست؛ مشتری دلیل روشنی برای انتخاب ما ندارد', track: 'brand', kind: 'پرونده رسمی A • عادی', root: `${OFFICIAL}/case_A_avaye_dasht`, official: true,
    brief: { objective: 'تعریف جایگاه متمایز برند صبحانه شیرین؛ ظرف ۱۲ ماه بازگشت خرید مجدد آنلاین و فروش کمی گران‌تر از میانگین دسته بدون تخفیف سنگین', audience: 'خانواده‌های جوان دارای فرزند', market: 'صبحانه شیرین بسته‌بندی‌شده (عسل، مربا، ارده، کره بادام‌زمینی) در شهرهای بزرگ', constraints: 'بودجه بازاریابی نیمه دوم ۱۴۰۵: ۱۸ میلیارد تومان؛ بدون خط تولید یا کارخانه تازه در ۱۲ ماه؛ کانال سنتی (بقالی‌ها) نباید از دست برود', success: 'خرید مجدد آنلاین ۳۵٪؛ شاخص قیمت نسبت به میانگین دسته ۱٫۰۵', scope: 'استراتژی برند (جایگاه‌یابی، ارزش پیشنهادی، معماری، اصول) و بریف ارتباطات و طراحی از نسخه تأییدشده' },
    files: [...A_DOCS, ['data/sales_monthly.csv', 'واحد مالی (تعریف ستون‌ها در A11)', '۱۴۰۵/۰۸/۰۱'], ['data/customer_feedback.csv', 'مرکز تماس و فروشگاه آنلاین', '۱۴۰۵/۰۷/۲۲']] },
  { org: 'پاکان', problem: 'می‌خواهیم جایگاه برند را بازتعریف کنیم تا برای جوانان جذاب شویم', track: 'brand', kind: 'پرونده رسمی B • مسئله‌دار', root: `${OFFICIAL}/case_B_pakan`, official: true,
    brief: { objective: 'بازتعریف جایگاه برند و دو برابر کردن سهم بازار در یک سال', audience: '', market: 'مایع ظرفشویی و شوینده خانگی', constraints: 'بودجه مشخص نیست', success: 'دو برابر شدن سهم بازار', scope: 'استراتژی برند' },
    files: [['docs/B01_company_brief.md', '', ''], ['docs/B02_brand_notes.md', '', ''], ['docs/B03_sales_notes.md', '', ''], ['data/sales_v1.csv', 'واحد فروش', '۱۴۰۵/۰۸/۰۱'], ['data/sales_v2.csv', 'واحد مالی', '۱۴۰۵/۰۸/۰۱'], ['data/customer_feedback.csv', 'نامشخص', '۱۴۰۵/۰۷/۱۱']] },
  { org: 'گلاب سپیده', problem: 'فروش داریم اما تمایز روشنی از رقبا نداریم', track: 'brand', kind: 'مورد عادی', dir: 'sepideh',
    brief: { objective: 'تعریف جایگاه متمایز برند در بازار عرقیات گیاهی تا پایان سال ۲۰۲۷', audience: 'زنان ۲۸ تا ۴۵ ساله شهری که از سوپرمارکت و فروشگاه آنلاین خرید می‌کنند', market: 'گلاب و عرقیات گیاهی بسته‌بندی، کانال فروشگاه مدرن و آنلاین', constraints: 'بدون تغییر فرمول محصول؛ بودجه ارتباطات محدود؛ افق ۶ ماه', success: 'تأیید جایگاه‌یابی توسط مدیرعامل و تحویل بریف ارتباطات و طراحی به تیم‌های تخصصی', scope: 'راهبرد برند؛ بدون طراحی نهایی لوگو و برنامه رسانه' },
    files: [['01-brief-ceo.txt', 'مدیرعامل گلاب سپیده', '۲۰۲۶/۰۷/۱۰'], ['02-catalog-2025.txt', 'واحد فروش', '۲۰۲۵/۰۱/۱۵'], ['03-current-messaging.txt', 'واحد بازاریابی', '۲۰۲۶/۰۵/۰۲'], ['04-customer-feedback.csv', 'نظرسنجی فروشگاه آنلاین و تماس تلفنی', '۲۰۲۶/۰۶/۲۰'], ['05-competitors.txt', 'تیم راهبرد', '۲۰۲۶/۰۶/۰۱'], ['06-sales-24m.csv', 'سیستم حسابداری', '۲۰۲۵/۰۱/۰۵'], ['07-last-year-plan.txt', 'واحد بازاریابی', '۲۰۲۵/۰۲/۰۱'], ['08-distributor-note.txt', 'شرکت پخش (ایمیل)', '۲۰۲۶/۰۶/۲۸'], ['09-invoices.csv', 'سامانه فروش و توزیع (خروجی فاکتور)', '۲۰۲۵/۰۱/۱۰'], ['10-campaigns.csv', 'واحد بازاریابی', '۲۰۲۵/۰۱/۱۰']] },
  { org: 'چای کوهسار', problem: 'برند قدیمی است و مدیر می‌خواهد «جوان‌تر» شود', track: 'brand', kind: 'مورد مشکل‌دار', dir: 'kouhsar',
    brief: { objective: 'جوان‌سازی برند', audience: '', market: 'چای سیاه بسته‌بندی', constraints: 'نامشخص', success: '', scope: 'راهبرد برند' },
    files: [['01-brief.txt', 'مدیر بازرگانی', '۲۰۲۶/۰۷/۰۱'], ['02-feedback.csv', 'نامشخص', 'نامشخص'], ['03-competitor.txt', 'نامشخص', 'نامشخص'], ['04-sales-2024.csv', 'واحد فروش', '۲۰۲۵/۰۱/۲۰'], ['05-financial-report.txt', 'واحد مالی', '۲۰۲۵/۰۲/۱۰'], ['06-sales-deck.txt', 'تیم فروش', '۲۰۲۵/۰۱/۲۵'], ['07-invoices.csv', 'واحد فروش', '۲۰۲۴/۰۳/۰۱']] },
  { org: 'قهوه نوا', problem: 'بازدید اینستاگرام در یک ماه اخیر افت کرده؛ آیا باید قالب محتوا را عوض کرد؟', track: 'comms', kind: 'آژانس محتوا • نمونه', dir: 'nova',
    brief: { objective: 'ذخیره، اشتراک‌گذاری و فالوور تازه بیشتر در سه ماه', audience: 'دوستداران قهوه تخصصی در شهرهای بزرگ، خریدار آنلاین', market: 'قهوه برشته‌شده تخصصی', constraints: 'تیم محتوای کوچک؛ ماه گذشته انتشار کمتر', success: 'نرخ ذخیره و اشتراک‌گذاری بالاتر و فالوور تازه', scope: 'تحلیل عملکرد محتوا و برنامه انتشار' },
    files: [['01-agency-brief.md', '', ''], ['02-instagram-posts.csv', 'Meta Business Suite (خروجی پست‌ها، موضوع با برچسب آژانس)', '2026-11-16'], ['03-telegram-channel.json', 'خروجی کانال تلگرام', '2026-11-16'], ['04-meta-ads.csv', 'Meta Ads Manager', '2026-11-16'], ['05-google-ads.csv', 'Google Ads', '2026-11-16'], ['06-budget-plan.csv', 'برنامه بودجه آژانس', '2026-02-20'], ['07-orders.csv', 'فروشگاه آنلاین (سفارش‌ها به تفکیک منطقه)', '2026-09-02']] },
  { org: 'آذرشیر', problem: 'رشد فروش دو سال صفر بوده است', track: 'business', kind: 'نمایش قالب', files: [], brief: { objective: 'یافتن مسیر رشد', market: 'لبنیات استانی', scope: 'راهبرد کسب‌وکار (نمایشی)' } },
];

async function seed(db, log = console.log) {
  for (const c of CASES) {
    const b = await handle(db, 'POST', '/api/projects', { org: c.org, problem: c.problem, track: c.track, kind: c.kind, brief: c.brief, who: 'سیستم' });
    log(`پروژه ${c.org} (${b.project.id})`);
    for (const [name, source, date] of c.files) {
      const buf = fs.readFileSync(c.root ? path.join(ROOT, c.root, name) : path.join(ROOT, 'data', 'cases', c.dir, name));
      const r = await handle(db, 'POST', `/api/projects/${b.project.id}/evidence`, { name: path.basename(name), source, date, synthetic: true, content_base64: buf.toString('base64'), who: 'سیستم' });
      log(`  ${r.evidence.label} ${name} → ${r.evidence.kind} / ${r.evidence.status}`);
    }
  }
  // a finished copy of each official case (recorded run, sample decisions) for anyone who wants to see the outputs first
  const SAMPLE = require('../server/sample');
  for (const snap of SAMPLE.officialSnaps(db)) { try { const id = await SAMPLE.build(db, snap, null, 'سیستم'); log(`نمونه اجراشده ${snap.projects[0].org} (${id})`); } catch (e) { log('نمونه اجراشده ساخته نشد: ' + e.message); } }
}

if (require.main === module) {
  if (process.argv.includes('--reset')) ['', '-wal', '-shm'].forEach((s) => { try { fs.unlinkSync(DB + s); } catch (e) { /* none */ } });
  const db = open(DB);
  if (db.projects().length) { console.log('پایگاه داده خالی نیست؛ برای شروع دوباره: node scripts/seed.js --reset'); process.exit(0); }
  seed(db).then(() => { console.log('آماده. اجرا: npm start'); db.close(); }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { seed, CASES };
