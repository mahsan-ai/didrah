# Research notes: what we took from the market research

Two research packs (17 November 2026) informed version 1.2. They are summarized here with what changed in the app. The packs are vendor-documentation reviews, not product tests; claims below keep their qualifiers.

## 1. AI strategy, brand and trust products

**Sources reviewed:** Brand.ai, Springboards, Evidenza, Osum, Crayon, Klue, Cascade, Shaping Tomorrow, McKinsey Lilli, Bain Sage. Trust patterns from Harvey, CoCounsel, Luminance, Hebbia, AlphaSense, Rogo, Diligent SurveySync, MindBridge, DataSnipper. Chinese platforms and consultancies: Alibaba Brand Databank/AIPL, Ocean Engine Yuntu/O-5A, Tencent, 华与华 Huayuhua, 君智 Kmind.

| Finding | What we did |
| --- | --- |
| In the 9-product trust sample, only DataSnipper documents explicit **recalculation**, and only Diligent documents **enforced review before export** | Already central: rule-computed metrics, enforced human approval. Added a visible **calculation path** («نحوه محاسبه») with a formula for every operational number |
| Evidence objects should carry file version, location and excerpt | Added a **sha256 fingerprint**, size and version number to every uploaded file. It is shown in the evidence viewer and the report |
| "Evidence means different things": source-referenced research, guideline checks and synthetic responses shouldn't share one label | Every finding is now tagged **behavioural** (invoices, tables), **perceptual** (customer feedback) or **documentary** (company and competitor documents). Option cards warn when a positioning option has no perceptual evidence |
| Kmind treats strategy as research → direction → implementation → **results verification**; Ocean Engine emphasizes continuous tracking | The decision record now includes an **owner, review date, dissent, rejected alternatives and monitoring indicators**, snapshotted from operational answers. A **decision monitor** compares them with the latest data |
| Option cards should include target customer, category frame, promise, reasons to believe, assumptions, risks and a validation plan; decisions should record rejected routes and dissent | Options now carry a **Dunford positioning canvas** (alternatives, distinctive attributes, value, best-fit customers, market category), **reasons to believe** and a **validation plan** |
| Approval states: draft, reviewed, approved, **superseded**, needs-review | Added «جایگزین‌شده» (superseded): regenerating an output keeps the old version in history and locks it |
| Huayuhua packages its method as agents; Schbang stores rejected ideas | Rejected options are kept with the decision. Not yet built: a reusable method library across projects (see below) |
| Anthropic's Supported Regions Policy (effective 12 Nov 2026) does not list Iran, and it scopes beyond IP address; OpenAI's API list doesn't include Iran either | **No code change; architecture note.** All model access is in `server/agents/llm.js`, and the rules, data, verification and approval never depend on the model. A deployment for Iranian customers needs a provider the customer is allowed to use; that is Didrah's decision, not something to work around |
| Persian fluency is not reliability (PerHalluEval, LREC 2026) | Our verifier rejects quotes not found in the file and numbers not computed by code, regardless of the model. A Persian test set for model choice is listed as next work |

## 2. AI and analytics for FMCG/CPG

**Sources reviewed:** UpClear, Visualfabriq, XTEL, CPGvision, Vividly, TELUS, o9, Buynomics, Eversight; Aforza, Bizom, FieldAssist, TradeEdge, Crisp, Tellius, AnswerRocket; NIQ Activate, dunnhumby; Guandata, Fxiaoke, Xuanwu.

| Finding | What we did |
| --- | --- |
| Three different jobs: explain observed sales, estimate the no-promotion counterfactual, decide what the brand should mean. Products cover the first well, the second variably, the third narrowly | The app now names which job each output does. Operational answers are labelled as monitoring or estimates; positioning requires perceptual evidence |
| "What is the no-promotion counterfactual?" A pre-period baseline alone is not a causal test | Added a **control group**: the same SKU in channels that did not run the promotion. «یکی بخر دوتا ببر» looked like +1,812 bottles before vs during; **−1,393 after adjustment** |
| Separate sell-in, secondary sales and consumer sell-out; don't assume shipments equal demand | Every promotion answer now states that invoices are **sell-in**, so retailer stockpiling can't be told apart from consumer pull-forward |
| Ask for uncertainty and the conditions under which the system abstains | Rule-based confidence with reasons, including «بدون گروه کنترل» when a campaign ran in every channel. Governance refuses unsupported money claims |
| Reject "more invoices" or a rule-defined "Awareness" stage as proof of brand meaning | Behavioural vs perceptual tagging; the decision monitor says it is **monitoring, not causal proof** |
| No reviewed product shows invoice-only AI plus verified causal lift plus validated positioning in one deployment | This is the gap the module sits in. We don't claim to have closed it: version 1.2 links behavioural evidence to positioning with explicit limits |

## Not built yet (candidates for next versions)

- **Method library:** approved templates, examples and critique rules reused across projects (the Huayuhua and Schbang pattern).
- **A Persian evaluation set for model choice:** brand and product names, Persian/Latin digits, Rial/Toman, Jalali periods, conflicting sources, exact citation, missing data, project isolation, embedded instructions.
- **Stronger counterfactuals:** a seasonal baseline from the same weeks last year once two full years exist, matched-store controls, and out-of-time backtests.
- **Profit, not revenue:** needs margin and trade-spend data.
- **Sell-out data:** retailer POS to separate consumer demand from retailer stocking.
- **A provider adapter** for whichever model Didrah's customers are permitted to use.
