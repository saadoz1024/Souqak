// The auth tests build their subject here, so the same tests can run over any store.
// tests/account-store.mjs sets the store before loading them.
import { createAuth as createSync, createStoredAuth } from "../lib/server/auth.ts";
import type { AccountStore } from "../lib/server/account-store.ts";

type Auth = {
  [K in keyof ReturnType<typeof createStoredAuth>]:
    ReturnType<typeof createStoredAuth>[K] extends (...args: infer A) => Promise<infer R>
      ? (...args: A) => R | Promise<R> : never;
};

declare global {
  var souqakAccountStore: (() => AccountStore) | undefined;
}

export function createAuth(clock: () => number,
  deliver: (recipient: string, purpose: "confirmation" | "recovery", code: string) => unknown,
  contactInbox?: (recipient: string, code: string) => unknown): Auth {
  const store = globalThis.souqakAccountStore;
  if (store) return overStore(clock, deliver, store(), contactInbox);
  const auth = contactInbox ? createSync(clock, deliver, contactInbox) : createSync(clock, deliver);
  // The in-memory version does not ask for the password again.
  return { ...auth, confirm: (code, _password, from) => auth.confirm(code, from) } as Auth;
}

function overStore(clock: () => number, deliver: Parameters<typeof createAuth>[1], store: AccountStore,
  contactInbox: Parameters<typeof createAuth>[2]): Auth {
  const pending: Promise<void>[] = [];
  let delivering = false;
  function inside<T extends unknown[]>(send: (...args: T) => unknown) {
    return (...args: T) => {
      delivering = true;
      try {
        return send(...args);
      } finally {
        delivering = false;
      }
    };
  }
  const auth = createStoredAuth(clock, inside(deliver), store, contactInbox && inside(contactInbox),
    work => { pending.push(work); });
  return Object.fromEntries(Object.entries(auth).map(([name, operation]) => [name, (...args: never[]) => {
    const nested = delivering;
    const result = (operation as (...a: never[]) => Promise<unknown>)(...args);
    if (nested) return result;
    return result.then(async value => {
      while (pending.length) await pending.shift();
      return value;
    });
  }])) as unknown as Auth;
}

/** Continue after a step that only a database store makes slow, without delaying the memory store. */
export function after<T>(value: T | Promise<T>, next: () => unknown) {
  return value instanceof Promise ? value.then(next) : next();
}
