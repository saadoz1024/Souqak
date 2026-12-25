// SIMULATED shipping company. No company is called, nothing is collected and nobody is told. A real
// company gets its own implementation of this shape.
import { randomBytes } from "node:crypto";

export type Step = { step: "label_created" | "handed_over" | "delivered"; at: string };

export type ParcelTimes = Readonly<{ madeAt: string; shippedAt: string | null }>;

export type ShippingCompany = Readonly<{
  name: string;
  /** A new tracking number. */
  number(): string;
  /** What happened so far. receivedAt: when the buyer confirmed the order. */
  steps(parcel: ParcelTimes, receivedAt: string | null): Step[];
  /** What a label shows. No phone number: a store never gets one. `to.shortAddress` is the short address of the
   * National Address, or null: a real company may refuse a parcel without it, so its implementation must say so. */
  label(number: string, order: string, to: Record<string, unknown>): Record<string, unknown>;
}>;

export const simulatedShippingCompany: ShippingCompany = Object.freeze({
  name: "simulated",
  number: () => "SIM-" + [...randomBytes(12)].map(byte => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[byte & 31]).join(""),
  steps: ({ madeAt, shippedAt }: ParcelTimes, receivedAt: string | null): Step[] => [
    { step: "label_created", at: madeAt },
    ...(shippedAt ? [{ step: "handed_over", at: shippedAt } as const] : []),
    ...(shippedAt && receivedAt ? [{ step: "delivered", at: receivedAt } as const] : []),
  ],
  label: (number: string, order: string, to: Record<string, unknown>) => {
    const { phone: _phone, ...address } = to;
    return { simulated: true, number, order, to: address };
  },
});
