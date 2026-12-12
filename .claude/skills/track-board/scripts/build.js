#!/usr/bin/env node
// Builds a live track board from a plan file.
// Usage: node build.js <plan.json> <out-dir>
// Writes <out-dir>/index.html, one JSON file per store document under <out-dir>/docs/,
// and <out-dir>/batch-1.json, batch-2.json ... (each at most 50 ArtifactData writes).
// Paste each batch file's contents as the `writes` of one ArtifactData "batch" call.
'use strict';
const fs = require('fs');
const path = require('path');

const [, , planPath, outArg] = process.argv;
if (!planPath || !outArg) {
  console.error('Usage: node build.js <plan.json> <out-dir>');
  process.exit(1);
}
const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
const out = path.resolve(outArg);
const docsDir = path.join(out, 'docs');
fs.mkdirSync(docsDir, { recursive: true });

const STATUSES = ['done', 'in_progress', 'waiting', 'blocked', 'not_started'];
const KINDS = ['do', 'submit', 'decide'];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const errors = [];
const warn = [];

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const scriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c');
const jsStr = s => scriptJson(String(s));
const hasProof = value => typeof value === 'string' && value.trim().length > 0;

// ---- check the plan ----
if (!plan.title) errors.push('plan.title is missing');
if (!Array.isArray(plan.phases) || !plan.phases.length) errors.push('plan.phases must be a non-empty list');
if (!Array.isArray(plan.steps) || !plan.steps.length) errors.push('plan.steps must be a non-empty list');
const phaseIds = new Set();
for (const p of plan.phases || []) {
  if (!p.id || !ID_RE.test(p.id)) errors.push(`phase id "${p.id}" must be letters, digits, _ or -`);
  if (phaseIds.has(p.id)) errors.push(`phase id "${p.id}" is used twice`);
  phaseIds.add(p.id);
  if (!p.title) errors.push(`phase "${p.id}" has no title`);
}
const stepIds = new Set();
const now = plan.updated || new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const by = plan.by || 'main session';
const steps = (plan.steps || []).map((s, i) => {
  const r = Object.assign({ status: 'not_started', kind: 'do', verified: false, yes: false, focus: false, updated: now, by }, s);
  const where = `step ${r.id || '#' + (i + 1)}`;
  if (!r.id || !ID_RE.test(r.id)) errors.push(`${where}: id must be letters, digits, _ or -`);
  if (stepIds.has(r.id)) errors.push(`${where}: id is used twice`);
  stepIds.add(r.id);
  if (!phaseIds.has(r.phase)) errors.push(`${where}: phase "${r.phase}" is not in plan.phases`);
  if (!r.title) errors.push(`${where}: no title`);
  if (!STATUSES.includes(r.status)) errors.push(`${where}: status "${r.status}" must be one of ${STATUSES.join(', ')}`);
  if (!KINDS.includes(r.kind)) errors.push(`${where}: kind "${r.kind}" must be one of ${KINDS.join(', ')}`);
  if (r.verified === true && !hasProof(r.proof)) errors.push(`${where}: verified needs a proof (what was seen live, where, when)`);
  if (r.verified !== true && !r.check) warn.push(`${where}: no "check" (how it will be verified)`);
  if (r.order == null) r.order = i + 1;
  for (const it of r.items || []) {
    if (!it.label) errors.push(`${where}: an item has no label`);
    if (it.status && !STATUSES.includes(it.status)) errors.push(`${where}: item "${it.label}" has status "${it.status}"`);
    if (it.verified === true && !hasProof(it.proof)) errors.push(`${where}: item "${it.label}" is verified without a proof`);
  }
  return r;
});
for (const p of plan.phases || []) {
  if (!steps.some((s) => s.phase === p.id)) warn.push(`phase "${p.id}" has no steps yet`);
}
if (!steps.some((s) => s.focus === true)) warn.push('no step has focus: true, so the summary line shows no "Next:"');
if (errors.length) {
  console.error('The plan has problems:\n- ' + errors.join('\n- '));
  process.exit(1);
}

