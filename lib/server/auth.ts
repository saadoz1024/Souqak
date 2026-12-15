// Local Node prototype. Keep the inbox capability inside the test harness.
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

export const limits = Object.freeze({
  attempts: 5,
  windowMs: 60_000,
  confirmationMs: 3_600_000,
  recoveryMs: 900_000,
  contactChangeMs: 300_000,
  sessionMs: 28_800_000,
});

type Purpose = "confirmation" | "recovery";
type Inbox = (recipient: string, purpose: Purpose, code: string) => void;
type Failure = { ok: false; retryAfterMs?: number };
type Result = { ok: true } | Failure;
type Login = { ok: true; session: string } | Failure;
type Principal = Readonly<{ accountId: string; expiresAt: number }>;

export interface SessionResolver {
  resolve(session: string): Principal | null;
}

export interface Auth extends SessionResolver {
  register(email: string, password: string): Result;
  confirm(code: string): Result;
  signIn(email: string, password: string): Login;
  signOut(session: string): Result;
  requestRecovery(email: string): Result;
  reset(code: string, password: string): Result;
}

type ContactInbox = (recipient: string, code: string) => void;

export interface ContactAuth extends Auth {
  requestContactChange(session: string, currentPassword: string, newEmail: string): Result;
  confirmContactChange(session: string, code: string): Result;
}

type Challenge = { digest: string; expiresAt: number };
type Account = {
  id: string;
  credentials: ReturnType<typeof derive>;
  confirmation?: Challenge;
  recovery?: Challenge;
  changeVersion?: symbol;
  change?: Challenge & { sessionKey: string; target: string };
};

