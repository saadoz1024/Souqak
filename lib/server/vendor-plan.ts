// The page where a vendor chooses a plan, before the approval and after it. Server only.
import type { Chosen, Period, Plan, PlanScreen } from "../vendor-plan.ts";
import { readApplication } from "./applications.ts";
import { readPlan } from "./plans.ts";
import { app, type App } from "./request.ts";

type Current = { planId: string; period: Period; renewsOn: string | null; endsOn: string | null; nextPlanId: string | null; nextPeriod: Period | null };
type Page = { revision: string; plans: Plan[]; current: Current | null };

/** `asked` is the store in the address. The rights are checked here and once more in the database. */
export async function planScreen(headers: Headers, asked: string, open: () => Promise<App | null> = app): Promise<PlanScreen> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.setup.read"));
    // Home lets the person choose between several stores.
    if (!asked && mine.length > 1) return { kind: "home" };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (business) {
      if (!business.active) return { kind: "home" };
      const member = await running.who.member(headers, business.id);
      if (!member) return { kind: "signed_out" };
      const found = await readPlan(member);
      if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
      const { revision, plans, current } = found.value as Page;
      const chosen: Chosen | null = current && { planId: current.planId, period: current.period, endsOn: current.endsOn,
        next: current.nextPlanId && current.nextPeriod && current.renewsOn ? { planId: current.nextPlanId, period: current.nextPeriod, from: current.renewsOn } : null };
      return { kind: "open", account: member.accountId, of: { store: business.id }, revision, plans, chosen };
    }
    if (asked) return { kind: "denied" };

    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" };
    const found = await readApplication(person);
    if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
    const own = found.value;
    if (own?.kind !== "vendor" || own.status === "approved" || own.status === "refused") return { kind: "home" };
    const step = own.steps.plan as { planId: string; period: Period } | undefined;
    return { kind: "open", account: person.accountId, of: { application: own.id }, revision: own.revision, plans: own.plansOffered,
      chosen: step ? { planId: step.planId, period: step.period, endsOn: null, next: null } : null };
  } catch (error) {
    console.error("The page for plans could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}
