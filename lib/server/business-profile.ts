// The public profile of a supplier or a factory: the owner writes it and agrees to be listed, others find it.
// The rules are in db/migrations/2027-01-01-business-profile.sql. Server only.
import { permits } from "../membership.ts";
import { readPaging } from "./reports.ts";
import type { App, Member } from "./request.ts";
import { ask, fields, invalid, isId, isRevision, refuse, serve, type Check, type Errors, type Result } from "./service.ts";

export type Side = "supplier" | "factory";
export type Label = { ar: string; en: string };
/** What others see. `rating` is null while nobody has rated the business. */
export type Partner = {
  id: string; name: Label; city: Label; products: Label[];
  category?: Label; minimumHalalas?: number; rating?: number | null;
  capabilities?: Label[]; leadDays?: number; minimumUnits?: number;
};
export type BusinessProfile = {
  kind: Side;
  /** The name of the profile in every address. It is not the id of the store. */
  publicId: string;
  fields: Partial<Omit<Partner, "id" | "rating">>;
  revision: string;
  /** What is still required before it can be listed, in the order a page shows it. */
  missing: string[];
  listed: boolean;
  /** Souqak has stopped the profile. The owner can write, but not list it. */
  stopped: boolean;
};

const may = (member: Member, permission: string) =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, permission, member.merchantId);
const picked = (answer: Record<string, unknown>) => answer.profile as BusinessProfile;

const most = 100;
// Control characters, half a character, and marks that turn the text around them.
const unusable = /[\p{Cc}\p{Cs}\p{Bidi_Control}\uFFFD]/u;
const visible = /[^\s\p{Cf}]/u;
/** Both languages. While writing, one may be empty, but not both: null takes the field out. */
const label = (value: unknown, full: boolean): Label | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { ar, en, ...rest } = value as Record<string, unknown>;
  if (typeof ar !== "string" || typeof en !== "string" || Object.keys(rest).length) return null;
  const clean = { ar: ar.trim(), en: en.trim() };
  if ([clean.ar, clean.en].some(text => text && (unusable.test(text) || !visible.test(text)))) return null;
  return (full ? clean.ar && clean.en : clean.ar || clean.en) ? clean : null;
};
const tooLong = ({ ar, en }: Label) => ar.length > most || en.length > most;
const given = (check: Check): Check => value => value === undefined ? { value: undefined }
  : value === null ? { value: null } : check(value);
const oneLabel = given(value => {
  const read = label(value, false);
  return !read ? { error: "invalid" } : tooLong(read) ? { error: "too_long" } : { value: read };
});
const labels = given(value => {
  if (!Array.isArray(value)) return { error: "invalid" };
  if (value.length > 20) return { error: "too_large" };
  const read = value.map(one => label(one, true));
  if (read.includes(null)) return { error: "invalid" };
  return (read as Label[]).some(tooLong) ? { error: "too_long" } : { value: read };
});
const whole = (least: number, highest: number) => given(value =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= highest ? { value } : { error: "invalid" });

const both = { name: oneLabel, city: oneLabel, products: labels };
const checks = {
  supplier: { ...both, category: oneLabel, minimumHalalas: whole(0, 100_000_000_000) },
  factory: { ...both, capabilities: labels, leadDays: whole(1, 365), minimumUnits: whole(1, 10_000_000) },
} as const;

export async function readProfile(member: Member, side: Side): Promise<Result<BusinessProfile>> {
  if (!may(member, `${side}.profile.read`)) return refuse("denied");
  return ask(member.query, "service_private.read_business_profile($1)", [member.merchantId], picked);
}

