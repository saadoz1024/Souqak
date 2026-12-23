// A person applies to sell, supply, produce or invest. Each step is saved as a whole, so they
// can stop and come back. Also the setup list of a new store. Server only.
import { permits, shopperPermits } from "../membership.ts";
import type { App, Member, Person } from "./request.ts";
import {
  ask, digits, fields, invalid, isId, isRevision, oneOf, optional, refuse, serve, words,
  type Check, type Errors, type Result,
} from "./service.ts";

export const kinds = ["vendor", "supplier", "factory", "investor"] as const;
export const activities = [
  "electronics", "fashion", "home", "sports", "beauty", "grocery", "supplies", "toys",
] as const;
export const countries = ["id", "sa", "ae"] as const;

// Paths the site uses or may need itself, so no store can take them.
const reservedLinks = new Set([
  "about", "account", "admin", "api", "app", "basket", "cart", "checkout", "customer", "dashboard",
  "dashboards", "demo", "factory", "help", "home", "investor", "local-cart", "login", "logout", "orders",
  "privacy", "product", "products", "register", "returns", "search", "settings", "shop", "souqak",
  "staff", "store", "stores", "supplier", "support", "terms", "vendor",
]);

const maxDocuments = 100;
const maxDocumentBytes = 5 * 1024 ** 3;

export type Application = {
  id: string;
  kind: typeof kinds[number];
  status: "draft" | "submitted" | "more" | "approved" | "refused";
  revision: string;
  steps: Record<string, unknown>;
  sentAt: string | null;
  storeId: string | null;
  /** Why staff asked for more or refused. */
  reason: string | null;
};

/** Piece 7 provides this check. The answer holds this person's own files that fit the purpose and
 * leaves the others out. Without it, a step with a file is refused as "not_supported". */
export type FileCheck = (person: Person, purpose: "application-document" | "application-picture",
  ids: readonly string[]) => Promise<readonly Readonly<{ id: string; name: string; bytes: number }>[]>;

/** Piece 11 or 19 provides this one: true, false, or null when unknown. */
export type ShippingCheck = (member: Member) => Promise<boolean | null>;

const file: Check = value => isId(value) ? { value } : { error: "invalid" };

const link: Check = value => {
  const checked = words(60)(value);
  if ("error" in checked) return checked;
  const name = String(checked.value).toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length < 3) return { error: "invalid" };
  return reservedLinks.has(name) ? { error: "taken" } : { value: name };
};

const list = (check: Check, most: number): Check => value => {
  if (!Array.isArray(value) || value.length > most || new Set(value).size !== value.length)
    return { error: value === undefined ? "required" : "invalid" };
  return value.some(item => "error" in check(item)) ? { error: "invalid" } : { value };
};

const forms: Record<string, (entered: unknown) => ReturnType<typeof fields>> = {
  person: entered => fields(entered, {
    fullName: words(200), phone: digits(/^\+[1-9]\d{7,14}$/), language: oneOf(["ar", "en"]),
  }),
  store: entered => fields(entered, {
    name: words(200), link, description: words(5000, true), logoId: optional(file), coverId: optional(file),
  }),
  address: entered => fields(entered, {
    country: oneOf(countries),
    // The Emirates have no postal codes.
    postalCode: (entered as { country?: unknown } | null)?.country === "ae"
      ? optional(digits(/^\d{5}$/)) : digits(/^\d{5}$/),
    city: words(100), buildingType: oneOf(["house", "flat", "office"]),
    buildingNumber: optional(words(20)), fullAddress: words(500, true),
  }),
};
const single: Record<string, Check> = {
  kind: oneOf(kinds),
  activities: value => Array.isArray(value) && !value.length
    ? { error: "required" } : list(oneOf(activities), activities.length)(value),
  documents: list(file, maxDocuments),
};

/** The error of a step without fields of its own carries the name of the step. */
export function checkStep(step: unknown, entered: unknown): { value: unknown } | { errors: Errors } {
  if (typeof step === "string" && Object.hasOwn(forms, step))
    return forms[step](entered) ?? { errors: { [step]: entered === undefined ? "required" : "invalid" } };
  if (typeof step !== "string" || !Object.hasOwn(single, step))
    return { errors: { step: step === undefined ? "required" : "invalid" } };
  const checked = single[step](entered);
  return "error" in checked ? { errors: { [step]: checked.error } } : checked;
}

