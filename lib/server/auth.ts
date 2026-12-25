// Local Node prototype. Keep the inbox capability inside the test harness.
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import {
  createMemoryAccountStore, type AccountStore, type Credentials, type Purpose,
} from "./account-store.ts";

export const limits = Object.freeze({
  // For one account from one network address, or from one browser that has signed in to it before.
  attempts: 5,
  // For one account from everybody else together. Strangers must not be able to fill it easily.
  accountAttempts: 50,
  // One network address may try several accounts, such as a shared office.
  addressAttempts: 30,
  windowMs: 60_000,
  confirmationMs: 3_600_000,
  // Mails to one address in that time, from everybody together. More would only fill a stranger's mailbox.
  confirmationMails: 10,
  // The share of one network address in them, so that one stranger cannot use up all of them.
  confirmationMailsFrom: 3,
  // For one registration with a short code. Whoever has used them up registers again.
  shortCodeTries: 10,
  // For one address in a day, over all its registrations: from everybody together, and from one network address.
  shortCodeDayTries: 50,
  shortCodeDayTriesFrom: 10,
  shortCodeDayMs: 86_400_000,
  recoveryMs: 900_000,
  // Mails to one address in that time.
  recoveryMails: 3,
  // More requests than this in a day are not one person who forgot a password. From then on one link
  // at a time is sent and lives longer, so that the mailbox always holds a working one and stays readable.
  recoveryDayRequests: 10,
  recoveryDayMs: 86_400_000,
  recoveryLongMs: 7_200_000,
  contactChangeMs: 300_000,
  sessionMs: 28_800_000,
});

type Inbox = (recipient: string, purpose: Purpose, code: string) => void;
// `unavailable`: the mail server takes no mails now.
type Failure = { ok: false; retryAfterMs?: number; unavailable?: true };
type Result = { ok: true } | Failure;
// `ticket` only with short codes: the browser that registered shows it together with the code.
type Registered = { ok: true; ticket?: string } | Failure;
// `device` is for the browser to keep. It shows later that this browser knew the password.
type Login = { ok: true; session: string; device: string } | Failure;
type Reset = { ok: true; device: string } | Failure;
type Principal = Readonly<{ accountId: string; expiresAt: number }>;

export interface SessionResolver {
  resolve(session: string): Principal | null;
}

// `from` is the caller's network address. When given, its tries are limited too.
export interface Auth extends SessionResolver {
  register(email: string, password: string, from?: string): Result;
  confirm(code: string, from?: string): Result;
  signIn(email: string, password: string, from?: string, device?: string): Login;
  signOut(session: string): Result;
  requestRecovery(email: string, from?: string): Result;
  /** The browser that sets the new password gets a `device`, as after a sign-in. */
  reset(code: string, password: string, from?: string): Reset;
}

type ContactInbox = (recipient: string, code: string) => void;

export interface ContactAuth extends Auth {
  requestContactChange(session: string, currentPassword: string, newEmail: string, from?: string): Result;
  confirmContactChange(session: string, code: string, from?: string): Result;
}

