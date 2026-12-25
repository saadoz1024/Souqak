// The vendor's product form without a browser: its languages, its options, and how one save becomes several requests.
// The server here is a small stand-in, but every request goes through the rules of the real one (lib/server).
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { type TestContext } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { validateDetails, validateOptions, validateStock } from "../lib/server/product-options.ts";
import { validateProduct, type Product } from "../lib/server/products.ts";
import { setMinimum } from "../lib/server/quotes.ts";
import { validateTerm, type Term } from "../lib/server/taxonomy.ts";
import { checkForm, countInAll, deleteDraft, errorWords, fieldsOf, formOf, hiddenWords, keyOf, languageOf, nextStep, oneLine, pairOf, pathName, pictureError, refusalWords, save,
  shownPrice, stepOf, termBody, termErrors, wholeOf, withOptions, withoutRow, withPrice, withRow,
  type At, type Combination, type Details, type Form, type Minimum, type Picture, type Refusal, type Step, type Stored } from "../lib/product-form.ts";
import { component } from "./fixtures/draw.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [colour, size, shape] = [1, 2, 3].map(n => "t-" + uuid(n)) as [string, string, string];
const [red, blue, small, large, round] = [11, 12, 21, 22, 31].map(n => "a-" + uuid(n)) as [string, string, string, string, string];
const picture = (n: number, revision = "1"): Picture => ({ id: "f-" + uuid(n), name: n + ".png", bytes: 5, scan: "clean", revision });
const at: At = { account: "me", store: "shop", key: uuid(99), page: "ar", may: { publish: true, stock: true, terms: true }, publish: false };
const empty = formOf(null, "ar");
const cup: Form = { ...empty, name: "كوب", description: "كوب من الخزف", price: "120.00" };
const options = (form: Form, ...chosen: [string, string[]][]) => withOptions({ ...form, hasOptions: true }, chosen.map(([id, valueIds]) => ({ id, valueIds })))!;

type Asked = { name: string; address: string; body: any };
/** `lose`: the next request of this name gets no answer, before or after it was saved. */
function shop(first: { product?: Partial<Product>; details?: Partial<Details>; pictures?: Picture[] } | null = null) {
  const details: Details = { stockPerOption: true, options: [], combinations: [], stock: { onHand: null, held: 0, stockRevision: "0" }, categoryId: null, brandId: null, sku: null,
    weightGrams: null, lengthMm: null, widthMm: null, heightMm: null, specifications: [], revision: "0", ...first?.details };
  const product = (more: Partial<Product>): Product => ({ id: "p-1", number: 100001, slug: "cup", status: "draft", refusal: null, nameAr: "", nameEn: "", descriptionAr: "", descriptionEn: "",
    category: "uncategorized", priceMinor: 12000, originalPriceMinor: 12000, currency: "SAR", revision: "1", ...more });
  const now = {
    product: first && product({ nameAr: "كوب", nameEn: "Cup", descriptionAr: "كوب من الخزف", descriptionEn: "A cup", ...first.product }) as Product | null,
    details, pictures: first?.pictures ?? [], drafts: [] as Picture[], made: null as { key: string; words: string } | null, approval: false,
    minimum: { quantity: 1, revision: "0" } as Minimum,
    asked: [] as Asked[], lose: null as { name: string; when: "before" | "after" } | null, refuse: null as { name: string; status: number; body: unknown; always?: boolean } | null,
    /** Runs once before the next request of this name, as somebody who was faster. */
    first: null as { name: string; does: () => void } | null,
  };
  const up = (revision: string) => String(Number(revision) + 1);
  const cheapest = () => { const [least] = [...now.details.combinations].sort((a, b) => a.priceMinor - b.priceMinor); if (least) Object.assign(now.product!, { priceMinor: least.priceMinor, originalPriceMinor: least.originalPriceMinor }); };
  const words = (given: Record<string, unknown>) => {
    // One language per name is accepted here. The real server asks for both until T2.8, see the test of its answer.
    const checked = validateProduct({ nameAr: "-", nameEn: "-", descriptionAr: "-", descriptionEn: "-", ...given });
    return "errors" in checked ? { errors: checked.errors } : { fields: { nameAr: "", nameEn: "", descriptionAr: "", descriptionEn: "", ...given } as Partial<Product> };
  };
  const ok = (result: unknown) => [200, { result: structuredClone(result) }] as const, no = (code: string, status = 409) => [status, { error: code }] as const;
  const bad = (errors: unknown) => [400, { error: "invalid", fields: errors }] as const;

  async function reply(name: string, address: string, body: any): Promise<readonly [number, unknown]> {
    if (name === "minimum") {
      // Somebody without any right: the real rules look at the numbers first, and stop before the database.
      const checked = await setMinimum({ accountId: "me", merchantId: "shop", memberships: [] } as never, "p-1", body);
      if ("errors" in checked) return bad(checked.errors);
      if (body.quantity !== now.minimum.quantity) {
        if (body.revision !== now.minimum.revision) return no("stale");
        now.minimum = { quantity: body.quantity, revision: up(body.revision) };
      }
      return ok(now.minimum);
    }
    if (name === "read" && address.includes("/minimums/")) return ok(now.minimum);
    if (name === "read") return address.includes("/product-options/") ? ok({ product: now.details, history: [] }) : address.includes("/files/") ? ok({ open: true, limits: {}, files: address.endsWith("/product-picture") ? now.drafts : now.pictures }) : ok({ product: now.product, history: [], historyTotal: 0 });
    if (name === "create") {
      const said = JSON.stringify(body.product);
      if (now.made?.key === body.key) return now.made!.words === said ? ok(now.product) : no("used");
      const checked = words(body.product);
      if ("errors" in checked) return bad(checked.errors);
      now.made = { key: body.key, words: said };
      now.product = product(checked.fields!);
      return ok(now.product);
    }
    // Without the store in the address the real server knows no such file.
    if (name === "remove") { now.pictures = now.pictures.filter(({ id, revision }) => !address.endsWith(`/${id}?revision=${revision}&as=shop`)); return ok(null); }
    if (name === "pictures") {
      if (now.pictures.some(old => body.files.find((file: Picture) => file.id === old.id)?.revision !== old.revision)) return no("stale");
      now.pictures = body.files.map((file: Picture) => ({ ...picture(0), ...file, revision: up(file.revision) }));
      now.product!.revision = up(now.product!.revision);
      return ok({ files: now.pictures });
    }
    if (name === "stock") {
      const checked = validateStock(body.fields);
      if ("errors" in checked) return bad(checked.errors);
      const [line] = body.fields, { stock } = now.details;
      if (line.stockRevision !== stock!.stockRevision) return no("stock_changed");
      now.details = { ...now.details, stock: { onHand: line.onHand, held: 0, stockRevision: up(line.stockRevision) } };
      return ok(now.details);
    }
    if (name === "options" || name === "details") {
      if (body.revision !== now.details.revision) return no("stale");
      const checked = name === "options" ? validateOptions(body.fields) : validateDetails(body.fields);
      if ("errors" in checked) return bad(checked.errors);
      if (name === "options") {
        const lines: Combination[] = [];
        for (const { onHand, stockRevision, currency: _, ...line } of body.fields.combinations) {
          const old = now.details.combinations.find(one => keyOf(one.valueIds) === keyOf(line.valueIds));
          if (old && onHand !== undefined && stockRevision !== old.stockRevision) return no("stock_changed");
          lines.push({ id: "v-" + lines.length, held: 0, onHand: 0, stockRevision: "1", ...old, ...line, ...(onHand !== undefined && { onHand, stockRevision: up(old?.stockRevision ?? "1") }) });
        }
        now.details = { ...now.details, options: body.fields.options.map((id: string) => ({ id })), combinations: lines, stock: lines.length ? null : { onHand: null, held: 0, stockRevision: "0" } };
      } else now.details = { ...now.details, ...body.fields };
      now.details.revision = up(now.details.revision);
      now.product!.revision = up(now.product!.revision);
      cheapest();
      return ok(now.details);
    }
    if (body.revision !== now.product!.revision) return no("stale");
    const live = now.product!.status !== "draft";
    if (name === "publish" ? live : name === "unpublish" && !live) return no(now.product!.status);
    if (name === "edit") {
      const checked = words(body.product);
      if ("errors" in checked) return bad(checked.errors);
      Object.assign(now.product!, checked.fields);
      cheapest();
    } else now.product!.status = name === "unpublish" ? "draft" : now.approval ? "waiting" : "published";
    now.product!.revision = up(now.product!.revision);
    return ok(now.product);
  }
  const send = async (address: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(init.body as string) : null, { method } = init;
    assert.equal((init.headers as Record<string, string>)["X-Souqak-Account"], "me", "every request says for which account the page was drawn");
    const name: string = method === "GET" ? "read" : method === "DELETE" ? "remove" : method === "PUT" ? "pictures" : address.includes("/minimums/") ? "minimum" : body.action ?? "create";
    now.asked.push({ name, address, body });
    const { first, refuse, lose: losing } = now;
    if (first?.name === name) { now.first = null; first.does(); }
    if (refuse?.name === name) { if (!refuse.always) now.refuse = null; return Response.json(refuse.body, { status: refuse.status }); }
    const lose = losing?.name === name ? losing.when : null;
    if (lose) now.lose = null;
    if (lose === "before") throw new TypeError("no connection");
    const [status, said] = await reply(name, address, body);
    if (lose === "after") throw new TypeError("no connection");
    return Response.json(said, { status });
  };
  const stored = (): Stored => structuredClone({ product: now.product!, details: now.details, pictures: now.pictures });
  const writes = () => now.asked.map(one => one.name).filter(name => name !== "read");
  return { now, send, stored, writes, up };
}
type Shop = ReturnType<typeof shop>;
const saved = async (server: Shop, form: Form, had: Stored | null, more: Partial<At> = {}, lost: Step | null = null) => {
  server.now.asked = [];
  return save({ ...at, ...more }, form, had, lost, server.send);
};
const refused = (answer: Awaited<ReturnType<typeof save>>) => { assert.ok(!answer.ok, "it was saved"); return answer; };

