// SUP-016: the way from a factory to a new manufacturing draft. Run with: node --test tests/supplier-factory-draft.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { factoryProfiles } from "../lib/demo-factories.ts";
import { openedFactory } from "../lib/supplier-factories.ts";
import { createDraftAccess } from "../lib/server/manufacturing-draft-page.ts";
import { factoriesAddress } from "../lib/supplier-manufacturing-draft.ts";
import { component } from "./fixtures/draw.ts";

const { SupplierFactories } = await component("store/supplier-factories");
const factories = factoryProfiles.filter(({ listed }) => listed).map(({ listed: _, ...profile }) => profile);
const [one, two] = factories, hidden = factoryProfiles.find(({ listed }) => !listed)!;
const draw = (more = {}) => renderToStaticMarkup(createElement(SupplierFactories as never,
  { lang: "en", title: "Factories", store: "sup & one", factories, open: one!.id, mayDraft: true, ...more } as never));
const links = (html: string) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(([, href]) => new URL(href!.replaceAll("&amp;", "&"), "http://local"));

test("the address opens a factory of the list, and anything else the plain list", () => {
  assert.equal(openedFactory(factories, two!.id), two!.id);
  for (const asked of [undefined, "", hidden.id, "no-such-factory", one!.id.toUpperCase(), one!.id + " ", "__proto__", [], [one!.id], [one!.id, one!.id], [one!.id, two!.id]])
    assert.equal(openedFactory(factories, asked), "", JSON.stringify(asked));
  assert.equal(openedFactory([], one!.id), "");
});

test("the address keeps the store, and names a factory only when one is open", () => {
  const read = (address: string) => Object.fromEntries(new URL(address, "http://local").searchParams);
  assert.deepEqual(read(factoriesAddress("sup & one", "a-b")), { store: "sup & one", factory: "a-b" });
  assert.deepEqual(read(factoriesAddress("sup & one")), { store: "sup & one" });
});

test("the open profile offers one way to a draft for this store and this factory", () => {
  const [link, ...rest] = links(draw());
  assert.equal(rest.length, 0);
  assert.equal(link!.pathname, "/supplier/manufacturing");
  assert.deepEqual([...link!.searchParams], [["store", "sup & one"], ["factory", one!.id]]);
});

test("without the draft rights, and in the list, there is no way to a draft", () => {
  for (const more of [{ mayDraft: false }, { mayDraft: false, open: "" }, { open: "" }]) {
    const html = draw(more);
    assert.doesNotMatch(html, /Start a manufacturing draft|Nothing is sent/);
    // The list leads to the saved drafts, for who may open them.
    assert.deepEqual(links(html).map(({ pathname, search }) => pathname + search), "open" in more && !("mayDraft" in more) ? ["/supplier/manufacturing?store=sup+%26+one"] : []);
  }
});

test("both languages say that a draft is started and that nothing is sent or booked", () => {
  for (const [lang, action, note] of [
    ["en", "Start a manufacturing draft", "Nothing is sent to the factory and nothing is booked."],
    ["ar", "ابدأ مسودة طلب تصنيع", "لا يُرسل شيء إلى المصنع ولا يُحجز شيء."],
  ] as const) {
    const html = draw({ lang });
    assert.ok(html.includes(action), action);
    assert.ok(html.includes(note), note);
    const described = html.match(/aria-describedby="([^"]+)"/)?.[1];
    assert.ok(described && html.includes(`id="${described}"`), "the note belongs to the link");
    assert.doesNotMatch(html, /MISSING-/, "every style exists");
  }
});

test("an open new draft closes when the right to the factories is gone, and not when only the factory is", async () => {
  const origin = "http://local", held = [{ id: "s", name: { ar: "", en: "" }, active: true, permissions: ["supplier.manufacturing.read", "supplier.manufacturing.write"] }];
  const ask = async (found: unknown, query = "?factory=a", mine: unknown = held) => {
    const asked: string[][] = [];
    const access = createDraftAccess(async () => mine as never, origin, async (_headers, store, id) => { asked.push([store, id]); return found as never; });
    const answer = await access(new Request(origin + "/api/supplier/manufacturing/s/access" + query, { headers: { host: "local" } }), "s");
    return [answer.status, asked];
  };
  assert.deepEqual(await ask("denied"), [403, [["s", "a"]]]);
  // Nobody could say: not open, and not one of the refusals that close the page.
  assert.deepEqual(await ask("failed"), [503, [["s", "a"]]]);
  // The right was read, and only the factory closed.
  for (const found of ["unavailable", { id: "a" }]) assert.deepEqual(await ask(found), [200, [["s", "a"]]]);
  assert.deepEqual(await ask("denied", ""), [200, []], "a saved draft does not need the directory");
  assert.deepEqual(await ask({ id: "a" }, "?factory=a", []), [403, []]);
  assert.deepEqual(await ask({ id: "a" }, "?factory=a", null), [401, []]);
});