/** The same operations over a store that may be a database, so each one returns a promise. */
export type StoredAuth = {
  [K in Exclude<keyof ContactAuth, "confirm" | "register">]: ContactAuth[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<R> : never;
} & {
  /**
   * Needs the password that was typed at the registration. Anybody can register an address, so a code
   * alone could let the owner of the mailbox confirm a stranger's password.
   */
  confirm(code: string, password: string, from?: string, ticket?: string): Promise<Result>;
  register(email: string, password: string, from?: string): Promise<Registered>;
};

/**
 * How many digits a code for a new registration has. Without it the code has 64 characters and nobody can guess it.
 * A short code counts only for the browser that registered, a few times. A new password always needs the long code.
 */
export type CodeRules = Readonly<{
  digits?: number | undefined;
  /** Whether the mail server takes mails now. */
  ready?: (() => Promise<boolean>) | undefined;
}>;

// Settings are stored beside each hash, so they can be raised for new passwords.
const scryptSettings = { n: 32768, r: 8, p: 1 };
type Cost = typeof scryptSettings;
type Hash = (password: string, salt: Buffer, cost: Cost) => Buffer | Promise<Buffer>;

const hashBytes = 64;
const scryptOptions = ({ n, r, p }: Cost) => ({ N: n, r, p, maxmem: 64 * 1024 ** 2 });

// Stops the whole process for the length of one hash. Only for the in-memory version.
const hashNow: Hash = (password, salt, cost) =>
  scryptSync(password, salt, hashBytes, scryptOptions(cost));

// One hash holds 32 MB while it runs. Counted for the whole process, not for each
// createStoredAuth, so that a flood of sign-ins waits in line instead of filling the memory.
const hashesAtOnce = 4;
// A longer line would only make everybody wait. Whoever comes then is told at once to come back.
const hashesWaiting = 40;
const line: (() => void)[] = [];
let hashing = 0;

const hashInTurn: Hash = async (password, salt, cost) => {
  if (hashing < hashesAtOnce) hashing++;
  else if (line.length >= hashesWaiting) throw Object.assign(Error("Too many passwords at once"), { code: "BUSY" });
  else await new Promise<void>(resolve => { line.push(resolve); });
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, hashBytes, scryptOptions(cost),
        (error, hash) => error ? reject(error) : resolve(hash));
    });
  } finally {
    // The place passes straight to the next in line, so nobody can slip in between.
    const next = line.shift();
    if (next) next();
    else hashing--;
  }
};

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

/** The one form of an address that is hashed and stored. Empty when it is not an address. */
export function normalizeEmail(email: string) {
  if (typeof email !== "string" || email.length > 254) return "";
  const value = email.trim().toLowerCase();
  return /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value) ? value : "";
}

/** The shortest new password: SOUQAK_PASSWORD_LENGTH, or 12. Passwords from before keep working. */
export function leastPassword(env: Record<string, string | undefined> = process.env) {
  const text = env.SOUQAK_PASSWORD_LENGTH || "12";
  const length = Number(text);
  if (!/^\d{1,2}$/.test(text) || length < shortestPassword || length > 64) {
    throw Object.assign(new Error(`SOUQAK_PASSWORD_LENGTH must be a number from ${shortestPassword} to 64`),
      { code: "SOUQAK_PASSWORD_LENGTH" });
  }
  return length;
}

const shortestPassword = 8;

/** Whether this may become somebody's password. */
export function validPassword(password: string, least = leastPassword()) {
  return typeof password === "string" && password.length >= least && password.length <= 256
    && password.isWellFormed();
}

/** Whether this can be a password that somebody has, whatever the setting was then. */
export const possiblePassword = (password: string) => validPassword(password, shortestPassword);

function opaque(value: string) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

// The hash is known to this server only, so nobody can make one, and a new password ends them all.
function deviceProof(id: string, { hash }: Credentials) {
  return createHmac("sha256", hash).update("device:" + id).digest("hex");
}

function newDevice(credentials: Credentials, id = randomBytes(16).toString("hex")) {
  return id + "." + deviceProof(id, credentials);
}

/** The id inside a device's proof, when it was made for this account and its present password. */
function knownDevice(device: string, account: { credentials: Credentials } | undefined) {
  const [id, proof] = device.split(".");
  return account && timingSafeEqual(Buffer.from(proof!), Buffer.from(deviceProof(id!, account.credentials)))
    ? id : undefined;
}

// The rules are written once, as generators that yield each store call. The
// in-memory store answers at once, which keeps createAuth synchronous.
type Step<T> = Generator<unknown, T, unknown>;
// `at` is the clock's reading, for new expiries. `seen` never goes back, for checking them.
type Instant = { at: number; seen: number };
// Receives the work still running after an answer, so a server can keep it alive.
type Background = (work: Promise<void>) => void;

function* wait<T>(value: T | Promise<T>): Step<T> {
  return (yield value) as T;
}