test("one box writes one language, and nothing is copied into the other", () => {
  assert.deepEqual(["كوب أحمر XL", "Red cup", "2026", "iPhone 15"].map(text => languageOf(text, "ar")), ["ar", "en", "ar", "en"]);
  const none = { ar: null, en: null }, both = { ar: "كوب", en: "Cup" };
  assert.deepEqual(pairOf(" كوب ", none, "en"), { ar: "كوب", en: null });
  assert.deepEqual(pairOf("Cup", none, "ar"), { ar: null, en: "Cup" });
  assert.deepEqual(pairOf("كوب", both, "ar"), both, "unchanged words leave both");
  assert.deepEqual(pairOf("صحن", both, "ar"), { ar: "صحن", en: "Cup" }, "the box showed the Arabic name only");
  assert.deepEqual(pairOf("Plate", both, "ar"), { ar: null, en: "Plate" }, "the Arabic name was taken out of the box");
  assert.deepEqual(pairOf("كوب", { ar: null, en: "Cup" }, "ar"), { ar: "كوب", en: null });
  assert.deepEqual(hiddenWords("صحن", both, "ar"), { lang: "en", words: "Cup" });
  assert.equal(hiddenWords("كوب", none, "ar"), null);
  const step = nextStep(cup, null, at)!;
  assert.deepEqual(step.body, { key: at.key, product: { nameAr: "كوب", descriptionAr: "كوب من الخزف", priceMinor: 12000, originalPriceMinor: 12000, currency: "SAR" } });
  assert.equal(formOf(shop({ product: { nameAr: "" } }).stored(), "ar").name, "Cup", "the only language there is");
});

test("the server takes a product in one language, and a refused name is said under its box and keeps the words (one language)", async () => {
  assert.ok(!("errors" in validateProduct(nextStep(cup, null, at)!.body!.product)));
  const long = { ...cup, name: "ك".repeat(201) }, answer = validateProduct(nextStep(long, null, at)!.body!.product);
  assert.ok("errors" in answer);
  const server = shop();
  server.now.refuse = { name: "create", status: 400, body: { error: "invalid", fields: answer.errors } };
  const stopped = refused(await saved(server, long, null));
  assert.deepEqual([stopped.refusal, stopped.fields, stopped.stored, stopped.form.name], ["invalid", { name: "too_long" }, null, long.name]);
});

test("numbers are read in both ways of writing them, in the unit that was chosen", () => {
  assert.deepEqual([["0.25", 1000], ["٠٫٢٥", 1000], ["25.5", 10], ["1", 1000], ["1,250", 1], ["1.001", 1000]].map(([text, parts]) => wholeOf(text as string, parts as number)), [250, 250, 255, 1000, 1250, 1001]);
  assert.deepEqual(["", "-1", "1.55", "abc", "1e3"].map(text => wholeOf(text, 10)), Array(5).fill(null));
  const { sizes } = formOf(shop({ details: { weightGrams: 250, lengthMm: 255 } }).stored(), "ar");
  assert.deepEqual([sizes.weight, sizes.length, sizes.width.text], [{ text: "0.25", unit: "kg" }, { text: "25.5", unit: "cm" }, ""]);
});

test("options make their combinations and keep what was written", () => {
  let form = options(cup, [colour, [red, blue]]);
  assert.deepEqual(form.rows.map(row => [row.valueIds, row.price, row.count]), [[[red], "120.00", ""], [[blue], "120.00", ""]]);
  form = withRow(form, 0, { price: "150", sku: "R1", count: "4" });
  form = withPrice(form, "price", "130");
  assert.deepEqual(form.rows.map(row => row.price), ["150", "130"], "only a row with the product's price follows it");
  const two = options(form, [colour, [red, blue]], [size, [small, large]]);
  assert.deepEqual(two.rows.map(row => [row.valueIds.join(), row.price, row.sku]), [[`${red},${small}`, "150", ""], [`${red},${large}`, "150", ""], [`${blue},${small}`, "130", ""], [`${blue},${large}`, "130", ""]]);
  const fewer = withoutRow(two, two.rows[0]!);
  assert.equal(options(fewer, [colour, [red, blue]], [size, [small, large]]).rows.length, 3, "a removed combination stays away");
  const back = options(options(fewer, [colour, [blue]], [size, [small, large]]), [colour, [red, blue]], [size, [small, large]]);
  assert.equal(back.rows.length, 4, "a value that comes back brings all of its combinations");
  const many = Array.from({ length: 11 }, (_, n) => "a-" + uuid(100 + n));
  assert.equal(withOptions(form, [{ id: colour, valueIds: many }, { id: size, valueIds: many.slice(1) }]), null, "110 combinations are too many");
  assert.deepEqual([countInAll({ ...form, rows: form.rows.map(row => ({ ...row, count: "٣" })) }), shownPrice(form)], [6, { price: 13000, original: 13000 }]);
});

test("a complete new product is saved in order, by the server's own rules, and then nothing is left to send", async () => {
  const server = shop();
  server.now.pictures = [];
  const form: Form = { ...options({ ...cup, original: "160", categoryId: shape, sku: "CUP" }, [colour, [red, blue]]), pictures: [picture(1), picture(2)],
    specs: [{ stored: null, attributeId: size, valueId: small, label: "", text: "" }], sizes: { ...cup.sizes, weight: { text: "250", unit: "g" }, length: { text: "0.3", unit: "m" } } };
  form.rows = form.rows.map((row, n) => ({ ...row, count: String(n + 5) }));
  const answer = await saved(server, form, null, { publish: true });
  assert.ok(answer.ok, JSON.stringify(answer));
  assert.deepEqual(server.writes(), ["create", "options", "details", "pictures", "publish"]);
  const { product, details, pictures } = server.now;
  assert.deepEqual([product!.status, product!.nameEn, product!.priceMinor, product!.originalPriceMinor], ["published", "", 12000, 16000]);
  assert.deepEqual([details.categoryId, details.sku, details.weightGrams, details.lengthMm, details.combinations.map(one => one.onHand)], [shape, "CUP", 250, 300, [5, 6]]);
  assert.deepEqual([details.specifications.map(line => [line.attributeId, line.valueId]), pictures.map(one => one.id)], [[[size, small]], [picture(1).id, picture(2).id]]);
  const twice = await saved(server, answer.form, answer.stored, { publish: true });
  assert.ok(twice.ok);
  assert.deepEqual(server.now.asked, [], "a save without a change asks nothing");
  assert.equal(nextStep(formOf(server.stored(), "ar"), server.stored(), { ...at, publish: true }), null, "nor does the form when it is opened again");
});

