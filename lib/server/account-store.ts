// Where accounts, sessions and one-time codes live. auth.ts holds the rules.
// Every value here that stands for a secret or an address is already hashed.

export type Credentials = { salt: Buffer; hash: Buffer; n: number; r: number; p: number };
export type Purpose = "confirmation" | "recovery";
export type AccountRecord = {
  id: string;
  credentials: Credentials;
  confirmed: boolean;
  /** Rises when the password or address changes. Older sessions stop working. */
  version: number;
  changeVersion: number;
};
export type SessionRecord = { accountId: string; expiresAt: number };
type Proof = { digest: string; expiresAt: number };
export type PendingChange = Proof & { sessionKey: string; target: string };

type Value<T> = T | Promise<T>;

// Each method is one atomic step. Two callers can never both use one code.
// Every reader refuses expired entries itself; prune only tidies up.
export interface AccountStore {
  /** Counts one try. Returns the wait in milliseconds when the bucket is full. */
  throttle(key: string, limit: number, windowMs: number, time: number): Value<number | undefined>;
  prune(time: number): Value<void>;
  byEmail(emailKey: string, time: number): Value<AccountRecord | undefined>;
  byCode(purpose: Purpose, digest: string, time: number): Value<string | undefined>;
  /** Adds an unconfirmed account. Does nothing when the address is taken. */
  claim(emailKey: string, id: string, credentials: Credentials, confirmation: Proof, time: number): Value<void>;
  confirm(digest: string, time: number): Value<boolean>;
  setRecovery(accountId: string, version: number, recovery: Proof): Value<void>;
  /** Uses the recovery code, sets the password and ends every session. */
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
  confirmation?: Proof;
  recovery?: Proof;
  change?: PendingChange;
};

export function createMemoryAccountStore(): AccountStore {
  const accounts = new Map<string, Stored>();
  const byId = new Map<string, Stored>();
  const sessions = new Map<string, SessionRecord & { version: number }>();
  const budgets = new Map<string, { end: number; count: number }>();

  const record = (a: Stored): AccountRecord => ({
    id: a.id, credentials: a.credentials, confirmed: !a.confirmation,
    version: a.version, changeVersion: a.changeVersion,
  });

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
    delete account.recovery;
    delete account.change;
    for (const [key, entry] of sessions) {
      if (entry.accountId === account.id) sessions.delete(key);
    }
  }

  function forget(emailKey: string, account: Stored) {
    accounts.delete(emailKey);
    byId.delete(account.id);
  }

  // The account at this address. An expired unconfirmed one is removed, not returned.
  function holder(emailKey: string, time: number) {
    const account = accounts.get(emailKey);
    if (!account?.confirmation || time < account.confirmation.expiresAt) return account;
    forget(emailKey, account);
    return undefined;
  }

  // A proof must never revive if the address is claimed and later freed.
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
    prune(time) {
      // Fixed lifetimes and monotonic insertion keep these maps in deadline order.
      for (const [key, budget] of budgets) {
        if (budget.end > time) break;
        budgets.delete(key);
      }
      for (const [key, entry] of sessions) {
        if (entry.expiresAt > time) break;
        sessions.delete(key);
      }
      for (const [key, account] of accounts) {
        if (account.confirmation && time >= account.confirmation.expiresAt) forget(key, account);
        if (account.change && time >= account.change.expiresAt) delete account.change;
        if (account.recovery && time >= account.recovery.expiresAt) delete account.recovery;
      }
    },
    byEmail(emailKey, time) {
      const account = holder(emailKey, time);
      return account && record(account);
    },
    byCode(purpose, digest, time) {
      for (const account of accounts.values()) {
        const proof = account[purpose];
        if (proof?.digest === digest && time < proof.expiresAt) return account.id;
      }
      return undefined;
    },
    claim(emailKey, id, credentials, confirmation, time) {
      if (holder(emailKey, time)) return;
      dropChangesTo(emailKey);
      const account = { id, credentials, confirmation, version: 0, changeVersion: 0 };
      accounts.set(emailKey, account);
      byId.set(id, account);
    },
    confirm(digest, time) {
      for (const account of accounts.values()) {
        const proof = account.confirmation;
        if (proof?.digest !== digest || time >= proof.expiresAt) continue;
        delete account.confirmation;
        return true;
      }
      return false;
    },
    setRecovery(accountId, version, recovery) {
      const account = byId.get(accountId);
      if (account && !account.confirmation && account.version === version) account.recovery = recovery;
    },
    reset(digest, time, credentials) {
      for (const account of accounts.values()) {
        const proof = account.recovery;
        if (proof?.digest !== digest || time >= proof.expiresAt) continue;
        account.credentials = credentials;
        retire(account);
        return true;
      }
      return false;
    },
    createSession(key, accountId, version, expiresAt) {
      const account = byId.get(accountId);
      if (!account || account.confirmation || account.version !== version) return false;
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
        || holder(change.target, time)) return;
      account.changeVersion++;
      account.change = change;
    },
    applyChange(sessionKey, digest, time) {
      const account = live(sessionKey, time);
      const change = account?.change;
      if (!account || !change || change.sessionKey !== sessionKey || change.digest !== digest
        || time >= change.expiresAt || holder(change.target, time)) return false;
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

// The same shape as Query in ./db.ts; import it from there once that file is here.
export type Query = (sql: string, values?: unknown[]) =>
  Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;

// Each call is a single statement, so no transaction or fixed connection is needed.
// The login can run these functions only. It has no access to the tables.
export function createPostgresAccountStore(query: Query): AccountStore {
  async function call(name: string, ...params: unknown[]) {
    const marks = params.map((_, i) => "$" + (i + 1)).join(",");
    return (await query(`SELECT * FROM auth_private.${name}(${marks})`, params)).rows;
  }
  async function value(name: string, ...params: unknown[]) {
    const [row] = await call(name, ...params);
    return row?.[name];
  }
  const account = (row: Record<string, unknown> | undefined): AccountRecord | undefined => row && {
    id: String(row.id),
    credentials: {
      salt: Buffer.from(row.salt as Uint8Array), hash: Buffer.from(row.hash as Uint8Array),
      n: Number(row.kdf_n), r: Number(row.kdf_r), p: Number(row.kdf_p),
    },
    confirmed: row.confirmed === true,
    version: Number(row.version),
    changeVersion: Number(row.change_version),
  };
  const columns = (c: Credentials) => [c.salt, c.hash, c.n, c.r, c.p];

  return {
    async throttle(key, limit, windowMs, time) {
      const wait = await value("throttle", key, limit, windowMs, time);
      return wait === null || wait === undefined ? undefined : Number(wait);
    },
    async prune(time) { await call("prune", time); },
    async byEmail(emailKey, time) { return account((await call("by_email", emailKey, time))[0]); },
    async byCode(purpose, digest, time) {
      const id = await value("by_code", purpose, digest, time);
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
