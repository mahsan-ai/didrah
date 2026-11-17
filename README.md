# دیدراه · DIDRAH — version 1

A Persian, right-to-left decision-support application for the bootcamp **Brand & Strategy** module. It takes an organization's brief and evidence files, checks whether the evidence is sufficient, separates facts from hypotheses, proposes distinct strategic options, records a **human** decision, and produces a versioned, evidence-linked strategy report.

This is not a chatbot. Model calls are bounded tasks inside a workflow. Their output is verified in code before it is stored, and the things the brief says must never be left to a model are enforced by deterministic rules on the server: numbers, approval, sufficiency, project scope and change tracking.

> **Data notice.** The two sample cases (گلاب سپیده, چای کوهسار) are **synthetic substitute data** written for this prototype. They are not the official training package (آوای دشت / پاکان), which was not available, and they are not real market evidence.

![Analysis workspace](docs/screenshots/05-analysis.png)

## Quick start

Requirements: **Node.js 22.9 or later**. Optional: Python 3 with `pypdf` for PDF text extraction.

```bash
npm install
```

```bash
npm run seed
```

```bash
npm start
```

Open http://localhost:8787. To start again from the two sample cases:

```bash
npm run seed:reset
```

### Model modes

| Mode | When | What runs |
| --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY` is set | Real Claude calls (default model `claude-opus-5-5`) with structured JSON output, then code verification |
| `scripted` | no key (default) | Model steps replay **recorded outputs** for the two sample cases from `data/scripted/`. Every rule, check and verification still runs for real. The header shows «خروجی ضبط‌شده مدل». |
| `none` | `DIDRAH_LLM=none` | Model tasks are refused; ingestion, checks and rules still work |

Copy `.env.example` to `.env` to set a key. No secrets are committed. A project you create yourself needs `anthropic` mode for its analysis, because recordings exist only for the sample cases.

## Tests

```bash
npm test
```

This runs 10 rule unit tests and the 8 acceptance tests (AT-01 … AT-08). Each acceptance test starts the real server on a new database, uploads the sample files through the API, and drives the workflow over HTTP. Results are written to `docs/evaluation/RESULTS-<mode>.md` and shown on the app's «آزمون‌های پذیرش» screen.

```bash
npm run test:ui
```

This browser smoke test needs Playwright and Chromium. It walks the normal case from start to finish, checks that the problematic case stops, checks phone width, and saves the screenshots in `docs/screenshots/`.

With an API key, the following runs the acceptance tests against the live model:

```bash
npm run test:live
```

## What is in version 1

| Brief requirement | Where |
| --- | --- |
| Five tracks in data model and UI; one end to end | `server/tracks.js`; the brand track is live, the other four are labeled templates with examples |
| 8-stage workflow, reversible | Stepper and tabs; every stage can be revisited; brief changes create versions |
| 7 screens | Projects, Brief, Evidence, Analysis, Options, Report & decision, History (`web/app.js`) |
| Evidence provenance | Upload requires source and date; every finding links to a document and a quote found in it |
| Missing / conflicting data | `rules.sufficiency`, `rules.detectConflicts`; analysis stops and questions are generated |
| Human decision and approval | `rules.checkTransition`: only a named human; blocked while a conflict is open |
| Change → review flags | `rules.impacted`: audience change marks positioning, architecture, messaging and visual brief *needs review*; nothing is rewritten |
| Instructions inside files | `rules.scanInjection` and the extraction task flag them; files are always data |
| Project isolation | Every SQL query filters by `project_id`; cross-project reads return 403 |
| Numeric checks | `rules.numericChecks`: units, period continuity, column definitions and totals; findings may only cite rule-computed metrics |
| Persistence | SQLite (`data/didrah.sqlite`) |
| Report | 9-section report with an executive view; standalone HTML export |

See [docs/DESIGN.md](docs/DESIGN.md), [docs/EVALUATION.md](docs/EVALUATION.md), [docs/DEMO_SCRIPTS.md](docs/DEMO_SCRIPTS.md) and the presenter guide [docs/DEMO_DAY_GUIDE.md](docs/DEMO_DAY_GUIDE.md).

## Project layout

```
server/
  index.js            HTTP server (static files + JSON API)
  routes.js           API: projects, brief versions, evidence, runs, decisions, outputs, comments, report
  rules.js            deterministic rules (no model calls)
  ingest.js           txt / csv / pdf parsing
  report.js           report template
  db.js               SQLite schema and project-scoped queries
  tracks.js           the five tracks
  agents/
    coordinator.js    bounded tasks + verification of model output
    llm.js            Claude SDK call / recorded outputs / off
    schemas.js        JSON schemas for structured output
web/                  Persian RTL client (no build step)
data/cases/           synthetic sample files (uploaded through the API by the seed script)
data/scripted/        recorded model outputs for the sample cases
scripts/seed.js       loads the sample cases through the normal upload path
tests/                unit, acceptance and browser tests
docs/                 design, evaluation, demo scripts, brief, screenshots
```
