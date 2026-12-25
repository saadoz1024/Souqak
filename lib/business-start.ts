// "Your application" of a supplier, a factory and an investor: how it stands, and starting one. No server parts.
// The steps themselves are the registering pages of lib/vendor-register.ts, which are the same for every kind of business.
import type { Text } from "./catalog.ts";
import type { Application } from "./server/applications.ts";
import { call, type Answer, type Send } from "./vendor-documents.ts";
import { accountPage, earlierPage, stepPage } from "./vendor-register.ts";

/** A vendor has /vendor/start and /vendor/documents. For the other three both are one page. */
export type BusinessKind = Exclude<Application["kind"], "vendor">;
export const startPage = (kind: Application["kind"]) => `/${kind}/start`;
/** The name of that page. Here and not beside the components: a page on the server gets only a reference out of a browser file. */
export const startTitle: Record<BusinessKind, Text> = {
  supplier: { ar: "طلبك كمورّد", en: "Your supplier application" },
  factory: { ar: "طلبك كمصنع", en: "Your factory application" },
  investor: { ar: "طلبك كمستثمر", en: "Your investor application" },
};
/** The dashboard, which exists from the approval on. */
export const homePage = (kind: BusinessKind, store: string) => `/${kind}/home?store=${encodeURIComponent(store)}`;
/** Where the owner agrees to be found by others. Nobody looks for an investor. */
export const listingPage = (kind: BusinessKind, store: string) =>
  kind === "investor" ? null : `/${kind}/settings?store=${encodeURIComponent(store)}`;

/** What is entered before the documents, in the order of the registering pages. */
export const details = ["person", "activities", "store", "address"] as const;
export type Detail = typeof details[number];
export type Phase = "draft" | "checking" | "correction" | "refused" | "approved";

export type BusinessStart = {
  kind: BusinessKind;
  phase: Phase;
  account: string;
  /** Null once it is approved: from then on the business counts. */
  application: { id: string; revision: string; reason: string | null } | null;
  entered: Record<Detail, boolean>;
  /** The first registering page that has nothing yet. Null: only the documents are left. */
  next: string | null;
  /** What the person called the business, or its name once it exists. */
  name: Text | null;
  sentAt: string | null;
  store: string | null;
  /** Null: this kind is never listed, or this person may not see it. */
  listing: { listed: boolean; missing: number; stopped: boolean } | null;
};

export type BusinessScreen =
  /** On its own, so that a page which has sent the person to sign in is left with the others. */
  | { kind: "signed_out" }
  | { kind: "closed" | "failed" | "denied" }
  | { kind: "none"; account: string }
  /** A person has one open application at a time, and theirs is of another kind. */
  | { kind: "elsewhere"; other: Application["kind"] }
  | { kind: "shut"; name: Text }
  | { kind: "choose"; stores: { id: string; name: Text }[] }
  | { kind: "open"; start: BusinessStart };

export const enteredOf = (steps: Record<string, unknown>) =>
  Object.fromEntries(details.map(step => [step, steps[step] !== undefined])) as Record<Detail, boolean>;

/** The first registering page that has nothing yet, or null when all four were entered. */
export const nextPage = (kind: Application["kind"], steps: Record<string, unknown>) =>
  earlierPage(kind, steps, "address") ?? (steps.address === undefined ? stepPage("address") : null);

/** Where one detail is changed. The first one stands on the page that makes the account. */
export const detailPage = (kind: BusinessKind, detail: Detail) =>
  detail === "person" ? accountPage(kind) : stepPage(detail);

/** An application can be changed until it is sent, and again when Souqak asks for more. */
export const mayChange = ({ phase }: Pick<BusinessStart, "phase">) => phase === "draft" || phase === "correction";
/** Everything but the documents was entered, and they can be sent now. */
export const wantsDocuments = (start: BusinessStart) => mayChange(start) && start.next === null && start.application !== null;

/** Starts an application, or answers with the one that is open already, which may be of another kind. Never makes two. */
export const beginApplication = (account: string, kind: BusinessKind, send: Send = fetch): Promise<Answer<Application>> =>
  call<Application>(send, account, "/api/applications", "POST", { kind });

/** Where somebody goes after starting. */
export const afterBegin = ({ kind, steps }: Pick<Application, "kind" | "steps">) => nextPage(kind, steps) ?? startPage(kind);
