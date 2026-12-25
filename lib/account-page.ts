// What every page of the shopper's own account needs before it is drawn (W045, W046, W049, W050). Server only.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AccountPage } from "../components/store/account-frame";
import { publicSnapshot } from "./dashboard-server";
import { visibleLabels } from "./labels";
import { listOrders } from "./server/orders";
import type { Person } from "./server/request";
import { pieces, storedLines } from "./shop-basket";
import { shopVisitor } from "./visitor";

export const pageLanguage = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

/** `here` is the page's own address. A guest signs in first and comes back to it. `person` stays on the server. */
export async function openAccount(here: string): Promise<{ page: AccountPage; person: Person | null }> {
  const [lang, sent] = [await pageLanguage(), await headers()];
  const [categories, { visitor, person, basket }] = await Promise.all([
    // Only the menu of the header needs the public list.
    publicSnapshot(sent).then(snapshot => visibleLabels(snapshot.query(new URLSearchParams()).items).categories).catch(() => []),
    shopVisitor(sent),
  ]);
  if (visitor === "out") redirect("/sign-in?next=" + encodeURIComponent(here));
  // The smallest page there is: only its total is shown, beside "My orders".
  const listed = person && await listOrders(person, { page: "1", size: "1" }).catch(() => null);
  const lines = basket && storedLines(basket, lang);
  return {
    page: { lang, categories, visitor, owner: person?.accountId ?? null, count: lines && pieces(lines), orders: listed?.ok ? listed.value.total : null },
    person,
  };
}