function drive<T>(steps: Step<T>, next = steps.next()): T | Promise<T> {
  while (!next.done) {
    const value = next.value;
    if (value instanceof Promise) {
      return value.then(
        result => drive(steps, steps.next(result)),
        error => drive(steps, steps.throw(error)),
      );
    }
    next = steps.next(value);
  }
  return next.value;
}

function* derive(hash: Hash, password: string): Step<Credentials> {
  const salt = randomBytes(16);
  return { salt, hash: yield* wait(hash(password, salt, scryptSettings)), ...scryptSettings };
}

function* matches(hash: Hash, password: string, known: Credentials): Step<boolean> {
  return timingSafeEqual(yield* wait(hash(password, known.salt, known)), known.hash);
}

// For other account work on the server, such as changing a known password.
// They wait in the same line as the sign-ins.
export async function hashPassword(password: string): Promise<Credentials> {
  return drive(derive(hashInTurn, password));
}

export async function passwordMatches(password: string, known: Credentials): Promise<boolean> {
  return drive(matches(hashInTurn, password, known));
}

function operations(clock: () => number, deliver: Inbox, contactInbox: ContactInbox | undefined,
  store: AccountStore, stored: boolean, background: Background = () => {}, { digits, ready }: CodeRules = {}) {
  const hash = stored ? hashInTurn : hashNow;
  // Stands in for an unknown account. No password leads to it, so it needs no hash of its own.
  const dummy: Credentials = { salt: randomBytes(16), hash: randomBytes(hashBytes), ...scryptSettings };
  let previous = 0;
  let pruned = -Infinity;

  function* now(): Step<Instant> {
    const at = clock();
    // A computer clock can step back a little. That must not stop a stored account
    // signing in, and `seen` keeps anything already expired from coming back.
    if (!Number.isSafeInteger(at) || at < (stored ? 0 : previous)
      || at > Number.MAX_SAFE_INTEGER - limits.sessionMs) {
      throw new RangeError("Invalid clock");
    }
    const seen = Math.max(at, previous);
    // Pruning a database on every request is waste, so it runs once a window there.
    const due = stored ? seen - pruned >= limits.windowMs : seen > previous;
    previous = seen;
    if (due) {
      pruned = seen;
      try {
        yield* wait(store.prune(seen));
      } catch {
        // It only tidies up, so it must not cost the person their answer. The next window tries again.
        console.error("Expired sign-in rows could not be removed");
      }
    }
    return { at, seen };
  }

  // Unknown proofs share one bucket per purpose, separate from every known owner.
  // `caller` is for what anybody can ask about anybody's address: one caller's tries then use up
  // their own bucket, and the one that all callers share is much larger.
  function* throttle(operation: string, time: number, owner = "", from?: string, caller?: string,
    known = false): Step<Failure | undefined> {
    const buckets: [string, number][] = [[operation + ":" + owner + (caller ? ":" + caller : ""), limits.attempts]];
    if (caller && !known) buckets.push([operation + "All:" + owner, limits.accountAttempts]);
    // The address goes first, so a blocked address cannot use up someone's account.
    if (from) buckets.unshift(["from:" + operation + ":" + digest(from), limits.addressAttempts]);
    for (const [key, limit] of buckets) {
      const retryAfterMs = yield* wait(store.throttle(key, limit, limits.windowMs, time));
      if (retryAfterMs !== undefined) return { ok: false, retryAfterMs };
    }
  }

  // A code is kept only after delivery. A failed delivery is acknowledged privately.
  // With a database, a delivery that takes time finishes after the answer, so the
  // answer's timing never says whether an address has an account.
  function* sendThen(send: () => unknown, keep: () => Step<void>): Step<void> {
    let delivery: unknown;
    try {
      delivery = send();
    } catch {
      return;
    }
    if (stored && typeof (delivery as PromiseLike<unknown> | undefined)?.then === "function") {
      background(Promise.resolve(delivery).then(async () => {
        try {
          await drive(keep());
        } catch {
          console.error("An account code was sent but could not be saved");
        }
      }, () => {}));
      return;
    }
    yield* keep();
  }

  const network = (from: string | undefined) => from && digest(from);

  function* issue(email: string, purpose: Purpose, expiresAt: number,
    keep: (proof: { digest: string; expiresAt: number }) => Step<void>) {
    const code = randomBytes(32).toString("hex");
    yield* sendThen(() => deliver(email, purpose, code), () => keep({ digest: digest(code), expiresAt }));
  }

  // Counts one use in every bucket, or in none when one of them is full. The wait is then the longest of the full
  // ones, so that whoever waits that long really gets through.
  function* spend(time: number, ...buckets: [string | false | undefined, limit: number, windowMs: number][]): Step<Failure | undefined> {
    const counted: string[] = [];
    let longest: number | undefined;
    for (const [key, limit, windowMs] of buckets) {
      if (!key) continue;
      const retryAfterMs = yield* wait(store.throttle(key, limit, windowMs, time));
      if (retryAfterMs === undefined) counted.push(key);
      else longest = Math.max(longest ?? 0, retryAfterMs);
    }
    if (longest === undefined) return undefined;
    if (counted.length) yield* wait(store.giveBack(counted));
    return { ok: false, retryAfterMs: longest };
  }

  // The ticket of a registration with a short code: 64 random characters and the key of its address, which the
  // tries are counted for. The proof is made of all of it, so a ticket with another address never fits a code.
  const newTicket = (key: string) => randomBytes(32).toString("hex") + key;
  const isTicket = (ticket: string) => typeof ticket === "string" && /^[a-f0-9]{128}$/.test(ticket);

  // Bound to the ticket, so that a code of one registration says nothing about any other.
  const shortProof = (ticket: string, code: string) => digest(ticket + ":" + code);

  // Asked after the limit of requests, so that no guest can make the app ask without end. Before the count of
  // mails, because one that cannot go out must not use up one of the few. The same for every address.
  function* noMail(): Step<boolean> {
    return ready !== undefined && !(yield* wait(ready()));
  }

  function* register(email: string, password: string, from?: string): Step<Registered> {
    const { at, seen } = yield* now();
    const recipient = normalizeEmail(email);
    const key = digest(recipient);
    const blocked = yield* throttle("register", seen, key, from, network(from));
    if (blocked) return blocked;
    if (!recipient || !validPassword(password)) return { ok: false };
    if (yield* noMail()) return { ok: false, unavailable: true };
    // Counted and refused before the account is looked up, so the answer is the same for a taken address.
    const caller = network(from);
    const full = yield* spend(seen,
      [caller && "confirmationMailsFrom:" + key + ":" + caller, limits.confirmationMailsFrom, limits.confirmationMs],
      ["confirmationMails:" + key, limits.confirmationMails, limits.confirmationMs]);
    if (full) return full;
    const existing = yield* wait(store.byEmail(key, seen));
    const credentials = yield* derive(hash, password);
    const claim = function* (proof: { digest: string; expiresAt: number }): Step<void> {
      yield* wait(store.claim(key, randomUUID(), credentials, proof, seen));
    };
    const expiresAt = at + limits.confirmationMs;
    if (digits === undefined) {
      if (!existing) yield* issue(recipient, "confirmation", expiresAt, claim);
      return { ok: true };
    }
    // Given for a taken address too.
    const ticket = newTicket(key);
    if (!existing) {
      const code = String(randomInt(10 ** digits)).padStart(digits, "0");
      yield* sendThen(() => deliver(recipient, "confirmation", code),
        () => claim({ digest: shortProof(ticket, code), expiresAt }));
    }
    return { ok: true, ticket };
  }

  function* confirm(code: string, password: string, from?: string, ticket = ""): Step<Result> {
    const { seen } = yield* now();
    const short = digits !== undefined && isTicket(ticket) && typeof code === "string"
      && code.length === digits && /^[0-9]+$/.test(code);
    const proof = digits === undefined ? opaque(code) && digest(code) : short && shortProof(ticket, code);
    const found = proof ? yield* wait(store.unconfirmed(proof, seen)) : undefined;
    const blocked = yield* throttle("confirm", seen, short ? digest(ticket) : found?.id, from);
    if (blocked) return blocked;
    if (short) {
      const address = ticket.slice(64), caller = network(from);
      const spent = yield* spend(seen,
        ["shortCode:" + digest(ticket), limits.shortCodeTries, limits.confirmationMs],
        [caller && "shortCodeDayFrom:" + address + ":" + caller, limits.shortCodeDayTriesFrom, limits.shortCodeDayMs],
        ["shortCodeDay:" + address, limits.shortCodeDayTries, limits.shortCodeDayMs]);
      if (spent) return spent;
    }
    if (!proof || !found) return { ok: false };
    // The in-memory version has one person only, so it does not ask.
    if (stored && !(possiblePassword(password) && (yield* matches(hash, password, found.credentials)))) {
      return { ok: false };
    }
    return { ok: yield* wait(store.confirm(proof, seen)) };
  }

  function* signIn(email: string, password: string, from?: string, device?: string): Step<Login> {
    const { at, seen } = yield* now();
    const recipient = normalizeEmail(email);
    const key = digest(recipient);
    const shown = device && /^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(device) ? device : undefined;
    let account = shown ? yield* wait(store.byEmail(key, seen)) : undefined;
    const known = shown && knownDevice(shown, account);
    const blocked = yield* throttle("signIn", seen, key, from, known ? "device-" + known : network(from), !!known);
    if (blocked) return blocked;
    if (!possiblePassword(password)) return { ok: false };
    // Read once in both cases, so that the number of steps tells nothing.
    if (!shown) account = yield* wait(store.byEmail(key, seen));
    // Unknown accounts do the same slow work and give the same answer.
    const correct = yield* matches(hash, password, account?.credentials ?? dummy);
    if (!account || !correct) return { ok: false };
    const session = randomBytes(32).toString("hex");
    const created = yield* wait(
      store.createSession(digest(session), account.id, account.version, at + limits.sessionMs));
    return created ? { ok: true, session, device: newDevice(account.credentials, known || undefined) } : { ok: false };
  }

  function* resolve(session: string): Step<Principal | null> {
    if (!opaque(session)) return null;
    const principal = yield* wait(store.session(digest(session)));
    return principal && (yield* now()).seen < principal.expiresAt ? { ...principal } : null;
  }

  function* signOut(session: string): Step<Result> {
    if (opaque(session)) yield* wait(store.endSession(digest(session)));
    return { ok: true };
  }

  function* requestRecovery(email: string, from?: string): Step<Result> {
    const { at, seen } = yield* now();
    const recipient = normalizeEmail(email);
    const key = digest(recipient);
    // No limit for all callers together: strangers would fill it and the owner could not ask.
    const blocked = yield* throttle("requestRecovery", seen, key, from, network(from), true);
    if (blocked) return blocked;
    if (yield* noMail()) return { ok: false, unavailable: true };
    // Every code that was sent stays good, so a stranger's request cannot take the owner's away. When
    // enough are in the mailbox no more are sent. Counted for unknown addresses too, which tells nothing.
    const full = function* (name: string, limit: number, ms: number): Step<boolean> {
      return (yield* wait(store.throttle(name + ":" + key, limit, ms, seen))) !== undefined;
    };
    const pressed = yield* full("recoveryDay", limits.recoveryDayRequests, limits.recoveryDayMs);
    const life = pressed ? limits.recoveryLongMs : limits.recoveryMs;
    const enough = yield* (pressed ? full("recoveryLong", 1, life) : full("recoveryCodes", limits.recoveryMails, life));
    const account = yield* wait(store.byEmail(key, seen));
    if (account && !enough) {
      yield* issue(recipient, "recovery", at + life, function* (proof) {
        yield* wait(store.setRecovery(account.id, account.version, proof));
      });
    }
    return { ok: true };
  }

  function* reset(code: string, password: string, from?: string): Step<Reset> {
    const { seen } = yield* now();
    const id = opaque(code) ? yield* wait(store.recovering(digest(code), seen)) : undefined;
    const blocked = yield* throttle("reset", seen, id, from);
    if (blocked) return blocked;
    if (!validPassword(password) || !id) return { ok: false };
    const credentials = yield* derive(hash, password);
    // Only after the change. Older devices end with the old password, whose hash their proof is made of.
    return (yield* wait(store.reset(digest(code), seen, credentials)))
      ? { ok: true, device: newDevice(credentials) } : { ok: false };
  }

  function* requestContactChange(session: string, currentPassword: string, newEmail: string,
    from?: string): Step<Result> {
    const { at, seen } = yield* now();
    const account = opaque(session) ? yield* wait(store.owner(digest(session), seen)) : undefined;
    if (!account) return { ok: false };
    const blocked = yield* throttle("requestContactChange", seen, account.id, from);
    if (blocked) return blocked;
    const recipient = normalizeEmail(newEmail);
    if (!recipient || !possiblePassword(currentPassword)) return { ok: false };
    if (!(yield* matches(hash, currentPassword, account.credentials))) return { ok: false };

    // Acknowledge only acceptance. Never disclose occupancy or inbox failure.
    const target = digest(recipient);
    if (yield* wait(store.byEmail(target, seen))) return { ok: true };
    const code = randomBytes(32).toString("hex");
    // A newer successful delivery supersedes this request even if its own
    // proof has since been revoked.
    yield* sendThen(() => contactInbox!(recipient, code), function* () {
      const delivered = (yield* now()).seen;
      if (delivered < at + limits.contactChangeMs) {
        yield* wait(store.setChange(account.id, account.changeVersion, {
          sessionKey: digest(session), target, digest: digest(code),
          expiresAt: at + limits.contactChangeMs,
        }, delivered));
      }
    });
    return { ok: true };
  }

  function* confirmContactChange(session: string, code: string, from?: string): Step<Result> {
    const { seen } = yield* now();
    const account = opaque(session) ? yield* wait(store.owner(digest(session), seen)) : undefined;
    if (!account) return { ok: false };
    const blocked = yield* throttle("confirmContactChange", seen, account.id, from);
    if (blocked) return blocked;
    if (!opaque(code)) return { ok: false };
    return { ok: yield* wait(store.applyChange(digest(session), digest(code), seen)) };
  }

  const base = { register, confirm, signIn, resolve, signOut, requestRecovery, reset };
  return contactInbox ? { ...base, requestContactChange, confirmContactChange } : base;
}

