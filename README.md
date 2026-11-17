# دیدراه · ماژول برند و راهبرد

A Persian, right-to-left prototype of the **brand and strategy module** for [Didrah](https://didrah.com), "an agentic operating layer for FMCG distribution", built for the bootcamp brief «ماژول برند و استراتژی | دیدراه».

Didrah answers a sales manager's operational question with a claim and its evidence. This module takes the same discipline one level up, to the strategic question a CEO asks:

1. **Operational layer, «پرسش از داده»:** five closed question families on invoice and campaign data. Each is a **named run** (a parameterized SQL template) that passes Didrah's five stages (sources → run → shape check → quantifier → governance). It returns Didrah's answer shape: claim, evidence, confidence, action, risk, data gap.
2. **Strategic layer (the brief):** documents plus operational answers → findings (fact, hypothesis, insight) → three distinct options → a **human** decision → a versioned, evidence-linked report. Changing an input flags the outputs that depend on it.

In both layers, every number is computed by code. The model may only cite computed figures, and its output is verified before it's stored. See [docs/DIDRAH_CONTEXT.md](docs/DIDRAH_CONTEXT.md).

> **Data notice.** All sample data is **synthetic** and written for this prototype. It is not the official training package and not real market data. The project is a work in progress: the brief is our framework, and Didrah's site is direction, not a specification.

![Focus card from operational data](docs/screenshots/04b-focus.png)

## Quick start

Requirements: **Node.js 22.9 or later**. Optional: Python 3 with `pypdf` for PDF text extraction.

```bash
npm install
```

```bash
npm run demo
```

Open http://localhost:8787. `npm run demo` resets the database to the two sample cases and starts the server. To keep your data between runs, use `npm start` instead.

### Model modes

| Mode | When | What runs |
| --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY` is set | Claude (default `claude-opus-5-5`) for document extraction, strategic analysis, options, critique, and routing free-text questions to a named run |
| `scripted` | no key (default) | Model steps replay **recorded outputs** for the two sample cases; free-text questions are routed by a keyword rule. All SQL runs, rules and verification run for real. The header shows «خروجی ضبط‌شده مدل». |
| `none` | `DIDRAH_LLM=none` | Model tasks are refused; ingestion, named runs and rules still work |

Copy `.env.example` to `.env` to set a key. No secrets are committed.

## Tests

```bash
npm test
```

This runs **26 tests**:

- 10 rule unit tests.
- The brief's 8 acceptance tests (AT-01 … AT-08).
- 8 operational tests (X-01 … X-08). These cover the closed list, an independent recomputation of promotion pull-forward from the raw CSV, Toman→Rial, data gaps and confidence, governance rejection, the answer shape, project scope, and strategy findings citing operational answers.

All tests drive the real server over HTTP on a fresh database. Results are written to `docs/evaluation/RESULTS-scripted.md` and shown on the «آزمون‌های پذیرش» screen.

```bash
npm run test:ui
```

This browser walk-through needs Playwright and Chromium, and it saves the screenshots in `docs/screenshots/`.

To regenerate the synthetic invoice data (it's seeded, so the output is identical every time):

```bash
npm run data
```

## Operational data format

```
invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|ریال,discount_pct,promo_id
F000001,1402/01/03,C001,زنجیره‌ای,کرج,پخش البرز,golab,168,1803000,0,
```

```
promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|تومان
P2,یکی بخر دوتا ببر گلاب دوآتیشه,promo,bogo,golab,زنجیره‌ای؛سوپرمارکت,1403/08/01,1403/08/21,50,120000000
```

Dates are Jalali. Money columns declare their currency after `|`. Toman is converted to Rial, and a money column without a currency is accepted but can't support money claims.

## Documentation

| Document | Contents |
| --- | --- |
| [DIDRAH_CONTEXT.md](docs/DIDRAH_CONTEXT.md) | What Didrah is, how the brief and this repo relate to it, open questions |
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
  runs.js             operational layer: SQL templates, five stages, answer shape, closed list
  rules.js            deterministic rules for the strategic layer (no model calls)
  jalali.js           Jalali calendar arithmetic
  ingest.js           txt / csv / pdf / invoice / campaign parsing
  report.js           report template
  db.js               SQLite schema; every query scoped by project
  agents/             coordinator, model access, JSON schemas
web/                  Persian RTL client (no build step)
data/cases/           synthetic sample files, uploaded through the API by the seed script
data/scripted/        recorded model outputs for the sample cases
scripts/              seed, invoice data generator, PDF text helper
tests/                unit, acceptance, operational and browser tests
docs/                 design, evaluation, demos, context, brief, screenshots
```
