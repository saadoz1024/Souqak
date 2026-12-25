// The vendor's first page: how the application stands and which steps are done. Server only.
import type { StartScreen, Start, StepState } from "../vendor-start.ts";
import { readApplication, readSetup, type Application } from "./applications.ts";
import { readOpening } from "./opening.ts";
import { readPlan } from "./plans.ts";
import { listProducts } from "./products.ts";
import { app, type App, type Business, type Member } from "./request.ts";
import { readSitePage } from "./site.ts";
import { isRegistered } from "./vendor-documents.ts";

const phases = { draft: "draft", submitted: "checking", more: "correction", refused: "refused" } as const;
const both = (name: unknown) => typeof name === "string" && name ? { ar: name, en: name } : null;

function beforeApproval({ status, steps, reason, plansOffered }: Application & { status: keyof typeof phases }): Start {
  const store = steps.store as { name?: unknown; link?: unknown } | undefined, wanted = (steps.plan as { planId?: string } | undefined)?.planId;
  const plan = plansOffered.find(({ id }) => id === wanted);
  return {
    phase: phases[status], store: null, name: both(store?.name), link: typeof store?.link === "string" ? store.link : null, reason,
    registered: isRegistered({ steps }),
    // There is no store yet, so nothing of it can be done. Only the plan can be chosen before.
    site: { state: "open", drafted: false }, product: "open", shipping: "open", plan: { state: plan ? "done" : "open", name: plan ? { ar: plan.nameAr, en: plan.nameEn } : null }, products: 0,
    opening: null, ownCorrection: false,
  };
}

async function ofStore(member: Member, { id, name, permissions }: Business): Promise<StartScreen> {
  const [setup, site, plan, list, opening, own] = await Promise.all([readSetup(member), readSitePage(member, "home"), readPlan(member),
    listProducts(member, { size: "1" }), readOpening(member), readApplication(member)]);
  if (!setup.ok) return { kind: setup.code === "denied" ? "denied" : "failed" };
  const step = (wanted: string): StepState => setup.value.steps.find(one => one.name === wanted)?.state ?? "unknown";
  const page = site.ok ? site.value as { data: unknown; live: string | null } : null;
  const chosen = plan.ok ? plan.value as { current: { planId: string } | null; plans: { id: string; nameAr: string; nameEn: string }[] } : null;
  const named = chosen?.plans.find(({ id }) => id === chosen.current?.planId);
  return { kind: "open", start: {
    phase: "approved", store: id, name, link: id, reason: null, registered: true,
    site: { state: !page ? "unknown" : page.live ? "done" : "open", drafted: !!page?.data },
    product: step("product"), shipping: step("shipping"),
    plan: { state: !chosen ? "unknown" : chosen.current ? "done" : "open", name: named ? { ar: named.nameAr, en: named.nameEn } : null },
    products: list.ok ? list.value.counts.all : null,
    opening: opening.ok ? { open: opening.value.open, missing: opening.value.missing, may: permissions.includes("vendor.store.open"), account: member.accountId } : null,
    ownCorrection: own.ok && own.value?.kind === "vendor" && own.value.status === "more",
  } };
}

/** `asked` is the store in the address. The rights are checked here and once more in the database. */
export async function startScreen(headers: Headers, asked: string, open: () => Promise<App | null> = app): Promise<StartScreen> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const works = businesses.filter(({ permissions }) => permissions.some(name => name.startsWith("vendor.")));
    const mine = works.filter(({ permissions }) => permissions.includes("vendor.setup.read"));
    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = asked ? mine.find(({ id }) => id === asked) : mine[0];
    if (business) {
      if (!business.active) return { kind: "shut", name: business.name };
      const member = await running.who.member(headers, business.id);
      return member ? await ofStore(member, business) : { kind: "signed_out" };
    }
    if (asked) return { kind: "denied" };

    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" };
    const found = await readApplication(person);
    if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
    const own = found.value;
    // Approved, but no longer a member with this right: the store has an owner who can give it back.
    if (own?.kind !== "vendor" || own.status === "approved") return { kind: works.length || own?.kind === "vendor" ? "denied" : "none" };
    return { kind: "open", start: beforeApproval(own as Parameters<typeof beforeApproval>[0]) };
  } catch (error) {
    console.error("The vendor's first page could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}
