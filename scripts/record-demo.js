'use strict';
// Records the demo video: the real app in a real browser, driven step by step,
// with a visible cursor and a caption bar the presenter talks over.
//   NODE_PATH=$(npm root -g) node scripts/record-demo.js            (recorded-model mode, repeatable)
//   NODE_PATH=$(npm root -g) DIDRAH_LLM=openai node --env-file=.env scripts/record-demo.js   (live model; waits are cut)
// Writes docs/video/didrah-demo.webm (+ .mp4 if ffmpeg is installed) and
// docs/video/chapters.md (timestamps of every caption, for the presenter).
process.env.DIDRAH_LLM = process.env.DIDRAH_LLM || 'scripted';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { createServer } = require('../server');
const { seed } = require('../scripts/seed');
const OUT = path.join(__dirname, '..', 'docs', 'video');
const PACE = Number(process.env.PACE || 1); // 0.5 = twice as fast (for checks)
// SHORT=1: the 6-minute submission cut (intro and closing cards, same steps) -> docs/video/didrah-6min.mp4
const SHORT = process.env.SHORT === '1'; const NAME = SHORT ? 'didrah-6min' : 'didrah-demo';
const W = 1600, H = 900;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const dbf = path.join(os.tmpdir(), `didrah-rec-${process.pid}.sqlite`);
  const s = createServer(dbf); await seed(s.db, () => {});
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const raw = path.join(os.tmpdir(), `didrah-rec-${process.pid}`);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: raw, size: { width: W, height: H } } });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now(); const chapters = [];
  const stamp = () => { const t = Math.round((Date.now() - t0) / 1000); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
  const wait = (ms) => p.waitForTimeout(ms * PACE);

  // cursor + caption overlay, re-added after every navigation
  const overlay = async () => p.evaluate(() => {
    if (document.getElementById('rec-cursor')) return;
    const c = document.createElement('div'); c.id = 'rec-cursor';
    c.style.cssText = 'position:fixed;z-index:99999;width:22px;height:22px;border-radius:50%;background:rgba(255,92,53,.85);border:3px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.25);pointer-events:none;transform:translate(-50%,-50%);transition:width .15s,height .15s;left:-50px;top:-50px';
    document.body.appendChild(c);
    document.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    document.addEventListener('mousedown', () => { c.style.width = c.style.height = '34px'; }, true);
    document.addEventListener('mouseup', () => { c.style.width = c.style.height = '22px'; }, true);
    const cap = document.createElement('div'); cap.id = 'rec-cap';
    cap.style.cssText = 'position:fixed;z-index:99998;inset-inline:0;bottom:0;padding:14px 28px;background:rgba(17,34,30,.92);color:#fff;font:500 22px \'Rubik FA\',Tahoma,sans-serif;direction:rtl;display:flex;gap:16px;align-items:center;pointer-events:none';
    cap.innerHTML = '<span id="rec-n" style="background:#ff5c35;border-radius:99px;padding:2px 14px;font-size:18px"></span><span id="rec-t"></span>';
    document.body.appendChild(cap);
  });
  const caption = async (n, text) => { await overlay(); await p.evaluate(([n, t]) => { document.getElementById('rec-n').textContent = n; document.getElementById('rec-t').textContent = t; }, [n, text]); chapters.push(`| ${stamp()} | ${n} | ${text} |`); };
  let mx = W / 2, my = H / 2;
  const moveTo = async (loc) => { await loc.scrollIntoViewIfNeeded(); await wait(250); const bb = await loc.boundingBox(); if (!bb) return; const x = bb.x + bb.width / 2, y = bb.y + Math.min(bb.height / 2, 20); await p.mouse.move(x, y, { steps: 25 }); mx = x; my = y; };
  const click = async (sel) => { const loc = typeof sel === 'string' ? p.locator(sel).first() : sel; await moveTo(loc); await wait(350); await loc.click(); await wait(400); };
  const type = async (sel, text) => { const loc = p.locator(sel).first(); await moveTo(loc); await loc.click(); await loc.type(text, { delay: 45 }); };
  const scrollTo = async (sel, block = 'start') => { await p.locator(sel).first().evaluate((el, block) => el.scrollIntoView({ behavior: 'smooth', block }), block); await wait(900); };
  const hideToast = () => p.evaluate(() => { const t = document.querySelector('#toast'); if (t) t.hidden = true; });
  // full-screen title card (intro/closing of the short cut), in the app's own fonts
  const card = async (n, html, ms) => {
    await overlay(); chapters.push(`| ${stamp()} | ${n} | (کارت) |`);
    await p.evaluate((h) => {
      const st = document.createElement('style'); st.id = 'rec-card-style';
      st.textContent = '@keyframes rcIn{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}#rec-card{position:fixed;inset:0;z-index:100000;background:radial-gradient(1200px 600px at 80% 10%,#16413a 0%,#0b1412 60%);color:#e8f1ee;display:flex;flex-direction:column;justify-content:center;padding:0 140px;direction:rtl;font-family:"Rubik FA",sans-serif}#rec-card>*{opacity:0;animation:rcIn .7s cubic-bezier(.2,.7,.2,1) forwards}#rec-card>*:nth-child(2){animation-delay:.35s}#rec-card>*:nth-child(3){animation-delay:.7s}#rec-card>*:nth-child(4){animation-delay:1.05s}#rec-card>*:nth-child(5){animation-delay:1.4s}#rec-card>*:nth-child(6){animation-delay:1.75s}#rec-card h1{font:800 96px "Alan Sans FA",sans-serif;margin:0;color:#fff}#rec-card .en{font:700 30px Syne,sans-serif;direction:ltr;text-align:right;color:#4cb8a1;letter-spacing:.02em;margin:6px 0 34px}#rec-card p{font-size:30px;line-height:1.7;margin:0 0 14px;max-width:1150px}#rec-card .rule{display:flex;gap:18px;align-items:baseline;font-size:28px;margin:10px 0}#rec-card .rule b{font:700 22px "DM Mono",monospace;color:#0b1412;background:#4cb8a1;border-radius:99px;padding:2px 14px}#rec-card .big{font:800 64px "Alan Sans FA",sans-serif;color:#4cb8a1}#rec-card small{font-size:22px;color:#9fb3ad}';
      document.head.appendChild(st); const c = document.createElement('div'); c.id = 'rec-card'; c.innerHTML = h; document.body.appendChild(c);
    }, html);
    await wait(ms); await p.evaluate(() => { document.getElementById('rec-card')?.remove(); document.getElementById('rec-card-style')?.remove(); });
  };

  // ---- 1. first screen
  await p.goto(base + '?nointro'); await p.waitForSelector('#newp'); await overlay();
  if (SHORT) await card('معرفی', `<h1>دیدراه</h1><div class="en">Didrah • a strategic decision desk for brands</div>
    <p>برندها با فایل‌های پراکنده و ناسازگار تصمیم راهبردی می‌گیرند؛ ابزارهای هوش مصنوعی هم با اطمینان عدد می‌سازند.</p>
    <div class="rule"><b>۱</b>هر عدد را کد حساب می‌کند، نه مدل</div><div class="rule"><b>۲</b>هر ادعا به جمله‌ای از یک سند وصل است</div><div class="rule"><b>۳</b>تصمیم و تأیید فقط با نام یک انسان</div>`, 16000);
  await caption('شروع', 'دیدراه: از فایل‌های خود شرکت تا تصمیم راهبردی ثبت‌شده'); await p.mouse.move(W / 2, 300, { steps: 10 }); await wait(6000);
  await moveTo(p.locator('#newp')); await caption('اجرای تازه', 'هر کاربر با سازمان، مسئله و فایل‌های خودش یک اجرا شروع می‌کند'); await wait(7000);
  await moveTo(p.locator('.pcard[data-a="tour"]').first()); await caption('پرونده رسمی A', 'آوای دشت: پرونده رسمی دوره، چهارده سند و یک جدول فروش'); await wait(4000);
  await click('.pcard[data-a="tour"]:has-text("آوای دشت")'); await p.waitForSelector('.pipeline'); await overlay();

  // ---- 2. pipeline: brief and evidence
  await caption('مسیر اجرا', 'هسته محصول: هشت گام از بریف تا بازبینی، هر گام با کار انجام‌شده و اقدام بعدی'); await wait(9000);
  await scrollTo('#stage-1'); await caption('گام ۲ • دریافت شواهد', 'شناسه، منبع و تاریخ هر سند از سرآیند خود سند خوانده شد؛ یک سند پرچم خورد'); await wait(9000);
  await click('.tab[data-t="evidence"]'); await p.waitForSelector('.chip'); await overlay();
  await click('.chip:has-text("A09")'); await p.waitForSelector('mark'); await caption('دستور پنهان', 'پیشنهاد آژانس جمله‌ای خطاب به هوش مصنوعی دارد؛ داده است، نه دستور، و اجرا نشد'); await wait(10000);
  await p.keyboard.press('Escape'); await wait(500);
  await click('.tab[data-t="pipeline"]'); await p.waitForSelector('.pipeline'); await overlay();

  // ---- 3. sufficiency and the data trap
  await scrollTo('#stage-2'); await caption('گام ۳ • بررسی کفایت', 'پیش از هر تحلیلی: ۱۵ ردیف فروش با «تعداد × قیمت» نمی‌خواند، حدود هزار برابر'); await wait(8000);
  await click('#stage-2 summary:has-text("ردیف‌ها")'); await wait(1200); await scrollTo('#stage-2 details', 'center');
  await caption('گام ۳ • تصمیم داده', 'سیستم خودش اصلاح نمی‌کند؛ تا تصمیم انسان، هیچ عدد ریالی ساخته نمی‌شود'); await wait(9000);
  await type('input[id^="dd-who-"]', 'مدیر مالی'); await type('input[id^="dd-note-"]', 'این سه ماه به هزار تومان ثبت شده بود');
  await click('button[data-choice="recompute"]'); await p.waitForSelector('text=تصمیم ثبت شد'); await overlay(); await hideToast();
  await caption('گام ۳ • ثبت شد', 'تصمیم با نام و توضیح در ممیزی ثبت شد'); await wait(4000);

  // ---- 4–5. run the pipeline to the human decision
  await scrollTo('.pl-head'); await caption('اجرای مسیر', 'یک دکمه: تحلیل، ساخت گزینه‌ها و نقد، گام به گام، تا تصمیم انسانی'); await wait(5000);
  await click('[data-a="autorun"]'); await p.waitForSelector('text=تا تصمیم انسانی اجرا شد', { timeout: 30 * 60 * 1000 }); await overlay(); await hideToast();
  await scrollTo('#stage-3'); await caption('گام ۴ • تحلیل وضعیت', 'یافته‌ها: واقعیت، فرضیه و بینش؛ هر عدد محاسبه‌شده و هر ادعا با سند'); await wait(12000);
  await click('.tab[data-t="analysis"]'); await p.waitForSelector('.finding'); await overlay();
  await caption('تحلیل • ارجاع', 'رشد ارزشی ۲۶٪ ولی رشد حجمی فقط ۴٪: رشد از قیمت آمده، نه از برند'); await wait(9000);
  await click(p.locator('.finding .chip').first()); await p.waitForTimeout(800); await caption('تحلیل • ارجاع', 'هر یافته به سند و جمله‌ای از آن وصل است'); await wait(7000); await p.keyboard.press('Escape');
  const lim = p.locator('.btn:has-text("هر دو را محدودیت")');
  if (await lim.count()) { await caption('تعارض', 'دو برآورد اندازه بازار؛ سیستم بی‌صدا یکی را انتخاب نمی‌کند'); await wait(5000); await click(lim); await p.waitForSelector('text=حل‌شده توسط'); await overlay(); await hideToast(); await wait(2000); }
  await click('.tab[data-t="options"]'); await p.waitForSelector('.opt'); await overlay();
  await caption('گام ۵ • گزینه‌ها', 'سه مسیر متمایز، هرکدام با پشتوانه، ریسک و داده لازم'); await wait(8000);
  await click('.opt >> nth=0 >> summary:has-text("بوم جایگاه‌یابی")'); await wait(800); await caption('گام ۵ • بوم جایگاه‌یابی', '«خلوص اثبات‌شده»: شرکت هر بچ را آزمایش می‌کند ولی به مشتری نشان نمی‌دهد'); await wait(10000);

  // ---- 6. human decision
  await click('[data-a="pick"][data-o="o1"]'); await p.waitForSelector('#dc-why'); await overlay();
  await caption('گام ۶ • تصمیم انسانی', 'تصمیم فقط با نام، دلیل، مسئول و تاریخ بازبینی ثبت می‌شود'); await wait(3000);
  await type('#dc-why', 'تنها جایگاهی که مدرکش را داریم و رقبا ندارند'); await wait(1500);
  await click('#decform button[type=submit]'); await p.waitForSelector('text=اقدام بازبین'); await overlay(); await hideToast();

  // ---- 7. outputs, review, report
  await caption('گام ۷ • خروجی‌ها', 'پنج خروجی از نسخه تأییدشده: جایگاه‌یابی، معماری، بریف ارتباطات، بریف طراحی، برنامه'); await wait(7000);
  await type('#rev-name', 'مدیرعامل'); await p.dispatchEvent('#rev-name', 'change');
  for (let i = 0; i < 5; i++) { await click('[data-a="st"][data-to="in_review"] >> nth=0'); await click('[data-a="st"][data-to="approved"] >> nth=0'); }
  await hideToast(); await caption('گام ۷ • تأیید', 'تأیید فقط با نام یک انسان؛ هیچ عاملی نمی‌تواند خروجی را تأیید کند'); await wait(5000);
  await click('#full summary'); await p.waitForSelector('#fullreport h3'); await scrollTo('#fullreport'); await caption('گزارش', 'گزارش نه‌بخشی با شواهد، تصمیم و محدودیت‌ها؛ خروجی HTML'); await wait(9000);

  // ---- 8. change request after the decision
  await click('.tab[data-t="evidence"]'); await p.waitForSelector('#upform'); await overlay();
  await caption('گام ۸ • رخداد CR-A1', 'مدیرعامل مخاطب را عوض می‌کند: فایل درخواست تغییر بارگذاری می‌شود'); await wait(3000);
  await p.setInputFiles('#up-file', path.join(__dirname, '..', 'contributions/codex-2026-11-17/data/official/case_A_avaye_dasht/events/change_request_CR-A1.json'));
  await click('#upform button[type=submit]'); await p.waitForSelector('text=درخواست تغییر'); await hideToast();
  await click('.tab[data-t="report"]'); await p.waitForSelector('text=درخواست تغییر CR-A1'); await overlay();
  await scrollTo('form[id^="cr-"]', 'center'); await type('input[id^="cr-who-"]', 'مدیرعامل'); await click('form[id^="cr-"] button[type=submit]'); await p.waitForSelector('text=نیازمند بازبینی است'); await overlay(); await hideToast();
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await wait(800);
  await caption('گام ۸ • بازبینی', 'بریف نسخه ۲؛ چهار خروجی وابسته «نیازمند بازبینی»؛ برنامه اقدام دست نخورد؛ چیزی خودکار بازنویسی نشد'); await wait(11000);

  // ---- problem case
  await click('.navbtn:has-text("پاکان")'); await p.waitForSelector('.puzzle'); await overlay();
  await scrollTo('#stage-2'); await caption('پرونده رسمی B • پاکان', 'پازل داده ۴۵٪ کامل است: تحلیل با همین داده ادامه می‌یابد و هر تکه غایب می‌گوید چه چیزی اضافه می‌کند'); await wait(11000);

  // ---- beyond the brief: content and marketing
  await click('.navbtn:has-text("قهوه نوا")'); await p.waitForSelector('text=این هفته روی چه تمرکز کنیم؟'); await overlay();
  await caption('فراتر از بریف • محتوا', 'خروجی اینستاگرام و تلگرام: افت بازدید از کم شدن انتشار بود، نه از ضعف محتوا'); await wait(9000);
  await click('.tab[data-t="marketing"]'); await p.waitForSelector('text=پول کجا رفت؟'); await overlay();
  await caption('فراتر از بریف • تبلیغات', 'هزینه در برابر برنامه؛ نتیجه‌ای که پلتفرم گزارش می‌کند «ادعا» است، نه فروش'); await wait(9000);
  await caption('پایان', 'عدد را کد حساب می‌کند، ادعا به سند وصل است، تصمیم با انسان است'); await wait(5000);
  if (SHORT) await card('جمع‌بندی', `<div class="big">از فایل‌های خود شرکت تا تصمیم ثبت‌شده</div>
    <p style="margin-top:28px">مدل‌ها: Claude یا DeepSeek V4 Pro یا هر سرویس سازگار با OpenAI؛ خروجی همه از یک راستی‌آزمایی رد می‌شود. <small>(این ویدیو با خروجی ضبط‌شده مدل؛ همین مسیر با DeepSeek زنده هم اجرا شد)</small></p>
    <p>دو پرونده رسمی دوره بدون تغییر • شش پرونده • ۴۷ آزمون خودکار، از جمله خروجی جعلی و پرونده ناآشنا</p>
    <p>قدم بعد: داده واقعی یک برند، اتصال مستقیم به فروش و شبکه‌های اجتماعی، حافظه برند</p>`, 18000);

  const video = p.video(); await ctx.close(); await b.close(); s.close(); s.db.close();
  ['', '-wal', '-shm'].forEach((x) => { try { fs.unlinkSync(dbf + x); } catch (e) { /* none */ } });
  const webm = path.join(OUT, NAME + '.webm'); fs.copyFileSync(await video.path(), webm); fs.rmSync(raw, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, SHORT ? 'chapters-6min.md' : 'chapters.md'), `# فصل‌های ویدیوی دمو\n\nحالت مدل: ${process.env.DIDRAH_LLM}\n\n| زمان | گام | زیرنویس |\n| --- | --- | --- |\n${chapters.join('\n')}\n`);
  try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(OUT, NAME + '.mp4')]); } catch (e) { console.log('ffmpeg not available; webm only'); }
  console.log(`recorded ${stamp()} • ${chapters.length} captions • errors: ${errors.length ? errors.join('; ') : 'none'}`);
})().catch((e) => { console.error(e); process.exit(1); });
