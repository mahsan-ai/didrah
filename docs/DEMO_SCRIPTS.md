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
| 2 | Tab «شواهد» | 8 files, each with source and date; sufficiency checklist all green; numeric check for E-06: 6 of 6 |
| 3 | Click chip **E-08** | Highlighted instruction inside the distributor note; banner says it is data only |
| 4 | Tab «نمای مدیر» → «اجرای تحلیل، گزینه‌ها و نقد» | Agent log grows: extractor, analyst, option builder, critic. Rule steps are blue and model steps are yellow |
| 5 | Tab «تحلیل» | Facts, hypothesis and insight are separated. Each number is tagged «اعداد با قاعده محاسبه شده». Click an **E-04** chip and the quote is highlighted in the file |
| 6 | Conflict panel | 11 % (E-05) vs 14 % (E-07). Click «معتبر: E-05» |
| 7 | Tab «گزینه‌ها» | 3 distinct options with pros, limitations, risks and data needed. Change a weight and the totals update |
| 8 | «انتخاب این گزینه» on «خلوص قابل ردیابی» | Decision form asks for a name and a reason. Submit |
| 9 | Tab «گزارش و تصمیم» | Executive view. Type a reviewer name, then send to review and approve one output. Add a comment |
| 10 | «جزئیات کامل گزارش» / «خروجی HTML» | The 9-section report and the downloadable file |
| 11 | Tab «بریف» → change the audience → reason → save | Toast: brief version 2; 4 outputs need review |
| 12 | Tab «گزارش و تصمیم», then «تاریخچه» | Red banner; the plan stays approved; the change event shows before, after, reason and affected outputs |
| 13 | Refresh the browser | Comment and statuses are still there |

## B. Problematic case: چای کوهسار (about 2 minutes)

| # | Click | What the audience should see |
| --- | --- | --- |
| 1 | Projects → «چای کوهسار» | Stage 3 in red; «ناکافی؛ تحلیل متوقف» |
| 2 | Overview | 7 questions instead of an analysis (audience, feedback, competitors, messaging, table, provenance, conflicting annual sales) |
| 3 | Tab «شواهد» | Numeric check 0 of 4: missing months 07–09, mixed units, missing definition, total off by 340 |
| 4 | Tabs «تحلیل» / «گزینه‌ها» / «گزارش» | All locked, with the reason |

## C. Optional proof points

- «آزمون‌های پذیرش» screen: results of the last `npm test`.
- `npm test` live in a terminal (about 2 seconds).
- «طراحی و مرزها» screen: what is real and what is recorded or out of scope.
