# Vision: beyond the brief

The brief asks for a decision-support prototype. The research shows where the real gap is: the market has strong tools for **explaining sales** and **planning promotions**, but **no reviewed product connects transaction data, a measured view of what customers think, and a validated positioning decision** in one workflow. Brand-research tools (Kantar, NIQ Brand Architect, dunnhumby research) sit on one side, trade-promotion and analytics tools (UpClear, XTEL, Tellius, Crisp) on the other, and consultancies bridge them by hand.

The direction: **one desk where a consumer brand goes from its own files to a tested, monitored strategic decision.**

## What is already built

| Capability | Why it matters |
| --- | --- |
| Import from any export (CSV/TSV/Excel, any header language, decimal and date styles, currencies), with value matching through shared customer IDs and remembered mappings | No customer's data arrives in our format. This removes the first week of every engagement |
| Defined questions on invoices with decision cards | Fast, checkable answers to repeated commercial questions |
| Control-group estimates for promotions | Separates real effect from season and drift |
| Evidence-linked strategy with human decisions | The brief's core |
| Decision monitoring | Strategy becomes a cycle, not a deck |

## Next ideas, ranked

### 1. Customer pulse: the missing perceptual evidence
**Problem.** Invoices can't say what a brand means to customers. The app already flags options with no perceptual evidence, but it can't fill the gap.
**Idea.** From each option's open hypotheses, generate a short survey or a 6–8 question interview guide. Import responses (any format, through the importer) and code them against the hypotheses. Then join them to purchase behaviour by customer or segment.
**Research basis.** dunnhumby links attitudes to transactions as a research service; AnswerRocket with Kantar announced this direction, but no completed deployment was documented. Strategyzer: a value proposition stays a claim until customers confirm it.
**Effect on the demo.** The «خلوص قابل ردیابی» option goes from "supported by 16 feedback lines" to "tested with customers".

### 2. Test, don't guess: an experiment designer
**Problem.** Even with a control group, past promotions are observational.
**Idea.** Turn a chosen action into a test before it rolls out. Pick test and control regions or stores of similar size, register the success metric and duration in advance, then read the result automatically with the same control-group engine.
**Research basis.** Eversight ran randomized price tests; the FMCG report recommends randomized or matched-control tests for causal decisions.

### 3. Brand memory and a method library
**Problem.** Every project starts from zero.
**Idea.** Approved templates, examples, critique rules, rejected ideas and lessons learned, reusable across projects (sharing method only, never another client's data).
**Research basis.** Huayuhua packages its method as agents; Schbang stores rejected ideas; McKinsey's Lilli depends on curated knowledge.

### 4. Scenario simulator
**Idea.** What-if for price, pack and promotion depth, using elasticities estimated from the company's own invoices, with explicit uncertainty.
**Research basis.** Buynomics, XTEL. Caution: simulated shoppers are not proof of changing perceptions.

### 5. Sell-out connection
**Idea.** Import retailer POS or loyalty data next to invoices to separate retailer stocking from consumer demand.
**Research basis.** The FMCG report's main data warning: shipments are not consumer demand.

### 6. Multilingual interface
**Idea.** English, Arabic and Turkish interfaces next to Persian. The data layer is already language- and currency-neutral.

### 7. Provider-neutral model layer
**Idea.** An adapter for whichever model provider a customer is permitted and contracted to use, plus a multilingual test set (names, digits, units, calendars, citations, embedded instructions) to choose one.

## Recommendation

Build **1 (customer pulse)** next. It closes the gap the research found, and it is the one thing that turns this from "a better analytics tool" into "a brand-strategy tool". **2 (experiment designer)** follows naturally from the control-group work and makes a strong demo.
