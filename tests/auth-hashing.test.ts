// Stored accounts hash passwords beside the server's other work, a few at a time.
import assert from "node:assert/strict";
import crypto, { randomBytes, type ScryptOptions } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";

// Counts the real hashes. It must be in place before auth.ts loads.
const real = crypto.scrypt;
const seen = { running: 0, most: 0, total: 0, failing: 0 };
crypto.scrypt = ((password: string, salt: Buffer, length: number, options: ScryptOptions,
  done: (error: Error | null, hash: Buffer) => void) => {
  if (seen.failing > 0) {
    seen.failing--;
    throw new Error("Out of memory");
  }
  seen.total++;
  seen.most = Math.max(seen.most, ++seen.running);
  real(password, salt, length, options, (error, hash) => {
    seen.running--;
    done(error, hash);
  });
}) as typeof crypto.scrypt;
syncBuiltinESMExports();
const { createStoredAuth, hashPassword, passwordMatches } = await import("../lib/server/auth.ts");

const fresh = () => randomBytes(24).toString("hex");
const address = () => fresh() + "@example.invalid";

async function enrolled() {
  let code = "";
  const auth = createStoredAuth(() => 1_000, (_to, _purpose, proof) => { code = proof; });
  const email = address();
  const password = fresh();
  assert.ok((await auth.register(email, password)).ok && (await auth.confirm(code, password)).ok);
  return { auth, email, password };
}

test("a password hash leaves the server free for others", async () => {
  const { auth, email, password } = await enrolled();
  // The in-memory store answers at once, so only the hash can let another turn run first.
  for (const attempt of [() => auth.signIn(email, password), () => auth.signIn(address(), password),
    () => auth.register(address(), password)]) {
    let served = false;
    setImmediate(() => { served = true; });
    await attempt();
    assert.ok(served);
  }
});

test("a flood is told at once to come back, and the line empties again", async () => {
  const { auth, email, password } = await enrolled();
  const flood = await Promise.allSettled(Array.from({ length: 60 }, () => hashPassword(password)));
  const refused = flood.filter(hash => hash.status === "rejected");
  assert.equal(refused.length, 60 - 4 - 40);
  for (const { reason } of refused) assert.equal(reason.code, "BUSY");
  assert.ok((await auth.signIn(email, password)).ok);
});

test("four hashes run at once for the whole process and the rest wait for a place", async () => {
  const one = await enrolled();
  const two = await enrolled();
  Object.assign(seen, { most: 0, total: 0 });
  const flood = await Promise.all([one, two].flatMap(({ auth, email, password }) => [
    ...Array.from({ length: 8 }, () => auth.signIn(address(), password)),
    auth.signIn(email, password),
  ]));
  assert.deepEqual(flood.map(login => login.ok), [...Array(8).fill(false), true, ...Array(8).fill(false), true]);
  assert.deepEqual({ most: seen.most, total: seen.total, running: seen.running },
    { most: 4, total: 18, running: 0 });
});

test("hashes made outside a sign-in wait in the same line and fit it", async () => {
  const { auth } = await enrolled();
  const password = fresh();
  Object.assign(seen, { most: 0 });
  const [known, other] = await Promise.all([hashPassword(password), hashPassword(password),
    ...Array.from({ length: 6 }, () => auth.signIn(address(), password))]) as Awaited<ReturnType<typeof hashPassword>>[];
  assert.equal(seen.most, 4);
  assert.ok(!known!.salt.equals(other!.salt) && !known!.hash.equals(other!.hash));
  assert.ok(await passwordMatches(password, known!));
  assert.ok(!(await passwordMatches(fresh(), known!)));
});

test("a hash that fails gives its place to the next", async () => {
  const { auth, email, password } = await enrolled();
  seen.failing = 9;
  const failed = await Promise.allSettled(Array.from({ length: 9 }, () => auth.signIn(address(), password)));
  assert.ok(failed.every(login => login.status === "rejected"));
  assert.ok((await auth.signIn(email, password)).ok);
});
