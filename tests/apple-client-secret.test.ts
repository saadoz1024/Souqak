import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const tool = fileURLToPath(new URL("../tools/apple-client-secret.mjs", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "souqak-apple-secret-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const save = (name: string, content: string) => {
  writeFileSync(join(folder, name), content);
  return join(folder, name);
};
// Apple's .p8 file is a key of this kind in this form. This one is made here, for this run only.
const asText = (key: KeyObject) => key.export({ type: "pkcs8", format: "pem" }).toString();
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const pem = asText(privateKey);
const pieces = pem.replace(/-----.*-----|\s/g, "").match(/.{16}/g)!;

const right = {
  "--file": save("AuthKey.p8", pem), "--team-id": "DEF123GHIJ", "--key-id": "ABC123DEFG", "--client-id": "com.example.web",
};
const without = (name: string) => Object.entries(right).filter(([other]) => other !== name).flat();

function run(args: Record<string, string> | string[]) {
  const list = Array.isArray(args) ? args : Object.entries(args).flat();
  // Without the right to write files: a command that keeps the key anywhere fails here.
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--permission", "--allow-fs-read=*", tool, ...list],
    { encoding: "utf8", timeout: 30_000 });
  assert.ok(!pieces.some(piece => (stdout + stderr).includes(piece)), "a piece of the key was printed");
  return { status, stdout, stderr };
}

function refused(args: Record<string, string> | string[], message: RegExp) {
  const { status, stdout, stderr } = run(args);
  assert.deepEqual([status, stdout], [1, ""], `expected a refusal with ${message}`);
  assert.match(stderr, message);
}

const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

test("the secret says what Apple asks for, and the key signed it", () => {
  const start = Math.floor(Date.now() / 1000);
  const { status, stdout, stderr } = run(right);
  const end = Math.floor(Date.now() / 1000);
  assert.equal(status, 0, stderr);
  // Not even a line end more: a secret store would keep it.
  assert.match(stdout, /^[\w-]+\.[\w-]+\.[\w-]+$/);

  const [header, claims, signature] = stdout.split(".");
  assert.deepEqual(read(header), { alg: "ES256", kid: "ABC123DEFG" });
  const { iat, exp, ...others } = read(claims);
  assert.deepEqual(others, { iss: "DEF123GHIJ", aud: "https://appleid.apple.com", sub: "com.example.web" });
  assert.ok(Number.isInteger(iat) && iat >= start && iat <= end, "iat is now, in seconds");
  assert.equal(exp - iat, 180 * 86_400);
  assert.equal(stderr, `\nWorks until ${new Date(exp * 1000).toISOString().slice(0, 10)}. Make a new one before that day.\n`);

  // The 64 bare bytes that a JWT needs. Apple refuses the other form, DER.
  const bytes = Buffer.from(signature, "base64url");
  assert.equal(bytes.length, 64);
  assert.ok(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, bytes));
});

test("a secret for more than Apple's six months is refused", () => {
  const { stdout } = run({ ...right, "--days": "182" });
  const { iat, exp } = read(stdout.split(".")[1]);
  // The number is Apple's own. One day more would pass it.
  assert.ok(exp - iat <= 15_777_000 && exp - iat + 86_400 > 15_777_000);
  refused({ ...right, "--days": "183" }, /six months at most: --days 182 or less/);
  for (const days of ["0", "1.5", "six"]) refused({ ...right, "--days": days }, /whole number, 1 or more/);
});

test("a wrong key file is refused, and what was typed is not repeated", () => {
  const other = generateKeyPairSync("ec", { namedCurve: "P-384" }).privateKey;
  for (const [name, content] of [
    ["cut.p8", pem.slice(0, 120)], ["other-curve.p8", asText(other)],
    ["other-kind.p8", asText(generateKeyPairSync("ed25519").privateKey)],
    ["public.p8", publicKey.export({ type: "spki", format: "pem" }).toString()],
  ]) refused({ ...right, "--file": save(name, content) }, /holds no key for Apple sign-in/);
  refused({ ...right, "--file": join(folder, "nothing.p8") }, /could not be read \(ENOENT\)/);
  // The key itself where its path belongs. `run` looks for it in every answer.
  refused([...without("--file"), "--file=" + pem], /could not be read \(E[A-Z]+\)/);
  refused([...without("--file"), pem], /^Usage: /);
});

test("a missing or mixed up argument is refused", () => {
  for (const name of Object.keys(right)) refused(without(name), /^Usage: /);
  refused({ ...right, "--team-id": right["--client-id"] }, /^--team-id must be/);
  refused({ ...right, "--key-id": "ABC123DEF" }, /^--key-id must be/);
  refused({ ...right, "--client-id": "https://example.com" }, /^--client-id must be/);
});
