# Didrah context: how this project fits

Read this before the brief if you are new to the project.

## What Didrah is (from didrah.com, 1405)

Didrah describes itself as **"an agentic operating layer for FMCG distribution."** It works on a consumer-goods company's **invoices, customers and campaigns**. A sales manager asks a question; the agent runs it on the data and returns **a claim with evidence**, "not a paragraph of narration on top of a dashboard."

| Didrah's published principle | Quote from the site |
| --- | --- |
| A fixed execution path | "sources, run, shape check, quantification, governance. If a stage fails, the answer is not published." |
| Real queries, not "thinking" | "A parameterized SQL template runs on that data." |
| No invented figures | "If the question has a computable effect, it is computed from live evidence. If it does not, no figure is invented." |
| A closed list of questions | "That list is closed on purpose. A question outside it should go unanswered, not get filled with a guess." |
| A fixed answer shape | "Every answer has a claim, evidence, confidence, recommended action, risk, and data gap." |
| Start narrow | "We start from one process … We do not sell a company-wide transformation." |
| Persian first | "Farsi paths are canonical … Dates are Jalali … because the data and the decisions happen in Iran." |
| First use cases | Promotion planning, campaign analysis, distributors |

## How the bootcamp brief relates

The brief is titled «ماژول برند و استراتژی | دیدراه»: the **brand and strategy module** of Didrah. Didrah's current product answers operational questions ("which brand declined most?"). This module is the next layer up: the same customers asking strategic questions ("why are we losing, and how should we position?").

The project is a work in progress. We treat the brief as **our framework** and Didrah's site as **direction**, not a specification.

## What this repository does with that

| Layer | What it does | Where |
| --- | --- | --- |
| Operational ("ask the data") | Five closed question families on invoice and campaign data, each a named run through Didrah's five stages, returning Didrah's six-part answer | `server/runs.js`, tab «پرسش از داده» |
| Strategic (the brief) | Documents + operational answers → findings → options → human decision → versioned report | `server/agents/`, `server/rules.js` |
| Shared core | Projects, evidence with provenance, sufficiency, conflicts, versioning, approval, audit | `server/rules.js`, `server/db.js` |

The strategic layer may only cite numbers that the operational layer or the rule engine computed. A strategy finding such as «یکی بخر دوتا ببر … ۵۸٪ از رشد را فقط جلو انداخت» carries the same number as the published operational answer it came from.

### Mapping to Didrah's five stages

| Didrah stage | Operational layer (named runs) | Strategic layer (findings and options) |
| --- | --- | --- |
| Sources | Row count, window, customers, data gaps | Evidence library: source and date required; sufficiency checklist |
| Run | Parameterized SQL template, bound to the project | Bounded model task with a JSON schema |
| Shape check | Every row matches the template's declared columns and types | Structured output; every quote must be found in its document |
| Quantifier | Effects computed from rows (uplift, pull-forward, share, churn) | Numbers only through `{m:id}` placeholders to computed metrics |
| Governance | Policy checks (currency, window, baseline); a fail means not published | Human approval only; blocked while a conflict is open; dependency flags |

### On "confidence"

The brief says "an arbitrary model confidence score is not a validity measure." Didrah's answer shape includes confidence. Both hold here: **confidence is computed by rule from data coverage** (data gaps in the window, overlapping campaigns, small samples) and always comes with its reasons. The model never reports a confidence.

## Open questions for the organizers

1. Should the brand module use Didrah's invoice and campaign data as evidence (as done here), or documents only?
2. Is there an anonymized sample of real invoice data to replace the synthetic one?
3. Which model and infrastructure are acceptable for Didrah's customers in Iran?
4. Does Didrah have a house method for positioning and brand architecture?
5. What would joining the project mean in practice?
