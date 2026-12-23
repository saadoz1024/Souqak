// SIMULATED payment. No company is called, no card is asked for and no money moves.

export type PaymentResult = "succeeded" | "failed" | "abandoned";

/** What the order needs from a payment company: how did this payment end? Null: no clear answer. */
export type PaymentProvider = Readonly<{
  name: string;
  readResult(message: Record<string, unknown>): PaymentResult | null;
}>;

/** The test page says how it ended. A real company says it in a message that the server can verify,
 * and never through the shopper's browser, so a real provider also needs its own route. */
export const simulatedPayment: PaymentProvider = Object.freeze({
  name: "simulated",
  readResult: ({ result }: Record<string, unknown>) =>
    result === "succeeded" || result === "failed" || result === "abandoned" ? result : null,
});
