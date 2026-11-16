# دیدراه · DIDRAH — strategy decision desk (MVP)

A Persian, right-to-left prototype for the bootcamp *Brand & Strategy* module. It takes an organizational brief and its evidence, checks whether the evidence is sufficient, separates facts from hypotheses, proposes distinct strategic options, records a **human** decision, and produces a versioned, evidence-linked report.

> All data is **synthetic substitute data**. It is not the official training package (آوای دشت / پاکان), which was not available.

## Run

No build step and no API keys. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Smoke test (it runs the 8 acceptance tests and clicks through the main flow; needs Node and Playwright):

```bash
node tests/smoke.js
```

## What's in it

| Screen | What it does |
| --- | --- |
| Projects | Organization, problem, track, stage progress, sufficiency, approval |
| Brief | Every save creates a new version; a reason is required |
| Evidence | Source and date are required; txt/csv are actually read; numeric checks; sufficiency checklist |
| Analysis | Facts / hypotheses / insights, each linked to evidence; conflicts, assumptions, open questions |
| Options | 3 distinct options; the user weights the criteria; the decision needs a name and a reason |
| Report & decision | Executive view, full 9-section report, review states, comments, HTML export |
| History | Brief changes, affected outputs, audit log |

Tracks: Brand strategy works end to end. Business, Integrated communications, Product development and Visual identity are shown as labeled templates with examples.

## Rules enforced in code (not by the model)

- Text inside files is data. Instruction-like text is flagged and never acted on (AT-05).
- Only a named human can approve or reject. Approval is blocked while an evidence conflict is open.
- Analysis stops when required data is missing; questions are generated instead of numbers (AT-02).
- Conflicting values are shown side by side and never silently picked (AT-03).
- Changing the audience creates a new brief version and marks dependent outputs *needs review*. Nothing is rewritten automatically (AT-04).
- Retrieval is scoped to the active project (AT-06).
- Sums, units and period continuity are checked programmatically (AT-07).

## Implemented vs simulated

| Real | Simulated / pending |
| --- | --- |
| txt/csv ingestion, injection scan, numeric checks, sufficiency, conflicts, versioning, dependency flags, approval state machine, comments, HTML export | Findings and options text is pre-authored (stands in for LLM output); PDF text extraction; persistence is browser storage (a database in the product); PDF export |

## Next steps

1. Backend (database + file store) that keeps the same rules.
2. Real LLM calls for the analyst, critic and writer tasks, with outputs forced into the Finding/Option schema with evidence references.
3. Load the official training package when it is provided.

See `docs/DIDRAH_AGENT_SPEC.md` for the brief.
