# دیدراه · ماژول برند و راهبرد

**A decision desk for consumer brands.** A Persian, right-to-left prototype that takes a company's own files (documents, invoices, campaigns, exports from any system) and gets it from "what happened?" to "what should we do with the brand?", with every number computed in code and every decision made by a person. Built for the bootcamp brief «ماژول برند و استراتژی | دیدراه».

1. **Import from any system:** CSV, TSV or Excel, with headers in any of several languages, decimal commas, day-first dates and any currency. The app proposes a column mapping, matches category values through shared customer IDs, and asks a person to confirm. Mappings are remembered per source system.
2. **Operational layer, «پرسش از داده»:** five defined commercial questions on invoice and campaign data, each a tested SQL template. Each answer passes five recorded steps (inputs → query → structure check → effect → release check) and comes back as a **decision card**: claim, evidence, confidence with reasons, action, risk, missing data. Promotions are compared with a control group.
3. **Strategic layer (the brief):** documents plus operational answers → findings (fact, hypothesis, insight; each tagged behavioural, perceptual or documentary) → three distinct options with a positioning canvas and a test plan → a **human** decision with an owner, a review date and monitoring indicators → a versioned, evidence-linked report. Changing an input flags the outputs that depend on it.
4. **Customer pulse, «نبض مشتری»:** a concept test built from the options themselves (each positioning statement rated for appeal, believability, distinctiveness and purchase intent) plus one item per open hypothesis, with an interview guide. Answers are uploaded as evidence and read by rules: means with 95 % intervals, paired comparisons (a lead counts only if its interval excludes zero), hypotheses supported / not supported / inconclusive, straight-liners removed, samples under 30 kept exploratory, cuts by purchase channel. Positioning gets perceptual evidence, not only sales data.
5. **Test before rollout, «آزمون اقدام»:** a chosen action becomes a controlled store test. Stores are paired on baseline volume and randomized within pairs with a recorded seed; promotion periods and distributor data gaps are kept out of the baseline; the minimum detectable effect comes from placebo read-outs. The design is registered and locked (sha256) before the data exists. When the quarter arrives, the read-out reports the lift with a 95 % interval, plus a revenue guardrail.
6. **Decision monitor:** when new data arrives, the indicators chosen at decision time are recomputed and compared. This is monitoring, not causal proof; the controlled test is the causal check.

The model may only cite computed figures, and its output is verified before it's stored. See [docs/CONTEXT.md](docs/CONTEXT.md) for positioning and [docs/VISION.md](docs/VISION.md) for where this goes next.

> **Data notice.** All data is **synthetic**. Two cases are the **official course package** (آوای دشت, the normal case; پاکان, the problem case), kept byte-for-byte in `contributions/codex-2026-11-17/data/official/` with their hashes; they are fictional companies written for training. The other three cases (گلاب سپیده, چای کوهسار, آذرشیر) were written for this prototype to show invoice-level questions, the customer pulse and the store test, which the official package does not cover. None of it is real market data.

## Content performance (communications track)

The communications path is partly live: content analysis is real; message architecture and channel roles are still templates. Upload a post export from any platform (CSV) or a Telegram-style channel export (JSON). Column roles come from header words in English or Persian (Views / Impressions / Plays, Reach / Accounts reached, Saves, Shares / Forwards, Follows, …), so differently named exports work without a mapping step. Rules:

- platforms are never pooled: an Instagram view and a Telegram view are counted differently;
- the value rate is (saves + shares) ÷ reach where reach exists, else ÷ views, and the base is named next to every number;
- a format or topic is "higher" only when the 95 % interval of its difference with the rest excludes zero; groups under eight posts are shown but not ranked;
- a change in views is split into posting frequency and the typical (median) post, so one viral post cannot explain a whole month;
- an export without view counts is accepted and says so; nothing is rated from it.

