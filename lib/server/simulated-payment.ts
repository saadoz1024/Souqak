// SIMULATED payment. No company is called, no card is asked for and no money moves.
//
// The shopper says how it ended, so it must never run where real people order. It is off unless
// SOUQAK_SIMULATED_PAYMENT is 1, and off whatever is set on a server that others can reach.

/** `origin` is the checked address of the app. Plain http is accepted for this computer only. */
export function simulatedPaymentOpen(origin: string, env: Record<string, string | undefined>): boolean {
  return env.SOUQAK_SIMULATED_PAYMENT === "1" && env.SOUQAK_PREVIEW_MODE === undefined
    && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin);
}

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
