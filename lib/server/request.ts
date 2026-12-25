// Who is asking. Every route and page gets the person from here and from nowhere else. Server only.
//
// Settings: SOUQAK_DATABASE_URL opens the routes (see db.ts). SOUQAK_ORIGIN is then needed too: the
// address people use, such as https://www.example.com. SOUQAK_ADDRESS_HEADER names the one header in
// which our own proxy writes the caller's network address. Needed with an https origin,
// because without it callers cannot be told apart.
// SOUQAK_TWO_STEP_KEY allows two-step sign-in (see security.ts).
import { isIP } from "node:net";
import { privateActions, type Membership } from "../membership.ts";
import type { CodeRules, StoredAuth } from "./auth.ts";
import { appDatabase, type Database, type Query } from "./db.ts";
import { createAccountSecurity, type AccountSecurity } from "./security.ts";
import { integrations } from "./integrations.ts";
import { codeMailbox, localMailbox, readCodeRules } from "./mailbox.ts";
import { rememberEmail } from "./profile.ts";
import { WrongAccount } from "./route.ts";
import { deviceCookie, sessionCookie, type Cookie } from "./session-cookie.ts";
import { readTwoStepKey } from "./two-step.ts";

/** In every write of a signed-in person: the accountId for which the page was opened. */
export const accountHeader = "x-souqak-account";

/** A signed-in person. Both ways to the database carry this person, so the row rules apply. */
export type Person = Readonly<{
  accountId: string;
  /** One statement, saved once it resolves. */
  query: Query;
  /** Several statements, saved together or not at all. */
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
}>;

/** The same person acting for one store. `memberships` is empty when they have no active one there. */
export type Member = Person & Readonly<{ merchantId: string; memberships: readonly Membership[] }>;

/** The same person as Souqak staff. `granted` is empty when they are not active staff. */
export type Staff = Person & Readonly<{ granted: readonly string[] }>;

/** A store the person is an active member of. `active` says whether the store itself is open. */
export type Business = Readonly<{ id: string; name: Readonly<{ ar: string; en: string }>; active: boolean;
  permissions: readonly string[] }>;

/** Each answers null when nobody is signed in. None checks a permission: that is the caller's job. */
export type Who = Readonly<{
  /** All four throw WrongAccount when the page was opened for somebody else, or a write does not say for whom. */
  person(headers: Headers): Promise<Person | null>;
  member(headers: Headers, store: string): Promise<Member | null>;
  staff(headers: Headers): Promise<Staff | null>;
  /** To offer the choice of store. Empty for a person without one. */
  businesses(headers: Headers): Promise<readonly Business[] | null>;
}>;

/** `guest` reads public data only. `origin` comes from the settings, never from a request header. */
export type App = Readonly<{ who: Who; guest: Query; origin: string }>;

/** What the account routes need besides. */
export type Accounts = App & Readonly<{
  cookie: Cookie;
  /** Whether this browser has signed in to the account before. */
  device: Cookie;
  /** The rules of signing in, for the request with these headers. */
  authFor(headers: Headers): StoredAuth;
  /** Password change, two-step sign-in and own sessions. */
  security: AccountSecurity;
  /** How a code for a new account looks and whether mails can go out now, or null while no mailbox is connected. */
  mail: Mail | null;
  /** The caller's network address, or undefined when no setting names its header. */
  address(headers: Headers): string | undefined;
  /** Hands the profile the typed address of a person who has just signed in. Never throws. */
  keepEmail(accountId: string, email: string): Promise<void>;
}>;

type Mail = CodeRules & Readonly<{ ready(): Promise<boolean> }>;

export type Settings = Readonly<{ origin: string | undefined; addressHeader?: string | undefined }>;
type Parts = Readonly<{
  security: AccountSecurity;
  /** The profile's own function. It accepts an address only when its hash belongs to the person. */
  rememberEmail?: (person: Person, email: string) => Promise<unknown>;
  mail?: Mail | null;
}>;

/** Browsers send exactly this text as Origin. Plain http is for this computer only. */
function checkedOrigin(value = "") {
  const url = URL.canParse(value) ? new URL(value) : null;
  const here = url?.protocol === "http:" && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url?.origin !== value || (url.protocol !== "https:" && !here)) {
    // The code is what route.ts writes to the log.
    throw Object.assign(new Error("SOUQAK_ORIGIN must be the https address of the app, such as https://www.example.com"),
      { code: "SOUQAK_ORIGIN" });
  }
  return value;
}

/** The settings of this server. Throws when one is wrong or missing, so that the mistake is seen at once. */
export function readSettings(env: Record<string, string | undefined>): Settings {
  const origin = checkedOrigin(env.SOUQAK_ORIGIN);
  const addressHeader = env.SOUQAK_ADDRESS_HEADER || undefined;
  if (addressHeader ? !/^[a-z0-9-]+$/i.test(addressHeader) : origin.startsWith("https:")) {
    throw Object.assign(new Error("SOUQAK_ADDRESS_HEADER must name the header with the caller's network address"),
      { code: "SOUQAK_ADDRESS_HEADER" });
  }
  return { origin, addressHeader };
}

