// Local Node prototype. Keep the inbox capability inside the test harness.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import {
  createMemoryAccountStore, type AccountStore, type Credentials, type Purpose,
} from "./account-store.ts";

export const limits = Object.freeze({
  attempts: 5,
  // One network address may try several accounts, such as a shared office.
  addressAttempts: 30,
  windowMs: 60_000,
  confirmationMs: 3_600_000,
  recoveryMs: 900_000,
  contactChangeMs: 300_000,
  sessionMs: 28_800_000,
});

type Inbox = (recipient: string, purpose: Purpose, code: string) => void;
type Failure = { ok: false; retryAfterMs?: number };
type Result = { ok: true } | Failure;
type Login = { ok: true; session: string } | Failure;
type Principal = Readonly<{ accountId: string; expiresAt: number }>;

export interface SessionResolver {
  resolve(session: string): Principal | null;
}

// `from` is the caller's network address. When given, its tries are limited too.
export interface Auth extends SessionResolver {
  register(email: string, password: string, from?: string): Result;
  confirm(code: string, from?: string): Result;
  signIn(email: string, password: string, from?: string): Login;
  signOut(session: string): Result;
  requestRecovery(email: string, from?: string): Result;
  reset(code: string, password: string, from?: string): Result;
}

type ContactInbox = (recipient: string, code: string) => void;

export interface ContactAuth extends Auth {
  requestContactChange(session: string, currentPassword: string, newEmail: string, from?: string): Result;
  confirmContactChange(session: string, code: string, from?: string): Result;
}

/** The same operations over a store that may be a database, so each one returns a promise. */
export type StoredAuth = {
  [K in keyof ContactAuth]: ContactAuth[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<R> : never;
};

// Settings are stored beside each hash, so they can be raised for new passwords.
const scryptSettings = { n: 32768, r: 8, p: 1 };

function derive(password: string, salt: Buffer = randomBytes(16), { n, r, p } = scryptSettings): Credentials {
  const hash = scryptSync(password, salt, 64, { N: n, r, p, maxmem: 64 * 1024 ** 2 });
  return { salt, hash, n, r, p };
}

function matches(password: string, stored: Credentials) {
  return timingSafeEqual(derive(password, stored.salt, stored).hash, stored.hash);
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function normalize(email: string) {
  if (typeof email !== "string" || email.length > 254) return "";
  const value = email.trim().toLowerCase();
  return /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value) ? value : "";
}

function valid(password: string) {
  return typeof password === "string" && password.length >= 12 && password.length <= 256
    && password.isWellFormed();
}

function opaque(value: string) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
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

function operations(clock: () => number, deliver: Inbox, contactInbox: ContactInbox | undefined,
  store: AccountStore, stored: boolean, background: Background = () => {}) {
  const dummy = derive(randomBytes(32).toString("hex"));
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
      yield* wait(store.prune(seen));
    }
    return { at, seen };
  }

  // Unknown proofs share one bucket per purpose, separate from every known owner.
  function* throttle(operation: string, time: number, owner = "", from?: string): Step<Failure | undefined> {
    const buckets: [string, number][] = [[operation + ":" + owner, limits.attempts]];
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

  function* issue(email: string, purpose: Purpose, expiresAt: number,
    keep: (proof: { digest: string; expiresAt: number }) => Step<void>) {
    const code = randomBytes(32).toString("hex");
    yield* sendThen(() => deliver(email, purpose, code), () => keep({ digest: digest(code), expiresAt }));
  }

  function* register(email: string, password: string, from?: string): Step<Result> {
    const { at, seen } = yield* now();
    const recipient = normalize(email);
    const key = digest(recipient);
    const blocked = yield* throttle("register", seen, key, from);
    if (blocked) return blocked;
    if (!recipient || !valid(password)) return { ok: false };
    const existing = yield* wait(store.byEmail(key, seen));
    const credentials = derive(password);
    if (!existing) {
      yield* issue(recipient, "confirmation", at + limits.confirmationMs, function* (proof) {
        yield* wait(store.claim(key, randomUUID(), credentials, proof, seen));
      });
    }
    return { ok: true };
  }

  function* confirm(code: string, from?: string): Step<Result> {
    const { seen } = yield* now();
    const id = opaque(code) ? yield* wait(store.byCode("confirmation", digest(code), seen)) : undefined;
    const blocked = yield* throttle("confirm", seen, id, from);
    if (blocked) return blocked;
    return { ok: !!id && (yield* wait(store.confirm(digest(code), seen))) };
  }

  function* signIn(email: string, password: string, from?: string): Step<Login> {
    const { at, seen } = yield* now();
    const recipient = normalize(email);
    const key = digest(recipient);
    const blocked = yield* throttle("signIn", seen, key, from);
    if (blocked) return blocked;
    if (!valid(password)) return { ok: false };
    const account = yield* wait(store.byEmail(key, seen));
    // Unknown accounts do the same slow work and give the same answer.
    const correct = matches(password, account?.credentials ?? dummy);
    if (!account || !account.confirmed || !correct) return { ok: false };
    const session = randomBytes(32).toString("hex");
    const created = yield* wait(
      store.createSession(digest(session), account.id, account.version, at + limits.sessionMs));
    return created ? { ok: true, session } : { ok: false };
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
    const recipient = normalize(email);
    const key = digest(recipient);
    const blocked = yield* throttle("requestRecovery", seen, key, from);
    if (blocked) return blocked;
    const account = yield* wait(store.byEmail(key, seen));
    if (account?.confirmed) {
      yield* issue(recipient, "recovery", at + limits.recoveryMs, function* (proof) {
        yield* wait(store.setRecovery(account.id, account.version, proof));
      });
    }
    return { ok: true };
  }

  function* reset(code: string, password: string, from?: string): Step<Result> {
    const { seen } = yield* now();
    const id = opaque(code) ? yield* wait(store.byCode("recovery", digest(code), seen)) : undefined;
    const blocked = yield* throttle("reset", seen, id, from);
    if (blocked) return blocked;
    if (!valid(password) || !id) return { ok: false };
    return { ok: yield* wait(store.reset(digest(code), seen, derive(password))) };
  }

  function* requestContactChange(session: string, currentPassword: string, newEmail: string,
    from?: string): Step<Result> {
    const { at, seen } = yield* now();
    const account = opaque(session) ? yield* wait(store.owner(digest(session), seen)) : undefined;
    if (!account) return { ok: false };
    const blocked = yield* throttle("requestContactChange", seen, account.id, from);
    if (blocked) return blocked;
    const recipient = normalize(newEmail);
    if (!recipient || !valid(currentPassword)) return { ok: false };
    if (!matches(currentPassword, account.credentials)) return { ok: false };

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
  return bind(source, steps => drive(steps)) as unknown as Auth;
}

/**
 * Auth over a given store, such as createPostgresAccountStore. A delivery that
 * returns a promise is not waited for; `background` receives the rest of that work.
 * Without a contact inbox the two contact change operations are absent.
 */
export function createStoredAuth(clock: () => number, deliver: Inbox, store = createMemoryAccountStore(),
  contactInbox?: ContactInbox, background?: Background): StoredAuth {
  const source = operations(clock, deliver, contactInbox, store, true, background);
  return bind(source, async steps => drive(steps)) as unknown as StoredAuth;
}