/** The files a step names, looked up. A document is kept with its name and size, a picture by its id. */
async function checkFiles(person: Person, step: string, value: unknown, check?: FileCheck):
  Promise<{ value: unknown } | { errors: Errors }> {
  if (step === "documents") {
    const ids = value as string[];
    if (!ids.length) return { value };
    if (!check) return { errors: { documents: "not_supported" } };
    const found = new Map((await check(person, "application-document", ids)).map(item => [item.id, item]));
    const documents = ids.flatMap(id => found.get(id) ?? []).map(({ id, name, bytes }) => ({ id, name, bytes }));
    if (documents.length !== ids.length) return { errors: { documents: "invalid" } };
    return documents.reduce((sum, item) => sum + item.bytes, 0) > maxDocumentBytes
      ? { errors: { documents: "too_large" } } : { value: documents };
  }
  if (step !== "store") return { value };
  const store = value as { logoId?: string; coverId?: string };
  const wanted = (["logoId", "coverId"] as const).filter(field => store[field]);
  if (!wanted.length) return { value };
  const found = check && new Set((await check(person, "application-picture",
    [...new Set(wanted.map(field => store[field]!))])).map(item => item.id));
  const wrong = wanted.filter(field => !found?.has(store[field]!));
  return wrong.length
    ? { errors: Object.fromEntries(wrong.map(field => [field, found ? "invalid" as const : "not_supported" as const])) }
    : { value };
}

const own = "shopper.application.own";
const picked = (answer: Record<string, unknown>) => answer.application as Application;

/** The newest application, or null before the first one. */
export async function readApplication(person: Person): Promise<Result<Application | null>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  return ask(person.query, "service_private.own_application()", [], picked);
}

/** One open application per person. Starting again answers with that one, unchanged. */
export async function startApplication(person: Person, kind: unknown): Promise<Result<Application>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  const checked = checkStep("kind", kind);
  if ("errors" in checked) return invalid(checked.errors);
  return ask(person.query, "service_private.start_application($1)", [checked.value], picked);
}

/** Saves one whole step. `revision` is the version the person was looking at. */
export async function saveApplication(person: Person, id: unknown, revision: unknown, step: unknown,
  entered: unknown, files?: FileCheck): Promise<Result<Application>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const entry = checkStep(step, entered);
  const checked = "errors" in entry ? entry : await checkFiles(person, step as string, entry.value, files);
  if ("errors" in checked) return invalid(checked.errors);
  return ask(person.query, "service_private.save_application($1,$2::bigint,$3,$4::jsonb)",
    [id, revision, step, JSON.stringify(checked.value)], picked);
}

/** Sends it to Souqak's staff. Afterwards the person can change it only when staff ask for more. */
export async function sendApplication(person: Person, id: unknown, revision: unknown): Promise<Result<Application>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  return ask(person.query, "service_private.send_application($1,$2::bigint)", [id, revision], picked);
}

/** Without `id`: read one's own application or start one. With it: save a step or send. */
export function applications(app: App | null, request: Request, id?: string, files?: FileCheck) {
  return serve(app, request, found => found.who.person(request.headers), id === undefined ? {
    GET: { run: readApplication },
    POST: { takes: ["kind"], run: (person, input) => startApplication(person, input.kind) },
  } : {
    POST: {
      takes: ["action", "revision", "step", "value"],
      run: async (person, input) => {
        if (input.action === "save")
          return saveApplication(person, id, input.revision, input.step, input.value, files);
        if (input.action !== "send") return invalid({ action: input.action === undefined ? "required" : "invalid" });
        const extra = ["step", "value"].filter(key => key in input);
        return extra.length ? invalid(Object.fromEntries(extra.map(key => [key, "not_supported" as const])))
          : sendApplication(person, id, input.revision);
      },
    },
  });
}

export type SetupStep = { name: "product" | "details" | "documents" | "shipping"; state: "done" | "open" | "unknown" };

/** What is left to do before a new store can sell. A step nobody can answer for is "unknown", never done. */
export async function readSetup(member: Member, shipping?: ShippingCheck):
  Promise<Result<{ steps: SetupStep[]; done: number }>> {
  if (!permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships,
    "vendor.setup.read", member.merchantId)) return refuse("denied");
  const found = await ask(member.query, "service_private.setup_progress($1)", [member.merchantId],
    answer => answer.steps as Record<string, boolean | null>);
  if (!found.ok) return found;
  const known: Record<string, boolean | null> = { ...found.value, shipping: await shipping?.(member) ?? null };
  const steps = (["product", "details", "documents", "shipping"] as const).map((name): SetupStep => {
    const state = known[name] ?? null;
    return { name, state: state === null ? "unknown" : state ? "done" : "open" };
  });
  return { ok: true, value: { steps, done: steps.filter(step => step.state === "done").length } };
}

export function setup(app: App | null, request: Request, store: string, shipping?: ShippingCheck) {
  return serve(app, request, found => found.who.member(request.headers, store),
    { GET: { run: member => readSetup(member, shipping) } });
}