function derive(password: string, salt = randomBytes(16)) {
  return { salt, hash: scryptSync(password, salt, 64, { N: 32768, maxmem: 64 * 1024 ** 2 }) };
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

export function createAuth(clock: () => number, deliver: Inbox, contactInbox: ContactInbox): ContactAuth;
export function createAuth(clock: () => number, deliver: Inbox): Auth;
export function createAuth(clock: () => number, deliver: Inbox, contactInbox?: ContactInbox): Auth {
  const accountsById = new Map<string, Account>();
  const accounts = new Map<string, Account>();
  const sessions = new Map<string, Principal>();
  const budgets = new Map<string, { end: number; count: number }>();
  const dummy = derive(randomBytes(32).toString("hex"));
  let previous = 0;

  function now() {
    const time = clock();
    if (!Number.isSafeInteger(time) || time < previous || time > Number.MAX_SAFE_INTEGER - limits.sessionMs) {
      throw new RangeError("Invalid clock");
    }
    if (time > previous) {
      // Fixed lifetimes and monotonic insertion keep these maps in deadline order.
      for (const [key, budget] of budgets) {
        if (budget.end > time) break;
        budgets.delete(key);
      }
      for (const [key, session] of sessions) {
        if (session.expiresAt > time) break;
        sessions.delete(key);
      }
      for (const [key, account] of accounts) {
        if (account.confirmation && time >= account.confirmation.expiresAt) accounts.delete(key);
        if (account.change && time >= account.change.expiresAt) delete account.change;
        if (account.recovery && time >= account.recovery.expiresAt) delete account.recovery;
      }
    }
    previous = time;
    return time;
  }

  // Unknown proofs share one bucket per purpose, separate from every known owner.
  function throttle(operation: Exclude<keyof ContactAuth, "resolve" | "signOut">, time: number, owner = ""): Failure | undefined {
    const key = operation + ":" + owner;
    let budget = budgets.get(key);
    if (!budget) {
      budget = { end: time + limits.windowMs, count: 0 };
      budgets.set(key, budget);
    }
    if (budget.count >= limits.attempts) return { ok: false, retryAfterMs: budget.end - time };
    budget.count++;
  }

  function issue(account: Account, email: string, purpose: Purpose, expiresAt: number) {
    const code = randomBytes(32).toString("hex");
    const challenge = { digest: digest(code), expiresAt };
    try {
      deliver(email, purpose, code);
    } catch {
      // Acknowledge the request privately without committing an undelivered proof.
      return false;
    }
    account[purpose] = challenge;
    return true;
  }

  function find(purpose: Purpose, code: string, time: number) {
    if (!opaque(code)) return;
    const key = digest(code);
    for (const account of accounts.values()) {
      const challenge = account[purpose];
      if (challenge?.digest === key && time < challenge.expiresAt) return account;
    }
  }

  function retire(account: Account) {
    delete account.recovery;
    delete account.change;
    for (const [key, principal] of sessions) {
      if (principal.accountId === account.id) sessions.delete(key);
    }
  }

  function claim(key: string, account: Account) {
    // A proof must never revive if the address is claimed and later freed.
    for (const existing of accounts.values()) {
      if (existing.change?.target === key) delete existing.change;
    }
    accounts.set(key, account);
  }

  const auth: Auth = {
    register(email, password) {
      const time = now();
      const recipient = normalize(email);
      const key = digest(recipient);
      const blocked = throttle("register", time, key);
      if (blocked) return blocked;
      if (!recipient || !valid(password)) return { ok: false };
      const existing = accounts.get(key);
      const credentials = derive(password);
      if (!existing) {
        const account = { id: randomUUID(), credentials };
        if (issue(account, recipient, "confirmation", time + limits.confirmationMs)) {
          claim(key, account);
        }
      }
      return { ok: true };
    },

    confirm(code) {
      const time = now();
      const account = find("confirmation", code, time);
      const blocked = throttle("confirm", time, account?.id);
      if (blocked) return blocked;
      if (!account) return { ok: false };
      delete account.confirmation;
      accountsById.set(account.id, account);
      return { ok: true };
    },

    signIn(email, password) {
      const time = now();
      const recipient = normalize(email);
      const key = digest(recipient);
      const blocked = throttle("signIn", time, key);
      if (blocked) return blocked;
      if (!valid(password)) return { ok: false };
      const account = accounts.get(key);
      const { salt, hash } = account?.credentials ?? dummy;
      const matches = timingSafeEqual(derive(password, salt).hash, hash);
      if (!account || account.confirmation || !matches) return { ok: false };
      const session = randomBytes(32).toString("hex");
      sessions.set(digest(session), { accountId: account.id, expiresAt: time + limits.sessionMs });
      return { ok: true, session };
    },

    resolve(session) {
      if (!opaque(session)) return null;
      const principal = sessions.get(digest(session));
      return principal && now() < principal.expiresAt ? { ...principal } : null;
    },

    signOut(session) {
      if (opaque(session)) {
        const key = digest(session);
        const principal = sessions.get(key);
        const account = principal && accountsById.get(principal.accountId);
        if (account?.change?.sessionKey === key) delete account.change;
        sessions.delete(key);
      }
      return { ok: true };
    },

    requestRecovery(email) {
      const time = now();
      const recipient = normalize(email);
      const key = digest(recipient);
      const blocked = throttle("requestRecovery", time, key);
      if (blocked) return blocked;
      const account = accounts.get(key);
      if (account && !account.confirmation) {
        issue(account, recipient, "recovery", time + limits.recoveryMs);
      }
      return { ok: true };
    },

    reset(code, password) {
      const time = now();
      const account = find("recovery", code, time);
      const blocked = throttle("reset", time, account?.id);
      if (blocked) return blocked;
      if (!valid(password)) return { ok: false };
      if (!account) return { ok: false };
      account.credentials = derive(password);
      retire(account);
      return { ok: true };
    },
  };

  if (!contactInbox) return auth;

  function owner(session: string) {
    // now() prunes expired sessions before each operation.
    const principal = opaque(session) && sessions.get(digest(session));
    return principal && accountsById.get(principal.accountId);
  }

  const extended: ContactAuth = {
    ...auth,
    requestContactChange(session, currentPassword, newEmail) {
      const time = now();
      const account = owner(session);
      if (!account) return { ok: false };
      const blocked = throttle("requestContactChange", time, account.id);
      if (blocked) return blocked;
      const recipient = normalize(newEmail);
      if (!recipient || !valid(currentPassword)) return { ok: false };
      const { salt, hash } = account.credentials;
      if (!timingSafeEqual(derive(currentPassword, salt).hash, hash)) return { ok: false };

      // Acknowledge only acceptance. Never disclose occupancy or inbox failure.
      const target = digest(recipient);
      if (accounts.has(target)) return { ok: true };
      const code = randomBytes(32).toString("hex");
      // Expiry prunes the proof. A newer successful delivery supersedes this
      // request even if its own proof has since been revoked.
      const version = account.changeVersion;
      try {
        contactInbox(recipient, code);
      } catch {
        return { ok: true };
      }
      if (now() < time + limits.contactChangeMs && owner(session) === account
        && account.changeVersion === version && !accounts.has(target)) {
        account.changeVersion = Symbol();
        account.change = {
          sessionKey: digest(session), target, digest: digest(code),
          expiresAt: time + limits.contactChangeMs,
        };
      }
      return { ok: true };
    },

    confirmContactChange(session, code) {
      const time = now();
      const account = owner(session);
      if (!account) return { ok: false };
      const blocked = throttle("confirmContactChange", time, account.id);
      if (blocked) return blocked;
      const change = account.change;
      if (!change || change.sessionKey !== digest(session) || time >= change.expiresAt
        || !opaque(code) || digest(code) !== change.digest || accounts.has(change.target)) {
        return { ok: false };
      }
      for (const [key, existing] of accounts) {
        if (existing !== account) continue;
        accounts.delete(key);
        retire(account);
        claim(change.target, account);
        return { ok: true };
      }
      return { ok: false };
    },
  };
  return extended;
}
