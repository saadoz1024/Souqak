// Souqak's staff enter the marketing companies, models and influencers, say who may be seen, and keep the free times of
// a model. One right writes and another one checks. One person may hold both, and both names are kept. The rules are in the
// migrations services-staff and services-times. SOUQAK_SERVICES closes only the stores: staff prepare the list before
// any store reads it. Server only.
import { staffPermits } from "../membership.ts";
import { also, check, eitherLanguage, isEmpty, list, matching, ok, oneOf, optional, required, shape, text, whole, wrong, yesNo,
  type Rule } from "../field-rules.ts";
import type { Label } from "./business-profile.ts";
import { isKey } from "./own-records.ts";
import { readPaging } from "./reports.ts";
import type { App, Staff } from "./request.ts";
import { ask, invalid, isId, isRevision, refuse, serve, words, type Errors, type Result } from "./service.ts";
import { kinds, type ServiceCard, type ServiceKind } from "./services.ts";

const states = ["waiting", "listed", "off"] as const;
/** `waiting`: nobody has checked the words as they are now. `off`: checked once, and taken off. */
export type ProviderState = (typeof states)[number];
/** What the form sends, always all of it. Of a name one language is enough, and the other one is "". */
export type ProviderForm = {
  name: Label; summary: Label; about: Label | null; city: Label | null; tags: Label[]; links: ServiceCard["links"];
  gender: "male" | "female" | null; experienceYears: number | null; languages: Label[]; featured: boolean;
  /** The day a person agreed to be shown, and where that is kept, such as the number of a file. A company needs neither. */
  agreedOn: string | null; agreement: string | null;
};
export type StaffProvider = ProviderForm & {
  id: string; kind: ServiceKind; revision: string; state: ProviderState; enteredBy: string; enteredAt: string;
  changedBy: string | null; changedAt: string | null; checkedBy: string | null; checkedAt: string | null;
};
export type ProviderList = { items: StaffProvider[]; total: number; counts: Record<ProviderState, number>; page: number; size: number };
/** `date` and `time` are in Riyadh. `held`: a request waits for this time, or has it. */
export type StaffTime = { id: string; startsAt: string; date: string; time: string; minutes: number; held: "waiting" | "confirmed" | null };

const writes = (staff: Staff) => staffPermits(staff.granted, "staff.provider.write");
const checksPeople = (staff: Staff) => staffPermits(staff.granted, "staff.provider.check");

/** Riyadh is three hours ahead of UTC all year. */
const today = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const day: Rule = raw => {
  if (typeof raw !== "string" || !/^20\d\d-\d\d-\d\d$/.test(raw)) return wrong("invalid");
  const at = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(raw) ? ok(raw) : wrong("invalid");
};
/** Two boxes, both left empty, are the same as nothing. */
const maybe = (rule: Rule): Rule => raw =>
  isEmpty(raw) || (typeof raw === "object" && Object.values(raw!).every(isEmpty)) ? ok(null) : rule(raw);
const page = (address: string, name: string) => optional(matching(new RegExp(`^https://www\\.${address}${name}/?$`)));
const links: Rule = raw => {
  const checked = shape({ instagram: page("instagram\\.com/", "[A-Za-z0-9._]{1,30}"), tiktok: page("tiktok\\.com/@", "[A-Za-z0-9._]{1,30}"),
    youtube: page("youtube\\.com/@", "[A-Za-z0-9._-]{1,30}") })(raw);
  // A network without a page is left out, not kept as empty.
  return "errors" in checked ? checked : ok(Object.fromEntries(Object.entries(checked.value as object).filter(([, link]) => link !== null)));
};
const form = also(shape({
  name: required(eitherLanguage(100)), summary: required(eitherLanguage(200)), about: maybe(eitherLanguage(2000, true)), city: maybe(eitherLanguage(100)),
  tags: optional(list(eitherLanguage(40), 20), []), links: optional(links, {}), gender: optional(oneOf("male", "female")),
  experienceYears: optional(whole(0, 80)), languages: optional(list(eitherLanguage(40), 20), []), featured: optional(yesNo, false),
  agreedOn: optional(raw => typeof raw === "string" && raw > today() ? wrong("invalid") : day(raw)), agreement: optional(text(200)),
}), ({ agreedOn, agreement }) => ({
  // The day without the place, or the place without the day, proves nothing.
  ...(agreement !== null && agreedOn === null && { agreedOn: "required" as const }),
  ...(agreedOn !== null && agreement === null && { agreement: "required" as const }),
}));

