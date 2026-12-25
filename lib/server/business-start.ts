// How the application of a supplier, a factory or an investor stands. Server only.
import { enteredOf, nextPage, type BusinessKind, type BusinessScreen, type BusinessStart, type Phase } from "../business-start.ts";
import { readApplication, type Application } from "./applications.ts";
import { readProfile } from "./business-profile.ts";
import { app, type App, type Business, type Member } from "./request.ts";

const phases: Record<Application["status"], Phase> = { draft: "draft", submitted: "checking", more: "correction", refused: "refused", approved: "approved" };

function ofApplication(kind: BusinessKind, account: string, { id, revision, status, steps, reason, sentAt }: Application): BusinessStart {
  const written = (steps.store as { name?: unknown } | undefined)?.name;
  return {
    kind, account, phase: phases[status], application: { id, revision, reason: status === "more" || status === "refused" ? reason : null },
    entered: enteredOf(steps), next: nextPage(kind, steps), name: typeof written === "string" && written ? { ar: written, en: written } : null,
    sentAt, store: null, listing: null,
  };
}

async function ofBusiness(kind: BusinessKind, member: Member, { id, name }: Business): Promise<BusinessStart> {
  // Somebody without the right to the profile still sees that the business is approved.
  const profile = kind === "investor" ? null : await readProfile(member, kind);
  return {
    kind, account: member.accountId, phase: "approved", application: null, entered: { person: true, activities: true, store: true, address: true },
    next: null, name, sentAt: null, store: id,
    listing: profile?.ok ? { listed: profile.value.listed, missing: profile.value.missing.length, stopped: profile.value.stopped } : null,
  };
}

/** `asked` is a business in the address. The rights are checked here and once more in the database. */
export async function businessStart(headers: Headers, kind: BusinessKind, asked: string, open: () => Promise<App | null> = app): Promise<BusinessScreen> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const businesses = await running.who.businesses(headers);
    if (!businesses) return { kind: "signed_out" };
    const mine = businesses.filter(({ permissions }) => permissions.some(name => name.startsWith(kind + ".")));
    const named = mine.find(({ id }) => id === asked);
    if (asked && !named) return { kind: "denied" };

    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" };
    const found = await readApplication(person);
    const own = found.ok ? found.value : null;
    // An own application that is still on its way comes first: this page is about it.
    if (!asked && own?.kind === kind && own.status !== "approved") return { kind: "open", start: ofApplication(kind, person.accountId, own) };

    if (!asked && mine.length > 1) return { kind: "choose", stores: mine.map(({ id, name }) => ({ id, name })) };
    const business = named ?? mine[0];
    if (business) {
      if (!business.active) return { kind: "shut", name: business.name };
      const member = await running.who.member(headers, business.id);
      return member ? { kind: "open", start: await ofBusiness(kind, member, business) } : { kind: "signed_out" };
    }
    if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
    if (own && own.kind !== kind && ["draft", "submitted", "more"].includes(own.status)) return { kind: "elsewhere", other: own.kind };
    // Approved, but no longer a member: the business has an owner who can give the access back.
    if (own?.kind === kind) return { kind: "denied" };
    return { kind: "none", account: person.accountId };
  } catch (error) {
    console.error("An application could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}
