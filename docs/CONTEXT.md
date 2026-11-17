# Context and positioning

## The idea in one paragraph

Consumer-goods companies already have the data to answer "what happened?": invoices, campaigns, distributor reports. What they lack is a disciplined way to get from there to "what should we do with the brand?" without a consultant spending weeks, and without a chatbot inventing a confident answer. This project is a **decision desk for consumer brands**. It turns messy company files into checked evidence, answers defined commercial questions with numbers computed in code, builds distinct strategic options on that evidence, records a human decision, and then watches whether the decision is working.

## What it is built on

| Source | How it is used |
| --- | --- |
| The bootcamp brief («ماژول برند و استراتژی \| دیدراه») | Our framework: the eight-stage workflow, the five tracks, the eight acceptance tests, the human-approval and change-tracking rules |
| Market research (two packs, November 2026) | Design decisions: control groups, decision monitoring, calculation paths, evidence types, file fingerprints, import from other systems. See [RESEARCH_NOTES.md](RESEARCH_NOTES.md) |
| Didrah's public website | One reference among others, found independently. It confirmed the general direction (evidence-first answers on commercial data), but the product, its vocabulary and its scope are our own |

## Principles

1. **Code computes, the model proposes.** Every number comes from a rule or a SQL template. Model output is verified before it is stored.
2. **Defined questions, not open chat.** Each operational question is a tested template. A question outside the set gets no guessed answer.
3. **Every answer is a decision card:** claim, evidence, confidence with its reasons, recommended action, risk and missing data.
4. **People decide.** Options are advisory; a named person decides and approves, with a reason.
5. **A decision starts a cycle.** It carries an owner, a review date and indicators, and new data updates it.
6. **Any data, any market.** Imports from other systems, any currency and calendar, Persian and other languages.

## Two layers on one core

| Layer | Question | Where |
| --- | --- | --- |
| Operational («پرسش از داده») | What happened, where, and how much did it matter? | `server/runs.js` |
| Strategic (the brief) | What should we do with the brand, and why? | `server/agents/`, `server/rules.js` |
| Shared core | Evidence with provenance, sufficiency, conflicts, versions, approval, audit, import | `server/rules.js`, `server/importer.js`, `server/db.js` |

The strategic layer may cite only numbers that the operational layer or the rule engine computed.

## Open questions for the organizers

1. Should the brand module use operational data (invoices, campaigns) as evidence, as done here, or documents only?
2. Is an anonymized sample of real invoice data available?
3. Which model providers and hosting are acceptable for the intended customers?
4. Is there a house method for positioning and brand architecture to follow?
5. What would joining the project mean in practice?
