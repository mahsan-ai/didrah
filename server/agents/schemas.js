'use strict';
// JSON schemas for every model task. Structured output is forced through
// these; the coordinator then verifies the content against the project's data.
const S = (props, required) => ({ type: 'object', properties: props, required: required || Object.keys(props), additionalProperties: false });
const arr = (items) => ({ type: 'array', items });
const str = { type: 'string' };

const claim = S({ key: str, title: str, period: str, value: { type: 'number' }, unit: str, quote: str });

exports.extract = S({
  kind: { type: 'string', enum: ['brief', 'catalog', 'messaging', 'feedback', 'competitors', 'plan', 'note', 'other'] },
  summary: str,
  embedded_instructions: arr(str),
  feedback_items: arr(S({ n: { type: 'integer' }, text: str, tags: arr(str) })),
  competitors: arr(S({ name: str, msg: str, source: str, date: str, theme: str })),
  claims: arr(claim),
});

exports.analyze = S({
  findings: arr(S({
    id: str,
    cat: { type: 'string', enum: ['fact', 'hypothesis', 'insight'] },
    text: str,
    refs: arr(S({ evidence: str, excerpt: str })),
    limit: str,
  })),
  assumptions: arr(str),
  open_questions: arr(str),
  unavailable_data: arr(str),
});

exports.options = S({
  options: arr(S({
    id: str, title: str, rationale: str, refs: arr(str),
    pros: arr(str), cons: arr(str), risks: arr(str), need: arr(str),
    rtb: arr(str), validation: arr(str),
    indicators: arr(S({ metric: str, direction: { type: 'string', enum: ['up', 'down'] } })),
    out: S({ pos: str, vp: str, arch: str, prin: arr(str), msg: str, vis: str, plan: arr(S({ action: str, owner: str, when: str })),
      canvas: S({ alternatives: str, attributes: str, value: str, customers: str, category: str }) }),
  })),
});

exports.critique = S({
  issues: arr(S({ severity: { type: 'string', enum: ['high', 'medium', 'low'] }, text: str, about: arr(str), question: str })),
  overall: str,
});

exports.answer = S({
  diagnosis: str,
  problems: arr(S({ id: str, title: str, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, refs: arr(str), action: str, owner: str, when: str, covered_by: arr(str), kpi: str, target_metric: str })),
  avoid: arr(S({ text: str, refs: arr(str) })),
  fallback: str,
});

exports.route = (families, skus, promos) => S({
  family: { type: 'string', enum: [...families, 'out_of_scope'] },
  sku: { type: 'string', enum: [...skus, ''] },
  promo_id: { type: 'string', enum: [...promos, ''] },
  reason: str,
});
