// The commission that a vendor offers to marketers. Only the percentage is kept: who is a marketer, which order is
// theirs, who pays and when are not decided, so nothing is counted, owed or paid. The rules are in
// db/migrations/2027-01-07-affiliates.sql. Server only.
import { permits } from "../membership.ts";
import { closed } from "./access-switches.ts";
import type { App, Member } from "./request.ts";
import { ask, invalid, refuse, serve, type Errors, type Result } from "./service.ts";

const least = 5, most = 30;
export type Affiliates = {
  /** Whole percent, or null until the vendor has saved one. */
  rate: number | null;
  /** "0" until the first percentage. */
  revision: string;
  least: number; most: number;
  /** The name under which shoppers find the store, or null before its page is published. */
  code: string | null;
  /** Null: no public address opens a store by its name yet. */
  link: null;
  /** False: nobody counts orders of marketers yet, so the zeros do not mean "no sales". */
  counting: false;
  figures: { marketers: 0; orders: 0; salesHalalas: 0; commissionHalalas: 0 };
};

const stopped = (member: Member, permission: string) => closed("affiliates")
  ?? (permits({ userId: member.accountId, merchantId: member.merchantId }, member.memberships, permission, member.merchantId)
    ? null : refuse("denied"));
const view = ({ program }: Record<string, unknown>): Affiliates => ({
  ...program as Pick<Affiliates, "rate" | "revision" | "code">, least, most, link: null, counting: false,
  figures: { marketers: 0, orders: 0, salesHalalas: 0, commissionHalalas: 0 },
});

export async function readAffiliates(member: Member): Promise<Result<Affiliates>> {
  return stopped(member, "vendor.affiliate.read")
    ?? ask(member.query, "service_private.read_affiliates($1)", [member.merchantId], view);
}

export async function saveAffiliateRate(member: Member, rate: unknown, revision: unknown): Promise<Result<Affiliates>> {
  const no = stopped(member, "vendor.affiliate.write");
  if (no) return no;
  const errors: Errors = {};
  if (rate === undefined || rate === null) errors.rate = "required";
  else if (typeof rate !== "number" || !Number.isInteger(rate) || rate < least || rate > most) errors.rate = "invalid";
  if (typeof revision !== "string" || !/^(0|[1-9]\d{0,17})$/.test(revision))
    errors.revision = revision === undefined ? "required" : "invalid";
  if (Object.keys(errors).length) return invalid(errors);
  return ask(member.query, "service_private.save_affiliate_rate($1,$2::integer,$3::bigint)",
    [member.merchantId, rate, revision], view);
}

/** Under /api/vendor/affiliates/{store}. */
export function affiliates(app: App | null, request: Request, store: string) {
  return serve(app, request, found => found.who.member(request.headers, store), {
    GET: { run: readAffiliates },
    POST: { takes: ["rate", "revision"], run: (member, { rate, revision }) => saveAffiliateRate(member, rate, revision) },
  });
}
