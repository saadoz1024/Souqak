// Help (W051), one topic, the search, and the four information pages in a real browser, on the embedded database.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/help.mjs
// With SOUQAK_SHOTS=<folder> it also keeps pictures there. Languages and widths run side by side: about a minute in all.
import assert from "node:assert/strict";
import { checker, views } from "./home.mjs";

export default async function check({ origin, as }) {
  const { step, open, healthy, end } = await checker(origin, "help");
  const clear = async () => {
    await as(null, "DELETE FROM souqak.help_articles WHERE id LIKE 'check-%'");
    await as(null, "DELETE FROM souqak.help_topics WHERE id LIKE 'check-%'");
    await as(null, "DELETE FROM souqak.content_items WHERE id LIKE 'check-%'");
  };
  await clear();
  await step("nothing published is said", async () => {
    const seen = await open("/help", "en", 390);
    await seen.page.getByText("No help topics are published yet.").waitFor();
    await seen.page.getByText("We have not published a way to contact us yet.").waitFor();
    await healthy(seen, 390, "W051-none-en-390");
    await seen.done();
  });

  for (const [id, icon, name, open] of [["check-delivery", "truck", "Delivery", true], ["check-money", "card", "Money", true], ["check-hidden", "box", "Hidden", false]])
    await as(null, `INSERT INTO souqak.help_topics (id,revision,created_at,updated_at,published,icon,title_ar,title_en,text_ar,text_en)
      VALUES ($1,1,now(),now(),$2,$3,$4,$5,'شرح قصير','A short text')`, [id, open, icon, name + " ع", name]);
  for (const [id, title] of [["check-late", "My parcel is late"], ["check-lost", "My parcel is lost"]])
    await as(null, `INSERT INTO souqak.help_articles (id,revision,created_at,updated_at,published,topic_id,title_ar,title_en,body_ar,body_en)
      VALUES ($1,1,now(),now(),true,'check-delivery',$2,$3,'سطر أول' || chr(10) || 'سطر ثان','First line' || chr(10) || 'Second line')`, [id, title + " ع", title]);
  for (const [slot, contact] of [["help-email", "help@example.test"], ["help-phone", "+966 11 000 0000"]])
    await as(null, `INSERT INTO souqak.content_items (id,revision,created_at,updated_at,published,slot,title_ar,title_en,contact)
      VALUES ($1,1,now(),now(),true,$2,'تواصل','Reach us',$3)`, ["check-" + slot, slot, contact]);

  await Promise.all(views.map(([lang, width]) => step(`help, ${lang} ${width}`, async () => {
    const seen = await open("/help", lang, width), { page } = seen;
    assert.equal(await page.locator('main a[href^="/help/check-"]').count(), 2, "the unpublished topic is not shown");
    assert.equal(await page.locator('#contact a[href="mailto:help@example.test"]').count(), 1);
    assert.equal(await page.locator('#contact a[href="tel:+966110000000"]').count(), 1);
    await healthy(seen, width, `W051-${lang}-${width}`);
    await seen.done();
  })));
  await Promise.all([
    step("a search finds an answer and says when it finds none", async () => {
      const seen = await open("/help", "en", 390), { page } = seen, field = page.getByRole("searchbox", { name: "Search common questions" });
      await field.fill("late");
      await field.press("Enter");
      await page.waitForURL("**/help?q=late");
      await page.getByText("Second line").waitFor();
      await healthy(seen, 390, "W051-search-en-390");
      await page.goto(origin + "/help?q=zzzz");
      await page.getByText("No answer has these words.").waitFor();
      await seen.done();
    }),
    step("a topic opens its answers one by one", async () => {
      const seen = await open("/help/check-delivery", "en", 1440), { page } = seen;
      assert.equal(await page.getByText("Second line").first().isVisible(), false);
      await page.getByText("My parcel is late").click();
      assert.equal(await page.getByText("Second line").first().isVisible(), true);
      await healthy(seen, 1440, "W051-topic-en-1440");
      await seen.done();
    }),
    ...["/help/check-hidden", "/help/no-such-topic"].map(address => step(address + " is 404 with the topics that are there", async () => {
      const seen = await open(address, "ar", 390, 404);
      assert.equal(await seen.page.locator('main a[href^="/help/check-"]').count(), 2);
      await healthy(seen, 390, "W051-missing-ar-390");
      await seen.done();
    })),
  ]);
  for (const [lang, width] of [["ar", 390], ["en", 1440]])
    await Promise.all(["about", "terms", "privacy", "returns"].map(name => step(`/${name}, ${lang} ${width}`, async () => {
      const seen = await open("/" + name, lang, width);
      assert.equal(await seen.page.locator(`nav a[href="/${name}"][aria-current="page"]`).count(), 1);
      await healthy(seen, width, `${name}-${lang}-${width}`);
      await seen.done();
    })));
  await clear();
  await end();
}
