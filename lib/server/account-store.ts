// Where accounts, sessions and one-time codes live. auth.ts holds the rules.
// Every value here that stands for a secret or an address is already hashed.
import type { Query } from "./db.ts";

export type Credentials = { salt: Buffer; hash: Buffer; n: number; r: number; p: number };
export type Purpose = "confirmation" | "recovery";
export type AccountRecord = {
  id: string;
  credentials: Credentials;
  /** Rises when the password or address changes. Older sessions stop working. */
  version: number;
  changeVersion: number;
};
export type Registration = Pick<AccountRecord, "id" | "credentials">;
export type SessionRecord = { accountId: string; expiresAt: number };
type Proof = { digest: string; expiresAt: number };
export type PendingChange = Proof & { sessionKey: string; target: string };

type Value<T> = T | Promise<T>;

// Each method is one atomic step. Two callers can never both use one code.
// Every reader refuses expired entries itself; prune only tidies up.
export interface AccountStore {
  /** Counts one try. Returns the wait in milliseconds when the bucket is full. */
  throttle(key: string, limit: number, windowMs: number, time: number): Value<number | undefined>;
  /** Takes back one counted try of each. */
  giveBack(keys: string[]): Value<void>;
  prune(time: number): Value<void>;
  /** The confirmed account at this address. */
  byEmail(emailKey: string, time: number): Value<AccountRecord | undefined>;
  /** The registration that a confirmation code belongs to, with its own password. */
  unconfirmed(digest: string, time: number): Value<Registration | undefined>;
  /** The account that a recovery code belongs to. */
  recovering(digest: string, time: number): Value<string | undefined>;
  /** Adds a registration with its own code. Does nothing when the address has a confirmed account. */
  claim(emailKey: string, id: string, credentials: Credentials, confirmation: Proof, time: number): Value<void>;
  /** False when another registration was confirmed for the address first. */
  confirm(digest: string, time: number): Value<boolean>;
  /** Earlier codes keep working beside it. */
  setRecovery(accountId: string, version: number, recovery: Proof): Value<void>;
  /** Uses the recovery code, sets the password and ends every session and other code. */
  reset(digest: string, time: number, credentials: Credentials): Value<boolean>;
  createSession(key: string, accountId: string, version: number, expiresAt: number): Value<boolean>;
  session(key: string): Value<SessionRecord | undefined>;
  endSession(key: string): Value<void>;
  owner(sessionKey: string, time: number): Value<AccountRecord | undefined>;
  setChange(accountId: string, changeVersion: number, change: PendingChange, time: number): Value<void>;
  applyChange(sessionKey: string, digest: string, time: number): Value<boolean>;
}

type Stored = {
  id: string;
  credentials: Credentials;
  version: number;
  changeVersion: number;
  recoveries: Proof[];
  change?: PendingChange;
};

export function createMemoryAccountStore(): AccountStore {
  const accounts = new Map<string, Stored>();
  // By the digest of the code, because several may wait for one address.
  const waiting = new Map<string, Registration & { emailKey: string; expiresAt: number }>();
  const byId = new Map<string, Stored>();
  const sessions = new Map<string, SessionRecord & { version: number }>();
  const budgets = new Map<string, { end: number; count: number }>();

  const record = (a: Stored): AccountRecord => ({
    id: a.id, credentials: a.credentials, version: a.version, changeVersion: a.changeVersion,
  });
  const alive = ({ expiresAt }: { expiresAt: number }, time: number) => time < expiresAt;

  function session(key: string) {
    const found = sessions.get(key);
    return found && byId.get(found.accountId)?.version === found.version
      ? { accountId: found.accountId, expiresAt: found.expiresAt } : undefined;
  }

  function live(sessionKey: string, time: number) {
    const found = session(sessionKey);
    return found && time < found.expiresAt ? byId.get(found.accountId) : undefined;
  }

  function retire(account: Stored) {
    account.version++;
    account.recoveries = [];
    delete account.change;
    for (const [key, entry] of sessions) {
      if (entry.accountId === account.id) sessions.delete(key);
    }
  }

  function unconfirmed(digest: string, time: number) {
    const found = waiting.get(digest);
    return found && alive(found, time) ? found : undefined;
  }

  function recovered(digest: string, time: number) {
    for (const account of byId.values()) {
      if (account.recoveries.some(proof => proof.digest === digest && alive(proof, time))) return account;
    }
    return undefined;
  }

  // A proof must never revive if the address is given away and later freed.
  function dropChangesTo(emailKey: string) {
    for (const existing of accounts.values()) {
      if (existing.change?.target === emailKey) delete existing.change;
    }
  }

  return {
    throttle(key, limit, windowMs, time) {
      let budget = budgets.get(key);
      if (!budget || budget.end <= time) {
        budgets.delete(key);
        budget = { end: time + windowMs, count: 0 };
        budgets.set(key, budget);
      }
      if (budget.count >= limit) return budget.end - time;
      budget.count++;
      return undefined;
    },
    giveBack(keys) {
      for (const key of keys) {
        const budget = budgets.get(key);
        if (budget && budget.count > 0) budget.count--;
      }
    },
    prune(time) {
      for (const [key, budget] of budgets) {
        if (budget.end <= time) budgets.delete(key);
      }
      // A fixed lifetime and monotonic insertion keep this map in deadline order.
      for (const [key, entry] of sessions) {
        if (entry.expiresAt > time) break;
        sessions.delete(key);
      }
      for (const [key, entry] of waiting) {
        if (!alive(entry, time)) waiting.delete(key);
      }
      for (const account of accounts.values()) {
        if (account.change && !alive(account.change, time)) delete account.change;
        account.recoveries = account.recoveries.filter(proof => alive(proof, time));
      }
    },
    byEmail(emailKey) {
      const account = accounts.get(emailKey);
      return account && record(account);
    },
    unconfirmed,
    recovering(digest, time) { return recovered(digest, time)?.id; },
    claim(emailKey, id, credentials, { digest, expiresAt }) {
      if (accounts.has(emailKey)) return;
      waiting.set(digest, { id, credentials, emailKey, expiresAt });
    },
    confirm(digest, time) {
      const found = unconfirmed(digest, time);
      if (!found || accounts.has(found.emailKey)) return false;
      waiting.delete(digest);
      dropChangesTo(found.emailKey);
      const account = { id: found.id, credentials: found.credentials, version: 0, changeVersion: 0, recoveries: [] };
      accounts.set(found.emailKey, account);
      byId.set(found.id, account);
      return true;
    },
    setRecovery(accountId, version, recovery) {
      const account = byId.get(accountId);
      if (account?.version === version) account.recoveries.push(recovery);
    },
    reset(digest, time, credentials) {
      const account = recovered(digest, time);
      if (!account) return false;
      account.credentials = credentials;
      retire(account);
      return true;
    },
    createSession(key, accountId, version, expiresAt) {
      const account = byId.get(accountId);
      if (account?.version !== version) return false;
      sessions.set(key, { accountId, expiresAt, version });
      return true;
    },
    session,
    endSession(key) {
      const found = sessions.get(key);
      const account = found && byId.get(found.accountId);
      if (account?.change?.sessionKey === key) delete account.change;
      sessions.delete(key);
    },
    owner(sessionKey, time) {
      const account = live(sessionKey, time);
      return account && record(account);
    },
    setChange(accountId, changeVersion, change, time) {
      const account = live(change.sessionKey, time);
      if (account?.id !== accountId || account.changeVersion !== changeVersion
        || accounts.has(change.target)) return;
      account.changeVersion++;
      account.change = change;
    },
    applyChange(sessionKey, digest, time) {
      const account = live(sessionKey, time);
      const change = account?.change;
      if (!account || !change || change.sessionKey !== sessionKey || change.digest !== digest
        || !alive(change, time) || accounts.has(change.target)) return false;
      for (const [key, existing] of accounts) {
        if (existing !== account) continue;
        accounts.delete(key);
        retire(account);
        dropChangesTo(change.target);
        accounts.set(change.target, account);
        return true;
      }
      return false;
    },
  };
}


