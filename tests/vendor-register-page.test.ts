// The pages of registering (V002, V006, V007) and of the documents (V008), run with their state but without a browser:
// where each kind of business goes on, and what happens to a picture that is still on its way.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import type { Kind } from "../lib/vendor-register.ts";
import { chooseAgainPage, openKinds } from "../lib/vendor-register.ts";
import { browser, show, type Sent } from "./fixtures/alive.ts";
import { component } from "./fixtures/draw.ts";

// The frame and the fields of a step (register-steps.tsx) have tests of their own. Here only what is given to them counts.
const frame = "data:text/javascript," + encodeURIComponent(`import { createElement as make } from ${JSON.stringify(import.meta.resolve("react"))};
  export const StepPage = ({ children }) => make("main", null, children), Pair = StepPage, Forward = ({ children }) => make("span", null, children);
  export const Card = ({ title, lead, onSubmit, children }) => make("form", { onSubmit }, make("h1", null, title), make("p", null, lead), children);
  export const Press = ({ busy, soft, end, ...rest }) => make("button", { ...rest, "aria-disabled": busy || undefined });
  export const Onward = ({ soft, ...rest }) => make("a", rest), Trouble = ({ children }) => make("div", { role: "alert" }, children), Links = ({ children }) => make("p", null, children);
  export const TextField = ({ label, note, error, ...rest }) => make("label", null, label, make("input", rest), error ?? note);
  export const SelectField = ({ label, error, children, ...rest }) => make("label", null, label, make("select", rest, children), error);`);
registerHooks({ resolve: (specifier, context, next) => specifier === "./register-steps" ? { shortCircuit: true, url: frame } : next(specifier, context) });
const { ActivityStep, AddressStep, KindChoice, StoreStep } = await component("store/vendor-register");
const { ApplyAgain, VendorDocuments } = await component("store/vendor-documents");

const others = { supplier: "/supplier/start", factory: "/factory/start", investor: "/investor/start" } as const;
const result = (value: unknown) => Response.json({ result: value }), refusal = (error: string, status = 409) => Response.json({ error }, { status });
const signIn = (page: string) => "/sign-in?next=" + encodeURIComponent(page);

test("the documents panel works from the page it stands on, and without one it is the vendor's as before", async () => {
  const file = { id: "d-1", name: "licence.pdf", mediaType: "application/pdf", bytes: 2048, scan: "clean", revision: "1" };
  const server = ({ address, method }: Sent) => result(method === "POST" ? { revision: "8", status: "submitted" }
    : { files: address.endsWith("/app-1") ? [file] : [], limits: { mediaTypes: ["application/pdf"], maxBytes: 5_000_000, maxTotalBytes: null }, open: true });
  for (const own of [undefined, ...Object.values(others)]) {
    const page = own ?? "/vendor/documents", props = { lang: "en", account: "a-1", own };
    const papers = { ...props, application: { id: "app-1", revision: "7", reason: null } }, again = { ...props, reason: "Blurred scan" };
    for (const [part, given, press, words] of [[VendorDocuments, papers, "Send request", "العودة إلى الرئيسية"], [ApplyAgain, again, "Start a new application", "العودة إلى الرئيسية"]] as const) {
      const { went } = browser(server), here = await show(part, given);
      // On the page of the application there is no other home to go back to. A vendor's draft has the way back to the choice.
      assert.deepEqual(here.all("a").filter(({ props }) => !props.download).map(({ props }) => props.href), own ? [] : part === VendorDocuments ? ["/vendor/start", chooseAgainPage] : ["/vendor/start"], `${page}: ${press}`);
      assert.equal((await show(part, { ...given, lang: "ar" })).text().includes(words), !own);
      await here.act(() => here.button(press).props.onClick());
      assert.deepEqual(went, [!own && part === VendorDocuments ? "/vendor/register/sent" : page], press);
    }
    browser(server);
    assert.equal((await show(VendorDocuments, { ...papers, application: { ...papers.application, reason: "Blurred scan" } })).all("a").some(({ props }) => props.href === chooseAgainPage), false, "staff asked for more, so the kind stays");
    // Whoever has to sign in first comes back to the same page.
    const out = browser(() => refusal("signed_out", 401));
    await show(VendorDocuments, papers);
    const asked = await show(ApplyAgain, again);
    await asked.act(() => asked.button("Start a new application").props.onClick());
    assert.deepEqual(out.went, [signIn(page), signIn(page)]);
  }
});

