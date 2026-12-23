import "server-only";
import type { Store } from "../appearance";
import { appearanceSource, readCommand, shape, validateLayout } from "./appearance";
import { localReviewRequest } from "./local-inventory-enabled";

type Selection = Readonly<{
  accountId: string;
  merchantId: string;
  membershipVersion: string;
  source: Store;
}>;

type AppearanceQuery = (sql: string, params: (string | null)[]) =>
  Promise<{ rows: Record<string, unknown>[] }>;

export type MerchantAppearanceBinding = Readonly<{
  origin: string;
  resolve: (session: string) => Selection | null;
  queryAs: (accountId: string, ...args: Parameters<AppearanceQuery>) => ReturnType<AppearanceQuery>;
  // Roll back when the callback throws and return its value only after commit.
  transactionAs?: <T>(accountId: string, run: (query: AppearanceQuery) => Promise<T>) => Promise<T>;
}>;

const headers = { "Cache-Control": "no-store" };
const failure = (status: number) => new Response(null, { status, headers });
const sessionEnded = Symbol();

function revision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function appearanceBinding() {
  return (globalThis as typeof globalThis & {
    readonly souqakMerchantAppearance?: MerchantAppearanceBinding;
  }).souqakMerchantAppearance;
}

function bearerSession(request: Request) {
  return request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
}

export async function merchantAppearance(request: Request, merchantId: string) {
  const binding = appearanceBinding();
  if (!binding || process.env.SOUQAK_LOCAL_APPEARANCE_DRAFT !== "1" ||
      !localReviewRequest(request.headers, binding.origin)) return failure(404);
  if (request.method !== "GET" && request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
  const write = request.method === "POST";
  if (write && request.headers.get("origin") !== binding.origin) return failure(403);

  try {
    const session = bearerSession(request);
    const selected = session && binding.resolve(session);
    if (!session || !selected) return failure(401);
    if (selected.merchantId !== merchantId) return failure(403);

    const search = new URL(request.url).search;
    const preview = !write && /^\?preview=([1-9][0-9]{0,15})$/.exec(search);
    if (search && (!preview || !revision(Number(preview[1])))) return failure(400);

    let expected: string | null = null;
    let draft: string | null = null;
    if (write) {
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415);
      const input = await readCommand(request);
      if (!shape(input, ["revision", "draft"]) || !revision(input.revision)) return failure(400);
      const layout = validateLayout(input.draft, selected.source);
      if (!layout) return failure(400);
      expected = String(input.revision);
      draft = JSON.stringify(layout);
    }

    const access = async (query: AppearanceQuery) => {
      // Recheck the immutable selection inside the save transaction so expiry rolls back the write.
      if (binding.resolve(session) !== selected) throw sessionEnded;
      const { rows } = await query(
        "SELECT * FROM appearance_private.access_draft($1,$2,$3,$4::bigint,$5::jsonb)",
        [selected.accountId, selected.merchantId, selected.membershipVersion, expected, draft]);
      if (binding.resolve(session) !== selected) throw sessionEnded;
      const row = rows[0];
      if (rows.length !== 1 || !row) throw new Error("Invalid draft result");
      if (row.outcome === "denied") return failure(403);
      if (row.outcome === "stale") return failure(409);
      if (row.outcome !== "ok" || typeof row.revision !== "string") throw new Error("Invalid draft result");
      const savedRevision = Number(row.revision);
      if (!revision(savedRevision)) throw new Error("Invalid saved revision");
      // Also a draft that holds only parts this editor does not know, as after an approval.
      if (row.layout === null)
        return preview ? failure(404) : Response.json({ revision: savedRevision, draft: null }, { headers });
      if (preview && savedRevision !== Number(preview[1])) return failure(409);
      const layout = validateLayout(row.layout, selected.source);
      if (!layout || savedRevision === 0) throw new Error("Invalid saved draft");
      if (preview) {
        return Response.json({ revision: savedRevision, layout, shop: appearanceSource(selected.source) }, { headers });
      }
      return Response.json({ revision: savedRevision, draft: layout }, { headers });
    };
    if (!write) return await access((sql, params) => binding.queryAs(selected.accountId, sql, params));
    if (!binding.transactionAs) return failure(503);
    return await binding.transactionAs(selected.accountId, access);
  } catch (error) {
    return failure(error === sessionEnded ? 403 : 503);
  }
}

export async function publishMerchantAppearance(request: Request, merchantId: string) {
  const binding = appearanceBinding();
  if (!binding?.transactionAs || process.env.SOUQAK_LOCAL_APPEARANCE_PUBLISH !== "1" ||
      !localReviewRequest(request.headers, binding.origin)) return failure(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("origin") !== binding.origin) return failure(403);

  try {
    const session = bearerSession(request);
    const selected = session && binding.resolve(session);
    if (!session || !selected) return failure(401);
    if (selected.merchantId !== merchantId) return failure(403);
    if (new URL(request.url).search) return failure(400);
    if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return failure(415);
    const input = await readCommand(request);
    if (!shape(input, ["revision"]) || !revision(input.revision) || input.revision === 0)
      return failure(400);
    const expected = String(input.revision);

    return await binding.transactionAs(selected.accountId, async query => {
      if (binding.resolve(session) !== selected) throw sessionEnded;
      const { rows } = await query(
        "SELECT * FROM appearance_private.publish_draft($1,$2,$3,$4::bigint)",
        [selected.accountId, selected.merchantId, selected.membershipVersion, expected]);
      if (binding.resolve(session) !== selected) throw sessionEnded;
      const row = rows[0];
      if (rows.length !== 1 || !row) throw new Error("Invalid publish result");
      if (row.outcome === "denied") return failure(403);
      if (row.outcome === "stale" || row.outcome === "unreviewed") return failure(409);
      if (row.outcome !== "ok" || row.published_revision !== expected)
        throw new Error("Invalid published revision");
      return Response.json({ publishedRevision: input.revision }, { headers });
    });
  } catch (error) {
    return failure(error === sessionEnded ? 403 : 503);
  }
}
