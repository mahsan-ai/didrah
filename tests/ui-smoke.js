'use strict';
// Browser smoke test: starts the server on a fresh database, seeds both cases,
// then walks the normal case end to end in Chromium (Playwright) and checks the
// problematic case stops. Saves screenshots to docs/screenshots/.
process.env.DIDRAH_LLM = process.env.DIDRAH_LLM || 'scripted';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { chromium } = require('playwright');
const { createServer } = require('../server');
const { seed } = require('../scripts/seed');
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');

(async () => {
  const dbf = path.join(os.tmpdir(), `didrah-ui-${process.pid}.sqlite`);
  const s = createServer(dbf, { auth: false }); await seed(s.db, () => {});
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
  const shot = (n) => p.screenshot({ path: path.join(OUT, n + '.png') });
  const step = (t) => console.log('✓', t);
  await p.goto(base + '?nointro'); await p.waitForSelector('.pcard'); await shot('01-projects'); step('projects');
  await p.click('.pcard:has-text("گلاب سپیده")'); await p.waitForSelector('.steps'); await shot('02-overview-before'); step('overview');
  await p.click('.tab[data-t="evidence"]'); await p.waitForSelector('text=بررسی عددی E-06'); await shot('03-evidence'); step('evidence + numeric checks');
  await p.click('.chip:has-text("E-08")'); await p.waitForSelector('mark'); await shot('04-injection-flag'); await p.keyboard.press('Escape'); step('injection flag');
  await p.click('.tab[data-t="overview"]'); await p.waitForSelector('text=روی ۳ مورد تمرکز کنید'); await shot('04b-focus'); step('weekly focus from operational data');
  await p.click('.tab[data-t="ask"]'); await p.waitForSelector('text=پرسش از داده');
  await p.fill('#ask-q', 'قیمت دلار هفته بعد چقدر می‌شود؟'); await p.click('#askform button[type=submit]'); await p.waitForSelector('text=جزو پرسش‌های تعریف‌شده نیست'); step('out-of-scope question refused');
  await p.selectOption('#fp-promo', 'P2'); await p.click('[data-a="named"][data-f="promo"]'); await p.waitForSelector('text=از آن در چهار هفته بعد جبران شد'); await p.evaluate(() => { document.querySelector('.top').style.position = 'static'; }); await p.locator('.answers .panel').first().screenshot({ path: path.join(OUT, '04c-ask-promo.png') }); step('named run: P2 pull-forward');
  await p.click('.panel:has-text("از آن در چهار هفته بعد جبران شد") summary:has-text("مسیر اجرا")'); await p.waitForSelector('text=SELECT week'); await shot('04d-run-path'); step('run path with SQL template');
  await p.click('.tab[data-t="overview"]'); await p.click('[data-a="run"][data-task="all"]'); await p.waitForSelector('text=واقعیت‌ها'); await shot('05-analysis'); step('analysis');
  await p.click('[data-a="present"]'); await p.waitForTimeout(200); await shot('05b-presentation-mode'); await p.click('[data-a="present"]'); step('presentation mode');
  await p.click('.btn:has-text("معتبر: E-05")'); await p.waitForSelector('text=حل‌شده توسط'); step('conflict resolved');
  await p.click('.tab[data-t="options"]'); await p.waitForSelector('.opt'); await shot('06-options'); step('options');
  // customer pulse: the instrument comes from the options; answers are uploaded as evidence
  await p.click('.tab[data-t="pulse"]'); await p.waitForSelector('text=پرسش‌نامه آزمون مفهوم'); await shot('06b-pulse-instrument'); step('pulse instrument from options');
  await p.click('.tab[data-t="evidence"]'); await p.setInputFiles('#up-file', path.join(__dirname, '..', 'data', 'cases', 'sepideh', 'pulse', '12-pulse-responses.csv'));
  await p.fill('#up-src', 'نظرسنجی آنلاین'); await p.fill('#up-date', '2024-12-20'); await p.click('#upform button[type=submit]'); await p.waitForSelector('text=پاسخ نظرسنجی');
  await p.click('.tab[data-t="pulse"]'); await p.waitForSelector('text=آنچه مشتری‌ها گفتند'); await p.locator('.panel:has-text("آنچه مشتری‌ها گفتند")').screenshot({ path: path.join(OUT, '06c-pulse-results.png') }); step('pulse results: o1 leads, hypotheses checked');
  await p.click('.tab[data-t="options"]'); await p.waitForSelector('text=جلوتر در قصد خرید'); await p.evaluate(() => { document.querySelector('#toast').hidden = true; }); await p.locator('.opt').first().screenshot({ path: path.join(OUT, '06d-option-with-pulse.png') });
  await p.click('[data-a="pick"][data-o="o1"]'); await p.fill('#dc-why', 'بیشترین پشتوانه شواهد و تنها گزینه‌ای که در فضای پیام رقبا خالی است'); await p.click('#decform button[type=submit]');
  await p.waitForSelector('text=اقدام بازبین'); await p.waitForSelector('text=پایش تصمیم'); step('decision with owner, review date and indicators');
  // test before rollout: design from the 2024 data, register before the quarter starts
  await p.click('.tab[data-t="test"]'); await p.click('#xform button[type=submit]'); await p.waitForSelector('text=کمترین اثر قابل تشخیص');
  await p.locator('input[id^="xr-who-"]').fill('مدیر بازاریابی'); await p.click('form[id^="xreg-"] button[type=submit]'); await p.waitForSelector('text=ثبت و قفل‌شده'); await p.waitForSelector('text=هنوز داده‌ای از دوره آزمون نرسیده');
  await p.locator('.panel:has-text("آزمون برچسب ردیابی")').last().screenshot({ path: path.join(OUT, '07c-test-registered.png') }); step('test designed and registered before data');
  await p.click('.tab[data-t="report"]');
  await p.fill('#rev-name', 'مدیرعامل'); await p.dispatchEvent('#rev-name', 'change');
  for (let i = 0; i < 5; i++) { await p.click('[data-a="st"][data-to="in_review"] >> nth=0'); await p.waitForTimeout(300); await p.click('[data-a="st"][data-to="approved"] >> nth=0'); await p.waitForTimeout(300); }
  const nAp = await p.locator('.pill:has-text("تأییدشده")').count(); if (nAp !== 5) { await p.screenshot({ path: '/tmp/claude-0/s/155514810090/scratchpad/fail.png' }); throw new Error('not all outputs approved: ' + nAp); }
  await p.fill('#cm-text', 'ادعای خلوص با گزارش آزمون هر بچ پشتیبانی شود'); await p.click('#cmform button[type=submit]'); await p.waitForSelector('text=گزارش آزمون هر بچ');
  await p.click('#full summary'); await p.waitForSelector('#fullreport h3'); await shot('07-report'); step('approve + comment + report');
  // three months later: upload the follow-up quarter and watch the decision monitor move
  // the new quarter arrives from a different system: English ERP export, semicolons, day-first dates
  await p.click('.tab[data-t="evidence"]'); await p.setInputFiles('#up-file', path.join(__dirname, '..', 'data', 'cases', 'sepideh', 'followup', '11-erp-export-2025-q1.csv'));
  await p.fill('#up-src', 'ERP توزیع'); await p.fill('#up-date', '2025-04-05'); await p.click('#upform button[type=submit]');
  await p.waitForSelector('text=ورود فایل از سامانه دیگر'); await p.waitForSelector('text=مشتری مشترک');
  await p.setViewportSize({ width: 1360, height: 3200 }); await p.waitForTimeout(150);
  await p.locator('.modal').screenshot({ path: path.join(OUT, '07a-import.png') }); await p.setViewportSize({ width: 1360, height: 900 }); step('import step proposes column and value mappings');
  await p.click('[data-a="imp-go"]'); await p.waitForSelector('text=E-12 ثبت شد');
  await p.click('.tab[data-t="test"]'); await p.waitForSelector('text=اثر مثبت'); await p.evaluate(() => { document.querySelector('#toast').hidden = true; }); await p.locator('.panel:has-text("آزمون برچسب ردیابی")').last().screenshot({ path: path.join(OUT, '07d-test-readout.png') }); step('test read-out after the quarter');
  await p.click('.tab[data-t="report"]'); await p.waitForSelector('text=بهتر شده'); await p.evaluate(() => { document.querySelector('.top').style.position = 'static'; }); await p.locator('.panel:has-text("پایش تصمیم")').first().screenshot({ path: path.join(OUT, '07b-decision-monitor.png') }); step('follow-up data updates the decision monitor');
  await p.click('.tab[data-t="brief"]'); await p.fill('#bf-audience', 'مادران جوان ۲۵ تا ۳۵ ساله'); await p.fill('#bf-reason', 'نتیجه جلسه فروش'); await p.click('#briefform button[type=submit]');
  await p.waitForTimeout(300); await p.click('.tab[data-t="report"]'); await p.waitForSelector('text=نیازمند بازبینی است'); await shot('08-needs-review'); step('audience change flags outputs');
  await p.click('.tab[data-t="history"]'); await shot('09-history');
  await p.reload(); await p.waitForSelector('.steps'); await p.click('.tab[data-t="report"]');
  if (!(await p.locator('text=گزارش آزمون هر بچ').count())) throw new Error('comment lost after reload'); step('reload keeps comments');
  await p.click('.navbtn:has-text("چای کوهسار")'); await p.waitForSelector('.puzzle'); await shot('10-problem-case'); step('problematic case: data puzzle with gaps, analysis still available');
  await p.click('.tab[data-t="ask"]'); await p.waitForSelector('text=منتشر نشد'); await shot('10b-problem-runs-rejected'); step('problematic case: operational answers not published');
  // official course case A: data decision, analysis, decision, change request CR-A1
  await p.click('.navbtn:has-text("آوای دشت")'); await p.waitForSelector('.pipeline'); await p.waitForSelector('text=فروش با «تعداد × قیمت» نمی‌خواند'); await shot('20-official-a-overview'); step('official A: data decision required first');
  await p.click('.tab[data-t="evidence"]'); await p.waitForSelector('text=فروش با «تعداد × قیمت» نمی‌خواند'); await p.click('summary:has-text("ردیف‌ها")');
  await p.locator('.panel:has-text("فروش با «تعداد × قیمت» نمی‌خواند")').screenshot({ path: path.join(OUT, '21-official-a-data-check.png') });
  await p.fill('input[id^="dd-who-"]', 'مدیر مالی'); await p.fill('input[id^="dd-note-"]', 'واحد مالی: این سه ماه به هزار تومان ثبت شده بود'); await p.click('button[data-choice="recompute"]'); await p.waitForSelector('text=تصمیم ثبت شد'); step('official A: 15 inconsistent rows, human decision recorded');
  await p.click('.chip:has-text("A09")'); await p.waitForSelector('mark'); await shot('22-official-a-injection'); await p.keyboard.press('Escape');
  await p.click('.tab[data-t="overview"]'); await p.click('[data-a="run"][data-task="all"]'); await p.waitForSelector('text=رشد ارزشی است، نه حجمی'); await shot('23-official-a-analysis'); step('official A: analysis');
  await p.click('.btn:has-text("هر دو را محدودیت")'); await p.waitForSelector('text=حل‌شده توسط');
  await p.click('.tab[data-t="options"]'); await p.waitForSelector('.opt'); await p.evaluate(() => { document.querySelector('#toast').hidden = true; }); await p.locator('.opt').first().screenshot({ path: path.join(OUT, '24-official-a-option.png') }); step('official A: options');
  await p.click('.tab[data-t="pipeline"]'); await p.waitForSelector('.pipeline'); await p.evaluate(() => { document.querySelector('#toast').hidden = true; });
  await p.setViewportSize({ width: 1360, height: 3400 }); await p.waitForTimeout(150); await shot('19-pipeline'); await p.setViewportSize({ width: 1360, height: 900 }); step('pipeline screen: eight stages with work done and next action');
  await p.click('[data-a="pick"][data-o="o1"]'); await p.fill('#dc-why', 'تنها جایگاهی که مدرکش را داریم و رقبا ندارند'); await p.click('#decform button[type=submit]'); await p.waitForSelector('text=اقدام بازبین');
  await p.click('.tab[data-t="evidence"]'); await p.setInputFiles('#up-file', path.join(__dirname, '..', 'contributions/codex-2026-11-17/data/official/case_A_avaye_dasht/events/change_request_CR-A1.json')); await p.click('#upform button[type=submit]'); await p.waitForSelector('text=درخواست تغییر');
  await p.click('.tab[data-t="report"]'); await p.waitForSelector('text=درخواست تغییر CR-A1'); await p.fill('input[id^="cr-who-"]', 'مدیرعامل'); await p.click('form[id^="cr-"] button[type=submit]'); await p.waitForSelector('text=نیازمند بازبینی است');
  await p.evaluate(() => { document.querySelector('#toast').hidden = true; }); await shot('25-official-a-cr-a1'); step('official A: CR-A1 applied after decision, dependent outputs need review');
  await p.click('.navbtn:has-text("پاکان")'); await p.waitForSelector('.puzzle'); await shot('26-official-b'); step('official B: partial data, gaps declared');
  await p.click('.navbtn:has-text("قهوه نوا")'); await p.waitForSelector('text=این هفته روی چه تمرکز کنیم؟'); await shot('30-content-overview');
  await p.locator('.panel:has-text("Instagram: بازدید چرا افت کرده")').screenshot({ path: path.join(OUT, '31-content-decline.png') }); step('content: Instagram and Telegram, decline traced to fewer posts');
  await p.click('.tab[data-t="marketing"]'); await p.waitForSelector('text=پول کجا رفت؟'); await shot('32-marketing'); step('marketing: spend vs plan, platform claims labelled');
  await p.click('.tab[data-t="test"]'); await p.click('#xform button[type=submit]'); await p.waitForSelector('text=کمترین اثر قابل تشخیص');
  await p.locator('input[id^="xr-who-"]').fill('مدیر آژانس'); await p.click('form[id^="xreg-"] button[type=submit]'); await p.waitForSelector('text=ثبت و قفل‌شده');
  await p.click('.tab[data-t="evidence"]'); await p.setInputFiles('#up-file', path.join(__dirname, '..', 'data', 'cases', 'nova', 'followup', '08-orders-test-period.csv'));
  await p.fill('#up-src', 'فروشگاه آنلاین'); await p.fill('#up-date', '2026-11-01'); await p.click('#upform button[type=submit]'); await p.waitForSelector('text=فاکتور فروش');
  await p.click('.tab[data-t="marketing"]'); await p.waitForSelector('text=Meta واقعاً چقدر فروش اضافه کرد؟'); await p.evaluate(() => { document.querySelector('#toast').hidden = true; });
  await p.locator('.panel:has-text("Meta واقعاً چقدر فروش اضافه کرد؟")').screenshot({ path: path.join(OUT, '33-marketing-holdback.png') }); step('marketing: hold-back test shows the real effect next to the platform claim');
  await p.click('.navbtn:has-text("آوای دشت")'); await p.click('.tab[data-t="marketing"]'); await p.waitForSelector('text=بودجه و پیشنهادها در برابر بریف');
  await p.locator('.panel:has-text("بودجه و پیشنهادها در برابر بریف")').screenshot({ path: path.join(OUT, '34-official-a-budget.png') }); step('official A: agency proposal against the budget');
  await p.setViewportSize({ width: 390, height: 844 }); await p.click('.tab[data-t="evidence"]');
  const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); if (over) throw new Error('horizontal overflow on phone'); await shot('11-phone'); step('phone width');
  await b.close(); s.close(); s.db.close(); ['', '-wal', '-shm'].forEach((x) => { try { fs.unlinkSync(dbf + x); } catch (e) { /* none */ } });
  if (errors.length) { console.error('console errors:', errors); process.exit(1); }
  console.log('UI smoke test passed');
})().catch((e) => { console.error('UI smoke test FAILED:', e.message); process.exit(1); });