export async function listProviders(staff: Staff, input: Record<string, unknown>): Promise<Result<ProviderList>> {
  if (!writes(staff) && !checksPeople(staff)) return refuse("denied");
  const paging = readPaging(input), search = typeof input.search === "string" ? input.search.trim() : "";
  const errors: Errors = "errors" in paging ? Object.fromEntries(Object.keys(paging.errors).map(name => [name, "invalid"])) : {};
  if (search.length > 100) errors.search = "too_long";
  if (input.kind !== undefined && !kinds.includes(input.kind as ServiceKind)) errors.kind = "invalid";
  if (input.state !== undefined && !states.includes(input.state as ProviderState)) errors.state = "invalid";
  if (Object.keys(errors).length || "errors" in paging) return invalid(errors);
  return ask(staff.query, "service_private.staff_providers($1,$2,$3,$4::integer,$5::integer)",
    [input.kind ?? null, input.state ?? null, search || null, paging.page, paging.size],
    ({ items, total, counts, page, size }) => ({ items, total, counts, page, size }) as ProviderList);
}

export async function readProvider(staff: Staff, id: unknown): Promise<Result<StaffProvider>> {
  if (!writes(staff) && !checksPeople(staff)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return ask(staff.query, "service_private.staff_provider($1)", [id], answer => answer.provider as StaffProvider);
}

/** With `id` null a new one: `key` belongs to the open form, so a second click finds the first one. A change takes the check
 * away, and with it the place in the lists of the stores. */
export async function saveProvider(staff: Staff, id: unknown, input: Record<string, unknown>): Promise<Result<StaffProvider>> {
  if (!writes(staff)) return refuse("denied");
  if (id !== null && !isId(id)) return refuse("missing");
  const { key, kind, revision, ...given } = input;
  const errors: Errors = {};
  const look = (name: string, value: unknown, wanted: boolean, right: (value: unknown) => boolean) => {
    if (!wanted) { if (value !== undefined) errors[name] = "not_supported"; }
    else if (!right(value)) errors[name] = value === undefined ? "required" : "invalid";
  };
  look("key", key, id === null, isKey);
  look("kind", kind, id === null, value => kinds.includes(value as ServiceKind));
  look("revision", revision, id !== null, isRevision);
  const read = check(form, given, "provider");
  if ("errors" in read) return invalid({ ...errors, ...read.errors });
  if (Object.keys(errors).length) return invalid(errors);
  return ask(staff.query, "service_private.save_provider($1,$2::uuid,$3::bigint,$4,$5::jsonb)",
    [id, key ?? null, revision ?? null, kind ?? null, JSON.stringify(read.value)], answer => answer.provider as StaffProvider);
}

/** "list" shows them to the stores: a person without an agreement is "not_ready". "take_off" needs a reason, which only staff read. */
export async function checkProvider(staff: Staff, id: unknown, step: "list" | "take_off", revision: unknown, reason: unknown):
  Promise<Result<StaffProvider>> {
  if (!checksPeople(staff)) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  if (step === "list" && reason !== undefined) return invalid({ reason: "not_supported" });
  const why = step === "list" ? { value: null } : words(500, true)(reason);
  if ("error" in why) return invalid({ reason: why.error });
  return ask(staff.query, "service_private.check_provider($1,$2::bigint,$3,$4)", [id, revision, step, why.value],
    answer => answer.provider as StaffProvider);
}

/** `month` is written as 2027-01, in Riyadh. Past times are there too. */
export async function staffTimes(staff: Staff, model: unknown, month: unknown): Promise<Result<{ times: StaffTime[] }>> {
  if (!writes(staff) && !checksPeople(staff)) return refuse("denied");
  if (!isId(model)) return refuse("missing");
  if (typeof month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month))
    return invalid({ month: month === undefined ? "required" : "invalid" });
  return ask(staff.query, "service_private.staff_times($1,$2::date)", [model, `${month}-01`], ({ times }) => ({ times: times as StaffTime[] }));
}

