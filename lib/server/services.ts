// Marketing companies, models and influencers, as a vendor looks at them. Reading only: staff enter and check them
// (providers.ts). The rules are in db/migrations/2027-01-06-services.sql and in the migration services-staff. Server only.
import { permits } from "../membership.ts";
import { closed } from "./access-switches.ts";
import type { Label } from "./business-profile.ts";
import { readPaging } from "./reports.ts";
import type { App, Member } from "./request.ts";
import { ask, invalid, isId, refuse, serve, type Errors, type Result } from "./service.ts";

export const kinds = ["company", "model", "influencer"] as const;
export type ServiceKind = (typeof kinds)[number];
export type ServiceCard = {
  id: string; kind: ServiceKind; name: Label; summary: Label; city: Label | null; featured: boolean;
  /** Nobody rates providers yet. */
  rating: null;
  links: { instagram?: string; tiktok?: string; youtube?: string };
};
export type ServiceProvider = ServiceCard & {
  about: Label | null;
  tags: Label[];
  /** No upload exists yet. */
  pictures: never[];
  /** The last three are personal and are not kept anywhere until it is decided who may see them. */
  facts: { gender: "male" | "female" | null; experienceYears: number | null; languages: Label[];
    heightCm: null; weightKg: null; eyeColor: null };
};
export type ServicesOverview = { counts: Record<ServiceKind, number>; featured: ServiceCard[] };
export type ServiceList = { items: ServiceCard[]; total: number; page: number; size: number };

const isKind = (value: unknown): value is ServiceKind => kinds.includes(value as ServiceKind);
const cards = (rows: unknown) => (rows as Omit<ServiceCard, "rating">[]).map(row => ({ ...row, rating: null }));
/** The refusal, or null for a member who may look. */
const stopped = (member: Member) => closed("services")
  ?? (permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, "vendor.service.read",
    member.merchantId) ? null : refuse("denied"));

export async function servicesOverview(member: Member): Promise<Result<ServicesOverview>> {
  return stopped(member) ?? ask(member.query, "service_private.services_overview($1)", [member.merchantId],
    ({ counts, featured }) => ({ counts: counts as ServicesOverview["counts"], featured: cards(featured) }));
}

/** Featured ones first, then by name. `search` looks at the card and the tags, in both languages. */
export async function listServices(member: Member, kind: unknown, input: Record<string, unknown>): Promise<Result<ServiceList>> {
  const no = stopped(member);
  if (no) return no;
  if (!isKind(kind)) return refuse("missing");
  const paging = readPaging(input);
  const search = typeof input.search === "string" ? input.search.trim() : "";
  const errors: Errors = "errors" in paging ? Object.fromEntries(Object.keys(paging.errors).map(name => [name, "invalid"])) : {};
  if (search.length > 100) errors.search = "too_long";
  if (Object.keys(errors).length || "errors" in paging) return invalid(errors);
  return ask(member.query, "service_private.list_services($1,$2,$3,$4::integer,$5::integer)",
    [member.merchantId, kind, search || null, paging.page, paging.size],
    ({ items, total, page, size }) => ({ items: cards(items), total, page, size }) as ServiceList);
}

/** An unknown provider and one that is no longer listed get the same answer. */
export async function readService(member: Member, kind: unknown, id: unknown): Promise<Result<ServiceProvider>> {
  const no = stopped(member);
  if (no) return no;
  if (!isKind(kind) || !isId(id)) return refuse("missing");
  return ask(member.query, "service_private.read_service($1,$2,$3)", [member.merchantId, kind, id], ({ provider }) => {
    const { gender, experienceYears, languages, ...rest } = provider as ServiceCard
      & Pick<ServiceProvider, "about" | "tags"> & Pick<ServiceProvider["facts"], "gender" | "experienceYears" | "languages">;
    return { ...rest, rating: null, pictures: [],
      facts: { gender, experienceYears, languages, heightCm: null, weightKg: null, eyeColor: null } };
  });
}

/** Under /api/vendor/services/{store}, with /{kind} for a list and /{kind}/{id} for one of them. */
export function services(app: App | null, request: Request, store: string, kind?: string, id?: string) {
  return serve(app, request, found => found.who.member(request.headers, store), {
    GET: kind === undefined ? { run: servicesOverview }
      : id === undefined ? { takes: ["search", "page", "size"], run: (member, input) => listServices(member, kind, input) }
      : { run: member => readService(member, kind, id) },
  });
}
