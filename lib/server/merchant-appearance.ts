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

export type MerchantAppearanceBinding = Readonly<{
  origin: string;
  resolve: (session: string) => Selection | null;
  queryAs: (accountId: string, sql: string, params: (string | null)[]) =>
    Promise<{ rows: Record<string, unknown>[] }>;
}>;

const headers = { "Cache-Control": "no-store" };
const failure = (status: number) => new Response(null, { status, headers });

function revision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function merchantAppearance(request: Request, merchantId: string) {
  const binding = (globalThis as typeof globalThis & {
    readonly souqakMerchantAppearance?: MerchantAppearanceBinding;
  }).souqakMerchantAppearance;
  if (!binding || process.env.SOUQAK_LOCAL_APPEARANCE_DRAFT !== "1" ||
      !localReviewRequest(request.headers, binding.origin)) return failure(404);
  if (request.method !== "GET" && request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
  const write = request.method === "POST";
  if (write && request.headers.get("origin") !== binding.origin) return failure(403);

  try {
    const session = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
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

    // A trusted launcher returns the same immutable selection while a session is live.
    if (binding.resolve(session) !== selected) return failure(403);
    const { rows } = await binding.queryAs(selected.accountId,
      "SELECT * FROM appearance_private.access_draft($1,$2,$3,$4::bigint,$5::jsonb)",
      [selected.accountId, selected.merchantId, selected.membershipVersion, expected, draft]);
    if (binding.resolve(session) !== selected) return failure(403);
    const row = rows[0];
    if (rows.length !== 1 || !row) return failure(503);
    if (row.outcome === "denied") return failure(403);
    if (row.outcome === "stale") return failure(409);
    if (row.outcome !== "ok" || typeof row.revision !== "string") return failure(503);
    const savedRevision = Number(row.revision);
    if (!revision(savedRevision)) return failure(503);
    if (row.layout === null && savedRevision === 0)
      return preview ? failure(404) : Response.json({ revision: 0, draft: null }, { headers });
    if (preview && savedRevision !== Number(preview[1])) return failure(409);
    const layout = validateLayout(row.layout, selected.source);
    if (!layout || savedRevision === 0) return failure(503);
    if (preview) {
      return Response.json({ revision: savedRevision, layout, shop: appearanceSource(selected.source) }, { headers });
    }
    return Response.json({ revision: savedRevision, draft: layout }, { headers });
  } catch {
    return failure(503);
  }
}