test("all four kinds of business can be chosen, and the merchant is chosen first", async () => {
  for (const lang of ["ar", "en"]) for (const [value, end] of [["investor", "/vendor/register/account?kind=investor"], ["vendor", "/vendor/register/account?kind=vendor"],
    ["customer", "/register"], ["supplier", "/vendor/register/account?kind=supplier"], ["factory", "/vendor/register/account?kind=factory"]]) {
    const { went } = browser(() => refusal("not asked")), page = await show(KindChoice, { lang, kinds: openKinds }), choices = () => page.all("input").map(({ props }) => [props.value, props.checked]);
    assert.deepEqual(choices(), [["investor", false], ["vendor", true], ["customer", false], ["supplier", false], ["factory", false]]);
    await page.act(() => page.one("input", ({ props }) => props.value === value).props.onChange());
    assert.deepEqual(choices().filter(([, checked]) => checked), [[value, true]]);
    await page.act(() => page.one("form").props.onSubmit({ preventDefault() {} }));
    assert.deepEqual(went, [end]);
  }
});

test("whoever chooses again finds their own kind marked and named, never the merchant without a word", async () => {
  const named = { investor: ["كمستثمر", "as an investor"], vendor: ["كتاجر", "as a merchant"], supplier: ["كمورّد", "as a supplier"], factory: ["كمصنع", "as a factory"] };
  for (const [n, lang] of ["ar", "en"].entries()) for (const kind of openKinds) {
    const choice = async () => { const { went } = browser(() => refusal("not asked")); return { went, page: await show(KindChoice, { lang, kinds: openKinds, own: kind }) }; };
    const same = await choice(), marked = () => same.page.all("input").filter(({ props }) => props.checked).map(({ props }) => props.value), lead = same.page.words(same.page.one("p"));
    assert.deepEqual(marked(), [kind]);
    assert.ok(lead.startsWith(["أنت تسجّل ", "You are registering "][n]! + named[kind][n] + "."), lead);
    await same.page.act(() => same.page.one("form").props.onSubmit({ preventDefault() {} }));
    assert.deepEqual(same.went, ["/vendor/register"], "the same kind: on where they stopped");
    for (const other of openKinds.filter(one => one !== kind)) {
      const { went, page } = await choice();
      await page.act(() => page.one("input", ({ props }) => props.value === other).props.onChange());
      await page.act(() => page.one("form").props.onSubmit({ preventDefault() {} }));
      assert.deepEqual(went, ["/vendor/register/account?kind=" + other]);
    }
    // The first step after the account says it as well, with the way back. After staff asked for more the kind stays.
    for (const [status, links] of [["draft", [chooseAgainPage]], ["more", []]] as const) {
      browser(() => refusal("not asked"));
      const step = await show(ActivityStep, { lang, account: "a-1", application: { id: "app-1", kind, status, revision: "4", steps: {}, uploadsOpen: true } });
      assert.deepEqual(step.all("a").map(({ props }) => props.href), links, status);
      assert.equal(step.text().includes(named[kind][n]!), status === "draft");
    }
  }
});

const steps = {
  store: { name: "متجر الأرز", link: "cedar-store", description: "بخور" },
  address: { country: "sa", postalCode: "12345", city: "الرياض", buildingType: "house", fullAddress: "حي الملز" },
};
const own = (kind: Kind, lang = "en") => ({ lang, account: "a-1", application: { id: "app-1", kind, revision: "4", steps, uploadsOpen: true } });

test("after the address a vendor goes to the documents, and the other three to the page of their application", async () => {
  for (const [kind, end] of Object.entries({ vendor: "/vendor/documents", ...others }) as [Kind, string][]) {
    const { went, sent } = browser(() => result({ id: "app-1", revision: "5" })), page = await show(AddressStep, own(kind));
    await page.act(() => page.one("form").props.onSubmit());
    assert.deepEqual(sent.map(({ address, body }) => [address, body.step, body.value]), [["/api/applications/app-1", "address", steps.address]]);
    assert.deepEqual(went, [end], kind);

    // It was sent in another window: the link leads to the page that says how it stands.
    const late = browser(() => refusal("closed")), closed = await show(AddressStep, own(kind));
    await closed.act(() => closed.one("form").props.onSubmit());
    assert.equal(closed.one("a", part => closed.words(part) === "Home").props.href, `/${kind}/start`);
    assert.deepEqual(late.went, []);
  }
});

