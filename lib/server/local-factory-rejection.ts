import { permits } from "../membership.ts";
import type { Database } from "./db.ts";
import type { Member } from "./request.ts";

type Fixture = {
  origin: string;
  database: Promise<Database>;
  admits: (account: string, store: string) => boolean;
};

// Only the loopback runner installs this authority, alongside its disposable database.
const shared = globalThis as typeof globalThis & {
  souqakDatabase?: Promise<Database>;
  souqakFactoryRejectionFixture?: Fixture;
};

export function mayRejectLocalFactoryRequest(origin: string, actor: Member) {
  const fixture = shared.souqakFactoryRejectionFixture;
  if (!fixture || !shared.souqakDatabase || fixture.database !== shared.souqakDatabase || fixture.origin !== origin ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || process.env.SOUQAK_DATABASE_URL !== "embedded" ||
    !fixture.admits(actor.accountId, actor.merchantId)) return false;
  const identity = { userId: actor.accountId, merchantId: actor.merchantId };
  return permits(identity, actor.memberships, "factory.request.read", actor.merchantId) &&
    permits(identity, actor.memberships, "factory.request.reject", actor.merchantId);
}
