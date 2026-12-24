// For the machines that watch the app. It says only yes or no: no versions, no names, no reasons.
//
//   /api/health              200 when people can use the app, 503 while the database does not answer
//   /api/health?only=alive   200 as long as this process answers. For a check that restarts the app: a restart
//                            does not bring a database back
//
// It answers under any host name, because such a check calls the container by its address.
import { appDatabase } from "../../../lib/server/db.ts";
import { app } from "../../../lib/server/request.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Shorter than the time that a platform usually gives a check.
const limitMs = 4_000;

async function ask() {
  try {
    const database = await appDatabase();
    // app() also reads the settings, and throws when one is wrong.
    if (!database || !await app()) return false;
    await database.query(null, "SELECT 1", [], { readOnly: true, signal: AbortSignal.timeout(limitMs) });
    return true;
  } catch (error) {
    // Its text can quote an address or a login.
    console.error("Not ready:", (error as { code?: unknown } | null)?.code ?? "the database did not answer");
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