const pictures = "/api/files/mine/application-picture";
const picture = (name = "logo.png", lastModified = 1) => new File(["x"], name, { type: "image/png", lastModified });
/** The store step with a server whose uploads end when the test says so. */
async function storeStep(lang = "en") {
  const uploads: { key: string | null; end: (answer: Response | Error) => void }[] = [];
  const { went, sent } = browser(({ address, method, headers }) => address === pictures && method === "POST"
    ? new Promise((done, fail) => { uploads.push({ key: headers.get("X-Upload-Key"), end: answer => answer instanceof Error ? fail(answer) : done(answer) }); })
    : result(method === "GET" ? { files: [] } : { id: "app-1", revision: "5" }));
  const page = await show(StoreStep, { ...own("vendor", lang), site: "souqak.example" });
  return {
    page, uploads, went, saved: () => sent.filter(({ body }) => body?.action === "save").map(({ body }) => body.value),
    choose: (id: string, file: File) => page.act(() => page.one("input", ({ props }) => props.id === id).props.onChange({ target: { files: [file] } })),
    next: () => page.act(() => page.one("form").props.onSubmit()),
    alerts: () => page.all("div").filter(({ props }) => props.role === "alert").map(page.words).filter(Boolean),
  };
}
const stored = (id: string) => result({ id, name: id + ".png", mediaType: "image/png", bytes: 1, scan: "waiting", revision: "1" });

test("Next during an upload saves nothing and says why, and afterwards the picture goes with the step", async () => {
  for (const [lang, wait] of [["ar", "انتظر حتى يكتمل رفع الصورة، ثم اضغط التالي."], ["en", "Wait until the picture is uploaded, then press Next."]] as const) {
    const { page, uploads, went, saved, choose, next, alerts } = await storeStep(lang);
    await choose("logoId", picture());
    assert.deepEqual(alerts(), [], "nothing is said before somebody presses");
    await next();
    assert.deepEqual([saved(), went, alerts()], [[], [], [wait]]);
    // The second picture is on its way as well: the first one alone is not enough.
    await choose("coverId", picture("cover.png"));
    await page.act(() => uploads[0]!.end(stored("logo-1")));
    assert.deepEqual(alerts(), [wait]);
    await next();
    assert.deepEqual([saved(), went], [[], []]);
    await page.act(() => uploads[1]!.end(stored("cover-1")));
    assert.deepEqual(alerts(), [], "the sentence goes with its reason");
    await next();
    assert.deepEqual(saved(), [{ ...steps.store, logoId: "logo-1", coverId: "cover-1" }]);
    assert.deepEqual(went, ["/vendor/register/address"]);
  }
});

test("an upload that failed says so at its field, and the step can go on without the picture", async () => {
  const { page, uploads, went, saved, choose, next, alerts } = await storeStep();
  await choose("logoId", picture());
  await next();
  await page.act(() => uploads[0]!.end(new Error("offline")));
  assert.deepEqual(alerts(), ["The upload did not finish. Try again."]);
  await next();
  assert.deepEqual([saved(), went], [[steps.store], ["/vendor/register/address"]]);
});

test("the same picture tried again after a lost answer keeps its key, so it is stored once", async () => {
  const { page, uploads, choose } = await storeStep();
  const end = (answer: Response | Error) => page.act(() => uploads.at(-1)!.end(answer));
  for (const [file, answer] of [[picture(), Error("lost")], [picture(), new Response("proxy", { status: 502 })], [picture(), stored("logo-1")], [picture(), Error("lost")], [picture("other.png"), Error("lost")], [picture("other.png", 2), stored("logo-2")]] as const) {
    await choose("logoId", file);
    await end(answer);
  }
  const keys = uploads.map(({ key }) => key);
  assert.ok(keys.every(key => /^[0-9a-f-]{36}$/.test(key ?? "")));
  assert.deepEqual(keys.map(key => keys.indexOf(key)), [0, 0, 0, 3, 4, 5], "stored, another name or a newer copy: a new key");
});