// A header without exactly one address is a caller we cannot tell apart, so all of them share one limit.
function networkOf(value: string | null) {
  const given = value?.trim().replace(/^::ffff:(?=\d+\.)/i, "") ?? "";
  if (isIP(given) !== 6) return isIP(given) ? given : "unknown";
  // One customer has a whole /64 of IPv6 addresses, so the first four groups count as one caller.
  const [left, right] = new URL(`http://[${given.split("%")[0]}]`).hostname.slice(1, -1).split("::")
    .map(half => half.split(":").filter(Boolean));
  const groups = right ? [...left!, ...Array(8 - left!.length - right.length).fill("0"), ...right] : left!;
  return groups.slice(0, 4).join(":");
}

export function createAccounts(database: Database, settings: Settings, parts: Parts): Accounts {
  const origin = checkedOrigin(settings.origin);
  const { addressHeader } = settings;
  const cookie = sessionCookie(origin);
  const { security } = parts;
  const authFor = (headers: Headers) => security.authFor(headers);
  // Asking who somebody is changes nothing, so a lost connection there is never "saved or not".
  const reading = { readOnly: true };

  function personOf(accountId: string, businessId?: string): Person {
    const identity = { personId: accountId, businessId };
    return {
      accountId,
      query: (sql, values) => database.query(identity, sql, values),
      transaction: work => database.transaction(identity, work),
    };
  }

  // The only place that turns a session into a person. A page stays open while somebody else signs in in
  // another tab, so it says for whom it was opened, and what it sends never reaches the other person.
  // A write always has an Origin (stop() in route.ts refuses it otherwise), a read of our own pages has none.
  async function accountOf(headers: Headers) {
    const session = cookie.read(headers);
    const accountId = session ? (await authFor(headers).resolve(session))?.accountId : undefined;
    const openedFor = headers.get(accountHeader);
    if (accountId && openedFor !== accountId && (openedFor !== null || headers.has("origin")))
      throw new WrongAccount(openedFor === null);
    return accountId;
  }

  // Read again for every request, so that a withdrawn right stops at once.
  async function businessesOf(accountId: string): Promise<Business[]> {
    const { rows } = await database.query({ personId: accountId }, "SELECT * FROM souqak.my_memberships()", [], reading);
    return rows.map(row => ({
      id: String(row.merchant_id),
      name: { ar: String(row.name_ar), en: String(row.name_en) },
      active: row.store_active === true,
      // During a release the database can already know a newer name. Here it opens nothing yet, and
      // permits() would refuse the whole membership because of it.
      permissions: (row.permissions as string[]).filter(name => privateActions.has(name)),
    }));
  }

  return {
    origin,
    guest: (sql, values) => database.query(null, sql, values),
    cookie,
    device: deviceCookie(origin),
    authFor,
    security,
    mail: parts.mail ?? null,
    address: headers => addressHeader ? networkOf(headers.get(addressHeader)) : undefined,
    async keepEmail(accountId, email) {
      try {
        await parts.rememberEmail?.(personOf(accountId), email);
      } catch {
        console.error("The address of a signed-in person could not be kept for the profile");
      }
    },
    who: {
      async person(headers) {
        const accountId = await accountOf(headers);
        return accountId ? personOf(accountId) : null;
      },
      async member(headers, store) {
        const accountId = await accountOf(headers);
        if (!accountId) return null;
        const memberships = (await businessesOf(accountId)).filter(({ id }) => id === store)
          .map(({ permissions }) => ({ userId: accountId, merchantId: store, active: true, permissions }));
        return { ...personOf(accountId, store), merchantId: store, memberships };
      },
      async staff(headers) {
        const accountId = await accountOf(headers);
        if (!accountId) return null;
        const { rows } = await database.query({ personId: accountId }, "SELECT souqak.my_staff_rights() AS granted", [], reading);
        return { ...personOf(accountId), granted: rows[0]!.granted as string[] };
      },
      async businesses(headers) {
        const accountId = await accountOf(headers);
        return accountId ? businessesOf(accountId) : null;
      },
    },
  };
}

// One for the whole process, because Next can load this file twice.
const shared = globalThis as typeof globalThis & { souqakAccounts?: { database: Database; accounts: Accounts } };

/** For the account routes. Null without a database. */
export async function accounts(): Promise<Accounts | null> {
  const database = await appDatabase();
  if (!database) return null;
  if (shared.souqakAccounts?.database !== database) {
    const settings = readSettings(process.env);
    const { mail } = integrations();
    // Without a mail server a code cannot leave this computer.
    const mailbox = mail ? codeMailbox(mail) : localMailbox(process.env, settings.origin!);
    const codes = { ...readCodeRules(process.env), ready: mailbox?.ready };
    const noMailbox = () => { throw new Error("No mailbox is connected"); };
    shared.souqakAccounts = { database, accounts: createAccounts(database, settings,
      { security: createAccountSecurity({ database, key: readTwoStepKey(process.env.SOUQAK_TWO_STEP_KEY),
        deliver: mailbox?.deliver ?? noMailbox, contactInbox: noMailbox, codes }), rememberEmail, mail: mailbox && { ...codes, ready: mailbox.ready } }) };
  }
  return shared.souqakAccounts.accounts;
}

/** Null without a database. The route then answers 404. */
export async function app(): Promise<App | null> {
  return accounts();
}