type Operations = Record<string, (...args: never[]) => Step<unknown>>;

function bind(source: ReturnType<typeof operations>, run: (steps: Step<unknown>) => unknown) {
  return Object.fromEntries(Object.entries(source as Operations)
    .map(([name, step]) => [name, (...args: never[]) => run(step(...args))]));
}

export function createAuth(clock: () => number, deliver: Inbox, contactInbox: ContactInbox): ContactAuth;
export function createAuth(clock: () => number, deliver: Inbox): Auth;
export function createAuth(clock: () => number, deliver: Inbox, contactInbox?: ContactInbox): Auth {
  const source = operations(clock, deliver, contactInbox, createMemoryAccountStore(), false);
  const auth = bind(source, steps => drive(steps)) as unknown as Auth;
  return { ...auth, confirm: (code, from) => drive(source.confirm(code, "", from)) as Result };
}

/**
 * Auth over a given store, such as createPostgresAccountStore. Passwords are hashed beside
 * the server's other work instead of stopping it. A delivery that
 * returns a promise is not waited for; `background` receives the rest of that work.
 * Without a contact inbox the two contact change operations are absent.
 */
export function createStoredAuth(clock: () => number, deliver: Inbox, store = createMemoryAccountStore(),
  contactInbox?: ContactInbox, background?: Background, codes?: CodeRules): StoredAuth {
  const source = operations(clock, deliver, contactInbox, store, true, background, codes);
  return bind(source, async steps => drive(steps)) as unknown as StoredAuth;
}
