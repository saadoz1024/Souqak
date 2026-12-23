// SIMULATED plans and invoices of a business of any kind. Nothing is charged. The rules are in
// db/migrations/2026-12-25-money.sql. Server only.
import { permits } from "../membership.ts";
import { call, invalid, refuse, type Actor, type FieldError } from "./ledger.ts";
import type { Accounts } from "./request.ts";
import { failed, readJson, refuse as refuseRequest, send, stop } from "./route.ts";

const may = ({ accountId, merchantId, memberships }: Actor) =>
  permits({ userId: accountId, merchantId }, memberships, "business.plan.manage", merchantId);

/** The current plan, the plans of the store's kind and its invoices. */
export async function readPlan(actor: Actor) {
  if (!may(actor)) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_plan() AS answer", [], answer => answer.plan);
}

/** `action` is choose (with `planId` and `period`) or stop. `revision` is "0" before the first choice. */
export async function changePlan(actor: Actor, input: Record<string, unknown>) {
  const { action, revision, key, planId, period } = input;
  if (Object.keys(input).some(name => !["action", "revision", "key", "planId", "period"].includes(name))) {
    return invalid({ body: "not_supported" });
  }
  const errors: Record<string, FieldError> = {};
  if (action !== "choose" && action !== "stop") errors.action = action === undefined ? "required" : "invalid";
  if (typeof revision !== "string" || !/^(0|[1-9][0-9]{0,17})$/.test(revision)) {
    errors.revision = revision === undefined ? "required" : "invalid";
  }
  if (typeof key !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key)) {
    errors.key = key === undefined ? "required" : "invalid";
  }
  if (action === "choose") {
    if (typeof planId !== "string" || !/^[a-z0-9-]{1,80}$/.test(planId)) errors.planId = "invalid";
    if (period !== "month" && period !== "year") errors.period = "invalid";
  }
  if (Object.keys(errors).length) return invalid(errors);
  if (!may(actor)) return refuse("denied");
  return call(actor.query, "SELECT souqak.money_change_plan($1,$2::bigint,$3::uuid,$4,$5) AS answer",
    [action, revision, key, action === "choose" ? planId : null, action === "choose" ? period : null],
    answer => answer.plan);
}

/** Under /api/business/plan/{store}. */
export function createPlans(parts: Pick<Accounts, "who" | "origin">) {
  return async function plans(request: Request, store: string): Promise<Response> {
    const stopped = stop(request, parts.origin, ["GET", "POST"]);
    if (stopped) return stopped;
    try {
      const input = request.method === "POST" ? await readJson(request, 4096) : null;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store) || store.length > 80) return send(refuse("missing"));
      const member = await parts.who.member(request.headers, store);
      if (!member) return refuseRequest(401, "signed_out");
      if (input instanceof Response) return input;
      return send(input ? await changePlan(member, input) : await readPlan(member));
    } catch (error) {
      return failed(error);
    }
  };
}
