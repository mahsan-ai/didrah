# «پاسخ دیدراه»: what the user should do, for every problem in the data

## Why
The report tab shows the decision, a board of output *titles* and monitoring. The actual advice
(positioning, message, action plan, tests) sits in collapsed sections, and the analysis never says
"your core problem is X". Worse, problems the data shows can go unanswered: in آوای دشت the
traditional channel (a red line in the brief) fell 13.7% and no output addresses it.
The user wants the end of a case to answer: what is wrong, what do I do, how do I know it worked.

## Decided with the user
- Cover **every problem the data shows**, not only what the chosen option covers. A problem the
  chosen option does not cover is shown as such, with its own action and "needs a separate decision".

## Design
A new model task, **synthesize** (agent «جمع‌بند»), runs after options (and critique) in "run all",
and on its own as `run/synthesize`. It does not depend on the decision, so it also helps choose.

Output (schema `answer`):
- `diagnosis`: one sentence.
- `problems[]`: id, title, severity (high/medium/low), `refs` (finding ids), `action`, `owner`, `when`,
  `covered_by` (option ids), `kpi` (metric id, optional), `target_metric` (metric id whose value is the
  target, e.g. the same indicator a year earlier; optional).
- `avoid[]`: text + finding refs ("don't attribute October's growth to brand strength").
- `fallback`: option id to revisit if the chosen route misses its targets.

Verification in code (same rules as findings):
- every problem cites at least one existing finding, or it is dropped;
- numbers only through `{m:id}` placeholders, rendered from computed metrics;
- `covered_by` keeps only existing option ids; `kpi`/`target_metric` only existing metrics with the
  same unit family; otherwise removed and logged as rejected.
Stored as note `answer`, with the option titles it was built against; if options change later, the
answer is marked stale with a re-run button.

## UI
- Report tab: «پاسخ دیدراه» panel right after the decision hero:
  diagnosis → problem→action table (with "covered by the chosen option" / "not covered: separate
  decision") → 6-month timeline from the chosen plan plus uncovered actions → success check
  (today, target, review date, fallback rule) → "what not to do".
- Options tab: a problems × options coverage strip, so the choice shows its blind spots.
- Output board cards show one line of their own content.
- HTML export: the answer becomes section 1.
- Scripted (offline) outputs for the two official cases; others fall back to "needs a model".

## Not in scope
Model-set numeric targets (targets come only from existing metrics); changing the approval workflow.
