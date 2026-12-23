// The website a vendor builds: draft, versions, templates and what shoppers see of it. Server only.
// Shape of a page: lib/site-blocks.ts. Tables and database checks: db/migrations/2026-12-27-site-pages.sql.
import { permits } from "../membership.ts";
import { sitePages, type SitePage, type SitePageName } from "../site-blocks.ts";
import { checkSitePage } from "../site-check.ts";
import { siteTemplates } from "../site-templates.ts";
import { closed } from "./access-switches.ts";
import type { Query } from "./db.ts";
import type { Member, Who } from "./request.ts";
import { refuse as refuseRequest, send } from "./route.ts";
import { call, invalid, isId, isRevision, productCards, receive, refuse, unexpected, utc,
  type Fields, type Result } from "./settings-shared.ts";

/** Room for a page of the largest size, and the few words around it. */
const bodyLimit = 262_144;
/** Where the store's link is shown when publishing for the first time finds it taken. */
const linkField = "profile.handle";

export const isSitePage = (value: unknown): value is SitePageName => sitePages.some(name => name === value);

const rights = { read: "vendor.store.read", edit: "vendor.store.write", publish: "vendor.store.publish" } as const;
const may = (member: Member, step: keyof typeof rights) =>
  permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, rights[step], member.merchantId);
const badRevision = (value: unknown, name = "revision") => invalid({ [name]: value === undefined ? "required" : "invalid" });

/** Takes out what `gone` names: an entry of a list disappears, a link or picture becomes null. */
function without(value: unknown, gone: (named: Fields) => boolean): unknown {
  const hit = (one: unknown) => one !== null && typeof one === "object" && gone(one as Fields);
  if (Array.isArray(value)) return value.filter(one => !hit(one)).map(one => without(one, gone));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, hit(one) ? null : without(one, gone)]));
}

/** The draft with its number, the state of the products it names, the live version and the earlier ones.
 * `store` is the store page that publishing now would send out too, null when it is live already.
 * `open` is false while shoppers see nothing of the store: it was not opened yet, or Souqak stopped it. */
export async function readSitePage(member: Member, page: SitePageName): Promise<Result<Fields>> {
  if (!may(member, "read")) return refuse("denied");
  return call(member.query, "SELECT souqak.read_site_page($1,$2) AS answer", [member.merchantId, page],
    ({ outcome: _, ...answer }) => ({ ...answer, savedAt: utc(answer.savedAt),
      versions: (answer.versions as Fields[]).map(version => ({ ...version, at: utc(version.at) })) }));
}

export async function readSiteVersion(member: Member, page: SitePageName, version: unknown): Promise<Result<Fields>> {
  if (!may(member, "read")) return refuse("denied");
  if (!isRevision(version)) return refuse("missing");
  return call(member.query, "SELECT souqak.read_site_version($1,$2,$3::bigint) AS answer",
    [member.merchantId, page, version], ({ outcome: _, ...answer }) => answer);
}

async function store(member: Member, page: SitePageName, revision: string, input: unknown, template: string | null,
  action: "save" | "keep" | "template" | "restore"): Promise<Result<Fields>> {
  const checked = checkSitePage(input);
  if ("errors" in checked) return invalid(checked.errors);
  return call(member.query, "SELECT souqak.save_site_page($1,$2,$3::bigint,$4::jsonb,$5,$6) AS answer",
    [member.merchantId, page, revision, JSON.stringify(checked.value), template, action],
    answer => ({ revision: answer.revision, data: checked.value }));
}

/** The whole page. `revision` is the draft the person was looking at, "0" when there was none.
 * `keep` is for a save over a colleague's draft: that draft stays among the versions. */
export async function saveSitePage(member: Member, page: SitePageName, revision: unknown, data: unknown, keep?: unknown):
  Promise<Result<Fields>> {
  if (!may(member, "edit")) return refuse("denied");
  if (!isRevision(revision)) return badRevision(revision);
  if (keep !== undefined && typeof keep !== "boolean") return invalid({ keep: "invalid" });
  return store(member, page, revision, data, null, keep ? "keep" : "save");
}

/** Copies a ready page into the draft. The draft that was there stays among the versions. */
export async function chooseTemplate(member: Member, page: SitePageName, revision: unknown, id: unknown):
  Promise<Result<Fields>> {
  if (!may(member, "edit")) return refuse("denied");
  if (!isRevision(revision)) return badRevision(revision);
  const template = siteTemplates.find(one => one.id === id && one.page === page);
  if (!template) return invalid({ template: id === undefined ? "required" : "invalid" });
  return store(member, page, revision, template.data, template.id, "template");
}

/** Copies an earlier version into the draft. The draft that was there stays among the versions.
 * Products and pictures that no longer exist are left out, and `left` says how many. */
export async function restoreSiteVersion(member: Member, page: SitePageName, revision: unknown, version: unknown):
  Promise<Result<Fields>> {
  if (!may(member, "edit")) return refuse("denied");
  if (!isRevision(revision)) return badRevision(revision);
  if (!isRevision(version)) return badRevision(version, "version");
  const found = await readSiteVersion(member, page, version);
  if (!found.ok) return found;
  const products = new Set((found.value.products as { id: string }[]).map(one => one.id));
  const files = new Set(found.value.files as string[]);
  let left = 0;
  const data = without(found.value.data, ({ product, file }) => {
    const gone = (typeof product === "string" && !products.has(product)) || (typeof file === "string" && !files.has(file));
    if (gone) left++;
    return gone;
  });
  const saved = await store(member, page, revision, data, null, "restore");
  return saved.ok ? { ok: true, value: { ...saved.value, left } } : saved;
}