test("a draft is one request, its number in stock another one, and only what changed is sent", async () => {
  const server = shop();
  const answer = await saved(server, { ...cup, count: "25" }, null);
  assert.ok(answer.ok);
  assert.deepEqual([server.writes(), server.now.details.stock, server.now.product!.status], [["create", "stock"], { onHand: 25, held: 0, stockRevision: "1" }, "draft"]);
  const next = await saved(server, { ...answer.form, brandId: size, name: "كوب كبير" }, answer.stored);
  assert.ok(next.ok);
  assert.deepEqual(server.writes(), ["edit", "details"]);
  assert.deepEqual(server.now.asked.find(one => one.name === "details")!.body.fields, { brandId: size });
});

test("shoppers never see half of a change: out of the shop first, into it last", async () => {
  const server = shop({ product: { status: "published" } }), form = { ...formOf(server.stored(), "ar"), name: "صحن", sku: "S" };
  assert.ok((await saved(server, form, server.stored(), { publish: false })).ok);
  assert.deepEqual(server.writes(), ["unpublish", "edit", "details"]);
  server.now.approval = true;
  const again = await saved(server, { ...form, sku: "S2" }, server.stored(), { publish: true });
  assert.ok(again.ok);
  assert.deepEqual([server.writes(), again.stored!.product.status], [["details", "publish"], "waiting"]);
  assert.ok((await saved(server, again.form, again.stored, { publish: true })).ok, "a product that waits for Souqak is as far as the vendor can bring it");
  assert.deepEqual(server.writes(), []);
  const may = { publish: false, stock: false, terms: false }, draft = shop({ product: {} });
  assert.ok((await saved(draft, { ...formOf(draft.stored(), "ar"), count: "7" }, draft.stored(), { publish: true, may })).ok);
  assert.deepEqual(draft.writes(), [], "without the right neither the number nor the shop is asked for");
});

test("turning the options off gives the product its own price again", async () => {
  const line = (valueId: string, priceMinor: number): Combination => ({ id: "v-" + valueId, valueIds: [valueId], sku: null, priceMinor, originalPriceMinor: priceMinor, pictureId: null, onHand: 3, held: 0, stockRevision: "1" });
  const server = shop({ details: { options: [{ id: colour }], combinations: [line(red, 12000), line(blue, 15000)], stock: null, revision: "4" } });
  const answer = await saved(server, { ...formOf(server.stored(), "ar"), hasOptions: false, price: "99" }, server.stored());
  assert.ok(answer.ok);
  assert.deepEqual([server.writes(), server.now.product!.priceMinor, server.now.details.combinations], [["options", "edit"], 9900, []]);
});

test("a lost answer never makes a second product, and only the very same request goes out again", async () => {
  for (const when of ["before", "after"] as const) {
    const server = shop();
    server.now.lose = { name: "create", when };
    const first = refused(await saved(server, cup, null)), sent = server.now.asked[0]!.body;
    assert.deepEqual([first.refusal, first.lost?.name, first.stored], ["unconfirmed", "create", null]);
    const second = await saved(server, first.form, first.stored, {}, first.lost);
    assert.ok(second.ok);
    assert.deepEqual([server.writes(), server.now.asked[0]!.body, second.stored!.product.id], [["create"], sent, "p-1"]);
  }
});

test("after a lost answer the server is read, and what came through is not sent again", async () => {
  for (const [when, writes] of [["before", ["details"]], ["after", []]] as const) {
    const server = shop({ product: {} }), form = { ...formOf(server.stored(), "ar"), sku: "A1" };
    server.now.lose = { name: "details", when };
    const first = refused(await saved(server, form, server.stored()));
    assert.deepEqual([first.refusal, first.lost?.name], ["unconfirmed", "details"]);
    server.now.lose = { name: "read", when: "before" };
    const still = refused(await saved(server, first.form, first.stored, {}, first.lost));
    assert.deepEqual([still.refusal, still.lost?.name, server.writes()], ["unconfirmed", "details", []], "nothing is sent while nobody can look");
    const second = await saved(server, still.form, still.stored, {}, still.lost);
    assert.ok(second.ok);
    assert.deepEqual([server.writes(), server.now.details.sku], [writes, "A1"]);
  }
});

test("a sale in between is never undone", async () => {
  const server = shop({ details: { stock: { onHand: 22, held: 0, stockRevision: "5" } } }), opened = server.stored(), form = formOf(opened, "ar");
  const sell = () => { server.now.details.stock = { onHand: 21, held: 0, stockRevision: "6" }; };
  sell();
  const other = await saved(server, { ...form, sku: "A1" }, opened);
  assert.ok(other.ok);
  assert.deepEqual([server.writes(), other.form.count, server.now.details.stock!.onHand], [["details"], "21", 21], "the number on the screen follows and is not sent");

  const late = shop({ details: { stock: { onHand: 22, held: 0, stockRevision: "5" } } }), before = late.stored();
  late.now.details.stock = { onHand: 21, held: 0, stockRevision: "6" };
  const answer = refused(await saved(late, { ...form, count: "30" }, before));
  assert.deepEqual([answer.refusal, answer.fields, answer.form.count, late.now.details.stock.onHand], ["stock_changed", { count: "changed" }, "30", 21]);
  assert.match(errorWords("count", "changed", "en", answer.stored!.details.stock!.onHand), /21 now/);
  assert.ok((await saved(late, answer.form, answer.stored)).ok, "looked at, and saved again");
  assert.equal(late.now.details.stock.onHand, 30);
});

test("the same holds for the number of one combination", async () => {
  const line = (valueId: string, onHand: number): Combination => ({ id: "v-" + valueId, valueIds: [valueId], sku: null, priceMinor: 12000, originalPriceMinor: 12000, pictureId: null, onHand, held: 0, stockRevision: "2" });
  const server = shop({ details: { options: [{ id: colour }], combinations: [line(red, 22), line(blue, 9)], stock: null, revision: "4" } }), opened = server.stored();
  Object.assign(server.now.details.combinations[0]!, { onHand: 21, stockRevision: "3" });
  const form = formOf(opened, "ar"), second = (count: string) => ({ ...form, rows: form.rows.map((row, n) => n ? { ...row, count } : row) });
  const answer = await saved(server, second("8"), opened);
  assert.ok(answer.ok);
  assert.deepEqual(server.now.asked.find(one => one.name === "options")!.body.fields.combinations.map((one: Combination) => one.onHand), [undefined, 8]);
  assert.deepEqual([server.now.details.combinations.map(one => one.onHand), answer.form.rows.map(row => row.count)], [[21, 8], ["21", "8"]]);
  Object.assign(server.now.details.combinations[1]!, { onHand: 7, stockRevision: "9" });
  const late = refused(await saved(server, { ...answer.form, rows: answer.form.rows.map((row, n) => n ? { ...row, count: "50" } : row) }, answer.stored));
  assert.deepEqual([late.refusal, late.fields, server.now.details.combinations[1]!.onHand], ["stock_changed", { "rows.1.count": "changed" }, 7]);
});

test("a colleague's change is shown first and never overwritten unseen", async () => {
  const server = shop({ product: {} }), opened = server.stored();
  Object.assign(server.now.product!, { descriptionAr: "وصف الزميل", revision: "2" });
  const answer = refused(await saved(server, { ...formOf(opened, "ar"), name: "صحن" }, opened));
  assert.deepEqual([answer.refusal, answer.form.name, answer.form.description, server.now.product!.nameAr], ["stale", "صحن", "وصف الزميل", "كوب"]);
  assert.ok((await saved(server, answer.form, answer.stored)).ok);
  assert.deepEqual([server.now.product!.nameAr, server.now.product!.descriptionAr, server.now.product!.nameEn], ["صحن", "وصف الزميل", "Cup"]);

  const same = shop({ product: {} }), had = same.stored();
  Object.assign(same.now.product!, { nameAr: "صحن", revision: "2" });
  assert.ok((await saved(same, { ...formOf(had, "ar"), name: "صحن", sku: "A1" }, had)).ok, "the same change by somebody else is no conflict");
  const hidden = shop({ product: { status: "published" } }), seen = hidden.stored();
  Object.assign(hidden.now.product!, { status: "draft", revision: "2" });
  assert.equal(refused(await saved(hidden, { ...formOf(seen, "ar"), name: "صحن" }, seen, { publish: true })).refusal, "stale", "somebody took it out of the shop");
  assert.equal(hidden.now.product!.status, "draft");
});

