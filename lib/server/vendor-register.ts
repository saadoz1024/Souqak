// What the registering pages read before they are drawn (V002, V005 to V007 and V009). Server only.
import { chooseAgainPage, documentsPage, earlierPage, statusPage, stepPage, type Kind, type RegisterScreen, type Step } from "../vendor-register.ts";
import { readApplication, type Application } from "./applications.ts";
import { app, type App } from "./request.ts";
import { isRegistered } from "./vendor-documents.ts";

type Read = { kind: "closed" | "failed" | "denied" | "signed_out" } | { kind: "read"; account: string; application: Application | null };

export async function ownApplication(headers: Headers, open: () => Promise<App | null> = app): Promise<Read> {
  try {
    const running = await open();
    if (!running) return { kind: "closed" };
    const person = await running.who.person(headers);
    if (!person) return { kind: "signed_out" };
    const found = await readApplication(person);
    if (!found.ok) return { kind: found.code === "denied" ? "denied" : "failed" };
    return { kind: "read", account: person.accountId, application: found.value };
  } catch (error) {
    console.error("The application could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

/** One step of the application that is still open. */
export async function registerScreen(headers: Headers, step: Step, open?: () => Promise<App | null>): Promise<RegisterScreen> {
  const read = await ownApplication(headers, open);
  if (read.kind !== "read") return read;
  const { account, application } = read;
  if (!application) return { kind: "none" };
  if (application.status !== "draft" && application.status !== "more") return { kind: "home", page: statusPage(application.kind) };
  const page = earlierPage(application.kind, application.steps, step);
  if (page) return { kind: "earlier", page };
  const { id, kind, status, revision, steps, uploadsOpen } = application;
  return { kind: "open", account, application: { id, kind, status, revision, steps, uploadsOpen } };
}

/** Where somebody goes on who opens the first page (V002) with an application of their own. Null: they choose what to register as. */
export function onward(application: Application | null): string | null {
  switch (application?.status) {
    case "draft": case "more": return isRegistered(application) ? documentsPage(application.kind) : earlierPage(application.kind, application.steps, "address") ?? stepPage("address");
    case "submitted": return statusPage(application.kind);
    // There they can apply again with the details they gave before.
    case "refused": return documentsPage(application.kind);
    default: return null;
  }
}

/** choice: `own` is what the open application says now. go: that page is the right one. */
export type ChoiceScreen = { kind: "closed" | "failed" | "denied" } | { kind: "go"; page: string } | { kind: "choice"; own?: Kind };
/** V002. Somebody who began before goes on where they stopped. `again`: they want to register as something else, which the database allows
 * until the application is sent. Without an answer nobody chooses: the next page would write over a kind that this one did not see. */
export async function choiceScreen(headers: Headers, again: boolean, open?: () => Promise<App | null>): Promise<ChoiceScreen> {
  const read = await ownApplication(headers, open);
  if (read.kind === "signed_out") return again ? { kind: "go", page: "/sign-in?next=" + encodeURIComponent(chooseAgainPage) } : { kind: "choice" };
  if (read.kind !== "read") return { kind: read.kind };
  if (again && read.application?.status === "draft") return { kind: "choice", own: read.application.kind };
  const page = onward(read.application);
  return page ? { kind: "go", page } : { kind: "choice" };
}
