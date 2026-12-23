// Password change, two-step sign-in, own sessions, and asking for the password again. Server only.
// auth.ts holds the rules of signing in. authFor() adds what a stored account needs besides: the
// device for the security history, the last use, and a longer limit on wrong answers. The database
// writes the history and its notices itself, together with each change.
//
// Setting: SOUQAK_TWO_STEP_KEY, 64 hexadecimal characters from a random source. Keep a copy outside
// the database and never replace it: two-step sign-in works only with the key it was turned on with.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { shopperPermits } from "../membership.ts";
import { createPostgresAccountStore, type AccountStore } from "./account-store.ts";
import {
  createStoredAuth, hashPassword, leastPassword, limits, passwordMatches, possiblePassword, validPassword,
  type CodeRules, type StoredAuth,
} from "./auth.ts";
import type { Database, Query } from "./db.ts";
import type { Person } from "./request.ts";
import {
  createTwoStepKeys, matchingStep, newRecoveryCodes, newSecret, readCode, secretLink, secretText, type TypedCode,
} from "./two-step.ts";

export const securityLimits = Object.freeze({
  windowMs: 900_000,
  // Wrong answers in one window: for one account, and `from` one network address for all accounts.
  signIn: 10,
  password: 10,
  code: 5,
  from: 50,
  // How long a new secret waits for its first code, and a right password for its second step.
  setupMs: 600_000,
  codeMs: 600_000,
});

/** Where a request comes from: a code such as chrome/windows, and the network address if known. */
export type Caller = Readonly<{ device: string; from: string | undefined }>;

type FieldError = "required" | "invalid" | "too_short" | "too_long" | "same";
type Failure =
  | { ok: false; code: "invalid"; errors: Record<string, FieldError> }
  | { ok: false; code: "wrong"; field: "password" | "code" }
  | { ok: false; code: "too_many"; retryAfterMs: number }
  | { ok: false; code: "denied" | "signed_out" | "on" | "off" | "unavailable" };
export type Result<T> = { ok: true; value: T } | Failure;

export type SecurityPage = Readonly<{
  passwordChangedAt: string | null;
  twoStep: { on: boolean; since: string | null; recoveryCodesLeft: number; available: boolean };
  sessions: { id: string; device: string | null; current: boolean; startedAt: string; usedAt: string }[];
  history: { id: string; event: string; detail: string | null; device: string | null; at: string }[];
}>;

type Options = Readonly<{
  database: Database;
  /** From readTwoStepKey(). Without it nobody can turn two-step on or give a code. */
  key: Uint8Array | null;
  /** As for createStoredAuth. */
  deliver: Parameters<typeof createStoredAuth>[1];
  contactInbox: NonNullable<Parameters<typeof createStoredAuth>[3]>;
  clock?: () => number;
  background?: (work: Promise<void>) => void;
  codes?: CodeRules;
}>;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const newSession = () => randomBytes(32).toString("hex");

