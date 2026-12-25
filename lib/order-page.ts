// What every page of one order needs before it is drawn (W043, W044, W047). Server only.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { OrderPage } from "../components/store/order-summary";
import { publicSnapshot } from "./dashboard-server";
import { visibleLabels } from "./labels";
import { productPicture } from "./product-picture";
import { shownOrder } from "./server/checkout-submission";
import { readOrder } from "./server/orders";
import type { Person } from "./server/request";
import { pieces, storedLines } from "./shop-basket";
import { shopVisitor } from "./visitor";

export const pageLanguage = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

/** `here` is the page's own address. A guest signs in first and comes back to it. `person` stays on the server. */
export async function openOrder(id: string, here: string): Promise<{ page: OrderPage; person: Person | null }> {
  const [lang, sent] = [await pageLanguage(), await headers()];
  const [categories, { visitor, person, basket }] = await Promise.all([
    // Only the menu of the header needs the public list.
    publicSnapshot(sent).then(snapshot => visibleLabels(snapshot.query(new URLSearchParams()).items).categories).catch(() => []),
    shopVisitor(sent),
  ]);
  if (visitor === "out") redirect("/sign-in?next=" + encodeURIComponent(here));
  const read = person && await readOrder(person, id);
  const order = read?.ok ? await shownOrder(read.value) : null;
  const refused = read && !read.ok && (read.code === "missing" || read.code === "denied") ? read.code : "unavailable";
  const lines = basket && storedLines(basket, lang);
  const page: OrderPage = {
    lang, categories, visitor, owner: person?.accountId ?? null, count: lines && pieces(lines), here, order,
    why: order ? null : visitor === "closed" ? "closed" : refused,
    pictures: Object.fromEntries((order?.stores ?? []).flatMap(({ lines }) => lines).map(({ slug }) => [slug, productPicture(slug)])),
  };
  return { page, person };
}
