import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { deviceOf } from "../lib/server/security.ts";
import {
  appCode, createTwoStepKeys, matchingStep, newRecoveryCodes, newSecret, readCode, readTwoStepKey, secretLink, secretText,
} from "../lib/server/two-step.ts";

test("authenticator codes match the published values of RFC 6238", () => {
  // Appendix B, SHA-1. The document shows eight digits. An app shows the last six.
  const secret = Buffer.from("12345678901234567890");
  for (const [seconds, code] of [
    [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
    [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
  ] as const) assert.equal(appCode(secret, Math.floor(seconds / 30)), code.slice(-6), String(seconds));
});

test("a code counts for its half minute, the one before and the one after", () => {
  const secret = newSecret();
  const now = 1_800_000_015_000;
  const step = now / 30_000 - 0.5;
  for (const [distance, found] of [[-2, undefined], [-1, step - 1], [0, step], [1, step + 1], [2, undefined]] as const) {
    const code = appCode(secret, step + distance);
    // Two different half minutes can share a code by chance.
    if (found === undefined && [-1, 0, 1].some(near => appCode(secret, step + near) === code)) continue;
    assert.equal(matchingStep(secret, code, now), found, String(distance));
  }
  assert.equal(matchingStep(secret, appCode(secret, 0), 0), 0, "nothing before the first half minute");
});

test("a typed code is read with Arabic digits, spaces, hyphens and direction marks", () => {
  for (const typed of ["123456", " 123 456 ", "123-456", "١٢٣٤٥٦", "۱۲۳۴۵۶", "\u200f١٢٣ ٤٥٦\u200e", "123\u00a0456", "123–456"])
    assert.deepEqual(readCode(typed), { app: "123456" }, JSON.stringify(typed));
  for (const typed of ["ABCDE23456", "abcde-23456", "ABCDE 23456", "abcde٢٣٤٥٦"])
    assert.deepEqual(readCode(typed), { recovery: "ABCDE23456" }, JSON.stringify(typed));
  for (const typed of ["", "12345", "1234567", "12345a", "ABCDE2345", "ABCDE234567", "ABCDE01234", "ABCDEIOIOI",
    "1".repeat(41), 123456, null, undefined, ["123456"], "１２３４５６"])
    assert.equal(readCode(typed), null, JSON.stringify(typed));
});

test("the secret is shown in the letters that the apps read", () => {
  // RFC 4648, section 10, without the padding.
  for (const [text, letters] of [["fooba", "MZXW6YTB"], ["\0\0\0\0\0", "AAAAAAAA"], ["\xff\xff\xff\xff\xff", "77777777"]] as const)
    assert.equal(secretText(Buffer.from(text, "latin1")), letters);
  const secret = newSecret();
  assert.equal(secret.length, 20);
  const link = new URL(secretLink(secret));
  assert.equal(link.searchParams.get("secret"), secretText(secret));
  assert.equal(link.searchParams.get("issuer"), "Souqak");
});

test("a sealed secret opens only with the same key and for the same account", () => {
  const [key, account, secret] = [randomBytes(32), randomUUID(), newSecret()];
  const keys = createTwoStepKeys(key);
  const sealed = keys.seal(account, secret);
  assert.equal(sealed.length, 48);
  assert.ok(!sealed.includes(secret));
  assert.notDeepEqual(keys.seal(account, secret), sealed, "never the same text twice");
  // The database hands out plain bytes, not a Buffer.
  assert.deepEqual(createTwoStepKeys(key).open(account, new Uint8Array(sealed)), secret);
  assert.throws(() => createTwoStepKeys(randomBytes(32)).open(account, sealed));
  assert.throws(() => keys.open(randomUUID(), sealed), "copied to another account");
  for (const at of [0, 12, 47]) {
    const changed = Buffer.from(sealed);
    changed[at]! ^= 1;
    assert.throws(() => keys.open(account, changed), String(at));
  }
  assert.throws(() => createTwoStepKeys(randomBytes(16)));
});

test("recovery codes are random, and their hash belongs to one account and one key", () => {
  const codes = newRecoveryCodes();
  assert.equal(new Set([...codes, ...newRecoveryCodes()]).size, 20);
  for (const code of codes) assert.deepEqual(readCode(code), { recovery: code });
  const letters = new Set(Array.from({ length: 200 }, newRecoveryCodes).flat().join(""));
  assert.equal([...letters].sort().join(""), "23456789ABCDEFGHJKLMNPQRSTUVWXYZ");
  const [keys, account] = [createTwoStepKeys(randomBytes(32)), randomUUID()];
  const hash = keys.recoveryHash(account, codes[0]!);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(keys.recoveryHash(account, codes[0]!), hash);
  assert.notEqual(keys.recoveryHash(randomUUID(), codes[0]!), hash);
  assert.notEqual(createTwoStepKeys(randomBytes(32)).recoveryHash(account, codes[0]!), hash);
});

test("the server's key is read exactly or refused", () => {
  assert.equal(readTwoStepKey(undefined), null);
  assert.equal(readTwoStepKey(""), null);
  const key = randomBytes(32);
  assert.deepEqual(readTwoStepKey(key.toString("hex")), key);
  assert.deepEqual(readTwoStepKey(key.toString("hex").toUpperCase()), key);
  for (const wrong of ["short", key.toString("base64"), key.toString("hex") + "00", " " + key.toString("hex")])
    assert.throws(() => readTwoStepKey(wrong), /SOUQAK_TWO_STEP_KEY must be 64 hexadecimal characters/);
});

test("a browser is kept as one short code", () => {
  const webkit = "AppleWebKit/537.36 (KHTML, like Gecko)";
  for (const [text, device] of [
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/143.0.0.0 Safari/537.36`, "chrome/windows"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0`, "edge/windows"],
    [`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15`, "safari/mac"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1`, "safari/ios"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, "chrome/ios"],
    [`Mozilla/5.0 (Linux; Android 16; SM-S938B) ${webkit} SamsungBrowser/29.0 Chrome/140.0.0.0 Mobile Safari/537.36`, "samsung/android"],
    [`Mozilla/5.0 (Linux; Android 16; Pixel 10) ${webkit} Chrome/143.0.0.0 Mobile Safari/537.36`, "chrome/android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0", "firefox/linux"],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${webkit} Chrome/143.0.0.0 Safari/537.36`, "chrome/chromeos"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/142.0.0.0 Safari/537.36 OPR/126.0.0.0`, "opera/windows"],
    ["curl/8.16.0", "other/other"], ["<script>alert(1)</script>", "other/other"],
  ] as const) assert.equal(deviceOf(new Headers({ "user-agent": text })), device, text);
  assert.equal(deviceOf(new Headers()), "");
});
