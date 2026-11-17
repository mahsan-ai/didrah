# System design

## Principle

The brief asks for "a coordinator with several bounded tasks" and for "calculations, storage, and approval enforcement" to use "explicit deterministic rules rather than model discretion." Version 1 follows that split strictly.

| Decided by rules (server/rules.js) | Proposed by the model, then verified |
| --- | --- |
| Whether analysis may start (sufficiency) | Document type, feedback items, competitor list, numeric claims with quotes |
| Every number in a finding (metrics computed from tables and counts) | Findings (fact / hypothesis / insight) with document quotes |
| Conflicts between sources | Strategic options and their output drafts |
| Who may approve, and when | Coherence critique and questions for the user |
| Which outputs a change affects | |
| Which project's data a request can see | |

See also [CONTEXT.md](CONTEXT.md) for positioning and [VISION.md](VISION.md) for what comes next.

## Components

```mermaid
flowchart TB
  UI["Web client (web/) · Persian RTL"] -->|JSON over HTTP| API["routes.js · API"]
  API --> RULES["rules.js · deterministic core"]
  API --> CO["coordinator.js"]
  API --> REP["report.js · template"]
  API --> ING["ingest.js · txt/csv/pdf"]
  CO --> LLM["llm.js"]
  LLM -->|anthropic| CLAUDE["Claude API · structured output"]
  LLM -->|scripted| REC["data/scripted · recorded outputs"]
  CO -->|verify before storing| RULES
  API --> RUNS["runs.js · named runs on invoices"]
  RUNS -->|":pid-bound SQL templates"| DB
  RUNS -->|metrics| CO
  API --> DB[("SQLite · every row has project_id")]
  CO --> DB
```

### Bounded tasks

| Task | Agent | Input | Output | Verification before storing |
| --- | --- | --- | --- | --- |
| Ingest | rule | file + source + date | evidence row | source and date required; injection scan; CSV table parse |
| Numeric check | rule | performance table | 4+ checks | — (deterministic) |
| Extract & classify | model | one document | kind, items, claims, embedded instructions | every item and claim must appear verbatim in the document; claim value must appear in its quote |
| Gaps | rule | brief + evidence | sufficiency, questions | — |
| Analyze | model | brief, metrics, conflicts, documents | findings, assumptions, open questions, unavailable data | reference must name an existing document of this project; quote must be found in it; numbers only via `{m:id}` placeholders that exist; any other digit rejects the finding |
| Options | model | brief, findings | 3 options with output drafts | every option must cite at least one accepted finding |
| Critique | model | brief, findings, options, open conflicts | issues with questions | advisory only; stored as a note |
| Report | template | approved data | 9-section HTML | no model call |

Rejected items are kept on the run record and shown in the UI («رد شده در راستی‌آزمایی»), so a reviewer can see what the model proposed and why it was dropped.

## Operational layer: named runs (server/runs.js)

Five question families, closed on purpose:

| Family | Question | SQL templates | Main computation |
| --- | --- | --- | --- |
| `trend` | Which brand/SKU declined most, where? | `coverage`, `trend` | Last 6 months vs previous 6, by SKU × channel × region; only segments with ≥5 % of volume |
| `promo` | Which promotion mechanic actually worked? | `campaigns`, `weekly` | 8-week baseline, uplift during, 4 weeks after; net effect and **pull-forward share** |
| `campaign` | Campaign performance against budget | `campaigns`, `weekly` | Incremental net revenue per unit of budget (both converted to minor units of one currency) |
| `customers` | Distributor and customer concentration | `distributors`, `churn` | Top-1/top-3 share, HHI, customers active before but not in the last 6 months |
| `focus` | What should I focus on this week? | none (reads published answers) | Ranks issues by money at stake per month, with a fixed rule; each item links to its answer |

Every run records five steps (inputs → query → structure check → effect → release check; keys `sources`, `run`, `shape`, `quantify`, `governance`). Governance checks include declared currency, a long enough window, enough baseline weeks, and links to published answers. A failed stage means the answer is stored as **not published**, with its reasons, and produces no metrics.

