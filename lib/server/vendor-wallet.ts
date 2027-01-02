import { permits } from "../membership.ts";
import { call, invalid, isKey, refuse, type Resolve, type Result } from "./own-records.ts";
import { failed, refuse as reject, send, stop } from "./route.ts";
import type { Member } from "./request.ts";

export const walletStatuses = ["paid", "transit", "rejected"] as const;
type WalletStatus = typeof walletStatuses[number];

export type WalletTransaction = {
  id: string;
  operation: "earnings" | "fee";
  orderNumber: string;
  amountMinor: number;
  recordedAt: string;
  status: WalletStatus;
};

type WalletList = { items: WalletTransaction[]; hasNext: boolean };
type WalletDetail = { transaction: WalletTransaction; exportAllowed: boolean };
type WalletActor = Pick<Member, "accountId" | "merchantId" | "memberships" | "query">;

export const walletReadRight = "vendor.finance.read";
const exportRight = "vendor.wallet-reference.export";
const perPage = 20;
const lastPage = 100_000;
const capability = (env: Record<string, string | undefined>) => env.SOUQAK_WALLET_REFERENCE_EXPORT === "1";

function may(actor: WalletActor, right: string) {
  const { accountId, merchantId, memberships } = actor;
  return permits({ userId: accountId, merchantId }, memberships, right, merchantId);
}

export function walletFilter(query: { status?: unknown; page?: unknown }) {
  const status = walletStatuses.find(value => value === query.status) ?? "";
  const page = typeof query.page === "string" && /^[1-9][0-9]{0,5}$/.test(query.page)
    ? Math.min(Number(query.page), lastPage) : 1;
  return { status, page };
}

export function listWallet(actor: WalletActor, query: { status?: unknown; page?: unknown }): Promise<Result<WalletList>> {
  const { status, page } = walletFilter(query);
  if (!may(actor, walletReadRight)) return Promise.resolve(refuse("denied"));
  return call(actor.query, "SELECT souqak.read_vendor_wallet(NULL,$1,$2) AS answer", [status || null, (page - 1) * perPage],
    answer => ({ items: answer.items as WalletTransaction[], hasNext: page < lastPage && answer.hasNext === true }));
}

export async function readWalletTransaction(actor: WalletActor, id: unknown,
  env: Record<string, string | undefined> = process.env): Promise<Result<WalletDetail>> {
  if (!isKey(id)) return invalid({ transaction: "invalid" });
  if (!may(actor, walletReadRight)) return refuse("denied");
  return call(actor.query, "SELECT souqak.read_vendor_wallet($1,NULL,0) AS answer", [id], answer => ({
    transaction: answer.transaction as WalletTransaction,
    exportAllowed: capability(env) && may(actor, exportRight) && answer.exportAllowed === true,
  }));
}

export function createWalletReferenceDownload(resolve: Resolve<Member>, origin: string,
  env: Record<string, string | undefined> = process.env) {
  return async (request: Request, id: string) => {
    const stopped = stop(request, origin, ["GET"]);
    if (stopped) return stopped;
    try {
      const actor = await resolve(request.headers);
      if (!actor) return reject(401, "signed_out");
      if (!isKey(id) || new URL(request.url).searchParams.size) return reject(400, "invalid");
      if (!capability(env) || !may(actor, walletReadRight) || !may(actor, exportRight)) return reject(403, "denied");
      const reference = await call(actor.query, "SELECT souqak.export_wallet_reference($1) AS answer", [id],
        answer => String(answer.reference));
      if (!reference.ok) return send(reference);
      return new Response(reference.value + "\n", { headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="wallet-reference.txt"',
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      } });
    } catch (error) {
      return failed(error);
    }
  };
}
