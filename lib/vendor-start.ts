import type { Text } from "./catalog.ts";

/** "unknown": the server has no answer, or this person may not see it. It never counts as done. */
export type StepState = "done" | "open" | "unknown";
export type Phase = "draft" | "checking" | "correction" | "refused" | "approved";

/** The vendor's first page. Everything in it comes from the application and the store on the server. */
export type Start = {
  phase: Phase;
  /** The store exists from the approval on. */
  store: string | null;
  name: Text | null;
  link: string | null;
  /** What Souqak's staff wrote, for a correction or a refusal. */
  reason: string | null;
  /** The vendor's own details and the store's name were entered. */
  registered: boolean;
  site: { state: StepState; drafted: boolean };
  product: StepState;
  shipping: StepState;
  plan: { state: StepState; name: Text | null };
  /** Null when this person may not see them. */
  products: number | null;
  /** Null when this person may not see it. `may`: this person can open the store, once nothing is missing. */
  opening: { open: boolean; missing: string[]; may: boolean; account: string } | null;
  /** This person works in a store, and their own application for another one needs a correction. */
  ownCorrection: boolean;
};

export type StartScreen =
  /** none: this account neither has a vendor's store nor applied for one. */
  | { kind: "closed" | "failed" | "denied" | "none" | "signed_out" }
  | { kind: "shut"; name: Text }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; start: Start };

export const isApproved = (start: Start) => start.phase === "approved";

/** The six steps in their order. */
export function stepStates(start: Start): StepState[] {
  return [start.registered ? "done" : "open", isApproved(start) ? "done" : "open",
    start.site.state, start.product, start.shipping, start.plan.state];
}