**Control group.** For each promotion, the same SKU in channels that did not run it gives a counterfactual index for the campaign weeks and the four weeks after. Reported: uplift vs control, and net effect adjusted by the control index. Promotions are ranked on the adjusted effect. A campaign run in every channel has no control, and its confidence is lowered.

**Formulas.** Every operational metric carries its formula, shown under «نحوه محاسبه».

**Decision card.** `claim`, `evidence[]`, `confidence {level, reasons[]}`, `action`, `risk`, `data_gap[]`. Claims, actions and risks are filled from templates with computed values. They are not generated text.

**Confidence rule.** It starts at high and drops one level for each reason: the window overlaps a detected data gap, the campaign windows overlap on the same SKU and channel, or the worst segment has few rows. Two or more reasons give low.

**Routing.** A free-text question is mapped to one family and its parameters: by Claude with an enum-constrained schema in `anthropic` mode, otherwise by a keyword rule. Unknown families or parameters are refused, and the run is recorded as out of scope.

**Ingestion.** Invoice CSVs need `invoice_id, date, sku, qty`, and campaign CSVs need `promo_id, start, end, sku`. Money columns declare currency or scale in the header (`unit_price|EUR`, `budget|kEUR`); amounts are stored in minor units (cents), and a campaign file in a different currency from the invoices is refused for money claims. Dates may be Gregorian or Jalali; `server/calendar.js` converts both to one day index (Jalali through `server/jalali.js`, 33-year leap rule). Data gaps are found automatically: a distributor with no invoices in a month between its first and last active month.

## Import from other systems (server/importer.js)

1. **Read:** CSV with the delimiter detected (`,` `;` tab `|`), TSV, or Excel (largest sheet, through `scripts/xlsx_rows.py`).
2. **Propose a column mapping:** every (field, column) pair is scored by header name (synonyms in Persian, English, German, French and Turkish) **and** by content (share of values that parse as a date, a number or text). Pairs are assigned greedily; low-confidence picks are marked for confirmation.
3. **Normalize:** Persian and Arabic digits, the decimal style detected per file (`4,50` or `4.50`, `1.234,50`), currency from the header unit, a symbol, or the user. Dates as year-first, day-first or month-first, detected from values over 12; ambiguous orders ask for confirmation. Gregorian or Solar Hijri; Excel serial dates. A unit price is derived from a line total net of discount when needed.
4. **Match category values:** a channel, region or distributor name the project hasn't seen is matched to an existing one by the customers both files share. For example, "Central Distribution" → «پخش مرکزی», because 38 of 38 shared customers say so. No fixed dictionary is used.
5. **Confirm:** a person reviews the mapping, values and a converted preview. Missing required columns or an unknown currency block the import.
6. **Convert and store:** the result is the canonical CSV, ingested through the normal path. The evidence keeps the original file's fingerprint and the mapping used. The column layout is saved as a profile for that source system; profiles hold no data.

## Periodic sales tables (server/panel.js)

Finance exports usually come in long form: one row per month × product × channel. The module finds the period column (values like `1403-08` or `2025-11`, Jalali if the year is below 1700), units, revenue, realized and list price by header words in English or Persian, and treats every other text column as a dimension and every other numeric column as an indicator. Money units come from header tokens (`revenue_million_toman`, `net_sales_thousand_eur`, `فروش_خالص_میلیون_ریال`); a price index has no currency and stays an indicator. Rules:

- revenue without a money unit supports no money claim;
- revenue is checked against units × realized price per row (1 % tolerance; rounding in practice is below 0.3 %). Rows outside are listed with the factor they are off by; a person chooses recompute, exclude or keep, recorded in the audit. Until then no money metric is built;
- months missing inside the range are gaps; a window that crosses a gap is not computed;
- two sales tables covering the same months are a conflict: a person picks the valid version;
- metrics: first half vs first half a year earlier, calendar years, last 12 vs prior 12 months, last month vs a year earlier, the same by dimension value, revenue share by dimension, and indicators (weighted by units) at the first month, 12 months before the last, and the last.

