// The investment requests of a store in a real browser, signed in: the list, one request, reading, declining, and after a lost answer.
//   node tools/app-local.mjs 3150 tools/checks/investment.mjs          (after a build, or with --dev)
// SOUQAK_SHOTS=<folder> keeps pictures. SOUQAK_STEPS=<pattern> runs only the cases with such a name: "-ar-" and "-en-" are the two halves.
// Run it once with SOUQAK_MESSAGES=1 and once without: the message button is a link, or grey with its reason.
import assert from "node:assert/strict";
import { focused, lose, mine, readOnly, start, widths } from "./settings.mjs";

const path = "/vendor/investment", investor = "test-two", message = "رسالة مختلقة للتجربة.", messages = process.env.SOUQAK_MESSAGES === "1";
const title = ["الاستثمار في متجرك", "Investment in your store"], details = ["تفاصيل طلب الاستثمار", "Investment request details"];
const states = { new: ["جديد", "New"], read: ["قيد المراجعة", "In review"], declined: ["مرفوض", "Declined"] };

export default async function check({ origin, people, as }) {
  const kit = await start({ origin, people, paths: [path, path + "/none"] });
  await as(null, "INSERT INTO souqak.investor_chats (merchant_id, investor_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [mine, investor]);
  // Writing to an investor is a right of its own, not one of the vendor's.
  await as(null, "UPDATE souqak.memberships SET permissions = permissions || ARRAY['business.message.send'] WHERE user_id=$1 AND merchant_id=$2 AND NOT 'business.message.send' = ANY(permissions)", [people.vendor.accountId, mine]);
  /** A request as the investor sent it. Answers its id. */
  const ask = async (state = "new", store = mine) => (await as(null, `INSERT INTO souqak.investor_enquiries (investor_id, merchant_id, created_by, request_key, interest, amount, goal, message, state)
    VALUES ($1,$2,$3,gen_random_uuid(),'growth','من 1 إلى 2 ريال (مختلق)','هدف مختلق',$4,$5) RETURNING id::text`, [investor, store, people.twoStores.accountId, message, state]))[0].id;
  const stored = async id => (await as(null, `SELECT e.state, (SELECT count(*)::int FROM souqak.investor_enquiry_history h WHERE h.enquiry_id = e.id AND h.state = 'declined') AS declined
    FROM souqak.investor_enquiries e WHERE e.id=$1::uuid`, [id]))[0];
  const at = (id = "", more = "") => path + (id && "/" + id) + "?store=" + mine + more;
  const [read, , foreign] = [await ask("read"), await ask("declined"), await ask("new", readOnly)];

  for (const lang of ["ar", "en"]) {
    for (const width of widths) {
      kit.drawn("investment", "vendor", at(), title, lang, width, async ({ main }) => {
        const [row, head] = await Promise.all(["tbody tr", "thead"].map(one => main.locator(one).first().evaluate(node => [getComputedStyle(node).display, node.getBoundingClientRect().height > 2])));
        assert.deepEqual([row[0], head[1]], width >= 1000 ? ["table-row", true] : ["block", false], "a table, and cards below 1000");
      });
      kit.drawn("investment-request", "vendor", at(read), details, lang, width, ({ main }) => main.getByText(message).waitFor());
    }
    kit.denied("investment", path, lang);
    // The request of another store is not there, and nothing of it is said.
    kit.drawn("investment-foreign", "vendor", at(foreign), details, lang, 390, async ({ main, n }) => {
      await main.getByText(["لا يوجد هذا الطلب في متجرك.", "Your store has no such request."][n]).waitFor();
      assert.equal(await main.getByText(message).count(), 0);
      assert.equal(await main.getByRole("link", { name: ["العودة إلى طلبات الاستثمار", "Back to the investment requests"][n] }).getAttribute("href"), at());
    });
    kit.drawn("investment-message", "vendor", at(read), details, lang, 390, async ({ main, n }) => {
      const button = main.getByRole(messages ? "link" : "button", { name: ["مراسلة المستثمر", "Message investor"][n], exact: true });
      await button.waitFor();
      if (messages) return assert.match(await button.getAttribute("href"), /^\/vendor\/conversations\?store=test-one&about=investment&id=[0-9a-f-]{36}$/);
      assert.ok(await button.isDisabled());
      await main.getByText(["المراسلة غير متاحة الآن", "Messages are not available now"][n]).waitFor();
    });

    for (const width of [1440, 390]) {
      const label = (main, state, n) => main.locator("[data-state]").filter({ hasText: states[state][n] }).first().waitFor();
      const parts = ({ page, main, n }) => ({ decline: main.getByRole("button", { name: ["رفض الطلب", "Decline request"][n], exact: true }), question: page.getByRole("dialog"),
        yes: page.getByRole("dialog").getByRole("button", { name: ["نعم، ارفض الطلب", "Yes, decline it"][n], exact: true }) });

      kit.alone(`investment-declines-${lang}-${width}`, async () => {
        const id = await ask(), held = Promise.withResolvers();
        // The answer to "opened" is held back. Declining in that moment must wait for the new revision, otherwise the server refuses it as old.
        const hold = page => page.route("**/enquiries/*", async route => {
          if (route.request().postDataJSON()?.action !== "open") return route.continue();
          const answer = await route.fetch();
          await held.promise;
          await route.fulfill({ response: answer });
        });
        await kit.visit("vendor", at(id), lang, width, async all => {
          const { page, main, errors, n, sent } = all, { decline, question, yes } = parts(all);
          try {
            await label(main, "new", n);
            await decline.focus();
            await page.keyboard.press("Enter");
            await question.waitFor();
            await kit.shot(page, `investment-question-${lang}-${width}`);
            await page.keyboard.press("Escape");
            await question.waitFor({ state: "hidden" });
            assert.ok(await decline.evaluate(node => node === document.activeElement), "the keyboard is back on the button");
            assert.equal(sent("/" + id), 1, "only opening it was sent");
            await decline.click();
            await yes.click();
          } finally { held.resolve(); }
          await focused(page, "request-over");
          assert.equal((await page.locator("#request-over").innerText()).trim(), ["رُفض هذا الطلب.", "This request was declined."][n]);
          await label(main, "declined", n);
          assert.equal(await decline.count(), 0, "it cannot be declined twice");
          assert.deepEqual([sent("/" + id), await stored(id)], [2, { state: "declined", declined: 1 }]);
          await kit.healthy(page, errors, width);
        }, hold);
      });

      kit.alone(`investment-opens-${lang}-${width}`, async () => {
        const id = await ask();
        await kit.visit("vendor", at(id), lang, width, async all => {
          const { page, main, errors, n, sent } = all, { decline, yes } = parts(all);
          await label(main, "read", n);
          assert.equal((await stored(id)).state, "read");
          await page.reload();
          await label(main, "read", n);
          assert.equal(sent("/" + id), 1, "what is read is not opened again");
          // The answer to declining gets lost. It is asked for again, and the server declines only once.
          await lose(page, "**/enquiries/*");
          await decline.click();
          await yes.click();
          await focused(page, "request-over");
          assert.deepEqual([sent("/" + id), await stored(id)], [3, { state: "declined", declined: 1 }]);
          errors.length = 0;
        });
      });

      kit.alone(`investment-filter-${lang}-${width}`, () => kit.visit("vendor", at(), lang, width, async ({ page, main, n }) => {
        await main.locator("select[name=state]").selectOption("declined");
        await main.getByRole("button", { name: ["تطبيق", "Apply"][n], exact: true }).click();
        await page.waitForURL(url => url.searchParams.get("state") === "declined");
        assert.deepEqual([...new Set(await main.locator("[data-state]").evaluateAll(all => all.map(one => one.dataset.state)))], ["declined"]);
        await main.getByRole("link", { name: ["عرض الكل", "View all"][n], exact: true }).click();
        await page.waitForURL(url => !url.searchParams.has("state") && url.searchParams.get("store") === mine);
        await main.locator('[data-state="read"]').first().waitFor();
      }));
    }
  }
  await kit.finish();
}
