import { parseMetadata, type Metadata, type Parent } from "./documents.ts";

type Row = { id: string; mediaType: string; bytes: number };
type Query = (sql: string, args: (string | number | null)[]) =>
  Promise<{ rows: Row[]; rowCount: number | null }>;

/**
 * Trusted server injection only. Pin a fresh transaction to one connection,
 * commit before resolving, roll back and rethrow on failure. On every read
 * verify login, selection generation and membership version, bind the selected
 * merchant and non-owner principal with ready_documents RLS active. Deny stale
 * context. No mapping, grants, session management or file delivery here.
 * Never supply the processing transaction to a reader or expose it to clients.
 */
export type Transaction = <T>(work: (query: Query) => Promise<T>) => Promise<T>;

const table = "document_private.metadata";
const slug = (value: string) => typeof value === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);

function binding(merchant: string, parent: Parent) {
  const { kind, id } = parent ?? {};
  if (!slug(merchant) || !slug(id) || (kind !== "order" && kind !== "request")) return null;
  return [merchant, kind === "order" ? id : null, kind === "request" ? id : null];
}

// Legacy rows may have bypassed validation. Never round them through JS Date.
export const exact = ["expires_at", "retain_until"].map(field =>
  `extract(epoch FROM ${field}) * 1000 BETWEEN 1 AND 9007199254740991
   AND ${field} = date_trunc('milliseconds', ${field}, 'UTC')`).join(" AND ");

export function createDocumentReader(transaction: Transaction, merchant: string) {
  async function find(parent: Parent, id: string | null) {
    const link = binding(merchant, parent);
    if (!link) return [];
    return transaction(async query => {
      // RLS additionally checks the current document link, both grants and readiness.
      const { rows } = await query(`SELECT document_id AS id, media_type AS "mediaType", bytes
        FROM ${table} WHERE merchant_id=$1 AND order_id IS NOT DISTINCT FROM $2
        AND request_id IS NOT DISTINCT FROM $3 AND ($4::text IS NULL OR document_id=$4)
        AND ${exact} ORDER BY document_id`, [...link, id]);
      return rows.map(({ id, mediaType, bytes }) => ({ id, mediaType, bytes }));
    });
  }
  return {
    list: (parent: Parent) => find(parent, null),
    async read(parent: Parent, id: string) {
      if (!slug(id)) return null;
      const rows = await find(parent, id);
      return rows.length === 1 && rows[0]!.id === id ? rows[0]! : null;
    },
  };
}

// Integer days plus bounded remainder avoid floating epoch seconds even at MAX_SAFE_INTEGER.
function timestamp(parameter: string) {
  return `((date '1970-01-01' + (${parameter}::bigint / 86400000)::int
    + (${parameter}::bigint % 86400000) * interval '1 millisecond') AT TIME ZONE 'UTC')`;
}

/** Trusted scanner/retention worker only. Both migrations required. The
 * server clock checks admission, PostgreSQL statement time governs expiry.
 * Raw SQL can coerce fractional inputs, so all registrations must use insert.
 * Pruning removes metadata only. Spent IDs remain reserved indefinitely.
 */
export function createDocumentProcessor(transaction: Transaction, clock: () => number) {
  async function change(sql: string, args: Parameters<Query>[1]) {
    try {
      return await transaction(async query => (await query(sql, args)).rowCount === 1);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === "23505" || code === "23514" || code === "23503") return false;
      throw error;
    }
  }
  return {
    async insert(merchant: string, parent: Parent, id: string, input: Metadata) {
      const link = binding(merchant, parent);
      const meta = parseMetadata(input, clock());
      if (!link || !slug(id) || !meta) return false;
      return change(`INSERT INTO ${table}
        (merchant_id,order_id,request_id,document_id,media_type,bytes,expires_at,retain_until)
        VALUES ($1,$2,$3,$4,$5,$6,${timestamp("$7")},${timestamp("$8")})`,
        [...link, id, meta.mediaType, meta.bytes, meta.expiresAt, meta.retainUntil]);
    },
    async finish(id: string, scan: "clean" | "failed") {
      if (!slug(id) || (scan !== "clean" && scan !== "failed")) return false;
      return change(`UPDATE ${table} SET scan=$2, complete=($2='clean')
        WHERE document_id=$1 AND scan='pending' AND NOT complete AND NOT revoked
        AND expires_at > statement_timestamp() AND ${exact}`, [id, scan]);
    },
    async revoke(id: string) {
      return slug(id) && change(`UPDATE ${table} SET revoked=true
        WHERE document_id=$1 AND NOT revoked`, [id]);
    },
    prune: () => transaction(async query => (await query(
      `DELETE FROM ${table} WHERE retain_until <= statement_timestamp()`, [])).rowCount ?? 0),
  };
}
