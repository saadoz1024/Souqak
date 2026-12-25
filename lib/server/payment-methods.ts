// The ways to pay that the payment company keeps for a person (W049): read them, choose the default, remove one.
// Souqak has the company's name for the card and its last four digits, never a card number. Server only.
// How one gets in: souqak.keep_payment_method in db/migrations/2027-01-10-11-account.sql, which only the payments login may call.
import { shopperPermits } from "../membership.ts";
import {
  call, createRoute, invalid, isKey, isRevision, refuse, unexpected, wrong, type Resolve, type Result, type Shopper,
} from "./own-records.ts";

const permission = "shopper.payment-method.own";

export type KeptMethod = {
  id: string;
  revision: string;
  isDefault: boolean;
  /** The payment company that keeps it. Only this one can charge it. */
  company: string;
  brand: "mada" | "visa" | "mastercard" | "amex" | "other";
  lastFour: string;
  /** The last month in which it works, such as 2028-05. */
  expires: string;
};
/** `company`: the payment company that is connected now, null while there is none. The default comes first, then the newest. */
export type Methods = { company: string | null; methods: KeptMethod[] };
const box = (company: string | null) => (answer: Record<string, unknown>): Methods => ({ company, methods: answer.methods as KeptMethod[] });

export async function readMethods({ accountId, query }: Shopper, company: string | null): Promise<Result<Methods>> {
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.read_payment_methods() AS answer", [], box(company));
}

/** `revision` is the version the person was looking at. When the default is removed, the newest one left takes over.
 * It works without a company too, so that a person can always remove what is kept about them. */
export async function changeMethod({ accountId, query }: Shopper, company: string | null, id: unknown, action: unknown,
  revision: unknown): Promise<Result<Methods>> {
  if (action !== "default" && action !== "remove") return invalid({ action: wrong(action) });
  if (!isKey(id)) return refuse("missing");
  if (!isRevision(revision)) return invalid({ revision: wrong(revision) });
  if (!shopperPermits(accountId, permission)) return refuse("denied");
  return call(query, "SELECT souqak.change_payment_method($1::uuid,$2::bigint,$3) AS answer", [id, revision, action], box(company));
}

/** GET on all of them, POST { action, revision } on one. */
export function createPaymentMethods(resolve: Resolve, origin: string, company: string | null) {
  return {
    list: createRoute(resolve, origin, {
      read: async (shopper, search) => search.size ? invalid({ search: "not_supported" }) : readMethods(shopper, company),
    }),
    one: createRoute(resolve, origin, {
      write: async (shopper, input, id) => {
        const extra = unexpected(input, ["action", "revision"]);
        return extra.length ? invalid(Object.fromEntries(extra)) : changeMethod(shopper, company, id, input.action, input.revision);
      },
    }),
  };
}

/** The name of the connected payment company, null while there is none.
 * T1.3's lib/server/integrations.ts knows it. Its line stands in WISHES.md; until then nobody is connected. */
export const paymentCompany = async (): Promise<string | null> => null;