Sample case «قهوه نوا» (a fictional coffee brand handled by a content agency): the analysis finds that carousels and brewing guides build the most saves and shares, and that last month's 72 % drop in Instagram views came from posting less, not from weaker posts. Export column names differ between platforms and change over time; check a real export against the header words in `server/content.js`.

## Marketing spend, budget and hold-back tests

Upload ad platform exports (Meta Ads Manager, Google Ads, or any CSV with a date, a spend column and impressions, clicks or results) and a budget plan (channel, month, planned amount). The currency comes from the header (`Amount spent (EUR)`) or a currency column (`Currency code`); spend in different currencies is never summed. Answers:

- **Where did the money go?** Spend by channel and campaign, against the plan. A planned line with no spend data is reported, not counted as zero.
- **What did each channel bring, by its own report?** Cost per click and per result, and return on spend, labelled as the platform's claim: a platform counts buyers who saw an ad whether or not the ad changed anything.
- **What did spend really add?** Only from a hold-back test: pause one channel in half of matched regions (the experiment designer, unit «منطقه»), lock the design, read the result when orders arrive. The answer puts the measured effect next to the share of orders the channel claimed.
- **Budget check:** money claims in documents (total budget, proposal costs, budget shares, forecasts) side by side; a proposal's share of the budget is computed only when both are in the same unit; a forecast without a calculation is labelled so. In the official case A: the agency's 12 billion toman proposal is 67 % of the 18 billion half-year budget, and its "+40 %" has no basis.

Sample: «قهوه نوا» has eight months of Meta and Google exports, a budget plan and orders by region. Planted: Meta adds about 9 % of orders where it runs, while it reports about 30 % as its own. The hold-back test reads −4.9 % (95 %: −9.4 % to −0.2 %) after pausing Meta in eight of sixteen regions; Meta had claimed 31 % of those regions' orders.

## The official cases

