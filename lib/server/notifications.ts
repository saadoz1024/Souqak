// Notifications: telling a person or a business that something happened. Server only.
// The fixed texts, in Arabic and English, are the rows of souqak.notification_kinds in
// db/migrations/2026-12-24-notifications.sql. Email, SMS and push are SIMULATED: their
// copies wait in souqak.simulated_outbox and nothing is sent.
import type { Query } from "./db.ts";

export type Notice = Readonly<{
  /** One person for the kinds "account." and "shop.". For the others, everyone in the business who
   * holds the permission now, or only `person` among them. They must still hold it to see the notice. */
  to: Readonly<{ person: string }> | Readonly<{ business: string; permission: string; person?: string }>;
  /** One of the fixed texts, for example "vendor.order.new". */
  kind: string;
  /** The id of what opening it leads to. The kind says whether that is an order, a quote and so on. */
  subject: string;
  /** Exactly what the text has a place for. Never words that a person typed. */
  values?: Readonly<{
    number?: string;
    amount?: Readonly<{ minor: number; currency: "SAR" }>;
    count?: number;
    percent?: number;
  }>;
  /** Only when the same kind can happen again to the same subject: a message id or a revision. */
  step?: string;
}>;

/**
 * Call it with the `query` of the transaction that does the step, so both are saved or neither is.
 * Running the step twice saves the notice once. Returns how many people were newly told.
 * A mistake in the notice throws, and the transaction rolls back.
 */
export async function notify(query: Query, notice: Notice): Promise<number> {
  const { to, kind, subject, values = {}, step = "" } = notice;
  const business = "business" in to ? to : undefined;
  const { rows } = await query("SELECT souqak.notify($1,$2,$3,$4,$5,$6::jsonb,$7) AS saved",
    [kind, subject, to.person ?? null, business?.business ?? null, business?.permission ?? null,
      JSON.stringify(values), step]);
  return Number(rows[0].saved);
}