// ---- build the page ----
const platform = plan.platform || 'the platform';
const submitLabel = plan.submitLabel || `Submit to ${platform}`;
const intro = plan.intro || {};
let introHtml = '';
if (intro.flow) {
  const f = intro.flow;
  const chips = (f.steps || []).map((c, i) =>
    (i ? '      <li class="gt-arrow" aria-hidden="true">→</li>\n' : '') +
    `      <li><b>${esc(c.title)}</b><span>${esc(c.text)}</span></li>`).join('\n');
  const side = (f.side || []).map((c) => `      <div><b>${esc(c.title)}</b>${esc(c.text)}</div>`).join('\n');
  introHtml += `  <section class="gt-map" id="connected-to" aria-labelledby="h-connected">
    <h2 class="gt-h2" id="h-connected">${esc(f.title || 'What it is connected to')}</h2>
${chips ? `    <ol class="gt-flow" aria-label="The path, in order">\n${chips}\n    </ol>\n` : ''}${side ? `    <div class="gt-side">\n${side}\n    </div>\n` : ''}  </section>
`;
}
if (intro.cards) {
  const c = intro.cards;
  const cards = (c.cards || []).map((k, i) => `      <div id="card-${i + 1}"><h3>${esc(k.title)}</h3><p>${esc(k.text)}</p></div>`).join('\n');
  introHtml += `  <section id="where-we-stopped" aria-labelledby="h-stopped" class="gt-tools">
    <h2 class="gt-h2" id="h-stopped">${esc(c.title || 'Where we stopped')}</h2>
    <div class="gt-stop">
${cards}
    </div>
  </section>
`;
}
const labels = {};
const phasesHtml = plan.phases.map((p) => {
  labels[p.id] = p.label || (p.id.length <= 2 ? p.id : String(plan.phases.indexOf(p)));
  return `    <li class="gt-phase" id="phase-${esc(p.id)}">
      <span class="gt-node dash-skeleton" data-draw="node-${esc(p.id)}" aria-hidden="true"></span>
      <div class="gt-phase-body">
        <h2 class="gt-h2" id="h-${esc(p.id)}">${esc(p.title)}</h2>
${p.sub ? `        <p class="gt-phase-sub">${esc(p.sub)}</p>\n` : ''}        <p class="gt-progress dash-skeleton" data-draw="prog-${esc(p.id)}"></p>
        <ol class="gt-steps dash-skeleton" data-draw="steps-${esc(p.id)}" data-source="steps"></ol>
      </div>
    </li>`;
}).join('\n');
const foot = plan.foot || `Each working session updates its step here as soon as the step changes, and adds the proof when it verifies one. A filled blue check means the step was checked live, with what was seen. An empty blue ring shows how it will be checked.${plan.logFile ? ' The full log is ' + plan.logFile + '.' : ''}`;

const tplPath = path.join(__dirname, '..', 'assets', 'board.template.html');
let html = fs.readFileSync(tplPath, 'utf8');
const fill = {
  '{{TITLE}}': esc(plan.title),
  '{{INTRO}}': introHtml,
  '{{PHASES}}': phasesHtml,
  '{{SUBMIT_FILTER}}': esc(plan.submitFilter || `To submit to ${platform}`),
  '{{FOOT}}': esc(foot),
  '{{SUBMIT_LABEL_JS}}': jsStr(submitLabel),
  '{{PHASE_IDS_JS}}': JSON.stringify(plan.phases.map((p) => p.id)),
  '{{PHASE_LABELS_JS}}': scriptJson(labels),
  '{{SUMMARY_SUBMIT_JS}}': jsStr(` steps go to ${platform}, and `),
  '{{PROG_SUBMIT_JS}}': jsStr(` to submit to ${platform}`)
};
for (const [k, v] of Object.entries(fill)) html = html.split(k).join(v);
const left = html.match(/\{\{[A-Z_]+\}\}/g);
if (left) { console.error('Template placeholders left unfilled: ' + left.join(', ')); process.exit(1); }
fs.writeFileSync(path.join(out, 'index.html'), html);

// ---- store documents ----
const collection = plan.collection || 'data/track/steps';
const docs = [
  { op: 'set', collection: 'dash', doc_id: 'meta', data: { title: plan.title } },
  { op: 'set', collection: 'datasets', doc_id: 'steps', data: {
    title: plan.datasetTitle || `${plan.title} steps`,
    description: 'One row per step of the plan, updated by the working sessions when a step changes.',
    source: { kind: 'store', path: collection }
  } },
  { op: 'set', collection: 'files', doc_id: 'index.html', data: { text: html } }
];
for (const s of steps) docs.push({ op: 'set', collection, doc_id: s.id, data: s });

const entries = docs.map((d, i) => {
  const f = path.join(docsDir, `d${String(i).padStart(3, '0')}.json`);
  fs.writeFileSync(f, JSON.stringify(d.data));
  return { op: d.op, collection: d.collection, doc_id: d.doc_id, file_path: f.replace(/\\/g, '/') };
});
const batches = [];
for (let i = 0; i < entries.length; i += 50) batches.push(entries.slice(i, i + 50));
batches.forEach((b, i) => fs.writeFileSync(path.join(out, `batch-${i + 1}.json`), JSON.stringify(b)));

const count = (f) => steps.filter(f).length;
console.log(`Built "${plan.title}": ${plan.phases.length} phases, ${steps.length} steps (${count((s) => s.verified === true)} verified, ${count((s) => s.kind === 'submit')} to submit, ${count((s) => s.yes === true && s.status !== 'done')} need a yes).`);
console.log(`Page: ${path.join(out, 'index.html')} (${html.length} bytes)`);
console.log(`Write it with ${batches.length} ArtifactData batch call(s): ${batches.map((_, i) => path.join(out, `batch-${i + 1}.json`)).join(', ')}`);
if (warn.length) console.log('Notes:\n- ' + warn.join('\n- '));