test("pictures: the removed one goes first, then the whole order with the newest versions", async () => {
  const server = shop({ pictures: [picture(1, "4"), picture(2, "7")] }), opened = server.stored();
  const answer = await saved(server, { ...formOf(opened, "ar"), pictures: [picture(3), picture(2, "1")] }, opened);
  assert.ok(answer.ok);
  assert.deepEqual(server.writes(), ["remove", "pictures"]);
  assert.deepEqual(server.now.asked.find(one => one.name === "pictures")!.body.files, [{ id: picture(3).id, revision: "1" }, { id: picture(2).id, revision: "7" }]);
  const unread = { ...server.stored(), pictures: null };
  assert.equal(nextStep(formOf(unread, "ar"), unread, at), null, "pictures that could not be read are left alone");
  const limits = { mediaTypes: ["image/png"], maxBytes: 10, maxFiles: 8, minSide: 600 };
  assert.deepEqual([{ type: "image/png", size: 10 }, { type: "image/gif", size: 1 }, { type: "image/png", size: 11 }].map(file => pictureError(file, limits)), [null, "wrong_type", "too_large"]);
});

test("a request that never helps ends, and other refusals say what they are", async () => {
  const server = shop({ product: {} }), form = { ...formOf(server.stored(), "ar"), sku: "A1" };
  server.now.refuse = { name: "details", status: 409, body: { error: "stale" }, always: true };
  assert.equal(refused(await saved(server, form, server.stored())).refusal, "failed");
  assert.equal(server.writes().length, 2);
  for (const [status, error, refusal] of [[403, "denied", "denied"], [401, "signed_out", "signed_out"], [409, "other_account", "other_account"], [503, "unavailable", "failed"], [404, "missing", "missing"]] as const) {
    server.now.refuse = { name: "details", status, body: { error } };
    assert.equal(refused(await saved(server, form, server.stored())).refusal, refusal);
  }
  server.now.refuse = { name: "details", status: 200, body: "<html>Sign in to the hotel</html>" };
  assert.equal(refused(await saved(server, form, server.stored())).refusal, "unconfirmed", "a page of somebody else is not a saved product");
});

test("the form knows the server's rules before it asks", () => {
  assert.deepEqual(checkForm(empty, null), { name: "required", description: "required", price: "required" });
  assert.deepEqual(checkForm(cup, null), {});
  assert.deepEqual(checkForm({ ...cup, name: "x".repeat(201), original: "100", price: "120", count: "-1", sku: "y".repeat(65), sizes: { ...cup.sizes, weight: { text: "0", unit: "kg" }, width: { text: "101", unit: "m" } } }, null),
    { name: "too_long", original: "below_price", count: "invalid", sku: "too_long", weight: "invalid", width: "invalid" });
  const bad = { ...cup, price: "", hasOptions: true };
  assert.deepEqual(checkForm(bad, null), { options: "required", price: "required" });
  assert.deepEqual(checkForm(options(bad, [colour, []]), null), { "options.0": "required", price: "required" });
  const rows = options(bad, [colour, [red, blue]]);
  assert.deepEqual(checkForm({ ...rows, rows: rows.rows.map(row => ({ ...row, sku: "Same" })) }, null), { "rows.0.price": "required", "rows.1.price": "required", "rows.1.sku": "taken" });
  assert.deepEqual(checkForm({ ...cup, specs: [{ stored: null, attributeId: size, valueId: "", label: "", text: "" }] }, null), { "specs.0": "required" });
  const counted = shop({ details: { stock: { onHand: 5, held: 0, stockRevision: "2" } } }).stored();
  assert.deepEqual(checkForm({ ...formOf(counted, "ar"), count: "" }, counted), { count: "required" });
  assert.equal(oneLine("سطر\r\nسطر"), "سطر سطر");
});

test("every refusal of the server finds its box, its step and its words", () => {
  const step = (name: Step["name"]): Step => ({ name, address: "", method: "POST" });
  // The server names the Arabic word when neither language was written.
  assert.deepEqual(fieldsOf(step("edit"), { nameAr: "required", descriptionEn: "too_long", originalPriceMinor: "below_price" }), { name: "required", description: "too_long", original: "below_price" });
  assert.deepEqual(fieldsOf(step("options"), { "options.1": "missing", "combinations.2.sku": "taken", "combinations.0.onHand": "below_held", "combinations.1.valueIds": "missing", combinations: "too_many" }),
    { "options.1": "missing", "rows.2.sku": "taken", "rows.0.count": "below_held", "rows.1": "missing", options: "too_many" });
  assert.deepEqual(fieldsOf(step("details"), { weightGrams: "invalid", sku: "taken", "specifications.3.labelAr": "required", categoryId: "missing" }), { weight: "invalid", sku: "taken", "specs.3": "required", categoryId: "missing" });
  assert.deepEqual([fieldsOf(step("stock"), { "stock.0.onHand": "below_held" }), fieldsOf(step("pictures"), { files: "invalid" })], [{ count: "below_held" }, { pictures: "invalid" }]);
  assert.deepEqual(["name", "specs.3", "categoryId", "pictures", "price", "rows.2.sku", "options.1", "weight"].map(stepOf), [1, 1, 1, 2, 3, 3, 3, 4]);
  const refusals: Refusal[] = ["invalid", "denied", "missing", "stale", "archived", "used", "stock_changed", "pictures", "unconfirmed", "signed_out", "other_account", "failed"];
  const fields = ["name", "description", "price", "original", "count", "sku", "categoryId", "specs.0", "options.0", "rows.1", "rows.1.count", "weight"].flatMap(field => ["required", "invalid", "too_long", "too_many", "missing", "taken", "changed", "below_price", "below_held"].map(code => [field, code] as const));
  for (const words of [(page: "ar" | "en") => refusals.map(one => refusalWords(one, page)), (page: "ar" | "en") => fields.map(([field, code]) => errorWords(field, code, page))]) {
    for (const text of words("ar")) assert.match(text, /^[^A-Za-z]*[\u0600-\u06ff][^A-Za-z]*$/);
    for (const text of words("en")) assert.match(text, /^[^\u0600-\u06ff]*[A-Za-z][^\u0600-\u06ff]*$/);
  }
});

test("a new option is written in one language too, and the server takes it (one language)", () => {
  assert.deepEqual(termBody("نوع النسيج", ["كتان", "Silk"], "ar"), { kind: "attribute", forOptions: true, nameAr: "نوع النسيج", values: [{ nameAr: "كتان" }, { nameEn: "Silk" }] });
  assert.ok("fields" in validateTerm(termBody("نوع النسيج", ["كتان"], "ar")));
  const long = validateTerm(termBody("ن".repeat(201), ["ك".repeat(201)], "ar"));
  assert.ok("errors" in long);
  assert.deepEqual(termErrors(long.errors), { name: "too_long", "values.0": "too_long" });
  const none = validateTerm({ ...termBody("", [], "ar"), values: [{}] });
  assert.ok("errors" in none);
  assert.deepEqual(termErrors(none.errors), { name: "required", "values.0": "required" });
  assert.ok("fields" in validateTerm({ ...termBody("نوع النسيج", [], "ar"), nameEn: "Fabric", values: [{ nameAr: "كتان", nameEn: "Linen" }] }));
  assert.equal(pathName({ nameAr: "ساعات", nameEn: "Watches", path: [{ id: "t", nameAr: "إلكترونيات", nameEn: "" }] }, "en"), "إلكترونيات / Watches");
});

const theirs = { supplier: true };
const withMinimum = (server: Shop): Stored => ({ ...server.stored(), minimum: { ...server.now.minimum } });

test("a supplier's minimum order is saved before traders see the product, and only when it changed", async () => {
  const server = shop(), made = await saved(server, { ...cup, minimum: "٢٠" }, null, { ...theirs, publish: true });
  assert.ok(made.ok);
  assert.deepEqual(server.writes(), ["create", "minimum", "publish"]);
  const { address, body } = server.now.asked.find(one => one.name === "minimum")!;
  assert.deepEqual([address, body], ["/api/supplier/quotes/shop/minimums/p-1", { quantity: 20, revision: "0" }]);
  assert.ok((await saved(server, made.form, made.stored, { ...theirs, publish: true })).ok);
  assert.deepEqual(server.writes(), [], "nothing is sent twice");
  const none = await saved(server, { ...made.form, minimum: " " }, made.stored, { ...theirs, publish: true });
  assert.ok(none.ok);
  assert.deepEqual([server.writes(), server.now.minimum], [["minimum"], { quantity: 1, revision: "2" }], "an empty box takes it away");
  assert.deepEqual([20, 1].map(quantity => formOf({ ...server.stored(), minimum: { quantity, revision: "1" } }, "ar").minimum), ["20", ""]);
});

