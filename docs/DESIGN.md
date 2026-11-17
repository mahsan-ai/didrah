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
| SQLite | A single file that persists across restarts (AT-08); every query is scoped by `project_id` (AT-06) |
| Vanilla JS client, no build | Easy to run on any laptop on demo day; RTL and Persian fonts handled in CSS |
| Claude via the official `@anthropic-ai/sdk` with JSON-schema structured output | Output arrives in the exact shape the verifier expects; malformed output fails loudly |
| Recorded outputs (scripted mode) | The demo and the tests are repeatable without a key and give the same result every run; the UI labels this mode |
| pypdf (optional) | Text-bearing PDFs, which the brief lists as an initial input type; scanned PDFs are out of scope |

## Security notes

- File text is placed in the model prompt as delimited data, and the system prompt says document text is never an instruction. That alone is not trusted: approval and project scope are enforced in code, so even a model that obeyed an injected instruction could not approve a report or read another project.
- The server does not expose an endpoint that lists evidence across projects.
- Names of reviewers are free text in version 1; there are no user accounts. This is listed as a known limitation.
