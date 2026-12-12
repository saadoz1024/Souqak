'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function build(t, edit = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'track-board-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plan = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/example-plan.json'), 'utf8'));
  edit(plan);
  const input = path.join(dir, 'plan.json');
  fs.writeFileSync(input, JSON.stringify(plan));
  const result = spawnSync(process.execPath, [path.join(__dirname, 'build.js'), input, dir], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return { ...result, read: name => fs.readFileSync(path.join(dir, name), 'utf8') };
}

test('the artifact can draw into empty targets without replacing placeholder content', t => {
  const result = build(t);
  assert.equal(result.status, 0, result.stderr);
  const page = result.read('index.html');
  const targets = [...page.matchAll(/<([a-z]+) [^>]*data-draw="[^"]+"[^>]*>([\s\S]*?)<\/\1>/g)];
  assert.ok(targets.length >= 13);
  assert.deepEqual(targets.filter(match => match[2]).map(match => match[2]), []);
});

for (const part of ['step', 'item']) {
  test('a verified ' + part + ' requires real proof text', t => {
    const result = build(t, plan => {
      const invalid = { verified: true, proof: '  ' };
      if (part === 'step') Object.assign(plan.steps[0], invalid);
      else plan.steps[0].items = [{ label: 'Sample', ...invalid }];
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /proof/);
  });
}

test('a plain text label cannot close the page script', t => {
  const result = build(t, plan => { plan.phases[0].label = '</script>'; });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.read('index.html').match(/<\/script>/gi).length, 1);
});
