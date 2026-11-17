# دیدراه · ماژول برند و راهبرد

A Persian, right-to-left prototype of the **brand and strategy module** for [Didrah](https://didrah.com), "an agentic operating layer for FMCG distribution", built for the bootcamp brief «ماژول برند و استراتژی | دیدراه».

Didrah answers a sales manager's operational question with a claim and its evidence. This module takes the same discipline one level up, to the strategic question a CEO asks:

1. **Operational layer, «پرسش از داده»:** five closed question families on invoice and campaign data. Each is a **named run** (a parameterized SQL template) that passes Didrah's five stages (sources → run → shape check → quantifier → governance). It returns Didrah's answer shape: claim, evidence, confidence, action, risk, data gap.
2. **Strategic layer (the brief):** documents plus operational answers → findings (fact, hypothesis, insight; each tagged behavioural, perceptual or documentary) → three distinct options, each with a positioning canvas and a validation plan → a **human** decision with an owner, a review date and monitoring indicators → a versioned, evidence-linked report. Changing an input flags the outputs that depend on it.
3. **Decision monitor:** when new invoices arrive, the indicators chosen at decision time are recomputed and compared. This is monitoring, not causal proof.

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

This runs **30 tests**:

- 10 rule unit tests.
- The brief's 8 acceptance tests (AT-01 … AT-08).
- 12 operational tests (X-01 … X-12). These cover the closed list, independent recomputation of pull-forward and of the control-group adjustment from the raw CSV, currency units and scale, data gaps and confidence, governance rejection, the answer shape, project scope, strategy findings citing operational answers, decision monitoring with new data, superseded versions, and file fingerprints with evidence types.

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
invoice_id,date,customer_id,channel,region,distributor,sku,qty|بطری,unit_price|EUR,discount_pct,promo_id
F000001,2023-01-02,C001,زنجیره‌ای,حومه,پخش مرکزی,golab,168,4.50,0,
```

```
promo_id,name,type,mechanic,sku,channels,start,end,discount_pct,budget|kEUR
P2,یکی بخر دوتا ببر گلاب دوآتیشه,promo,bogo,golab,زنجیره‌ای؛سوپرمارکت,2024-10-21,2024-11-10,50,3
```

Dates may be Gregorian (`2024-10-21`) or Jalali (`1403/08/01`). Money columns declare their currency or scale after `|` (`EUR`, `kEUR`, `USD`, …). Amounts are converted to minor units before any comparison. A money column without a currency, or a campaign file in a different currency from the invoices, is accepted but can't support money claims.

`data/cases/sepideh/followup/11-invoices-2025-q1.csv` is a follow-up quarter that isn't seeded. Upload it after recording a decision to see the decision monitor update.

## Documentation

| Document | Contents |
| --- | --- |
| [DIDRAH_CONTEXT.md](docs/DIDRAH_CONTEXT.md) | What Didrah is, how the brief and this repo relate to it, open questions |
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
  runs.js             operational layer: SQL templates, five stages, answer shape, closed list
  rules.js            deterministic rules for the strategic layer (no model calls)
  calendar.js         Gregorian and Jalali dates on one day index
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
