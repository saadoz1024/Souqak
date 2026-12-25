// For the machines that watch the app. It says only yes or no: no versions, no names, no reasons.
//
//   /api/health              200 when people can use the app, 503 while the database does not answer
//   /api/health?only=alive   200 as long as this process answers. For a check that restarts the app: a restart
//                            does not bring a database back
//
// It answers under any host name, because such a check calls the container by its address. It does not notice a
// database change that has not run yet: the release runs tools/migrate.mjs before the new app gets visitors.
import { appDatabase } from "../../../lib/server/db.ts";
import { integrations, wrongSetting } from "../../../lib/server/integrations.ts";
import { app } from "../../../lib/server/request.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shorter than the time that a platform usually gives a check.
const limitMs = 4_000;

/** The text of an error can quote an address or a login, so the log gets only words that we know. */
function why(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  // The code of a time limit is a number, which says nothing.
  if (typeof code === "string") return code;
  if (message === "Database login is not allowed") return "the database login is not allowed (see db.ts)";
  return /^SOUQAK_[A-Z_]+/.exec(String(message))?.[0] ?? "the database did not answer";
}

/** Without this key digital codes are off. A wrong one would do the same, and nobody would notice. */
function checkCodesKey() {
  const key = process.env.SOUQAK_CODES_KEY?.trim();
  if (key && Buffer.from(key, "base64").length !== 32) throw Error("SOUQAK_CODES_KEY must be 32 random bytes in base64");
}

/** With a payment company but without this login nobody can pay, and the shop would only say that payment is off. */
function checkPaymentsLogin() {
  if (integrations().payment && !process.env.SOUQAK_PAYMENTS_DATABASE_URL?.trim())
    throw wrongSetting("SOUQAK_PAYMENTS_DATABASE_URL", "is missing, but SOUQAK_PAYMENT is set");
}

async function ask() {
  try {
    checkCodesKey();
    const database = await appDatabase();
    // app() also reads the settings, and throws when one is wrong.
    if (!database || !await app()) return false;
    checkPaymentsLogin();
    await database.query(null, "SELECT 1", [], { readOnly: true, signal: AbortSignal.timeout(limitMs) });
    return true;
  } catch (error) {
    console.error("Not ready:", why(error));
    return false;
  }
}

// Everybody who asks at the same time shares one question, so that this address cannot use up the connections.
let asking: Promise<boolean> | undefined;

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (new URL(request.url).searchParams.get("only") === "alive") return Response.json({ alive: true }, { headers });
  const ready = await (asking ??= ask().finally(() => { asking = undefined; }));
  return Response.json({ alive: true, ready }, { status: ready ? 200 : 503, headers });
}
