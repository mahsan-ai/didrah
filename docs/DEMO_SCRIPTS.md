# Demo scripts (repeatable)

Before each run, reset to the same starting state:

```bash
npm run seed:reset
```

```bash
npm start
```

Open http://localhost:8787. The header badge says which model mode is active. Without a key it reads «خروجی ضبط‌شده مدل» (recorded model output); say so out loud.

## A. Normal case: گلاب سپیده (about 6 minutes)

| # | Click | What the audience should see |
| --- | --- | --- |
| 1 | Projects → «گلاب سپیده» | Problem statement; stepper at stage 3; «کافی با تعارض باز» |
| 2 | Tab «شواهد» | 10 files, each with source and date; sufficiency checklist all green; numeric check for E-06: 6 of 6; E-09 invoices show the پخش شمال gap (2024-08) |
| 3 | Click chip **E-08** | Highlighted instruction inside the distributor note; banner says it is data only |
| 3b | Tab «نمای مدیر» | The «امروز روی چه تمرکز کنم؟» card: 3 ranked issues from invoice data, confidence «کم» with reasons |
| 3c | Tab «پرسش از داده» → type «قیمت دلار هفته بعد چقدر می‌شود؟» | Refused: outside the closed list. Nothing guessed |
| 3d | «اثر سازوکار پروموشن» → choose P2 → «اجرا» | Claim: +۷۹٪ during, ۷۰٪ pulled forward, net +۱٬۳۳۲ bottles; **with the control group only +۴۰۷**, and −۵.۲۵ revenue per euro of budget. Chart: solid line = promotion channels, dotted = control. Open «نحوه محاسبه» and «مسیر اجرا» |
| 4 | Tab «نمای مدیر» → «اجرای تحلیل، گزینه‌ها و نقد» | Agent log grows: extractor, analyst, option builder, critic. Rule steps are blue and model steps are yellow |
| 5 | Tab «تحلیل» | Facts, hypothesis and insight are separated. Each number is tagged «اعداد با قاعده محاسبه شده». Click an **E-04** chip and the quote is highlighted in the file |
| 6 | Conflict panel | 11 % (E-05) vs 14 % (E-07). Click «معتبر: E-05» |
| 7 | Tab «گزینه‌ها» | 3 distinct options with pros, limitations, risks and data needed. Change a weight and the totals update |
| 7b | Expand «بوم جایگاه‌یابی» and «دلایل باورپذیری و برنامه آزمون» on the first option | Dunford canvas, reasons to believe, validation plan, monitoring indicators; evidence basis chips |
| 7c | Tab «نبض مشتری» | Survey built from the three options (positioning text, four scales) plus the two open hypotheses worded for customers, interview guide, «دانلود قالب پاسخ» |
| 7d | Tab «شواهد» → upload `data/cases/sepideh/pulse/12-pulse-responses.csv` (source «نظرسنجی آنلاین», date 2024-12-20) → tab «نبض مشتری» | 143 valid of 152 (6 straight-liners, 3 incomplete removed). «خلوص قابل ردیابی» leads on intent (3.70 vs 3.13 and 2.92) and belief, with intervals; «میراث کوهپایه» scores 2.55 on distinctiveness. f6 supported, f12 inconclusive. Back on «گزینه‌ها», each card now shows its pulse scores |
| 8 | «انتخاب این گزینه» on «خلوص قابل ردیابی» | Decision form: name, reason, owner, dissent, review date, four indicators with today's values. Submit |
| 8a | Tab «آزمون اقدام» → «طراحی آزمون» (defaults filled) → type a name → «ثبت و قفل پیش از اجرا» | 26 + 26 stores in matched pairs, minimum detectable effect 12 %, P2 removed from the baseline, the northern data gap treated as missing. Registered with a fingerprint; «هنوز داده‌ای از دوره آزمون نرسیده» |
| 8b | Tab «شواهد» → upload `data/cases/sepideh/followup/11-invoices-2025-q1.csv` (source and date of your choice) | Five operational answers rerun automatically. Tab «آزمون اقدام»: «اثر مثبت» +19.7 % (95 %: +12.4 % to +27.4 %), revenue guardrail +20.1 %, chart of test vs control |
| 8c | Tab «گزارش و تصمیم» | «پایش تصمیم» at the top: all four indicators «بهتر شده», with the note that it's monitoring, not proof |
| 9 | Tab «گزارش و تصمیم» | Executive view. Type a reviewer name, then send to review and approve one output. Add a comment |
| 10 | «جزئیات کامل گزارش» / «خروجی HTML» | The 9-section report and the downloadable file |
| 11 | Tab «بریف» → change the audience → reason → save | Toast: brief version 2; 4 outputs need review |
| 12 | Tab «گزارش و تصمیم», then «تاریخچه» | Red banner; the plan stays approved; the change event shows before, after, reason and affected outputs |
| 13 | Refresh the browser | Comment and statuses are still there |

## B. Problematic case: چای کوهسار (about 2 minutes)

| # | Click | What the audience should see |
| --- | --- | --- |
| 1 | Projects → «چای کوهسار» | Stage 3: data puzzle at 43%, gaps listed with what each adds; analysis still runs and every finding carries its limit |
| 2 | Overview | 8 questions instead of an analysis (audience, feedback, competitors, messaging, table, currency of the invoice prices, provenance, conflicting annual sales) |
| 3 | Tab «شواهد» | Numeric check 0 of 4: missing months 07–09, mixed units, missing definition, total off by 340 |
| 3b | Tab «پرسش از داده» | Every operational answer «منتشر نشد»: no currency on the price column, only 2 months of data |
| 4 | Tabs «تحلیل» / «گزینه‌ها» / «گزارش» | All locked, with the reason |

## C. Optional proof points

- «آزمون‌های پذیرش» screen: results of the last `npm test`.
- `npm test` live in a terminal (about 2 seconds).
- «طراحی و مرزها» screen: what is real and what is recorded or out of scope.
