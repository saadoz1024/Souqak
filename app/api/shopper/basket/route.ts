// The basket of the signed-in person. GET reads it. POST { revision, change } changes it and answers with
// the whole new basket. With the header X-Souqak-Account another account answers 409 other_account.
// `change` is one of the changes of lib/server/shopper-basket.ts, or { type: "clear" }.
import { app } from "../../../../lib/server/request.ts";
import { failed, otherAccount, readJson, refuse, send, stop } from "../../../../lib/server/route.ts";
import { changeBasket, clearBasket, readBasket } from "../../../../lib/server/shopper-basket.ts";
import { shownBasket } from "../../../../lib/server/shown-basket.ts";

export const runtime = "nodejs";

const clears = (change: unknown) =>
  !!change && typeof change === "object" && (change as { type?: unknown }).type === "clear" && Object.keys(change).length === 1;

async function basket(request: Request) {
  try {
    const open = await app();
    if (!open) return refuse(404, "missing");
    const stopped = stop(request, open.origin, ["GET", "POST"]);
    if (stopped) return stopped;
    const person = await open.who.person(request.headers);
    if (!person) return refuse(401, "signed_out");
    const other = otherAccount(request, person);
    if (other) return other;
    if (request.method === "GET") return send(shownBasket(await readBasket(person)));
    const body = await readJson(request);
    if (body instanceof Response) return body;
    const { revision, change, ...unknown } = body;
    const [extra] = Object.keys(unknown);
    if (extra !== undefined) return refuse(400, "invalid", { fields: { body: "invalid" } });
    return send(shownBasket(clears(change) ? await clearBasket(person, revision) : await changeBasket(person, revision, change)));
  } catch (error) {
    return failed(error);
  }
}

export { basket as GET, basket as POST };
