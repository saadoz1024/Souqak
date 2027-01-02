import { createHash } from "node:crypto";
import { once } from "node:events";
import { limits } from "../lib/server/auth.ts";
import {
  createMerchantHandover, createMerchantInvitationCancellation, createMerchantInvitationIssuance,
} from "../lib/server/merchant-handover.ts";
import { createTeamRepository } from "../lib/server/team-repository.ts";
import { createVendorStaffReview } from "../lib/server/vendor-staff-review.ts";
import { preparePreview, protectedPreviewConfig } from "./render-preview.mjs";

const host = "merchant-handover.test";
const database = "souqak_handover_fixture";
const user = "handover_fixture";
const hex = /^[a-f0-9]{64}$/;

function configuration(env) {
  if (env.SOUQAK_PREVIEW_MODE !== "local-handover") throw new Error();
  const { dbPort, dbPassword, stores, sessions, issueInvitations, cancelInvitations, staffReview } =
    JSON.parse(env.SOUQAK_LOCAL_HANDOVER ?? "null") ?? {};
  if (!Number.isInteger(dbPort) || dbPort < 1024 || dbPort > 65535 || dbPort === 5432 || dbPort === 55432 ||
      typeof dbPassword !== "string" || !hex.test(dbPassword) ||
      !Array.isArray(stores) || stores.length === 0 || new Set(stores).size !== stores.length ||
      !stores.every(store => typeof store === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store)) ||
      !Array.isArray(sessions) || sessions.length === 0) throw new Error();

  const now = Date.now();
  const principals = new Map();
  for (const { digest, accountId, expiresAt } of sessions) {
    if (typeof digest !== "string" || !hex.test(digest) || principals.has(digest) ||
        typeof accountId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(accountId) ||
        !Number.isSafeInteger(expiresAt) || expiresAt > now + limits.sessionMs) throw new Error();
    principals.set(digest, Object.freeze({ accountId, expiresAt }));
  }

  return {
    dbPort, dbPassword, stores, issueInvitations: issueInvitations === true,
    cancelInvitations: cancelInvitations === true,
    staffReview: staffReview === true,
    fixtureAccounts: new Set([...principals.values()].map(principal => principal.accountId)),
    auth: {
      resolve(session) {
        if (!hex.test(session)) return null;
        const digest = createHash("sha256").update(session).digest("hex");
        const principal = principals.get(digest);
        return principal && Date.now() < principal.expiresAt ? principal : null;
      },
    },
  };
}

function bindHandover(name, handle) {
  Object.defineProperty(globalThis, name, {
    value(request, store) {
      // The Basic gate strips Authorization before Next. Use a separate credential for this pilot.
      const headers = new Headers(request.headers);
      const session = headers.get("x-souqak-handover-session");
      headers.delete("x-souqak-handover-session");
      headers.delete("authorization");
      if (session && hex.test(session)) headers.set("authorization", "Bearer " + session);
      return handle(new Request(request.url, {
        method: request.method, headers, body: request.body, duplex: "half",
      }), store);
    },
  });
}

function fail() {
  console.error("Local handover preview failed. Check the build and fixture configuration.");
  process.exit(1);
}

try {
  const gate = protectedPreviewConfig(process.env, host, `https://${host}`, 0);
  const { dbPort, dbPassword, stores, auth, issueInvitations, cancelInvitations, staffReview, fixtureAccounts } =
    configuration(process.env);
  delete process.env.SOUQAK_LOCAL_HANDOVER;
  const { Pool } = await import("pg");
  const pool = new Pool({ host: "127.0.0.1", port: dbPort, user, password: dbPassword, database,
    max: 2, ssl: false, connectionTimeoutMillis: 1500, statement_timeout: 5000 });
  pool.on("error", fail);
  const identity = await pool.query(`SELECT 1 FROM pg_roles
    WHERE rolname = current_user AND NOT rolsuper AND NOT rolbypassrls
    AND has_table_privilege(current_user, 'team_private.state', 'SELECT')
    AND has_table_privilege(current_user, 'team_private.state', 'UPDATE')`);
  if (identity.rowCount !== 1) throw new Error();
  for (const store of stores) {
    await createTeamRepository(pool, auth, store, Date.now, () => false).read();
  }
  bindHandover("souqakMerchantHandover", createMerchantHandover(pool, auth, stores));
  if (issueInvitations)
    bindHandover("souqakMerchantInvitationIssuance", createMerchantInvitationIssuance(pool, auth, stores, fixtureAccounts));
  if (cancelInvitations)
    bindHandover("souqakMerchantInvitationCancellation",
      createMerchantInvitationCancellation(pool, auth, stores, fixtureAccounts));
  if (staffReview)
    Object.defineProperty(globalThis, "souqakVendorStaffReview", {
      value: createVendorStaffReview(pool, auth, stores, fixtureAccounts, gate.origin),
    });
  const { server } = await preparePreview(gate);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.on("error", fail);
  console.log(`Local handover preview listening on ${server.address().port}`);
} catch {
  fail();
}
