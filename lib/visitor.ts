// What a shop page needs to know about the person who opens it. Server only.
import { app, type Person } from "./server/request.ts";
import { readBasket, type Basket } from "./server/shopper-basket.ts";
import { shownBasket } from "./server/shown-basket.ts";

/** `closed` means that this app runs without accounts. */
export type Visitor = "closed" | "out" | "in";

export async function visitor(headers: Headers): Promise<Visitor> {
  return (await shopper(headers)).visitor;
}

async function shopper(headers: Headers): Promise<{ visitor: Visitor; person: Person | null; failed?: boolean }> {
  try {
    const running = await app();
    if (!running) return { visitor: "closed", person: null };
    const person = await running.who.person(headers);
    return { visitor: person ? "in" : "out", person };
  } catch {
    // The page itself still works for a guest. Signing in then says what is wrong.
    return { visitor: "out", person: null, failed: true };
  }
}

/** The person and the basket of their account. The basket is null for a guest, and when it could not be read. */
export async function shopVisitor(headers: Headers): Promise<{ visitor: Visitor; person: Person | null; basket: Basket | null }> {
  const found = await shopper(headers);
  // Nobody could check the session. That is not a guest, whose basket would be another one.
  if (found.failed && /souqak-session=/.test(headers.get("cookie") ?? "")) return { visitor: "in", person: null, basket: null };
  const read = found.person && shownBasket(await readBasket(found.person));
  return { ...found, basket: read?.ok ? read.value : null };
}
