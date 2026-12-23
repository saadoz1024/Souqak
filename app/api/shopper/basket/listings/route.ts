// GET ?slug=a&slug=b: what is on sale now under these names, to show a person before the basket of
// their device joins the basket of their account.
import { app } from "../../../../../lib/server/request.ts";
import { failed, otherAccount, refuse, send, stop } from "../../../../../lib/server/route.ts";
import { basketListings } from "../../../../../lib/server/shopper-basket.ts";
import { shownListings } from "../../../../../lib/server/shown-basket.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const open = await app();
    if (!open) return refuse(404, "missing");
    const stopped = stop(request, open.origin, ["GET"]);
    if (stopped) return stopped;
    const person = await open.who.person(request.headers);
    if (!person) return refuse(401, "signed_out");
    const other = otherAccount(request, person);
    if (other) return other;
    return send(shownListings(await basketListings(person, new URL(request.url).searchParams.getAll("slug"))));
  } catch (error) {
    return failed(error);
  }
}
