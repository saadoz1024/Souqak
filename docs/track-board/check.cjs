// Use the storefront's existing Playwright and axe packages. No network or server.
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const plan = require('./plan.json');
async function check() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const [width, height, colorScheme] of [
      [390, 844, 'light'],
      [1366, 900, 'light'],
      [360, 800, 'dark'],
      [728, 900, 'dark'],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        colorScheme,
        reducedMotion: 'reduce',
        offline: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (req) => {
        if (/^https?:/.test(req.url())) errors.push(req.url());
      });
      await page.goto(pathToFileURL(path.join(__dirname, 'Souqak.html')).href);
      assert.deepEqual(errors, []);
      assert.equal(await page.locator('.gt-step').count(), plan.steps.length);
      const count = (fn) => plan.steps.filter(fn).length;
      const summary = await page.locator('#summary').innerText();
      assert.ok(summary.includes(count((s) => s.verified) + ' verified live'));
      for (const step of plan.steps.filter((s) => s.focus)) assert.ok(summary.includes(step.title));
      for (const p of plan.phases)
        assert.equal(
          await page.locator('#phase-' + p.id + ' .gt-step').count(),
          count((s) => s.phase === p.id),
        );
      for (const s of plan.steps) {
        const row = page.locator('#step-' + s.id);
        assert.ok((await row.innerText()).includes(s.verified ? s.proof : s.check), s.id);
      }
      const filters = {
        verified: (s) => s.verified,
        yes: (s) => s.yes && s.status !== 'done',
        decide: (s) => s.kind === 'decide',
        submit: (s) => s.kind === 'submit',
        todo: (s) => (!s.kind || s.kind === 'do') && s.status !== 'done',
        all: () => true,
      };
      for (const [id, predicate] of Object.entries(filters)) {
        await page.locator('label[for="gt-f-' + id + '"]').click();
        assert.equal(await page.locator('.gt-step:visible').count(), count(predicate), id);
        const expectedPhases = new Set(plan.steps.filter(predicate).map((s) => s.phase));
        assert.equal(
          await page.locator('.gt-phase:visible').count(),
          expectedPhases.size,
          id + ' phases',
        );
      }
      await page.locator('#gt-f-all').focus();
      await page.keyboard.press('ArrowRight');
      assert.ok(await page.isChecked('#gt-f-submit'));
      await page.keyboard.press('ArrowLeft');
      await page.locator('summary').first().focus();
      await page.keyboard.press('Enter');
      assert.ok(await page.locator('details[open]').count());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok(
        await page
          .locator('.gt-filter label,summary')
          .evaluateAll((nodes) => nodes.every((n) => n.offsetHeight >= 44 && n.offsetWidth >= 44)),
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      const audit = await new AxeBuilder({ page }).analyze();
      console.log(
        width,
        colorScheme,
        summary,
        audit.violations.map((v) => [
          v.id,
          v.nodes.length,
          v.nodes[0].target,
          v.nodes[0].failureSummary,
        ]),
      );
      await page.screenshot({ path: path.join(__dirname, '.store', 'screen-' + width + '.png') });
      assert.deepEqual(
        audit.violations.map((v) => v.id),
        [],
      );
      assert.deepEqual(errors, []);
      await context.close();
    }
    // Exercise the local refresh mechanism in an isolated copy. Preserve an open
    // row and the selected filter when a newer revision is available.
    for (const blocked of [false, true]) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'souqak-refresh-'));
      try {
        const context = await browser.newContext({ offline: true });
        const page = await context.newPage();
        if (blocked)
          await page.addInitScript(() =>
            Object.defineProperty(window, 'sessionStorage', {
              get() {
                throw new DOMException('Blocked', 'SecurityError');
              },
            }),
          );
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        const file = path.join(dir, 'Souqak.html');
        const original = fs.readFileSync(path.join(__dirname, 'Souqak.html'), 'utf8');
        fs.writeFileSync(file, original);
        fs.copyFileSync(path.join(__dirname, 'version.js'), path.join(dir, 'version.js'));
        await page.clock.install();
        await page.goto(pathToFileURL(file).href);
        await page.locator('summary').first().click();
        await page.locator('label[for="gt-f-verified"]').click();
        await page.clock.fastForward(15500);
        await page.waitForFunction(() => Boolean(window.souqakVersion));
        fs.writeFileSync(
          file,
          original
            .replace(/const version = '[a-f0-9]+';/, "const version = 'revised';")
            .replace('<title>Souqak project board</title>', '<title>Revised</title>'),
        );
        fs.writeFileSync(path.join(dir, 'version.js'), "window.souqakVersion = 'revised';");
        await Promise.all([
          page.waitForEvent('load', { timeout: 8000 }),
          page.clock.fastForward(15500),
        ]);
        assert.equal(await page.title(), 'Revised');
        assert.ok(await page.isChecked(blocked ? '#gt-f-all' : '#gt-f-verified'));
        assert.equal(await page.locator('details[open]').count(), blocked ? 0 : 1);
        assert.deepEqual(errors, []);
        await context.close();
        console.log(
          blocked
            ? 'Local refresh works without storage.'
            : 'Local refresh preserves the selected filter and expanded step.',
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
