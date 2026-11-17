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

const CASES = [
  { org: 'گلاب سپیده', problem: 'فروش داریم اما تمایز روشنی از رقبا نداریم', track: 'brand', kind: 'مورد عادی', dir: 'sepideh',
    brief: { objective: 'تعریف جایگاه متمایز برند در بازار عرقیات گیاهی تا پایان سال ۱۴۰۶', audience: 'زنان ۲۸ تا ۴۵ ساله شهری که از سوپرمارکت و فروشگاه آنلاین خرید می‌کنند', market: 'گلاب و عرقیات گیاهی بسته‌بندی، کانال فروشگاه مدرن و آنلاین', constraints: 'بدون تغییر فرمول محصول؛ بودجه ارتباطات محدود؛ افق ۶ ماه', success: 'تأیید جایگاه‌یابی توسط مدیرعامل و تحویل بریف ارتباطات و طراحی به تیم‌های تخصصی', scope: 'راهبرد برند؛ بدون طراحی نهایی لوگو و برنامه رسانه' },
    files: [['01-brief-ceo.txt', 'مدیرعامل گلاب سپیده', '۱۴۰۵/۰۷/۱۰'], ['02-catalog-1404.txt', 'واحد فروش', '۱۴۰۴/۰۱/۱۵'], ['03-current-messaging.txt', 'واحد بازاریابی', '۱۴۰۵/۰۵/۰۲'], ['04-customer-feedback.csv', 'نظرسنجی فروشگاه آنلاین و تماس تلفنی', '۱۴۰۵/۰۶/۲۰'], ['05-competitors.txt', 'تیم راهبرد', '۱۴۰۵/۰۶/۰۱'], ['06-sales-24m.csv', 'سیستم حسابداری', '۱۴۰۴/۰۱/۰۵'], ['07-last-year-plan.txt', 'واحد بازاریابی', '۱۴۰۴/۰۲/۰۱'], ['08-distributor-note.txt', 'شرکت پخش (ایمیل)', '۱۴۰۵/۰۶/۲۸'], ['09-invoices.csv', 'سامانه فروش و توزیع (خروجی فاکتور)', '۱۴۰۴/۰۱/۱۰'], ['10-campaigns.csv', 'واحد بازاریابی', '۱۴۰۴/۰۱/۱۰']] },
  { org: 'چای کوهسار', problem: 'برند قدیمی است و مدیر می‌خواهد «جوان‌تر» شود', track: 'brand', kind: 'مورد مشکل‌دار', dir: 'kouhsar',
    brief: { objective: 'جوان‌سازی برند', audience: '', market: 'چای سیاه ایرانی بسته‌بندی', constraints: 'نامشخص', success: '', scope: 'راهبرد برند' },
    files: [['01-brief.txt', 'مدیر بازرگانی', '۱۴۰۵/۰۷/۰۱'], ['02-feedback.csv', 'نامشخص', 'نامشخص'], ['03-competitor.txt', 'نامشخص', 'نامشخص'], ['04-sales-1403.csv', 'واحد فروش', '۱۴۰۴/۰۱/۲۰'], ['05-financial-report.txt', 'واحد مالی', '۱۴۰۴/۰۲/۱۰'], ['06-sales-deck.txt', 'تیم فروش', '۱۴۰۴/۰۱/۲۵'], ['07-invoices.csv', 'واحد فروش', '۱۴۰۳/۰۳/۰۱']] },
  { org: 'آذرشیر', problem: 'رشد فروش دو سال صفر بوده است', track: 'business', kind: 'نمایش قالب', files: [], brief: { objective: 'یافتن مسیر رشد', market: 'لبنیات استانی', scope: 'راهبرد کسب‌وکار (نمایشی)' } },
];

async function seed(db, log = console.log) {
  for (const c of CASES) {
    const b = await handle(db, 'POST', '/api/projects', { org: c.org, problem: c.problem, track: c.track, kind: c.kind, brief: c.brief, who: 'سیستم' });
    log(`پروژه ${c.org} (${b.project.id})`);
    for (const [name, source, date] of c.files) {
      const buf = fs.readFileSync(path.join(ROOT, 'data', 'cases', c.dir, name));
      const r = await handle(db, 'POST', `/api/projects/${b.project.id}/evidence`, { name, source, date, synthetic: true, content_base64: buf.toString('base64'), who: 'سیستم' });
      log(`  ${r.evidence.label} ${name} → ${r.evidence.kind} / ${r.evidence.status}`);
    }
  }
}

if (require.main === module) {
  if (process.argv.includes('--reset')) ['', '-wal', '-shm'].forEach((s) => { try { fs.unlinkSync(DB + s); } catch (e) { /* none */ } });
  const db = open(DB);
  if (db.projects().length) { console.log('پایگاه داده خالی نیست؛ برای شروع دوباره: node scripts/seed.js --reset'); process.exit(0); }
  seed(db).then(() => { console.log('آماده. اجرا: npm start'); db.close(); }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { seed, CASES };
