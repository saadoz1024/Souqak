import type { SessionResolver } from "../../lib/server/auth.ts";
import type { createShopperBasketReader } from "../../lib/server/shopper-basket-reader.ts";

type ShopperPoolLookup = Parameters<typeof createShopperBasketReader>[2];
type DraftLine = Readonly<{
  productId: string;
  slug: string;
  quantity: number;
  unitHalalas: number;
  lineHalalas: number;
}>;
type SavedDraft = Readonly<{
  accountId: string;
  id: string;
  merchantId: string;
  currency: "SAR";
  lines: readonly DraftLine[];
  subtotalHalalas: number;
  shippingHalalas: number | null;
  taxHalalas: number | null;
  totalHalalas: number | null;
}>;
type Options = {
  enabled?: boolean;
  auth: SessionResolver;
  permits: (accountId: string, permission: "shopper.order-draft.read.own") => boolean;
  poolForAccount: ShopperPoolLookup;
  readSavedDraft?: (accountId: string, draftId: string) => Promise<SavedDraft | undefined>;
};

// Test composition for the proposed contract. Storage and grant authorities
// are synthetic dependencies until the persisted own-draft reader is approved.
export function createOrderDraftReaderV1({ enabled, auth, permits, poolForAccount, readSavedDraft }: Options) {
  return { readOwn };

  async function readOwn(session: string, id: string) {
    if (enabled !== true || !readSavedDraft) throw Error("Unavailable");
    const principal = auth.resolve(session);
    if (!principal?.accountId) throw Error("Denied");
    const { accountId, expiresAt } = principal;

    function authorize() {
      const current = auth.resolve(session);
      if (current?.accountId !== accountId || current.expiresAt !== expiresAt
        || permits(accountId, "shopper.order-draft.read.own") !== true) throw Error("Denied");
    }

    authorize();
    if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      throw Error("Invalid");
    }
    const draftId = id.toLowerCase();
    const pool = poolForAccount(accountId);
    if (!pool) throw Error("Denied");

    const client = await pool.connect();
    let destroy = true;
    let result;
    try {
      await client.query("BEGIN READ ONLY");
      try {
        authorize();
        const { rows: [binding] } = await client.query(
          "SELECT current_user = session_user AS dedicated, souqak.shopper_id() AS id",
        );
        authorize();
        if (binding?.dedicated !== true || binding.id !== accountId) throw Error("Denied");

        const draft = await readSavedDraft(accountId, draftId);
        authorize();
        // Use the same outcome for foreign or missing records.
        if (!draft || draft.accountId !== accountId || draft.id !== draftId) throw Error("Unavailable");
        result = {
          version: 1 as const,
          id: draft.id,
          merchantId: draft.merchantId,
          currency: draft.currency,
          lines: draft.lines.map(({ productId, slug, quantity, unitHalalas, lineHalalas }) =>
            ({ productId, slug, quantity, unitHalalas, lineHalalas })),
          subtotalHalalas: draft.subtotalHalalas,
          shippingHalalas: draft.shippingHalalas,
          taxHalalas: draft.taxHalalas,
          totalHalalas: draft.totalHalalas,
        };
        await client.query("COMMIT");
        destroy = false;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
          destroy = false;
        } catch {
          // A connection with unconfirmed transaction state cannot be reused.
        }
        throw error;
      }
    } finally {
      client.release(destroy);
    }
    authorize();
    return result;
  }
}
