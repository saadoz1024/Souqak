// A person applies to sell, supply, produce or invest. Each step is saved as a whole, so they
// can stop and come back. Also the setup list of a new store. Server only.
import { permits, shopperPermits } from "../membership.ts";
import { fileServices } from "./file-store.ts";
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

export type Application = {
  id: string;
  kind: typeof kinds[number];
  status: "draft" | "submitted" | "more" | "approved" | "refused";
  revision: string;
  steps: Record<string, unknown>;
  /** What Souqak asks for. No list is decided yet: `types` is empty until then. */
  documentsAsked: { atLeast: number; types: { code: string; nameAr: string; nameEn: string; required: boolean }[] };
  /** The plans of this kind of business. The step "plan" names one; it is optional and nothing is charged. */
  plansOffered: { id: string; nameAr: string; nameEn: string; featuresAr: string[]; featuresEn: string[];
    monthlyMinor: number; yearlyMinor: number; recommended: boolean }[];
  /** False: nobody can upload a document at the moment, so an application that needs one cannot be sent. */
  uploadsOpen: boolean;
  sentAt: string | null;
  storeId: string | null;
  /** Why staff asked for more or refused. */
  reason: string | null;
};

const file: Check = value => isId(value) ? { value } : { error: "invalid" };

// As long as a store page's link may be.
const link: Check = value => {
  const checked = words(40)(value);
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

/** Each document is the id of an uploaded file, or `{ id, type }` with a code of `documentsAsked`. */
const documents: Check = value => {
  const known = (item: unknown): item is string | { id: string; type: string } => isId(item) || (item !== null
    && typeof item === "object" && Object.keys(item).length === 2 && "id" in item && "type" in item
    && isId(item.id) && isId(item.type));
  if (!Array.isArray(value)) return { error: value === undefined ? "required" : "invalid" };
  if (value.length > maxDocuments || !value.every(known)) return { error: "invalid" };
  const ids = new Set(value.map(item => typeof item === "string" ? item : item.id));
  return ids.size === value.length ? { value } : { error: "invalid" };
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
  plan: entered => fields(entered, {
    planId: value => value === undefined ? { error: "required" } : file(value),
    period: oneOf(["month", "year"]),
  }),
};
const single: Record<string, Check> = {
  kind: oneOf(kinds),
  activities: value => Array.isArray(value) && !value.length
    ? { error: "required" } : list(oneOf(activities), activities.length)(value),
  documents,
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

const own = "shopper.application.own";
const uploadsOpen = () => fileServices() !== null;
const picked = (answer: Record<string, unknown>) => {
  const found = answer.application as Application | null;
  return (found && { ...found, uploadsOpen: uploadsOpen() }) as Application;
};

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

/** Saves one whole step. `revision` is the version the person was looking at. Files are uploaded
 * first (piece 7, purposes `application-document` and `application-picture`) and named here by id:
 * the files of the application are then exactly the ones named. */
export async function saveApplication(person: Person, id: unknown, revision: unknown, step: unknown,
  entered: unknown): Promise<Result<Application>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const checked = checkStep(step, entered);
  if ("errors" in checked) return invalid(checked.errors);
  return ask(person.query, "service_private.save_application($1,$2::bigint,$3,$4::jsonb)",
    [id, revision, step, JSON.stringify(checked.value)], picked);
}

/** Sends it to Souqak's staff. Afterwards the person can change it only when staff ask for more, except the plan. While uploads
 * are closed nobody can add a document, so a missing one answers `uploads_closed` and not "fill this in". */
export async function sendApplication(person: Person, id: unknown, revision: unknown, open = uploadsOpen()):
  Promise<Result<Application>> {
  if (!shopperPermits(person.accountId, own)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  const sent = await ask(person.query, "service_private.send_application($1,$2::bigint)", [id, revision], picked);
  const absent = !sent.ok && sent.code === "invalid"
    && Object.entries(sent.errors).some(([name, error]) => name.startsWith("documents") && error === "required");
  return absent && !open ? refuse("uploads_closed") : sent;
}

/** Without `id`: read one's own application or start one. With it: save a step or send. */
export function applications(app: App | null, request: Request, id?: string) {
  return serve(app, request, found => found.who.person(request.headers), id === undefined ? {
    GET: { run: readApplication },
    POST: { takes: ["kind"], run: (person, input) => startApplication(person, input.kind) },
  } : {
    POST: {
      takes: ["action", "revision", "step", "value"],
      run: async (person, input) => {
        if (input.action === "save")
          return saveApplication(person, id, input.revision, input.step, input.value);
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
export async function readSetup(member: Member):
  Promise<Result<{ openedAt: string | null; steps: SetupStep[]; done: number }>> {
  if (!permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships,
    "vendor.setup.read", member.merchantId)) return refuse("denied");
  const found = await ask(member.query, "service_private.setup_progress($1)", [member.merchantId],
    answer => answer as unknown as { openedAt: string | null; steps: Record<string, boolean | null> });
  if (!found.ok) return found;
  const steps = (["product", "details", "documents", "shipping"] as const).map((name): SetupStep => {
    const state = found.value.steps[name] ?? null;
    return { name, state: state === null ? "unknown" : state ? "done" : "open" };
  });
  const done = steps.filter(step => step.state === "done").length;
  return { ok: true, value: { openedAt: found.value.openedAt, steps, done } };
}

export function setup(app: App | null, request: Request, store: string) {
  return serve(app, request, found => found.who.member(request.headers, store),
    { GET: { run: readSetup } });
}