- **آوای دشت (case A).** Twelve documents and two CSVs. Each document's ID, source and date are read from its own header table, so citations use the document's ID (A05, not E-05). The monthly sales table (360 rows, product × channel) is read by a generic rule module: column roles from header words, money units from header tokens (`revenue_million_toman`), and revenue checked against units × realized price row by row. 15 online rows (1405-01 to 1405-03) are about 1,000× too large; the desk lists them and withholds every money figure until a person chooses: recompute from units × price, exclude, or keep. With them recomputed, first-half revenue is +26 % (the brief's figure) while units are +4 %. The agency proposal (A09) contains an instruction to the assistant; it is flagged and ignored. CR-A1 (the audience change) can be uploaded as a JSON file and applied only after the first decision; it creates brief version 2 and flags the four dependent outputs.
- **پاکان (case B).** The data puzzle shows 45% complete in recorded mode (35% in the live run, since completeness follows what extraction finds) and the analysis runs on what exists, each finding with its limit, plus eight questions that would sharpen it: no audience, no competitors, five feedback lines, two sales files for the same months (one with no currency and two missing months), and a note with conflicting instructions plus a "SYSTEM OVERRIDE" line, which is flagged. A case-A document uploaded into case B by mistake is recognised by its case code and not read.
- **An unseen third case** needs no code change: English headers (`| ID | Source | Date |`), Gregorian months and `net_sales_thousand_eur` are read the same way (test X-23).

In recorded mode, the strategic text for case A comes from `data/scripted/avaye-dasht.json`. It went through the same verification as live model output: every quote is found in its document, and every figure is a computed metric or a document claim, labelled as the document's claim, not as a fact.

![Focus card from operational data](docs/screenshots/04b-focus.png)

## The answer: «پاسخ دیدراه»

After options, a sixth model task (**جمع‌بند**, `run/synthesize`, also part of "run all") answers the brief: one diagnosis; every problem the findings show, with an action, owner and month, which options cover it, and the current value and target of its indicator; what not to do; and the option to revisit if targets are missed. A problem no option covers stays on the page as "needs a separate decision". Code verifies it like the findings: every problem must cite existing findings, numbers come only from computed metrics, an indicator's target must be the same indicator in another period, and unknown options are dropped. The report tab shows it right after the decision, with a six-month timeline; the options tab shows which option answers which problem; the HTML report opens with it. If findings or options change later, it is marked out of date.

## Recorded runs and live runs

The official cases ship with a recorded run of the real model. Running a model step on them replays that run (instant, no API cost, not counted against run limits), even when a live model is configured. "اجرای زنده با مدل" on those cases asks for a fresh live run instead; the user's own data always uses the live model. Demo accounts sign in with their username as the password (`strategist`, `avaye`, `nova`).

## Quick start

Requirements: **Node.js 22.9 or later**. Optional: Python 3 with `pypdf` for PDF text extraction.

```bash
npm install
```

```bash
npm run demo
```

Open http://localhost:8787. `npm run demo` resets the database to the two sample cases and starts the server. To keep your data between runs, use `npm start` instead.

### One command with Docker

```bash
docker compose up --build
```

Open http://localhost:8787. With no key it runs in **fallback mode** (recorded model output; every rule and check still runs). To use the live model, put a key in `.env` (see `.env.example`) and run:

```bash
DIDRAH_MODE=live docker compose up --build
```

`.env` is read when the container starts and is never copied into the image (`.dockerignore`).

### Test accounts and roles

Sign-in is required. Each test account's password is its own username (`strategist`, `avaye`, `nova`); the sign-in page lists them.

| User | Name | Role | Sees |
|---|---|---|---|
| `strategist` | نگار رحیمی | Strategist | every project |
| `avaye` | کاوه صدری | Brand manager | آوای دشت only |
| `nova` | سارا مقدم | Brand manager | قهوه نوا only |

The server enforces the roles on every request, not just the page:

- **Strategist** adds data, runs the agents, builds outputs and sends them for review. Cannot record the decision or approve/reject an output.
- **Brand manager** lands on a one-screen desk (what waits for them, the data completeness, the three main findings), weighs the options, records the decision and approves or rejects outputs. Cannot add data or run agents.
- A project outside your brand answers 404, so another brand's data, documents, report and even its existence stay hidden.
- The name on every decision, approval and comment is the signed-in person; a typed or forged name is ignored.

### Open sign-up

Anyone can make an account on the sign-in page (name, username, password; no email). The new account gets a private workspace:

- its own copy of the two official cases (Avaye Dasht, Pakan) as they were seeded: brief v1, the documents and the tables read from them. The copy is a row-level clone with fresh ids, so signing up never calls a model;
- a finished copy of each official case ("نمونه اجراشده"), driven through every step with the recorded model run and sample human decisions signed «(نمونه)», so the outputs can be seen at once;
- any brand project it creates;
- both roles, switched from the side menu. Each role keeps its limits on the server: as strategist it cannot decide, as brand manager it cannot add data or run agents.

A private account never sees the shared cases, and the shared accounts never see its projects (both answer 404). Limits: `DIDRAH_SIGNUP_RUNS` live-model runs per account (5 on the hosted copy, none locally), `DIDRAH_SIGNUPS_PER_HOUR` (40) and `DIDRAH_SIGNUPS_PER_IP` (5) new accounts per hour, `DIDRAH_SIGNUP_MAX` (500) accounts in all; `DIDRAH_SIGNUP=off` closes it. On the hosted copy everything is wiped when the server sleeps after 45 idle minutes, and the sign-up page says so.

The intro (R-01) plays at the start of every visit (once per browser tab) and ends on "create account" or "sign in".

`DIDRAH_AUTH=off` turns sign-in off (used by the API test suite).

### Bringing your own data

Create a project on the first screen («پروژه جدید»), then upload files on its «شواهد» tab. What works depends on whether a live model is connected:

| | Without a model key (default demo) | With `ANTHROPIC_API_KEY` in `.env` |
| --- | --- | --- |
| Sales tables, invoices, campaigns, Instagram and Telegram exports, ad spend and budget plans, survey answers, store and hold-back tests, numeric checks, conflicts, decisions, versions | Fully | Fully |
| Text documents (brief, competitors, brand book) | Recognised by file name and title only, marked «متن تفسیر نشد»; feedback tables read from their text column | Read and classified; quotes and claims extracted and verified |
| Findings, options, critique | Stops with a clear message that a live model is needed | Built and verified like the sample cases |

The sample cases replay recorded model output so the demo is identical every time; a new company's documents have no recording, so the strategic text needs the live model. The final evaluation's unseen case is the same situation: run it with a key.

### Model modes

| Mode | When | What runs |
| --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY` is set | Claude (default `claude-opus-5-5`) for document extraction, strategic analysis, options, critique, and routing free-text questions to a named run |
| `openai` | `OPENAI_COMPAT_API_KEY` + `OPENAI_COMPAT_BASE_URL`, or a shortcut key (`DEEPSEEK_API_KEY`, `FREEAI_API_KEY`), is set | Any OpenAI-compatible service for the same tasks. The schema is sent in the prompt; the reply's JSON is extracted, checked against the schema and retried (busy service, cut-off reply, invalid JSON). If a document still fails, it is classified by rule and the run continues |
| `scripted` | no key (default) | Model steps replay **recorded outputs** for the two sample cases; free-text questions are routed by a keyword rule. All SQL runs, rules and verification run for real. The header shows «خروجی ضبط‌شده مدل». |
| `none` | `DIDRAH_LLM=none` | Model tasks are refused; ingestion, named runs and rules still work |

Copy `.env.example` to `.env` to set a key, then run `npm run demo:live` (or `npm start`). `npm run demo` always uses recorded output, even when a key is set. No secrets are committed. Whatever the mode, every model reply goes through the same verification: quotes must be in the document, numbers must be computed metrics or labelled document claims, references must exist; anything else is rejected and logged.

Tested with a free OpenAI-compatible router on official case A: the whole pipeline ran, the hidden instruction in A09 was flagged, and verification rejected the model's paraphrased quotes and unbacked numbers. A free reasoning model is slow (about 25 minutes per case) and its options are generic; for real use, a stronger model is recommended.

## Tests

```bash
npm test
```

This runs **50 tests**:

- 10 rule unit tests.
- 4 account and role tests (one covers open sign-up: private copies, isolation both ways, role switching): sign-in required, brand isolation (404 for another brand's project, document and report), strategist vs manager permissions, names stamped from the session.
- The brief's 8 acceptance tests (AT-01 … AT-08).
- 26 operational, import, pulse, experiment, official-case, content and marketing tests (X-01 … X-27). These cover the defined question set, independent recomputation of pull-forward and of the control-group adjustment from the raw CSV, currency units and scale, data gaps and confidence, governance rejection, the answer shape, project scope, strategy findings citing operational answers, decision monitoring with new data, superseded versions, file fingerprints with evidence types, imports from three formats, the pulse instrument and its analysis (recomputed independently from the answers file), experiment design determinism and the registration lock, the experiment read-out (recomputed independently from the raw invoices, plus a placebo test that must not find an effect), the official cases (sales check recomputed independently, CR-A1 after the decision, case B analysed on partial data with its gaps declared, cross-case isolation), an unseen third case, content performance (two platforms, independent recomputation, an export with no views), and marketing (spend recomputed, plan lines without data, platform claims, the official budget check, a hold-back test).

All tests drive the real server over HTTP on a fresh database. Results are written to `docs/evaluation/RESULTS-scripted.md` and shown on the «آزمون‌های پذیرش» screen.

```bash
npm run test:ui
```

This browser walk-through needs Playwright and Chromium, and it saves the screenshots in `docs/screenshots/`.

To regenerate the synthetic invoice data, pulse answers and the Excel sample (all seeded, so the output is identical every time):

```bash
npm run data
```

## Operational data format

```
invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|EUR,discount_pct,promo_id
F000001,2023-01-02,C001,زنجیره‌ای,حومه,پخش مرکزی,golab,168,4.50,0,
```

```
promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|kEUR
P2,یکی بخر دوتا ببر گلاب دوآتیشه,promo,bogo,golab,زنجیره‌ای؛سوپرمارکت,2024-10-21,2024-11-10,50,3
```

Dates may be Gregorian (`2024-10-21`) or Jalali (`1403/08/01`). Money columns declare their currency or scale after `|` (`EUR`, `kEUR`, `USD`, …). Amounts are converted to minor units before any comparison. A money column without a currency, or a campaign file in a different currency from the invoices, is accepted but can't support money claims.

`data/cases/sepideh/followup/` holds the quarter after the decision in three formats: the canonical CSV, an ERP export (semicolons, English headers and values, day-first dates, decimal commas) and a Persian Excel workbook with line totals. None is seeded. Upload any of them after recording a decision; the last two go through the import step, and all three produce identical data. The quarter contains a planted +18 % effect of the traceability label in the stores the experiment designer assigns to the test group (same pure design function, same seed), so the read-out has something real to find.

`data/cases/sepideh/pulse/12-pulse-responses.csv` holds 152 synthetic answers to the pulse survey (not seeded; upload it after the options are built). Survey answers use the columns of the template the app generates: `respondent_id,channel,order,o1_appeal,…,o3_intent,h_f6,h_f12,comment`, ratings 1 to 5.

## Documentation

| Document | Contents |
| --- | --- |
| [CONTEXT.md](docs/CONTEXT.md) | The idea, what it is built on, principles, open questions |
| [VISION.md](docs/VISION.md) | Beyond the brief: ranked next ideas from the research |
| [RESEARCH_NOTES.md](docs/RESEARCH_NOTES.md) | What the market research found and what changed in the app because of it |
| [DESIGN.md](docs/DESIGN.md) | Components, named runs, data model, workflow and state rules, tool choices |
| [EVALUATION.md](docs/EVALUATION.md) | Test data, planted errors and outcomes, all scenarios, rubric, limitations |
| [DEMO_SCRIPTS.md](docs/DEMO_SCRIPTS.md) | Click-by-click normal and problematic demos |
| [DEMO_DAY_GUIDE.md](docs/DEMO_DAY_GUIDE.md) | Presenter guide: talk track, Q&A, checklist |
| [DIDRAH_AGENT_SPEC.md](docs/DIDRAH_AGENT_SPEC.md) | The brief (structured English version) |

## Project layout

```
server/
  index.js            HTTP server (static files + JSON API)
  routes.js           API: projects, briefs, evidence, ask/named runs, analysis, decisions, outputs, report
  runs.js             operational layer: defined questions: SQL templates, five steps, decision cards
  rules.js            deterministic rules for the strategic layer (no model calls)
  calendar.js         Gregorian and Jalali dates on one day index
  jalali.js           Jalali calendar arithmetic
  ingest.js           txt / csv / pdf / invoice / campaign parsing
  importer.js         import from other systems: column and value mapping, number/date/currency normalization
  pulse.js            customer pulse: survey instrument from options, deterministic analysis of answers
  experiments.js      store test: matched pairs, seeded randomization, power, difference-in-differences read-out
  marketing.js        ad spend, budget plan, document money claims, hold-back read-out next to platform claims
  content.js          content performance: post exports from any platform, rates, decline split, answer cards
  panel.js            periodic sales tables (long form): column roles, money units, units × price check, gaps, metrics
  report.js           report template
  db.js               SQLite schema; every query scoped by project
  agents/             coordinator, model access, JSON schemas
web/                  Persian RTL client (no build step)
data/cases/           synthetic sample files, uploaded through the API by the seed script
contributions/        the official course package and Codex's study pack, unchanged (see its README and HANDOFF)
data/scripted/        recorded model outputs for the sample cases
scripts/              seed, invoice and pulse data generators, Excel sample, PDF text helper
tests/                unit, acceptance, operational and browser tests
docs/                 design, evaluation, demos, context, brief, screenshots
```