// The first that matches counts: Edge, Opera and Samsung also say Chrome, and Chrome says Safari.
const browsers: [string, RegExp][] = [
  ["edge", /Edg(?:e|A|iOS)?\//], ["opera", /OPR\/|Opera/], ["samsung", /SamsungBrowser\//],
  ["firefox", /Firefox\/|FxiOS\//], ["chrome", /Chrome\/|CriOS\//], ["safari", /Safari\//],
];
const systems: [string, RegExp][] = [
  ["ios", /iPhone|iPad|iPod/], ["android", /Android/], ["windows", /Windows/],
  ["chromeos", /CrOS/], ["mac", /Macintosh/], ["linux", /Linux/],
];

/** Such as chrome/windows. The browser's full text is never kept. Empty when it sends none. */
export function deviceOf(headers: Headers) {
  const text = headers.get("user-agent");
  const first = (list: [string, RegExp][]) => list.find(([, sign]) => sign.test(text!))?.[0] ?? "other";
  return text ? `${first(browsers)}/${first(systems)}` : "";
}

/** The rows of one function of the account security migration. */
async function rows(query: Query, name: string, ...params: unknown[]) {
  const marks = params.map((_, i) => "$" + (i + 1)).join(",");
  return (await query(`SELECT * FROM auth_private.${name}(${marks})`, params)).rows;
}

/** For the functions that answer with one word. */
async function wordOf(query: Query, name: string, ...params: unknown[]) {
  return String((await rows(query, name, ...params))[0]?.[name]);
}

function resultOf<T>(word: string, value: T): Result<T> {
  if (word === "ok") return ok(value);
  if (word === "wrong") return { ok: false, code: word, field: "code" };
  if (word === "signed_out" || word === "on" || word === "off") return { ok: false, code: word };
  throw Error("The database gave an unknown answer");
}

/** What is wrong with a new password, or undefined. */
export function passwordError(password: string): "too_short" | "too_long" | "invalid" | undefined {
  const least = leastPassword();
  if (validPassword(password, least)) return undefined;
  return password.length < least ? "too_short" : password.length > 256 ? "too_long" : "invalid";
}

// auth.ts counts a try under these names for one minute. The same try also counts for longer.
function longerKey(key: string) {
  // For signing in, `owner` is the address and the caller, so a stranger's tries stay the stranger's.
  const [, from, step, owner] = /^(from:)?(signIn|requestContactChange):(.+)$/.exec(key) ?? [];
  if (!step) return undefined;
  return (from ? "wrong:from:" : step === "signIn" ? "wrong:signIn:" : "wrong:password:") + owner;
}

export function createAccountSecurity({
  database, key, deliver, contactInbox, clock = Date.now, background = () => {}, codes,
}: Options) {
  const keys = key && createTwoStepKeys(key);
  const requests = new AsyncLocalStorage<{ device: string; counted: string[] }>();
  const nobody: Query = (sql, values) => database.query(null, sql, values);
  const reading: Query = (sql, values) => database.query(null, sql, values, { readOnly: true });
  const plain = createPostgresAccountStore(nobody, reading);
  let latest = 0;
  // Never goes back, as in auth.ts, so that nothing which has ended works again.
  const now = () => latest = Math.max(latest, clock());

  /** One change in one transaction. Its history lines name the device. */
  function saved<T>(person: Person | null, device: string, work: (query: Query) => Promise<T>): Promise<T> {
    const whole = async (query: Query) => {
      await query("SELECT set_config('souqak.device', $1, true)", [device]);
      return work(query);
    };
    return person ? person.transaction(whole) : database.transaction(null, whole);
  }

  /** Counts one try. Returns the wait when none is left. */
  async function count(name: string, time: number) {
    const limit = securityLimits[name.split(":")[1] as "signIn" | "password" | "code" | "from"];
    return plain.throttle(name, limit, securityLimits.windowMs, time);
  }

  // A try is counted before the answer is known, so that many at once cannot slip through. Unless
  // the answer was wrong it is given back. Trouble here must not change the answer.
  async function settle(counted: string[], wrong: boolean) {
    try {
      if (!wrong) {
        if (counted.length) await rows(nobody, "give_back", counted);
        return;
      }
      for (const name of counted) {
        const [, kind, ...owner] = name.split(":");
        if (kind !== "from") await rows(nobody, "tries_spent", kind, owner.join(":"), securityLimits[kind as "code"]);
      }
    } catch {
      console.error("The limit on wrong answers could not be updated");
    }
  }

  // The three steps of auth.ts that leave a line in the history.
  const recorded = <T>(step: (store: AccountStore) => T | Promise<T>) =>
    saved(null, requests.getStore()?.device ?? "", async query => step(createPostgresAccountStore(query)));

  const auth = createStoredAuth(clock, deliver, {
    ...plain,
    async throttle(name, limit, windowMs, time) {
      const wait = await plain.throttle(name, limit, windowMs, time);
      const longer = longerKey(name);
      if (wait !== undefined || !longer) return wait;
      const longerWait = await count(longer, time);
      if (longerWait === undefined) requests.getStore()?.counted.push(longer);
      return longerWait;
    },
    // Who is asking is only read, so a lost connection is never "saved or not". The last use is
    // noted afterwards, and trouble there costs nobody an answer.
    async session(name) {
      const found = await plain.session(name);
      if (found) {
        try {
          await rows(nobody, "note_use", name);
        } catch {
          console.error("The last use of a session could not be noted");
        }
      }
      return found;
    },
    createSession: (...step) => recorded(store => store.createSession(...step)),
    reset: (...step) => recorded(store => store.reset(...step)),
    applyChange: (...step) => recorded(store => store.applyChange(...step)),
  }, contactInbox, background, codes);

  /** The rules of signing in, for the request with these headers. */
  function authFor(headers: Headers): StoredAuth {
    const device = deviceOf(headers);
    const here = <T>(run: () => T) => requests.run({ device, counted: [] }, run);
    async function counting<T extends { ok: boolean; retryAfterMs?: number }>(run: () => Promise<T>) {
      let wrong = false;
      try {
        const result = await run();
        wrong = !result.ok && result.retryAfterMs === undefined;
        return result;
      } finally {
        // Not waited for: its time would tell whether the address has an account.
        background(settle(requests.getStore()!.counted, wrong));
      }
    }
    return {
      ...auth,
      signIn: (...step) => here(() => counting(() => auth.signIn(...step))),
      requestContactChange: (...step) => here(() => counting(() => auth.requestContactChange(...step))),
      reset: (...step) => here(() => auth.reset(...step)),
      confirmContactChange: (...step) => here(() => auth.confirmContactChange(...step)),
    };
  }

  /** Runs a check of a password or a code within the limits. */
  async function guess<T>(kind: "password" | "code", accountId: string, from: string | undefined,
    check: () => Promise<Result<T>>): Promise<Result<T>> {
    const counted: string[] = [];
    let wrong = false;
    try {
      const time = now();
      // The address goes first, so that a blocked address cannot use up somebody's tries.
      for (const name of [...(from ? ["wrong:from:" + digest(from)] : []), `wrong:${kind}:${accountId}`]) {
        const retryAfterMs = await count(name, time);
        if (retryAfterMs !== undefined) return { ok: false, code: "too_many", retryAfterMs };
        counted.push(name);
      }
      const result = await check();
      wrong = !result.ok && result.code === "wrong";
      return result;
    } finally {
      await settle(counted, wrong);
    }
  }

  /** The permission, asked here and again in the database. */
  async function permitted<T>(person: Person, name: string, work: () => Promise<Result<T>>): Promise<Result<T>> {
    if (!shopperPermits(person.accountId, name)) return { ok: false, code: "denied" };
    try {
      return await work();
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === "42501") return { ok: false, code: "denied" };
      throw error;
    }
  }

  function checkPassword(person: Person, session: string, password: string, { from }: Caller) {
    return guess<undefined>("password", person.accountId, from, async () => {
      const account = await plain.owner(digest(session), now());
      if (account?.id !== person.accountId) return { ok: false, code: "signed_out" };
      return possiblePassword(password) && await passwordMatches(password, account.credentials)
        ? ok(undefined) : { ok: false, code: "wrong", field: "password" };
    });
  }

  /** What the database needs to use up a typed code, or null when the code is wrong. */
  function usable(accountId: string, sealed: unknown, typed: TypedCode, time: number) {
    if ("recovery" in typed) return { step: null, recovery: keys!.recoveryHash(accountId, typed.recovery) };
    const step = matchingStep(keys!.open(accountId, sealed as Uint8Array), typed.app, time);
    return step === undefined ? null : { step, recovery: null };
  }

  /** Checks a code and makes the change that uses it up, in one transaction. */
  function withCode(person: Person, session: string, typed: TypedCode, caller: Caller, expected: "setup" | "on",
    change: (query: Query, used: { step: number | null; recovery: string | null }, time: number) => Promise<string>) {
    return guess<undefined>("code", person.accountId, caller.from, async () => {
      const time = now();
      const word = await saved(person, caller.device, async query => {
        const [own] = await rows(query, "own_two_step", digest(session), time);
        // A setup that waits for its first code is not on yet.
        if (own!.state !== expected) return own!.state === "setup" ? "off" : String(own!.state);
        const used = usable(person.accountId, own!.secret, typed, time);
        return used ? change(query, used, time) : "wrong";
      });
      return resultOf(word, undefined);
    });
  }

  const recoveryHashes = (person: Person, codes: string[]) =>
    codes.map(code => keys!.recoveryHash(person.accountId, code));

  return Object.freeze({
    authFor,

    /** Everything on the person's security page. */
    page(person: Person, session: string) {
      return permitted<SecurityPage>(person, "shopper.security.read", async () => {
        const [row] = await rows(person.query, "security_page", digest(session), now());
        const page = row?.security_page as SecurityPage | null | undefined;
        if (!page) return { ok: false, code: "signed_out" };
        return ok({ ...page, twoStep: { ...page.twoStep, available: keys !== null } });
      });
    },

    /** Ends all other sessions. This one goes on under the new session that is returned. */
    changePassword(person: Person, session: string, input: { password: string; newPassword: string }, caller: Caller) {
      return permitted<{ session: string }>(person, "shopper.password.change", async () => {
        const error = input.newPassword === input.password ? "same" : passwordError(input.newPassword);
        if (error) return { ok: false, code: "invalid", errors: { newPassword: error } };
        const given = await checkPassword(person, session, input.password, caller);
        if (!given.ok) return given;
        const { salt, hash, n, r, p } = await hashPassword(input.newPassword);
        const next = newSession();
        const word = await saved(person, caller.device, query => wordOf(query, "change_password",
          digest(session), digest(next), salt, hash, n, r, p, now()));
        return resultOf(word, { session: next });
      });
    },

    /** A new secret for the authenticator app. Nothing changes until its first code is confirmed. */
    beginTwoStep(person: Person, session: string, input: { password: string }, caller: Caller) {
      return permitted<{ secret: string; link: string; expiresAt: string }>(person, "shopper.two-step.change", async () => {
        if (!keys) return { ok: false, code: "unavailable" };
        const given = await checkPassword(person, session, input.password, caller);
        if (!given.ok) return given;
        const secret = newSecret();
        const time = now();
        const expires = time + securityLimits.setupMs;
        const word = await wordOf(person.query, "begin_two_step", digest(session),
          keys.seal(person.accountId, secret), expires, time);
        return resultOf(word, {
          secret: secretText(secret), link: secretLink(secret), expiresAt: new Date(expires).toISOString(),
        });
      });
    },

    /** Turns two-step on. The recovery codes are readable in this answer only. */
    confirmTwoStep(person: Person, session: string, input: { code: string }, caller: Caller) {
      return permitted<{ recoveryCodes: string[] }>(person, "shopper.two-step.change", async () => {
        if (!keys) return { ok: false, code: "unavailable" };
        const typed = readCode(input.code);
        if (!typed || "recovery" in typed) return { ok: false, code: "invalid", errors: { code: "invalid" } };
        const recoveryCodes = newRecoveryCodes();
        const done = await withCode(person, session, typed, caller, "setup", (query, { step }, time) =>
          wordOf(query, "confirm_two_step", digest(session), step, recoveryHashes(person, recoveryCodes), time));
        return done.ok ? ok({ recoveryCodes }) : done;
      });
    },

    /** Turns two-step off, with the password and a code from the app or a recovery code. */
    endTwoStep(person: Person, session: string, input: { password: string; code: string }, caller: Caller) {
      return permitted<undefined>(person, "shopper.two-step.change", async () => {
        if (!keys) return { ok: false, code: "unavailable" };
        const typed = readCode(input.code);
        if (!typed) return { ok: false, code: "invalid", errors: { code: "invalid" } };
        const given = await checkPassword(person, session, input.password, caller);
        if (!given.ok) return given;
        return withCode(person, session, typed, caller, "on", (query, { step, recovery }, time) =>
          wordOf(query, "end_two_step", digest(session), step, recovery, time));
      });
    },

    /** Ten new recovery codes. The old ones stop working. */
    renewRecoveryCodes(person: Person, session: string, input: { password: string; code: string }, caller: Caller) {
      return permitted<{ recoveryCodes: string[] }>(person, "shopper.two-step.change", async () => {
        if (!keys) return { ok: false, code: "unavailable" };
        const typed = readCode(input.code);
        if (!typed) return { ok: false, code: "invalid", errors: { code: "invalid" } };
        const given = await checkPassword(person, session, input.password, caller);
        if (!given.ok) return given;
        const recoveryCodes = newRecoveryCodes();
        const done = await withCode(person, session, typed, caller, "on", (query, { step, recovery }, time) =>
          wordOf(query, "renew_recovery_codes", digest(session), step, recovery,
            recoveryHashes(person, recoveryCodes), time));
        return done.ok ? ok({ recoveryCodes }) : done;
      });
    },

    /**
     * The second step of signing in. `held` is the session of a right password that still waits for
     * its code. Nobody is signed in yet, so no person is named and no permission can be asked.
     */
    async finishSignIn(held: string, input: { code: string }, caller: Caller): Promise<Result<{ session: string }>> {
      if (!keys) return { ok: false, code: "unavailable" };
      const typed = readCode(input.code);
      if (!typed) return { ok: false, code: "invalid", errors: { code: "invalid" } };
      const time = now();
      // A held session has the same length as any other, so its own end tells when it began.
      const after = time + limits.sessionMs - securityLimits.codeMs;
      const waiting = async (query: Query) => (await rows(query, "held_two_step", digest(held), after))[0];
      const accountId = (await waiting(nobody))?.account_id as string | undefined;
      if (!accountId) return { ok: false, code: "signed_out" };
      return guess("code", accountId, caller.from, async () => {
        const session = newSession();
        const word = await saved(null, caller.device, async query => {
          const found = await waiting(query);
          if (!found) return "signed_out";
          const used = usable(accountId, found.secret, typed, time);
          return used ? wordOf(query, "finish_sign_in", digest(held), digest(session), used.step, used.recovery,
            after, time + limits.sessionMs) : "wrong";
        });
        return resultOf(word, { session });
      });
    },

    /** `end` is "others", "all" or the id of one session from the page. `own`: this one ended too. */
    endSessions(person: Person, session: string, { end }: { end: string }, caller: Caller) {
      return permitted<{ ended: number; own: boolean }>(person, "shopper.session.end", async () => {
        const one = end !== "others" && end !== "all";
        if (one && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(end))
          return { ok: false, code: "invalid", errors: { end: "invalid" } };
        const [row] = await saved(person, caller.device, query =>
          rows(query, "end_sessions", digest(session), one ? "one" : end, one ? end : null, now()));
        return resultOf(String(row?.outcome), { ended: Number(row?.ended), own: row?.own === true });
      });
    },

    /**
     * For a sensitive change of another piece, such as a phone number or a bank account. After the
     * right password `work` runs in one transaction, and only there souqak.password_confirmed(step)
     * is true. Ask for it in the SQL of that change, so that no route can forget the password.
     */
    withPassword<T>(person: Person, session: string, input: { password: string; step: string }, caller: Caller,
      work: (query: Query) => Promise<T>) {
      return permitted<T>(person, "shopper.password.confirm", async () => {
        const given = await checkPassword(person, session, input.password, caller);
        if (!given.ok) return given;
        return saved(person, caller.device, async query => {
          const word = await wordOf(query, "confirm_step", digest(session), input.step, now());
          return word === "ok" ? ok(await work(query)) : { ok: false, code: "signed_out" };
        });
      });
    },
  });
}

export type AccountSecurity = ReturnType<typeof createAccountSecurity>;