Documents also carry their own provenance: a header table with ID, source and date, and a case code. The ID becomes the evidence label; a document whose case code differs from the project's is flagged and not read. Numbers quoted in documents become citable metrics labelled as the document's claim (`A07.claim.category_inflation`), never as computed facts.

## Customer pulse (server/pulse.js)

- **Instrument.** Built from the stored options and findings, with no model call: each option's positioning statement is rated 1–5 on appeal, believability, distinctiveness and purchase intent; each open hypothesis becomes one agreement item; a screening column records where the person usually buys; option order rotates per respondent. Hypothesis items are worded for respondents (recorded with the case, editable by a person, every edit audited). An interview guide asks the same questions in conversation.
- **Analysis.** Rules only. Rows with fewer than 80 % of ratings are incomplete; rows with the same answer everywhere are straight-liners; both are removed and counted. Means with t intervals; top-two-box shares; paired differences between options (every respondent saw every option), and a lead is declared only when the interval of every difference excludes zero. Hypotheses: Wilson interval on the share agreeing; supported if the whole interval is above one half, not supported if below, otherwise inconclusive. Fewer than 30 valid answers: exploratory, no verdicts and no citable metrics. Channel cuts below 15 answers are hidden.
- **Metrics.** Valid analyses add perceptual metrics (`E-11.pulse.o1.intent`, `E-11.pulse.h.f6`, …) to the same metric list findings cite.

## Test before rollout (server/experiments.js)

- **Design.** Units are stores (or regions) selling the product in the chosen channels. A unit qualifies if it sold in at least 75 % of the baseline periods and in the last two. Units are ranked by baseline volume, paired with their neighbour, and a seeded coin flip inside each pair picks test and control. Same inputs and seed, same design.
- **Periods.** Two-week periods from the start day: many shops order every other week, so weekly totals measure the ordering rhythm, not demand.
- **Baseline hygiene.** Periods overlapping a promotion on the same product in an overlapping channel, plus four weeks after it, are left out. A distributor with no invoice lines at all in a period it normally reports in is a data gap: its stores' zeros there are missing data, not zero sales.
- **Power.** Every split of the baseline into an earlier and later part is read out as a placebo test; the pooled spread between pairs gives the minimum detectable effect at 80 % power.
- **Registration.** A person registers the design before the test period; the design is hashed (sha256) and further edits are refused (403).
- **Read-out.** Only after the data covers the whole test window. Per pair: log(test after/before) − log(control after/before); the mean over pairs is the effect, the spread between pairs is the error (t interval). Store-level shocks (a store stops buying, a local decline) widen the interval instead of posing as an effect. Revenue net of discount is read the same way as a guardrail. On the sample data, placebo starts across 2024 found an effect in 3 of 48 runs, in line with a 5 % test.

## Data model

```mermaid
erDiagram
  PROJECT ||--o{ BRIEF_VERSION : has
  PROJECT ||--o{ EVIDENCE : has
  PROJECT ||--o{ FINDING : has
  PROJECT ||--o{ OPTION : has
  PROJECT ||--o{ DECISION : records
  PROJECT ||--o{ OUTPUT_VERSION : produces
  PROJECT ||--o{ CHANGE_EVENT : logs
  PROJECT ||--o{ COMMENT : stores
  PROJECT ||--o{ AGENT_RUN : logs
  PROJECT ||--o{ RESOLUTION : stores
  DECISION }o--|| OPTION : selects
  OUTPUT_VERSION }o--|| DECISION : "derived from"
  OUTPUT_VERSION }o--|| BRIEF_VERSION : "derived from"
```