const newTimes = shape({ times: required(list(shape({ date: required(day), time: required(matching(/^([01]\d|2[0-3]):[0-5]\d$/)),
  minutes: required(whole(15, 720)) }), 100)) });

/** All of them or none. "taken": one of them meets another time of this model. "expired": one of them is past. */
export async function addTimes(staff: Staff, model: unknown, times: unknown): Promise<Result<{ added: number }>> {
  if (!writes(staff)) return refuse("denied");
  if (!isId(model)) return refuse("missing");
  const read = check(newTimes, { times }, "times");
  if ("errors" in read) return invalid(read.errors);
  const wanted = read.value.times as { date: string; time: string; minutes: number }[];
  if (!wanted.length) return invalid({ times: "required" });
  // Riyadh is three hours ahead of UTC all year, and the page's own time zone plays no part.
  return ask(staff.query, "service_private.add_times($1,$2::jsonb)",
    [model, JSON.stringify(wanted.map(({ date, time, minutes }) => ({ startsAt: `${date}T${time}:00+03:00`, minutes })))],
    ({ added }) => ({ added: added as number }));
}

/** "taken" while a request waits for this time or has it: answer the request first. */
export async function removeTime(staff: Staff, model: unknown, time: unknown): Promise<Result<{ removed: true }>> {
  if (!writes(staff)) return refuse("denied");
  if (!isId(model)) return refuse("missing");
  if (!isId(time)) return invalid({ time: time === undefined ? "required" : "invalid" });
  return ask(staff.query, "service_private.remove_time($1,$2)", [model, time], () => ({ removed: true }));
}

const fields = ["name", "summary", "about", "city", "tags", "links", "gender", "experienceYears", "languages", "featured", "agreedOn", "agreement"];
const asStaff = (request: Request) => (found: App) => found.who.staff(request.headers);

/** Under /api/staff/providers, with /{provider} for one of them: `action` is save, list or take_off. */
export function staffProviders(app: App | null, request: Request, id?: string) {
  return serve(app, request, asStaff(request), id === undefined ? {
    GET: { takes: ["kind", "state", "search", "page", "size"], run: listProviders },
    POST: { takes: ["key", "kind", ...fields], run: (staff, input) => saveProvider(staff, null, input) },
  } : {
    GET: { run: staff => readProvider(staff, id) },
    POST: { takes: ["action", "revision", "reason", ...fields], run: async (staff, { action, ...input }) => {
      if (action === "save") return saveProvider(staff, id, input);
      const { revision, reason, ...more } = input, names = Object.keys(more);
      if (action !== "list" && action !== "take_off") return invalid({ action: action === undefined ? "required" : "invalid" });
      return names.length ? invalid(Object.fromEntries(names.map(name => [name, "not_supported"]))) : checkProvider(staff, id, action, revision, reason);
    } },
  });
}

/** Under /api/staff/providers/{provider}/times: `times` adds, `remove` takes one off. */
export function staffProviderTimes(app: App | null, request: Request, id: string) {
  return serve(app, request, asStaff(request), {
    GET: { takes: ["month"], run: (staff, { month }) => staffTimes(staff, id, month) },
    POST: { takes: ["times", "remove"], run: (staff, input): Promise<Result<unknown>> => "remove" in input && !("times" in input)
      ? removeTime(staff, id, input.remove) : "remove" in input ? Promise.resolve(invalid({ remove: "not_supported" })) : addTimes(staff, id, input.times) },
  });
}