test("a colleague's minimum order is shown first, and a lost answer is not sent again", async () => {
  const server = shop({}), had = withMinimum(server), mine = { ...formOf(had, "ar"), minimum: "20" };
  server.now.first = { name: "minimum", does: () => { server.now.minimum = { quantity: 10, revision: "1" }; } };
  const answer = refused(await saved(server, mine, had, theirs));
  assert.deepEqual([answer.refusal, answer.form.minimum, answer.stored!.minimum, server.now.minimum.quantity], ["stale", "20", { quantity: 10, revision: "1" }, 10]);
  assert.ok((await saved(server, answer.form, answer.stored, theirs)).ok);
  assert.equal(server.now.minimum.quantity, 20, "after the person saw it, theirs counts");
  // Somebody who did not touch the box reads the new number and sends nothing back.
  const old = withMinimum(server);
  server.now.minimum = { quantity: 7, revision: "9" };
  server.now.first = { name: "edit", does: () => { server.now.product!.revision = "8"; } };
  const other = refused(await saved(server, { ...formOf(old, "ar"), name: "كوب كبير" }, old, theirs));
  assert.deepEqual([other.refusal, other.form.minimum, server.writes()], ["stale", "7", ["edit"]]);

  const next = withMinimum(server);
  server.now.lose = { name: "minimum", when: "after" };
  const lost = refused(await saved(server, { ...formOf(next, "ar"), minimum: "30" }, next, theirs));
  assert.deepEqual([lost.refusal, lost.lost!.name], ["unconfirmed", "minimum"]);
  assert.ok((await saved(server, lost.form, lost.stored, theirs, lost.lost)).ok);
  assert.deepEqual([server.writes(), server.now.minimum.quantity], [[], 30], "it came through, so it is not sent again");
});

test("a vendor's save never asks for a minimum order", async () => {
  const server = shop({}), had = server.stored();
  server.now.first = { name: "edit", does: () => { server.now.product!.revision = "8"; } };
  await saved(server, { ...formOf(had, "ar"), name: "كوب كبير" }, had, { publish: true });
  assert.ok(server.now.asked.some(one => one.name === "read"));
  assert.deepEqual(server.now.asked.filter(({ address }) => address.includes("minimum")), []);
});

test("a wrong minimum order is said at its box", () => {
  for (const text of ["0", "1.5", "-3", "many", "1000001"]) assert.deepEqual(checkForm({ ...cup, minimum: text }, null), { minimum: "invalid" }, text);
  for (const text of ["", " ", "1", "1,000,000", "٢٠"]) assert.deepEqual(checkForm({ ...cup, minimum: text }, null), {}, text);
  const asked = nextStep({ ...cup, minimum: "20" }, shop({}).stored(), { ...at, ...theirs })!;
  assert.deepEqual([asked.name, fieldsOf(asked, { quantity: "invalid" }), stepOf("minimum")], ["minimum", { minimum: "invalid" }, 3]);
  assert.match(errorWords("minimum", "invalid", "en"), /from 1 to 1,000,000/);
});

// ---------------------------------------------------------------- The screen as it is drawn

// A drawing shows the first moment only. For these tests a few of the form's first states can be chosen, on the way from the file.
let first: Record<string, unknown> = {};
Object.assign(globalThis, { firstOf: (name: string, otherwise: unknown) => first[name] ?? otherwise });
registerHooks({ load(url, context, next) {
  const loaded = next(url, context);
  if (!url.endsWith("/components/store/product-form.tsx")) return loaded;
  let count = 0;
  const source = loaded.source!.toString().replace(/const \[(step|box|creating|done|errors|open|said|sending), (\w+)\] = useState\(([^()]*)\);/g, (_, name, set, start) => { count++; return `const [${name}, ${set}] = useState(firstOf("${name}", ${start}));`; })
    // The option of step 3 whose values are shown.
    .replace("[open, setOpen] = useState(null), title", () => { count++; return '[open, setOpen] = useState(firstOf("option", null)), title'; })
    // `atWork` lends the form its own states and effects.
    .replace('import { useEffect, useLayoutEffect, useRef, useState } from "react";', () => { count++;
      return 'import * as React from "react"; const { useEffect, useLayoutEffect, useRef, useState } = new Proxy({}, { get: (_, name) => (...given) => (globalThis.lent ?? React)[name](...given) });'; });
  assert.equal(count, 10, "the first states of the form have other names now");
  return { ...loaded, source };
} });
const { ProductForm, ProductGone } = await component("store/product-form");

const term = (id: string, kind: Term["kind"], nameAr: string, nameEn: string, values: Term["values"] = []): Term => ({ id, kind, slug: id, status: "published", nameAr, nameEn, descriptionAr: "", descriptionEn: "",
  parentId: null, path: [], display: null, forOptions: kind === "attribute", pictureId: null, bannerId: null, website: null, values, createdAt: "2026-01-01T00:00:00Z", revision: "1" });
const value = (id: string, nameAr: string, nameEn: string, colour: string | null = null) => ({ id, slug: id, nameAr, nameEn, colour });
const terms = {
  categories: [term("t-c", "category", "أكواب", "Cups")], brands: [term("t-b", "brand", "دار الخزف", "Clay House")],
  attributes: [term(colour, "attribute", "اللون", "Colour", [value(red, "أحمر", "Red", "#c00000"), value(blue, "أزرق", "Blue", "#0000c0")]), term(size, "attribute", "المقاس", "Size", [value(small, "صغير", "Small"), value(large, "كبير", "Large")])],
};
const limits = { mediaTypes: ["image/jpeg", "image/png"], maxBytes: 10 * 1024 * 1024, maxFiles: 8, minSide: 600 };
const line = (n: number, valueIds: string[], onHand: number): Combination => ({ id: "v-" + n, valueIds, sku: "CUP-" + n, priceMinor: 12000, originalPriceMinor: 15000, pictureId: null, onHand, held: 0, stockRevision: "1" });
const withLines = (product: Partial<Product> = {}, more: Partial<Details> = {}) => shop({ product: { originalPriceMinor: 15000, ...product }, pictures: [picture(1), picture(2)],
  details: { options: [{ id: colour }], combinations: [line(1, [red], 3), line(2, [blue], 4)], stock: null, categoryId: "t-c", brandId: "t-b", weightGrams: 250, ...more } }).stored();
const everything = { publish: true, stock: true, terms: true };
/** What a supplier's page gives, and a product of theirs. */
const supplier = { base: "/supplier/products" };
const withLeast = (quantity: number): Stored => ({ ...withLines(), minimum: { quantity, revision: "2" } });
function draw(lang: "ar" | "en", stored: Stored | null, now: Record<string, unknown> = {}, more = {}) {
  first = now;
  try { return renderToStaticMarkup(createElement(ProductForm, { lang, owner: "me", store: "shop", stored, terms, rights: everything, ...more })); } finally { first = {}; }
}
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const moments = (): [string, Stored | null, Record<string, unknown>, object?][] => {
  const wrong = { name: "required", description: "too_long", brandId: "missing", categoryId: "missing", "specs.0": "required", pictures: "invalid", price: "required", original: "below_price", count: "changed", sku: "taken", options: "required",
    "options.0": "required", "rows.0": "missing", "rows.0.sku": "taken", "rows.0.price": "invalid", "rows.1.count": "changed", length: "invalid", weight: "invalid" };
  const specified = withLines({}, { specifications: [{ groupAr: null, groupEn: null, attributeId: colour, valueId: red, labelAr: null, labelEn: null, textAr: null, textEn: null, yes: null },
    { groupAr: null, groupEn: null, attributeId: null, valueId: null, labelAr: "الخامة", labelEn: "Material", textAr: "خزف", textEn: "Clay", yes: null }, { groupAr: null, groupEn: null, attributeId: null, valueId: null, labelAr: "يدوي", labelEn: "Handmade", textAr: null, textEn: null, yes: true }] });
  const open = { open: true, limits, files: [] };
  return [1, 2, 3, 4].flatMap(step => [["new " + step, null, { step }], ["stored " + step, specified, { step }], ["wrong " + step, specified, { step, errors: wrong }], ["live " + step, withLines({ status: "published" }), { step }],
    ["no rights " + step, withLines(), { step }, { terms: null, rights: { publish: false, stock: false, terms: false } }]] as [string, Stored | null, Record<string, unknown>, object?][])
    .concat([["pictures", withLines(), { step: 2, box: open }], ["no pictures", null, { step: 2, box: { ...open, open: false } }], ["pictures failed", null, { step: 2, box: "failed" }],
      ["supplier", withLeast(20), { step: 3 }, supplier], ["wrong supplier", withLeast(20), { step: 3, errors: { minimum: "invalid" } }, supplier],
      ["an option is open", withLines(), { step: 3, option: colour }], ["no answer", withLines(), { step: 3, open: { step: {}, publish: true } }], ["new option", withLines(), { step: 3, creating: true }],
      ["published", withLines(), { step: 4, done: { ...withLines().product, status: "published" } }], ["waiting", withLines(), { step: 4, done: { ...withLines().product, status: "waiting" } }]]);
};