/** Changes the fields that are given; null takes one out. A real change hides the profile until the owner agrees again. */
export async function saveProfile(member: Member, side: Side, revision: unknown, input: unknown): Promise<Result<BusinessProfile>> {
  if (!may(member, `${side}.profile.write`)) return refuse("denied");
  const errors: Errors = {};
  if (!isRevision(revision)) errors.revision = revision === undefined ? "required" : "invalid";
  const read = fields(input, checks[side]);
  if (!read) errors.profile = input === undefined ? "required" : "invalid";
  else if ("errors" in read) Object.assign(errors, read.errors);
  else if (!Object.keys(read.value).length) errors.profile = "required";
  if (Object.keys(errors).length || !read || "errors" in read) return invalid(errors);
  return ask(member.query, "service_private.save_business_profile($1,$2::bigint,$3::jsonb)",
    [member.merchantId, revision, JSON.stringify(read.value)], picked);
}

/** The owner's yes to the version they saw. `not_ready` names what is missing, `closed` means that Souqak stopped it. */
export async function listProfile(member: Member, side: Side, revision: unknown): Promise<Result<BusinessProfile>> {
  if (!may(member, `${side}.profile.list`)) return refuse("denied");
  if (!isRevision(revision)) return invalid({ revision: revision === undefined ? "required" : "invalid" });
  return ask(member.query, "service_private.list_business_profile($1,true,$2::bigint)", [member.merchantId, revision], picked);
}

/** Takes the yes back at once, whatever was changed since. */
export async function unlistProfile(member: Member, side: Side): Promise<Result<BusinessProfile>> {
  if (!may(member, `${side}.profile.list`)) return refuse("denied");
  return ask(member.query, "service_private.list_business_profile($1,false,NULL)", [member.merchantId], picked);
}

/** Under /api/supplier/profile/{store} and /api/factory/profile/{store}. */
export function businessProfile(app: App | null, request: Request, side: Side, store: string) {
  return serve(app, request, found => found.who.member(request.headers, store), {
    GET: { run: member => readProfile(member, side) },
    POST: {
      takes: ["action", "revision", "profile"],
      run: async (member, { action, revision, profile }) => {
        if (action === "save") return saveProfile(member, side, revision, profile);
        if (profile !== undefined) return invalid({ profile: "not_supported" });
        if (action === "list") return listProfile(member, side, revision);
        if (action === "unlist") return revision === undefined ? unlistProfile(member, side) : invalid({ revision: "not_supported" });
        return invalid({ action: action === undefined ? "required" : "invalid" });
      },
    },
  });
}

export type Partners = { items: Partner[]; total: number; page: number; size: number };
/** A vendor finds suppliers, a supplier finds factories. */
const finds = { supplier: "vendor.supplier.read", factory: "supplier.factory.read" } as const;

export async function listPartners(member: Member, side: Side, input: Record<string, unknown>): Promise<Result<Partners>> {
  if (!may(member, finds[side])) return refuse("denied");
  const paging = readPaging(input);
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const errors: Errors = "errors" in paging ? Object.fromEntries(Object.keys(paging.errors).map(name => [name, "invalid"])) : {};
  if (search.length > most) errors.search = "too_long";
  if (Object.keys(errors).length || "errors" in paging) return invalid(errors);
  return ask(member.query, "service_private.list_partners($1,$2,$3,$4::integer,$5::integer)",
    [member.merchantId, side, search || null, paging.page, paging.size],
    ({ items, total, page, size }) => ({ items, total, page, size }) as Partners);
}

export async function readPartner(member: Member, side: Side, id: unknown): Promise<Result<Partner>> {
  if (!may(member, finds[side])) return refuse("denied");
  if (!isId(id)) return refuse("missing");
  return ask(member.query, "service_private.read_partner($1,$2,$3)", [member.merchantId, side, id],
    answer => answer.item as Partner);
}

/** Under /api/vendor/suppliers/{store} and /api/supplier/factories/{store}, with the public id for one of them. */
export function partners(app: App | null, request: Request, side: Side, store: string, id?: string) {
  return serve(app, request, found => found.who.member(request.headers, store), {
    GET: id === undefined ? { takes: ["search", "page", "size"], run: (member, input) => listPartners(member, side, input) }
      : { run: member => readPartner(member, side, id) },
  });
}