/** Shoppers see the draft with this number. While the store page was never published it goes out too, with its
 * contact, hours and policies. `storeRevision` is the draft of it that the person was looking at. Without it (or with null), or
 * when somebody changed it since, the answer is `store_unseen` with the newest number.
 * `open` false: published, but shoppers see it only once the store is open. */
export async function publishSitePage(member: Member, page: SitePageName, revision: unknown, storeRevision?: unknown):
  Promise<Result<Fields>> {
  if (!may(member, "publish")) return refuse("denied");
  if (!isRevision(revision)) return badRevision(revision);
  if (storeRevision !== undefined && storeRevision !== null && !isRevision(storeRevision)) return badRevision(storeRevision, "storeRevision");
  return call(member.query, "SELECT souqak.publish_site_page($1,$2,$3::bigint,$4::bigint) AS answer",
    [member.merchantId, page, revision, storeRevision ?? null],
    answer => ({ live: answer.revision, open: answer.open, ...(typeof answer.store === "string" && { store: answer.store }) }), linkField);
}

/** Shows an earlier published version at once. `revision` is the live version the person was looking at. */
export async function showSiteVersion(member: Member, page: SitePageName, revision: unknown, version: unknown):
  Promise<Result<Fields>> {
  if (!may(member, "publish")) return refuse("denied");
  if (!isRevision(revision)) return badRevision(revision);
  if (!isRevision(version)) return badRevision(version, "version");
  return call(member.query, "SELECT souqak.show_site_version($1,$2,$3::bigint,$4::bigint) AS answer",
    [member.merchantId, page, version, revision], answer => ({ live: answer.revision }));
}

/** What a shopper sees: the live page, and today's name, price and state of its products. A product that is
 * hidden now is in no list, and a link to it is null. So is a link to a contact that the store has not given, and a picture that was deleted. */
export async function publicSitePage(guest: Query, handle: string, page: SitePageName): Promise<Result<Fields>> {
  const off = closed("stores");
  if (off) return off;
  const found = await call(guest, "SELECT souqak.public_site_page($1,$2) AS answer", [handle, page], answer => answer);
  if (!found.ok) return found;
  const named = found.value.named as { id: string; slug: string }[];
  const cards = new Map((await productCards(guest, named.map(one => one.slug))).map(card => [card.slug, card]));
  const products = named.flatMap(({ id, slug }) => cards.has(slug) ? [{ id, ...cards.get(slug)! }] : []);
  const seen = new Set(products.map(one => one.id));
  const files = new Set(found.value.files as string[]);
  const contact = found.value.contact as Record<string, string | null> | null;
  return { ok: true, value: {
    revision: found.value.revision,
    data: without(found.value.data, named => (typeof named.product === "string" && !seen.has(named.product))
      || (typeof named.file === "string" && !files.has(named.file))
      || (typeof named.contact === "string" && !contact?.[named.contact])) as SitePage,
    contact, products, newest: await productCards(guest, found.value.newest as string[]),
  } };
}

// ---------------------------------------------------------------- Requests

const actions: Record<string, { fields: string[]; run(member: Member, page: SitePageName, input: Fields): Promise<Result<Fields>> }> = {
  save: { fields: ["data", "keep"], run: (member, page, input) => saveSitePage(member, page, input.revision, input.data, input.keep) },
  template: { fields: ["template"], run: (member, page, input) => chooseTemplate(member, page, input.revision, input.template) },
  restore: { fields: ["version"], run: (member, page, input) => restoreSiteVersion(member, page, input.revision, input.version) },
  publish: { fields: ["storeRevision"], run: (member, page, input) => publishSitePage(member, page, input.revision, input.storeRevision) },
  show: { fields: ["version"], run: (member, page, input) => showSiteVersion(member, page, input.revision, input.version) },
};

/** /api/vendor/site/{store}/{page} is the draft: GET, or POST with an action. /{version} below it reads one version. */
export function createSite(resolve: Who["member"], origin: string) {
  return (request: Request, storeId: string, path: readonly string[] = []): Promise<Response> => {
    const [page, version, ...rest] = path;
    if (!isSitePage(page) || rest.length) return Promise.resolve(refuseRequest(404, "missing"));
    return receive(request, origin, version === undefined ? ["GET", "POST"] : ["GET"],
      async () => isId(storeId) ? resolve(request.headers, storeId) : null, async (member, input) => {
        if (member.merchantId !== storeId) return refuseRequest(403, "denied");
        if (!input) {
          if (new URL(request.url).search) return refuseRequest(400, "invalid");
          return send(version === undefined ? await readSitePage(member, page) : await readSiteVersion(member, page, version));
        }
        const name = input.action;
        const action = typeof name === "string" && Object.hasOwn(actions, name) ? actions[name] : undefined;
        if (!action) return send(invalid({ action: name === undefined ? "required" : "invalid" }));
        const extra = unexpected(input, "action", "revision", ...action.fields);
        return send(extra ? invalid(extra) : await action.run(member, page, input));
      }, bodyLimit);
  };
}