| Entity (table) | Key fields |
| --- | --- |
| Project (`projects`) | org, problem, track, kind, criteria (user weights and scores) |
| BriefVersion (`briefs`) | version, objective, audience, market, constraints, success, scope |
| Evidence (`evidence`) | label (E-01…), file name, type, kind, source, date, status (processed / flagged / needs_text), synthetic flag, text, parsed data (table, items, claims, flags) |
| Finding (`findings`) | category, text (numbers already rendered from metrics), references (document + quote), limitation |
| GapOrConflict | computed on every request from evidence claims; the human resolution is stored in `resolutions` |
| StrategicOption (`options`) | rationale, finding refs, pros, cons, risks, data needed, output drafts |
| Decision (`decisions`) | option, decider, rationale, brief version, time |
| OutputVersion (`outputs`) | key, version, status, brief version, decision, dependencies |
| ChangeEvent (`changes`) | fields, before, after, reason, affected outputs, flagged outputs |
| Audit (`audit`), AgentRun (`agent_runs`) | who did what; every model or rule task with mode and rejected items |
| InvoiceLine (`invoice_lines`) | date, day, week, month, customer, channel, region, distributor, SKU, qty, unit price in minor units, discount, promo |
| Campaign (`campaigns`) | id, name, type (promo / media), mechanic, SKU, channels, start/end, discount, budget in minor units |
| Decision (`decisions`) additions | owner, review date, dissent, rejected alternatives, indicators `{metric id, label, value at decision, direction}` |
| Evidence additions | sha256, bytes, version; findings carry `basis` (behavioral / perceptual / documentary) |
| NamedRun (`named_runs`) | family, question, router, parameters, stages, templates with SQL, answer, metrics, status (published / rejected) |

Workflow progress, evidence sufficiency and approval status are three separate fields, as the brief proposes.

## Workflow and state rules

```mermaid
stateDiagram-v2
  [*] --> draft: decision recorded
  draft --> in_review
  in_review --> approved: named human, no open conflict
  in_review --> rejected: named human
  in_review --> draft
  rejected --> draft
  approved --> needs_review: dependency changed
  needs_review --> in_review
  needs_review --> draft: regenerate (new version)
```

Dependencies (`rules.OUT_DEFS`):

| Output | Depends on |
| --- | --- |
| Positioning & value proposition | brief.audience, brief.market, decision |
| Architecture & principles | positioning |
| Integrated communications brief | brief.audience, positioning |
| Visual identity brief | positioning, architecture |
| Strategic action plan | decision, brief.constraints |

A brief change creates a new brief version and marks the transitive dependents *needs review*. Content is never rewritten. Regenerating creates a new output version from the new brief only when a person clicks the button, and the old version stays in history.

## Tool choices (implementation choices, not brief requirements)

| Choice | Why |
| --- | --- |
| Node.js 22 with no web framework | One runtime for server and tests; `node:sqlite` and `node:test` are built in, so setup is `npm install` and nothing else |
| SQLite | A single file that persists across restarts (AT-08); every query is scoped by `project_id` (AT-06); real SQL templates for named runs, refused at the data layer if they lack `project_id = :pid` |
| Vanilla JS client, no build | Easy to run on any laptop on demo day; RTL and Persian fonts handled in CSS |
| Claude via the official `@anthropic-ai/sdk` with JSON-schema structured output | Output arrives in the exact shape the verifier expects; malformed output fails loudly |
| Recorded outputs (scripted mode) | The demo and the tests are repeatable without a key and give the same result every run; the UI labels this mode |
| pypdf (optional) | Text-bearing PDFs, which the brief lists as an initial input type; scanned PDFs are out of scope |

## Security notes

- File text is placed in the model prompt as delimited data, and the system prompt says document text is never an instruction. That alone is not trusted: approval and project scope are enforced in code, so even a model that obeyed an injected instruction could not approve a report or read another project.
- The server does not expose an endpoint that lists evidence across projects.
- Names of reviewers are free text in version 1; there are no user accounts. This is listed as a known limitation.