test("every step is drawn in one language, and every label and message finds its box", () => {
  for (const lang of ["ar", "en"] as const) for (const [name, stored, now, more] of moments()) {
    const html = draw(lang, stored, now, more), at = `${name}, ${lang}: `, ids = [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id!);
    assert.equal(new Set(ids).size, ids.length, at + "an id is there twice: " + ids.filter((id, n) => ids.indexOf(id) !== n));
    for (const [, kind, list] of html.matchAll(/ (for|aria-describedby|aria-labelledby|aria-controls)="([^"]+)"/g)) for (const id of list!.split(" ")) assert.ok(ids.includes(id), `${at}${kind} ${id} finds nothing`);
    assert.doesNotMatch(html, /MISSING-|undefined|NaN|\[object/, at + "a style or a word is missing");
    // The one place that shows the other language: the name that stays there.
    const words = textOf(html.replace(/<p id="name-stays".*?<\/p>/s, "")).replace(/SKU|JPG|PNG|CUP-\d/g, "");
    if (lang === "ar") assert.doesNotMatch(words, /[A-Za-z]{2,}/, at + "words of the other language"); else assert.doesNotMatch(words, /[\u0600-\u06ff]/, at + "words of the other language");
  }
});

test("a new product goes step by step, a stored one is open at every step", () => {
  const steps = (html: string) => /<ol.*?<\/ol>/s.exec(html)![0];
  assert.doesNotMatch(steps(draw("en", null)), /<button/);
  assert.equal(steps(draw("en", withLines())).match(/<button/g)!.length, 3);
  const buttons = (stored: Stored | null, step: number, more = {}) => [.../<div class="buttons">(.*?)<\/div>/s.exec(draw("en", stored, { step }, more))![1]!.matchAll(/<button.*?<\/button>/gs)].map(([one]) => textOf(one).trim());
  assert.deepEqual([1, 2, 4].map(step => buttons(null, step)), [["Save as draft", "Next"], ["Save as draft", "Back", "Next"], ["Save as draft", "Back", "Publish product"]]);
  assert.deepEqual([1, 4].map(step => buttons(withLines({ status: "published" }), step)), [["Save changes", "Next"], ["Back", "Save changes"]], "one button saves at the last step");
  const reader = { rights: { publish: false, stock: true, terms: true } };
  assert.deepEqual(buttons(null, 4, reader), ["Back", "Save"], "without the right nothing offers to publish");
  assert.doesNotMatch(draw("en", null, { step: 4 }, reader), /type="radio"/);
  const lost = draw("en", withLines(), { step: 3, open: { step: {}, publish: true } });
  assert.match(lost, /<fieldset class="fields" disabled="">/, "nothing may change while an answer is missing");
  assert.deepEqual([.../<div class="buttons">(.*?)<\/div>/s.exec(lost)![1]!.matchAll(/<button.*?<\/button>/gs)].map(([one]) => textOf(one).trim()), ["Check and go on"]);
});

test("options: a line for each combination, and one number for all of them", () => {
  const html = draw("en", withLines(), { step: 3 }), lines = /<tbody.*?<\/tbody>/s.exec(html)![0];
  assert.deepEqual([...lines.matchAll(/aria-label="(SKU|Price in riyals|Quantity): ([^"]+)"/g)].map(([, box, name]) => box + " " + name), ["SKU Red", "Price in riyals Red", "Quantity Red", "SKU Blue", "Price in riyals Blue", "Quantity Blue"]);
  assert.match(html, /Available quantity<\/p><p class="fixed">7</);
  assert.doesNotMatch(html, /id="count"/, "the sum is not written by hand");
  const counted = draw("en", withLines(), { step: 3 }, { rights: { ...everything, stock: false } });
  assert.doesNotMatch(counted, /aria-label="Quantity: /);
  assert.match(textOf(counted), /You do not have the right to change the quantity/);
  assert.match(draw("en", null, { step: 3 }), /id="count"/);
  const values = /<fieldset class="values">.*?<\/fieldset>/s.exec(draw("en", withLines(), { step: 3, option: colour }))![0];
  assert.equal(values.match(/checked=""/g)!.length, 2);
});

test("the preview says only what the form says", () => {
  const preview = (html: string) => textOf(/<aside.*<\/aside>/s.exec(html)![0]).trim();
  assert.equal(preview(draw("en", null)), "Product preview No images yet - Product name The description appears here. Category - Brand - SKU - Available quantity - Product weight -");
  assert.equal(preview(draw("en", withLines())), "Product preview 120 SAR Before the discount: 150 SAR Cup A cup Category Cups Brand Clay House SKU - Available quantity 7 pieces Product weight 0.25 kg");
});

test("a picture that no product has is deleted in the name of the store", async () => {
  const asked: string[] = [];
  const answer = await deleteDraft("u-1", "shop", picture(3), async address => { asked.push(String(address)); return Response.json({ result: null }); });
  assert.deepEqual([answer.ok, asked], [true, [`/api/files/${picture(3).id}?revision=1&as=shop`]]);
});

test("pictures: the first is the main one, and a closed box offers no upload", () => {
  const part = (now: object, stored: Stored | null = withLines()) => /<section[^>]*aria-labelledby="step-title-2".*?<\/section>/s.exec(draw("en", stored, { step: 2, ...now }))![0];
  const open = part({ box: { open: true, limits, files: [] } });
  assert.match(open, /type="file"/);
  assert.match(textOf(open), /at least 600 × 600 pixels\. Size: up to 10 MB\. Format: JPG or PNG\. At most 8 images .*Main image 2 Make main Add image/);
  for (const [box, words] of [[{ open: false, limits, files: [] }, /cannot be uploaded yet/], ["failed", /could not be loaded.*Try again/], ["loading", /Loading/]] as const) {
    const html = part({ box }, null);
    assert.doesNotMatch(html, /type="file"/);
    assert.match(textOf(html), words);
  }
});

test("after publishing the person reads what really happened", () => {
  const told = (status: Product["status"]) => /<dialog.*<\/dialog>/s.exec(draw("en", withLines(), { step: 4, done: { ...withLines().product, status } }))![0];
  assert.match(textOf(told("published")), /Product published successfully/);
  assert.match(told("published"), /href="\/product\/cup"/);
  assert.match(textOf(told("waiting")), /sent to Souqak.*checks it first/);
  assert.doesNotMatch(told("waiting"), /\/product\/cup/, "it is not in the shop yet");
  assert.match(textOf(renderToStaticMarkup(createElement(ProductGone, { lang: "en", store: "shop", why: "archived" }))), /archived, so it cannot be changed/);
});

test("only a supplier's form has the box for the minimum order", () => {
  for (const [lang, label] of [["ar", "الحد الأدنى للطلب (اختياري)"], ["en", "Minimum order (optional)"]] as const) {
    const html = draw(lang, withLeast(20), { step: 3 }, supplier);
    assert.match(html, /<input id="minimum"[^>]* value="20"/);
    assert.ok(textOf(html).includes(label));
    assert.match(draw(lang, null, { step: 3 }, supplier), /<input id="minimum"[^>]* value=""/);
    const vendor = draw(lang, withLeast(20), { step: 3 });
    assert.ok(!vendor.includes('id="minimum"') && !textOf(vendor).includes(label), "not in a vendor's form");
  }
});

test("a supplier's form leads back to the supplier's list and speaks of traders", () => {
  const html = draw("en", withLines(), { step: 4, done: { ...withLines().product, status: "published" } }, supplier);
  assert.doesNotMatch(html, /\/vendor\/products|href="\/product\/|available to customers/);
  for (const address of ["/supplier/products?store=shop", "/supplier/products/new?store=shop"]) assert.ok(html.includes(`href="${address}"`), address);
  assert.match(textOf(html), /Traders can see the product now/);
  assert.match(renderToStaticMarkup(createElement(ProductGone, { lang: "en", store: "shop", why: "missing", ...supplier })), /href="\/supplier\/products\?store=shop"/);
});

test("after an ordinary save a supplier reads about traders, and a vendor about customers", () => {
  for (const [saved, was, traders, customers] of [["published", true, "The changes are saved, and traders see them now.", "The changes are saved, and customers see them now."],
    ["waiting", true, "The changes are saved. Souqak checks the product before traders see it.", "The changes are saved. Souqak checks the product before customers see it."],
    ["draft", true, "The product is saved as a draft, and traders no longer see it.", "The product is saved as a draft, and customers no longer see it."],
    ["draft", false, "The draft is saved. Traders do not see it before you publish it.", "The draft is saved. Customers do not see it before you publish it."]] as const) {
    const told = (lang: "ar" | "en", more?: object) => textOf(/<p [^>]*class="said"[^>]*>.*?<\/p>/s.exec(draw(lang, withLines(), { step: 4, said: { refusal: null, saved, was } }, more))![0]).trim();
    assert.deepEqual([told("en", supplier), told("en")], [traders, customers]);
    for (const [words, right, wrong] of [[told("ar", supplier), /تجار/, /عملاء/], [told("ar"), /عملاء/, /تجار/]] as const) { assert.match(words, right); assert.doesNotMatch(words, wrong); }
  }
});

test("the form asks for the weight, and the server gets it in grams", () => {
  for (const [lang, label, units] of [["ar", "الوزن", ["كجم", "جم"]], ["en", "Weight", ["kg", "g"]]] as const) {
    const box = /<label for="weight">.*?<\/select>/s.exec(draw(lang, withLines(), { step: 4 }))?.[0] ?? "";
    assert.match(box, /<input id="weight"[^>]* value="0.25"/);
    assert.ok(textOf(box).trim().startsWith(label));
    assert.deepEqual([...box.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map(([, one]) => one), units);
  }
  const { stored } = shop({}), had = stored(), step = nextStep({ ...formOf(had, "ar"), sizes: { ...empty.sizes, weight: { text: "1.5", unit: "kg" } } }, had, at)!;
  assert.deepEqual([step.name, step.body!.fields], ["details", { weightGrams: 1500 }]);
  assert.ok(!("errors" in validateDetails(step.body!.fields)));
});

// ---------------------------------------------------------------- The early code review: F1, F3, F4, F5, N2

/** Red and blue at these prices, in riyals. */
const priced = (...prices: number[]) => ({ options: [{ id: colour }], combinations: prices.map((price, n): Combination => ({ ...line(n, [[red, blue][n]!], 3), sku: null, priceMinor: price * 100, originalPriceMinor: price * 100 })), stock: null });

test("a price that is typed key by key never takes a combination with its own price along", () => {
  const stored = shop({ product: { priceMinor: 2000, originalPriceMinor: 2000 }, details: priced(20, 25) }).stored(), type = (form: Form, field: "price" | "original", ...texts: string[]) => texts.reduce((now, text) => withPrice(now, field, text), form);
  const prices = (form: Form) => form.rows.map(row => row.price);
  const up = type(formOf(stored, "ar"), "price", "2", "25", "250");
  assert.deepEqual(prices(up), ["250", "25"], "on the way to 250 the box says 25");
  assert.deepEqual(prices(type(up, "price", "25", "2", "20")), ["20", "25"], "and on the way back");
  assert.deepEqual(prices(type(withRow(up, 1, { price: "250" }), "price", "3")), ["3", "3"], "with the product's price in its box it follows again");
  const cheap = withRow({ ...up, original: "" }, 1, { original: "30" });
  assert.deepEqual(type(cheap, "original", "3", "30", "300").rows.map(row => row.original), ["300", "30"], "the same for the price before the discount");
});

test("a colleague's price, specification and picture are shown after a clash, and the next save keeps them", async () => {
  // Both languages: the server asks for them until T2.8.
  const spec = (labelAr: string, textAr: string) => ({ groupAr: null, groupEn: null, attributeId: null, valueId: null, labelAr, labelEn: "Name", textAr, textEn: "Text", yes: null });
  const server = shop({ product: { priceMinor: 2500, originalPriceMinor: 2500 }, pictures: [picture(1), picture(2)], details: { ...priced(25, 26), specifications: [spec("الخامة", "خزف"), spec("اللمعة", "مطفي")], revision: "4" } });
  const had = server.stored(), form = withRow(formOf(had, "ar"), 1, { price: "40" });
  const mine = { ...form, specs: form.specs.map((one, n) => n ? { ...one, text: "لامع" } : one), pictures: [form.pictures![1]!, form.pictures![0]!] };
  Object.assign(server.now.details, { combinations: server.now.details.combinations.map((one, n) => n ? one : { ...one, priceMinor: 3000, originalPriceMinor: 3000 }), specifications: [spec("الخامة", "زجاج"), spec("اللمعة", "مطفي")], revision: "5" });
  Object.assign(server.now.product!, { priceMinor: 2600, originalPriceMinor: 2600, revision: "3" });
  server.now.pictures.push(picture(3));
  const shown = refused(await saved(server, mine, had));
  assert.deepEqual([shown.refusal, shown.form.rows.map(row => row.price), shown.form.specs.map(one => one.text), shown.form.pictures!.map(one => one.name)], ["stale", ["30", "40"], ["زجاج", "لامع"], ["2.png", "1.png", "3.png"]]);
  assert.ok((await saved(server, shown.form, shown.stored)).ok);
  assert.deepEqual([server.now.details.combinations.map(one => one.priceMinor), server.now.details.specifications.map(one => one.textAr), server.now.pictures.map(one => one.id)],
    [[3000, 4000], ["زجاج", "لامع"], [2, 1, 3].map(n => picture(n).id)]);
});

test("a whole option that a colleague adds stays, with the price that I wrote", async () => {
  const server = shop({ product: { priceMinor: 2500, originalPriceMinor: 2500 }, details: { ...priced(25, 26), revision: "4" } }), had = server.stored(), [one, two] = server.now.details.combinations;
  Object.assign(server.now.details, { options: [{ id: colour }, { id: size }], combinations: [one!, two!].flatMap(old => [small, large].map(id => ({ ...old, id: old.id + id, valueIds: [...old.valueIds, id] }))), revision: "5" });
  const shown = refused(await saved(server, withRow(formOf(had, "ar"), 1, { price: "40" }), had));
  assert.deepEqual([shown.form.options.length, shown.form.rows.map(row => row.price)], [2, ["25", "25", "40", "40"]]);
});

test("when both change a different whole option, the page says that the colleague's change is not shown and will be lost", async () => {
  type Chosen = [string, string[]][];
  const colours: Chosen[number] = [colour, [red, blue]], measures: Chosen[number] = [size, [small, large]], shapes: Chosen[number] = [shape, [round]];
  const kept = (chosen: Chosen, priceMinor = 12000) => ({ options: chosen.map(([id]) => ({ id })), stock: chosen.length ? null : { onHand: 3, held: 0, stockRevision: "1" },
    combinations: chosen.length ? chosen.reduce<string[][]>((lists, [, ids]) => lists.flatMap(list => ids.map(id => [...list, id])), [[]]).map((valueIds, n) => ({ ...line(n, valueIds, 3), priceMinor })) : [] });
  /** My options, the ones we both started with, and the colleague's. */
  async function clash(mine: Chosen, was: Chosen, theirs: Chosen) {
    const server = shop({ details: { ...kept(was), revision: "4" } }), had = server.stored(), form = { ...formOf(had, "ar"), name: "كوب كبير" };
    Object.assign(server.now.details, kept(theirs, 13000), { revision: "5" });
    server.now.product!.revision = "3";
    const { refusal, form: after, stored } = refused(await saved(server, mine.length ? options(form, ...mine) : { ...form, hasOptions: false }, had));
    const told = (lang: "ar" | "en") => textOf(draw(lang, stored, { step: 3, said: { refusal } }));
    return { server, after, stored, ids: after.hasOptions ? after.options.map(one => one.id) : [], ar: told("ar"), en: told("en") };
  }
  const ids = (chosen: Chosen) => chosen.map(([id]) => id);
  for (const [name, mine, was, theirs] of [["both add one", [colours, shapes], [colours], [colours, measures]], ["I take one out, they add one", [], [colours], [colours, measures]],
    ["I add one, they take one out", [colours, shapes], [colours], []], ["both take one out", [colours], [colours, measures], [measures]]] as [string, Chosen, Chosen, Chosen][]) {
    const shown = await clash(mine, was, theirs);
    assert.deepEqual(shown.ids, ids(mine), name + ": mine stay on the page");
    assert.match(shown.en, /That change is not shown here, and it will be lost if you save again\./, name);
    assert.match(shown.ar, /لا يظهر هذا التغيير هنا، وسيُفقد إذا حفظت مرة أخرى\./, name);
    assert.doesNotMatch(shown.en + shown.ar, /Their changes are here now|تظهر تغييراته هنا الآن/, name);
    assert.ok((await saved(shown.server, shown.after, shown.stored)).ok, name);
    assert.deepEqual(shown.server.now.details.options.map(one => one.id), ids(mine), name + ": the next save puts mine in the place of theirs");
  }
  for (const [name, mine] of [["only they add one", [colours]], ["both add the same one", [colours, measures]]] as [string, Chosen][]) {
    const shown = await clash(mine, [colours], [colours, measures]);
    assert.deepEqual(shown.ids, [colour, size], name + ": theirs is on the page");
    assert.match(shown.en, /Their changes are here now/, name);
    assert.doesNotMatch(shown.en, /will be lost/, name);
  }
});

test("a picture that failed the scan says so after the save, and one that is gone leaves the form", async () => {
  const server = shop({ pictures: [picture(1)] }), had = server.stored(), form = { ...formOf(had, "ar"), pictures: [picture(1), { ...picture(3), scan: "waiting" as const }] };
  server.now.drafts = [{ ...picture(3), scan: "refused" }];
  // As the server says it (lib/server/files.ts): a code of its own, and no field.
  server.now.refuse = { name: "pictures", status: 409, body: { error: "refused" } };
  const stopped = refused(await saved(server, form, had));
  assert.deepEqual([stopped.refusal, stopped.fields, stopped.form.pictures!.map(one => one.scan)], ["invalid", { pictures: "refused" }, ["clean", "refused"]]);
  server.now.drafts = [];
  server.now.refuse = { name: "pictures", status: 404, body: { error: "missing" } };
  const gone = refused(await saved(server, form, had));
  assert.deepEqual([gone.refusal, gone.form.pictures!.map(one => one.name)], ["pictures", ["1.png"]], "the product is still there");
  assert.ok((await saved(server, gone.form, gone.stored)).ok, "trying again helps");
});

test("without the right to publish a published product is closed, and the page says why", () => {
  const live = withLines({ status: "published" }), counted = shop({ product: { status: "published" }, details: { stock: { onHand: 5, held: 2, stockRevision: "2" } } }).stored(), rights = { publish: false, stock: true, terms: true };
  const html = draw("en", live, { step: 1 }, { rights });
  assert.match(textOf(html), /This product is published\. You do not have the right to publish, so you cannot change it\. Ask a colleague/);
  assert.match(html, /<fieldset class="fields" disabled="">/);
  assert.match(html, /data-first="" aria-disabled="true"/, "the button stays, greyed");
  const stock = draw("en", counted, { step: 3 }, { rights });
  assert.match(textOf(stock), /The open boxes in the step/);
  assert.match(stock, /<fieldset class="fields"><legend/, "the number in stock needs no right to publish");
  assert.match(stock, /<fieldset class="fields" role="presentation" disabled=""><section[^>]*aria-labelledby="step-title-3"/);
  assert.match(stock, /<input id="sku"[^>]* disabled=""/);
  assert.doesNotMatch(stock, /<input id="count"[^>]* disabled/);
  assert.doesNotMatch(draw("en", live, { step: 1 }) + draw("en", withLines(), { step: 1 }, { rights }), /id="closed"/, "not with the right, and not for a draft");
});

test("a combination's own price before the discount can be seen and changed", () => {
  const own = withLines(), label = "Price before discount in riyals: Red";
  own.details.combinations[0]!.originalPriceMinor = 18000;
  assert.ok(draw("en", own, { step: 3 }).includes(label) && !draw("en", withLines(), { step: 3 }).includes(label), "only when one has its own");
  const form = formOf(own, "ar"), wrong = withRow(form, 0, { original: "100" });
  assert.deepEqual([checkForm(form, own), checkForm(wrong, own)], [{}, { "rows.0.original": "below_price" }]);
});

test("a supplier's form says traders in every other place too, and a vendor's says customers", () => {
  const held = shop({ details: { stock: { onHand: 5, held: 2, stockRevision: "2" } } }).stored();
  for (const [step, ar, en] of [[1, "ليسهل على التاجر الشراء", "easy for traders to buy"], [3, "محجوزة لطلبات التجار", "Traders have reserved 2 pieces of them"], [3, "حجز التجار أكثر من هذه الكمية", "Traders have reserved more than this"],
    [4, "حدد هل يظهر المنتج للتجار", "Choose whether traders see the product"], [4, "ولا يظهر للتجار", "and traders do not see it"]] as const) for (const [lang, words] of [["ar", ar], ["en", en]] as const) {
    const now = { step, errors: { count: "below_held" } }, theirs = textOf(draw(lang, held, now, supplier)), vendor = textOf(draw(lang, held, now));
    assert.ok(theirs.includes(words) && !vendor.includes(words), lang + ": " + words);
    assert.doesNotMatch(theirs, /عميل|عملاء|customer/i);
  }
});

// ---------------------------------------------------------------- The form at work, without a browser: N3

/** The form's own code: its states stay, its effects run, and its parts are found in what it returns. The parts themselves are not drawn. */
function atWork(t: TestContext, server: Shop, stored: Stored | null) {
  const nothing = () => {}, browser = { addEventListener: nothing, requestAnimationFrame: nothing, history: { replaceState: nothing }, document: { documentElement: { dataset: {} } } };
  Object.assign(globalThis, browser);
  t.after(() => { for (const name of Object.keys(browser)) Reflect.deleteProperty(globalThis, name); });
  t.mock.method(globalThis, "fetch", server.send);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const kept: any[] = [];
  let at = 0, waiting: (() => void)[] = [];
  const useEffect = (work: () => void, on: unknown[]) => { const n = at++; if (!kept[n] || on.some((one, i) => one !== kept[n][i])) waiting.push(work); kept[n] = on; };
  const lent = { useEffect, useLayoutEffect: useEffect, useRef: (current: unknown) => kept[at++] ??= { current }, useState: (start: unknown) => {
    const n = at++;
    if (!(n in kept)) kept[n] = typeof start === "function" ? start() : start;
    return [kept[n], (next: unknown) => { kept[n] = typeof next === "function" ? next(kept[n]) : next; }];
  } };
  function look(): any {
    for (;;) {
      at = 0;
      Object.assign(globalThis, { lent });
      const page = ProductForm({ lang: "en", owner: "me", store: "shop", stored, terms, rights: everything }), effects = waiting;
      Reflect.deleteProperty(globalThis, "lent");
      if (!effects.length) return page;
      waiting = [];
      for (const work of effects) work();
    }
  }
  const all = (one: any): any[] => Array.isArray(one) ? one.flatMap(all) : one?.props ? [one, ...all(one.props.children)] : one == null || typeof one === "boolean" ? [] : [String(one)];
  const words = (one: any = look()) => all(one).filter(part => typeof part === "string").join("");
  async function until(what: string, ready: () => boolean) {
    for (let n = 0; !ready(); n++) { assert.ok(n < 500, "never came: " + what); await new Promise(done => setImmediate(done)); }
  }
  return { words, until, part: (name: string) => all(look()).find(one => one.type?.name === name)!.props,
    press: (name: string) => { const button = all(look()).find(one => one.type === "button" && words(one) === name); assert.ok(button && !button.props["aria-disabled"], "no button " + name); button.props.onClick(); } };
}

test("pictures from an earlier form wait until they are on the screen, and none is saved unseen", async t => {
  const server = shop(), saved = "The draft is saved.", line = /uploaded earlier and never saved with a product/;
  server.now.drafts = [picture(7)];
  const form = atWork(t, server, null), names = () => form.part("ProductPictures").files.map((one: Picture) => one.name);
  await form.until("the pictures", () => form.part("ProductPictures").box !== "loading");
  form.part("Basics").edit({ name: "كوب", description: "كوب من الخزف", price: "120" });
  form.press("Save as draft");
  await form.until(saved, () => form.words().includes(saved));
  assert.deepEqual([server.writes(), names()], [["create"], []], "the person never saw them");
  form.press("2Images");
  assert.deepEqual([names(), line.test(form.words())], [["7.png"], true], "now they are here, and the page says where they come from");
  form.press("Save as draft");
  await form.until(saved, () => form.words().includes(saved));
  assert.deepEqual([server.writes(), server.now.pictures.map(one => one.id), line.test(form.words())], [["create", "pictures"], [picture(7).id], false]);
});
