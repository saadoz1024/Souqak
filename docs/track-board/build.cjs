// Offline adapter for Souqak's project-local track-board skill.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const skill = path.resolve(__dirname, '../../.claude/skills/track-board');
const out = path.join(__dirname, '.store');
const input = path.join(__dirname, 'plan.json');
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const plan = JSON.parse(read('plan.json'));
const focus = plan.steps.filter((row) => row.focus);
if (focus.length < 1 || focus.length > 2 || focus.some((row) => row.status === 'done'))
  throw Error('Focus needs one or two open steps');
for (const step of plan.steps) {
  if (!step.verified && !step.check?.trim()) throw Error('Missing check for ' + step.id);
  if (!step.session || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(step.updated))
    throw Error('Missing owner or UTC time for ' + step.id);
}
execFileSync(process.execPath, ['scripts/build.js', input, out], { cwd: skill, stdio: 'inherit' });
const rows = [];
const batches = Math.ceil((3 + plan.steps.length) / 50);
for (let i = 1; i <= batches; i++) {
  for (const entry of JSON.parse(read('.store/batch-' + i + '.json'))) {
    if (entry.collection === 'data/track/steps')
      rows.push(JSON.parse(fs.readFileSync(entry.file_path, 'utf8')));
  }
}
if (rows.length !== plan.steps.length) throw Error('Incomplete batch');
const template = read('.store/index.html');
const data = JSON.stringify(rows).replace(/</g, '\\u003c');
const css = read('local.css');
const runtime = read('runtime.js');
const version = createHash('sha256')
  .update(template + data + css + runtime)
  .digest('hex')
  .slice(0, 16);
const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Souqak project board</title>
<style>${css}</style>
</head><body>
<main>
<script type="application/json" id="rows">${data}</script>
<script>const version = '${version}';\n${runtime}</script>
${template}
</main>
</body></html>\n`;
function writeFile(name, value) {
  const dest = path.join(__dirname, name);
  fs.writeFileSync(dest + '.tmp', value);
  fs.renameSync(dest + '.tmp', dest);
}
writeFile('Souqak.html', html);
writeFile('version.js', `window.souqakVersion = '${version}';\n`);