// Each call is a single statement, so no transaction or fixed connection is needed:
// pass `(sql, values) => database.query(null, sql, values)`.
// `read` is for the calls that change nothing, so that a lost connection there is an ordinary failure.
// The login can run these functions only. It has no access to the tables.
export function createPostgresAccountStore(query: Query, read = query): AccountStore {
  const reading = new Set(["by_email", "unconfirmed", "recovering", "session", "owner"]);
  async function call(name: string, ...params: unknown[]) {
    const marks = params.map((_, i) => "$" + (i + 1)).join(",");
    return (await (reading.has(name) ? read : query)(`SELECT * FROM auth_private.${name}(${marks})`, params)).rows;
  }
  async function value(name: string, ...params: unknown[]) {
    const [row] = await call(name, ...params);
    return row?.[name];
  }
  const registration = (row: Record<string, unknown>): Registration => ({
    id: String(row.id),
    credentials: {
      salt: Buffer.from(row.salt as Uint8Array), hash: Buffer.from(row.hash as Uint8Array),
      n: Number(row.kdf_n), r: Number(row.kdf_r), p: Number(row.kdf_p),
    },
  });
  const account = (row: Record<string, unknown> | undefined): AccountRecord | undefined => row && {
    ...registration(row),
    version: Number(row.version),
    changeVersion: Number(row.change_version),
  };
  const columns = (c: Credentials) => [c.salt, c.hash, c.n, c.r, c.p];

  return {
    async throttle(key, limit, windowMs, time) {
      const wait = await value("throttle", key, limit, windowMs, time);
      return wait === null || wait === undefined ? undefined : Number(wait);
    },
    async giveBack(keys) { await call("give_back", keys); },
    async prune(time) { await call("prune", time); },
    async byEmail(emailKey, time) { return account((await call("by_email", emailKey, time))[0]); },
    async unconfirmed(digest, time) {
      const [row] = await call("unconfirmed", digest, time);
      return row && registration(row);
    },
    async recovering(digest, time) {
      const id = await value("recovering", digest, time);
      return typeof id === "string" ? id : undefined;
    },
    async claim(emailKey, id, credentials, confirmation, time) {
      await call("claim", emailKey, id, ...columns(credentials), confirmation.digest,
        confirmation.expiresAt, time);
    },
    async confirm(digest, time) { return await value("confirm", digest, time) === true; },
    async setRecovery(accountId, version, recovery) {
      await call("set_recovery", accountId, version, recovery.digest, recovery.expiresAt);
    },
    async reset(digest, time, credentials) {
      return await value("reset", digest, time, ...columns(credentials)) === true;
    },
    async createSession(key, accountId, version, expiresAt) {
      return await value("create_session", key, accountId, version, expiresAt) === true;
    },
    async session(key) {
      const [row] = await call("session", key);
      return row && { accountId: String(row.account_id), expiresAt: Number(row.expires_at) };
    },
    async endSession(key) { await call("end_session", key); },
    async owner(sessionKey, time) { return account((await call("owner", sessionKey, time))[0]); },
    async setChange(accountId, changeVersion, change, time) {
      await call("set_change", accountId, changeVersion, change.sessionKey, change.target,
        change.digest, change.expiresAt, time);
    },
    async applyChange(sessionKey, digest, time) {
      return await value("apply_change", sessionKey, digest, time) === true;
    },
  };
}
