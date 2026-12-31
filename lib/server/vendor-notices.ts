// The notices on the vendor home. Server only. The bell has its own routes and asks less: see notifications.ts.
import { listNotices, markNotices } from "./notifications.ts";
import type { Member, Who } from "./request.ts";
import { failed, readJson, refuse, send, stop } from "./route.ts";

/** The categories a vendor's notices can have: those of the store and those of the account. */
export const noticeTopics = {
  orders: { ar: "الطلبات", en: "Orders" },
  payments: { ar: "المدفوعات", en: "Payments" },
  customers: { ar: "العملاء", en: "Customers" },
  messages: { ar: "الرسائل", en: "Messages" },
  quotes: { ar: "عروض الأسعار", en: "Quotes" },
  stock: { ar: "المخزون", en: "Stock" },
  stores: { ar: "المتجر", en: "Store" },
  team: { ar: "الفريق", en: "Team" },
  security: { ar: "الأمان", en: "Security" },
} as const;
export type NoticeTopic = keyof typeof noticeTopics;

export const isNoticeTopic = (value: unknown): value is NoticeTopic =>
  typeof value === "string" && Object.hasOwn(noticeTopics, value);

/** The bell alone asks only for the right behind each notice. A page of the vendor home needs an open store and both rights
 * of the home. They are asked in the same statement as the read or the marking, because one can end after the page's check. */
const withHomeRights = (member: Member): Member => ({
  ...member,
  query(sql, values = []) {
    const call = /^SELECT (souqak\.(?:list|mark)_notifications\(.+\)) AS answer$/.exec(sql)?.[1];
    if (!call) throw Error("Not a call for the notices");
    const store = `$${values.length + 1}::text`;
    return member.query(`SELECT CASE WHEN souqak.allowed(${store}, 'vendor.order.read')
      AND souqak.allowed(${store}, 'vendor.catalog.read')
      AND EXISTS (SELECT FROM souqak.my_memberships() m WHERE m.merchant_id = ${store} AND m.store_active) THEN ${call} ELSE '{"outcome":"denied"}'::jsonb END AS answer`,
    [...values, member.merchantId]);
  },
});

export const listHomeNotices = (member: Member, input: Record<string, unknown> = {}) => listNotices(withHomeRights(member), input);

/** POST `{ ids }` marks those notices of the person's inbox in this store as read. `open` comes from request.ts. */
export function createHomeNoticeMarks(open: Who["member"], origin: string) {
  return async function marks(request: Request, store: string): Promise<Response> {
    const stopped = stop(request, origin, ["POST"]);
    if (stopped) return stopped;
    try {
      // The body can arrive slowly, so who is asking is looked up after it.
      const body = await readJson(request);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store) || store.length > 128) return refuse(403, "denied");
      const member = await open(request.headers, store);
      if (!member) return refuse(401, "signed_out");
      if (body instanceof Response) return body;
      const { ids, ...rest } = body;
      if (Object.keys(rest).length)
        return send({ ok: false, code: "invalid", errors: Object.fromEntries(Object.keys(rest).map(key => [key, "not_supported"])) });
      return send(await markNotices(withHomeRights(member), { ids }));
    } catch (error) {
      return failed(error);
    }
  };
}
