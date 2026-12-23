// One transaction of one person for one business, on either way to the database. Server only.
import type { Database } from "./db.ts";

/** An exclusive idle connection that is logged in as the person themselves. */
type Lease<Query> = { query: Query; release(discard: boolean): void | Promise<void> };
/** The app's one database, or a login of the person's own. */
export type AccountSource<Query> = Database | ((accountId: string) => Promise<Lease<Query>>);

type Scope = Readonly<{
  accountId: string;
  merchantId: string;
  readOnly: boolean;
  /** How a login of the person ends a good transaction. The app's database commits either way. */
  end: "COMMIT" | "ROLLBACK";
}>;

export async function inAccountScope<Query extends (sql: string, values: never[]) => Promise<unknown>, T>(
  source: AccountSource<Query>, { accountId, merchantId, readOnly, end }: Scope,
  work: (query: Query) => Promise<T>): Promise<T> {
  if (typeof source !== "function") {
    return source.transaction({ personId: accountId, businessId: merchantId },
      query => work(query as unknown as Query), { readOnly });
  }
  const db = await source(accountId);
  const run = db.query.bind(db) as unknown as (sql: string, values: unknown[]) => Promise<unknown>;
  // A connection is used again only after a confirmed end.
  let discard = true;
  let committing = false;
  try {
    await run("BEGIN ISOLATION LEVEL READ COMMITTED" + (readOnly ? " READ ONLY" : ""), []);
    let result: T;
    try {
      await run("SELECT set_config('souqak.merchant_id',$1,true)", [merchantId]);
      result = await work(db.query.bind(db) as Query);
      if (end === "COMMIT") {
        committing = true;
        await run("COMMIT", []);
        discard = false;
      }
    } catch (error) {
      await run("ROLLBACK", []);
      discard = committing;
      throw error;
    }
    if (end === "ROLLBACK") {
      await run("ROLLBACK", []);
      discard = false;
    }
    return result;
  } finally {
    await db.release(discard);
  }
}
