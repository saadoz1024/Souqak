import { call, type Send } from "./vendor-documents.ts";

export type Period = "month" | "year";
/** What the server offers. A price of 0 means that nobody has decided it, not that the plan is free. */
export type Plan = { id: string; nameAr: string; nameEn: string; featuresAr: string[]; featuresEn: string[]; monthlyMinor: number; yearlyMinor: number; recommended: boolean };
/** `next` starts when the time of this one is over. `endsOn`: it was stopped and lasts until then. */
export type Chosen = { planId: string; period: Period; endsOn: string | null; next: { planId: string; period: Period; from: string } | null };
/** Before the approval the choice is a step of the application. Afterwards it belongs to the store. */
export type PlanOf = { store: string } | { application: string };

export type PlanScreen =
  /** home: there is nothing to choose for, and Home says why. */
  | { kind: "closed" | "failed" | "denied" | "signed_out" | "home" }
  | { kind: "open"; account: string; of: PlanOf; revision: string; plans: Plan[]; chosen: Chosen | null };

/** The same `key` again never chooses twice. */
export const choosePlan = (account: string, of: PlanOf, revision: string, key: string, planId: string, period: Period, send: Send = fetch) =>
  "store" in of ? call<unknown>(send, account, "/api/business/plan/" + of.store, "POST", { action: "choose", revision, key, planId, period })
    : call<unknown>(send, account, "/api/applications/" + of.application, "POST", { action: "save", revision, step: "plan", value: { planId, period } });
