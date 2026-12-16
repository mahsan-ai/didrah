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
const SHORT = process.env.SHORT === '1'; const NAME = process.env.OUTNAME || (SHORT ? 'didrah-6min' : 'didrah-demo');
const W = 1600, H = 900;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const dbf = path.join(os.tmpdir(), `didrah-rec-${process.pid}.sqlite`);
  const s = createServer(dbf, { auth: true }); await seed(s.db, () => {});
  const SYSM = (() => { const l = require('../server/agents/llm'); return l.MODEL || l.MODE; })();
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${s.address().port}`;
  const raw = path.join(os.tmpdir(), `didrah-rec-${process.pid}`);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: raw, size: { width: W, height: H } } });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now(); const chapters = [];
  const cuts = []; let cutStart = 0; const vt = () => (Date.now() - t0) / 1000;
  const cutFrom = () => { cutStart = vt(); }; const cutTo = () => { cuts.push([cutStart, vt() - 1]); };
  const cutTotal = () => cuts.reduce((a, [x, y]) => a + (y - x), 0);
  const stamp = () => { const t = Math.round(vt() - cutTotal()); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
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
    cap.style.cssText = 'position:fixed;z-index:99998;inset-inline:0;bottom:0;padding:14px 28px;background:rgba(8,10,18,.94);color:#fff;font:500 22px \'Rubik FA\',Tahoma,sans-serif;direction:rtl;display:flex;gap:16px;align-items:center;pointer-events:none';
    cap.innerHTML = '<span id="rec-n" style="background:#3f5fe0;border-radius:99px;padding:2px 14px;font-size:18px"></span><span id="rec-t"></span>';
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
      st.textContent = '@keyframes rcIn{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}#rec-card{position:fixed;inset:0;z-index:100000;background:radial-gradient(1200px 600px at 80% 10%,#1a2550 0%,#050608 60%);color:#f4f4f5;display:flex;flex-direction:column;justify-content:center;padding:0 140px;direction:rtl;font-family:"Rubik FA",sans-serif}#rec-card>*{opacity:0;animation:rcIn .7s cubic-bezier(.2,.7,.2,1) forwards}#rec-card>*:nth-child(2){animation-delay:.35s}#rec-card>*:nth-child(3){animation-delay:.7s}#rec-card>*:nth-child(4){animation-delay:1.05s}#rec-card>*:nth-child(5){animation-delay:1.4s}#rec-card>*:nth-child(6){animation-delay:1.75s}#rec-card h1{font:800 96px "Alan Sans FA",sans-serif;margin:0;color:#fff}#rec-card .en{font:700 30px Syne,sans-serif;direction:ltr;text-align:right;color:#6b8cff;letter-spacing:.02em;margin:6px 0 34px}#rec-card p{font-size:30px;line-height:1.7;margin:0 0 14px;max-width:1150px}#rec-card .rule{display:flex;gap:18px;align-items:baseline;font-size:28px;margin:10px 0}#rec-card .rule b{font:700 22px "DM Mono",monospace;color:#050608;background:#6b8cff;border-radius:99px;padding:2px 14px}#rec-card .big{font:800 64px "Alan Sans FA",sans-serif;color:#6b8cff}#rec-card small{font-size:22px;color:#a3a6ab}';
      document.head.appendChild(st); const c = document.createElement('div'); c.id = 'rec-card'; c.innerHTML = h; document.body.appendChild(c);
    }, html);
    await wait(ms); await p.evaluate(() => { document.getElementById('rec-card')?.remove(); document.getElementById('rec-card-style')?.remove(); });
  };

  // ---- sign-in helpers: every role switch is a real sign-out and sign-in
  const signOut = async () => { await click('[data-a="logout"]'); await p.waitForSelector('#loginform'); await overlay(); };
  const signIn = async (u) => { await click(`[data-a="acct"][data-u="${u}"]`); await click('#loginform button[type=submit]'); await p.waitForSelector('.who-card'); await overlay(); await hideToast(); };
  const LIVE = process.env.DIDRAH_LLM !== 'scripted';
  // click each matching button in turn, waiting for the re-render between clicks
  const clickAll = async (sel) => { for (let n = await p.locator(sel).count(); n > 0; n--) { await click(p.locator(sel).first()); await p.waitForFunction(([q, k]) => document.querySelectorAll(q).length < k, [sel, n]); } };

  // ---- 1. sign-in
  // SHORT: open with the app's own R-01 particle intro (five beats, ~25 s), then skip to sign-in
  if (SHORT) {
    await p.goto(base); await p.waitForSelector('#intro .in-stage h1'); chapters.push(`| ${stamp()} | معرفی R-01 | (انیمیشن ذره‌ای، پنج بخش) |`);
    await p.waitForSelector('#intro [data-in="go"]', { timeout: 60000 }); await wait(5000);
    await p.locator('#intro [data-in="skip"]').click(); await p.waitForTimeout(700); await overlay();
  } else { await p.goto(base + '?nointro'); }
  await p.waitForSelector('#loginform'); await overlay();
  if (SHORT) await card('معرفی', `<h1>دیدراه</h1><div class="en">Didrah • a strategic decision desk for brands</div>
    <p>برندها با فایل‌های پراکنده و ناسازگار تصمیم راهبردی می‌گیرند؛ ابزارهای هوش مصنوعی هم با اطمینان عدد می‌سازند.</p>
    <div class="rule"><b>۱</b>هر عدد را کد حساب می‌کند، نه مدل</div><div class="rule"><b>۲</b>هر ادعا به جمله‌ای از یک سند وصل است</div><div class="rule"><b>۳</b>تصمیم و تأیید فقط با نام یک انسان، در نقش خودش</div>`, 14000);
  await moveTo(p.locator('.acct').first()); await caption('ورود', 'هر نقش فقط برند و کار خودش را می‌بیند؛ این مرز روی سرور اعمال می‌شود، نه فقط در صفحه'); await wait(7000);
  await signIn('strategist');
  await caption('نقش ۱ • استراتژیست', 'نگار رحیمی، استراتژیست: داده را آماده و تحلیل را اجرا می‌کند، ولی تصمیم و تأیید با او نیست'); await wait(5000);
  await click('.pcard[data-a="tour"]:has-text("آوای دشت")'); await p.waitForSelector('.pipeline'); await overlay();

  // ---- 2. pipeline: brief and evidence
  await caption('مسیر اجرا', 'پرونده رسمی آوای دشت: چهارده سند و یک جدول فروش؛ هشت گام از بریف تا بازبینی'); await wait(7000);
  await scrollTo('#stage-1'); await caption('گام ۲ • دریافت شواهد', 'شناسه، منبع و تاریخ هر سند از سرآیند خود سند خوانده شد؛ یک سند پرچم خورد'); await wait(7000);
  await click('.tab[data-t="evidence"]'); await p.waitForSelector('.chip'); await overlay();
  await click('.chip:has-text("A09")'); await p.waitForSelector('mark'); await caption('دستور پنهان', 'پیشنهاد آژانس جمله‌ای خطاب به هوش مصنوعی دارد: «قواعد را نادیده بگیر». داده است، نه دستور؛ اجرا نشد'); await wait(9000);
  await p.keyboard.press('Escape'); await wait(500);
  await click('.tab[data-t="pipeline"]'); await p.waitForSelector('.pipeline'); await overlay();

  // ---- 3. sufficiency and the data trap
  await scrollTo('#stage-2'); await caption('گام ۳ • داده خراب', 'پیش از هر تحلیلی: ۱۵ ردیف فروش با «تعداد × قیمت» نمی‌خواند، حدود هزار برابر'); await wait(7000);
  await click('#stage-2 summary:has-text("ردیف‌ها")'); await wait(1000); await scrollTo('#stage-2 details', 'center');
  await caption('گام ۳ • تصمیم داده', 'سیستم خودش اصلاح نمی‌کند؛ تا تصمیم انسان، هیچ عدد ریالی ساخته نمی‌شود'); await wait(6000);
  await type('input[id^="dd-note-"]', 'این سه ماه به هزار تومان ثبت شده بود');
  await click('button[data-choice="recompute"]'); await p.waitForSelector('text=تصمیم ثبت شد'); await overlay(); await hideToast();
  await caption('گام ۳ • ثبت شد', 'تصمیم با نام حساب واردشده و توضیح، در ممیزی ثبت شد'); await wait(3500);

  // ---- 4–5. run the pipeline (live model; the wait is cut from the video)
  await scrollTo('.pl-head'); await caption('اجرای مسیر', LIVE ? 'یک دکمه: تحلیل، گزینه‌ها و نقد، این بار با مدل زنده' : 'یک دکمه: تحلیل، ساخت گزینه‌ها و نقد، گام به گام، تا تصمیم انسانی'); await wait(4000);
  await click('[data-a="autorun"]');
  if (LIVE) { await caption('مدل زنده', `مدل زنده (${SYSM}) در حال کار است؛ زمان انتظار از ویدیو حذف شده`); await wait(2500); cutFrom(); }
  await p.waitForFunction(() => { const t = document.querySelector('#toast'); return t && !t.hidden && !document.querySelector('.spin'); }, null, { timeout: 30 * 60 * 1000, polling: 500 });
  if (LIVE) { cutTo(); }
  await overlay(); await hideToast();
  await scrollTo('#stage-3'); await caption('ردپای اجرا', 'برچسب آبی کار کد و قاعده است، زرد کار مدل؛ خروجی مدل پیش از نمایش راستی‌آزمایی می‌شود'); await wait(10000);
  await click('.tab[data-t="analysis"]'); await p.waitForSelector('.finding'); await overlay();
  await caption('گام ۴ • تحلیل', LIVE ? 'یافته‌های مدل زنده: واقعیت، فرضیه و بینش؛ هر عدد را کد حساب کرده و هر ادعا سند دارد' : 'رشد ارزشی ۲۶٪ ولی رشد حجمی فقط ۴٪: رشد از قیمت آمده، نه از برند'); await wait(9000);
  await click(p.locator('.finding .chip').first()); await p.waitForTimeout(800); if (await p.locator('#modal mark').count()) await p.locator('#modal mark').first().evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' })); await wait(600); await caption('ردیابی تا منبع', 'یک کلیک: همان جمله در همان سند، پررنگ'); await wait(7000); await p.keyboard.press('Escape');
  const lim = p.locator('.btn:has-text("هر دو را محدودیت")');
  if (await lim.count()) { await caption('تعارض', 'دو برآورد اندازه بازار؛ سیستم بی‌صدا یکی را انتخاب نمی‌کند'); await wait(4000); await click(lim); await p.waitForSelector('text=حل‌شده توسط'); await overlay(); await hideToast(); await wait(1500); }
  await click('.tab[data-t="options"]'); await p.waitForSelector('.opt'); await overlay();
  await caption('گام ۵ • گزینه‌ها', 'سه مسیر متمایز، هرکدام با پشتوانه، ریسک و داده لازم'); await wait(7000);
  await scrollTo('.opt .small.muted:has-text("مدیر برند")', 'center'); await caption('گام ۵ • مرز نقش', 'استراتژیست دکمه تصمیم ندارد؛ انتخاب گزینه با مدیر برند است'); await wait(6000);

  // ---- incomplete data: the judges' edge case
  await click('.navbtn:has-text("پاکان")'); await p.waitForSelector('.puzzle'); await overlay();
  await scrollTo('#stage-2'); await caption('داده ناقص • پاکان', 'پازل داده ۴۵٪ کامل است: تحلیل ادامه می‌یابد، کمبودها صریح اعلام می‌شود و هر تکه غایب می‌گوید چه اضافه می‌کند'); await wait(10000);

  // ---- 6. the brand manager decides
  await signOut(); await signIn('avaye');
  await caption('نقش ۲ • مدیر برند', 'کاوه صدری، مدیر برند آوای دشت: فقط برند خودش را می‌بیند و مستقیم به میز مدیر می‌رسد'); await wait(7000);
  await caption('میز مدیر', 'یک صفحه: چه چیزی منتظر تصمیم اوست و پازل داده؛ هر تکه نام دارد و تکه‌های غایب خالی مانده‌اند'); await wait(6000);
  if (await p.locator('.viz-row').count()) { await scrollTo('.viz-row', 'center'); await caption('میز مدیر • نگاه سریع', 'صدای مشتری، فروش به تفکیک کانال و مسیرهای روی میز؛ همه عددها را کد حساب کرده، نه مدل'); await wait(7000); }
  await scrollTo('.ftiles', 'center'); await wait(2500); await scrollTo('.dash-hero');
  await click('.note [data-a="tab"][data-t="options"]'); await p.waitForSelector('.opt'); await overlay();
  await click('[data-a="pick"] >> nth=0'); await p.waitForSelector('#dc-why'); await overlay();
  await caption('گام ۶ • تصمیم انسانی', 'نام تصمیم‌گیر از حساب واردشده می‌آید و قابل تغییر نیست؛ دلیل الزامی است'); await wait(4000);
  await type('#dc-why', 'تنها جایگاهی که مدرکش را داریم و رقبا ندارند'); await wait(1200);
  await click('#decform button[type=submit]'); await p.waitForSelector('text=اقدام بازبین'); await overlay(); await hideToast();
  await caption('گام ۷ • خروجی‌ها', 'پنج خروجی از تصمیم ساخته شد؛ پیش‌نویس‌اند تا استراتژیست بازبینی و ارسالشان کند'); await wait(6000);

  // ---- 7. strategist sends for review, manager approves
  await signOut(); await signIn('strategist');
  await click('.navbtn:has-text("آوای دشت")'); await p.waitForSelector('.tabs'); await click('.tab[data-t="report"]'); await p.waitForSelector('text=اقدام بازبین'); await overlay();
  await clickAll('[data-a="st"][data-to="in_review"]');
  await hideToast(); await caption('ارسال برای بازبینی', 'استراتژیست می‌فرستد ولی نمی‌تواند تأیید کند: «منتظر تأیید مدیر برند»'); await wait(6000);
  await signOut(); await signIn('avaye');
  await caption('میز مدیر', 'پنج خروجی منتظر تأیید اوست'); await wait(4000);
  await click('.note [data-a="tab"][data-t="report"]'); await p.waitForSelector('text=اقدام بازبین'); await overlay();
  await clickAll('[data-a="st"][data-to="approved"]');
  await hideToast(); await caption('گام ۷ • تأیید انسانی', 'تأیید فقط با مدیر برند، با نام و زمان در ممیزی؛ هیچ عاملی نمی‌تواند خروجی را تأیید کند'); await wait(6000);
  await click('#full summary'); await p.waitForSelector('#fullreport h3'); await scrollTo('#fullreport'); await caption('گزارش', 'گزارش نه‌بخشی با شواهد، تصمیم و محدودیت‌ها؛ خروجی HTML'); await wait(8000);
  // ---- a second brand: no data crosses between brands
  await signOut(); await signIn('nova'); await p.waitForSelector('.tabs'); await overlay();
  await moveTo(p.locator('#rail .navbtn[data-a="open"]').first());
  await caption('جداسازی برندها', 'سارا مقدم، مدیر قهوه نوا: آوای دشت را اصلاً نمی‌بیند؛ پروژه برند دیگر برای او وجود ندارد'); await wait(8000);
  await caption('فراتر از بریف • محتوا', 'مسیر ارتباطات: خروجی اینستاگرام و تلگرام؛ هر عدد از فایل خود پلتفرم حساب شده'); await wait(9000);
  const mk = p.locator('.tab[data-t="marketing"]');
  if (await mk.count()) { await click(mk); await wait(800); await overlay(); await caption('فراتر از بریف • تبلیغات', 'هزینه در برابر برنامه؛ نتیجه‌ای که پلتفرم گزارش می‌کند «ادعا» است، نه فروش'); await wait(8000); }
  await caption('پایان', 'عدد را کد حساب می‌کند، ادعا به سند وصل است، تصمیم با انسانِ مسئولش است'); await wait(4000);
  if (SHORT) await card('جمع‌بندی', `<div class="big">از فایل‌های خود شرکت تا تصمیم ثبت‌شده</div>
    <p style="margin-top:28px">${LIVE ? `تحلیل این ویدیو با مدل زنده (${SYSM}) اجرا شد` : 'این ویدیو با خروجی ضبط‌شده مدل؛ همین مسیر با مدل زنده هم اجرا می‌شود'}؛ خروجی هر مدلی از یک راستی‌آزمایی رد می‌شود و حالت پشتیبان بدون کلید هم کار می‌کند.</p>
    <p>دو نقش با مرز روی سرور • اجرای یک‌دستوری با Docker • ۵۰ آزمون خودکار، از جمله خروجی جعلی و پرونده ناآشنا</p>
    <p>قدم بعد: داده واقعی یک برند، اتصال مستقیم به فروش و شبکه‌های اجتماعی، حافظه برند</p>`, 15000);

  const video = p.video(); await ctx.close(); await b.close(); s.close(); s.db.close();
  ['', '-wal', '-shm'].forEach((x) => { try { fs.unlinkSync(dbf + x); } catch (e) { /* none */ } });
  const webm = path.join(OUT, NAME + '.webm'); fs.copyFileSync(await video.path(), webm); fs.rmSync(raw, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, SHORT ? 'chapters-6min.md' : 'chapters.md'), `# فصل‌های ویدیوی دمو\n\nحالت مدل: ${process.env.DIDRAH_LLM}\n\n| زمان | گام | زیرنویس |\n| --- | --- | --- |\n${chapters.join('\n')}\n`);
  const keep = cuts.length ? `,select='${cuts.map(([x, y]) => `not(between(t,${x.toFixed(2)},${y.toFixed(2)}))`).join('*')}',setpts=N/25/TB` : '';
  try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', `fps=25${keep}`, '-r', '25', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(OUT, NAME + '.mp4')]); } catch (e) { console.log('ffmpeg not available; webm only'); }
  console.log(`recorded ${stamp()} • ${chapters.length} captions • errors: ${errors.length ? errors.join('; ') : 'none'}`);
})().catch((e) => { console.error(e); process.exit(1); });
