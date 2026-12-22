// The codes of two-step sign-in: authenticator apps (RFC 6238), recovery codes, and sealing the
// secret with a key that is not in the database. Server only. Nothing here reads the database.
import {
  createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual,
} from "node:crypto";

// What every authenticator app expects: SHA-1, 6 digits, a new code each 30 seconds.
const stepMs = 30_000;
const appLetters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
// Without 0, 1, I and O, which are easy to confuse on paper.
const recoveryLetters = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const recoveryLength = 10;

export type TypedCode = Readonly<{ app: string } | { recovery: string }>;

/** What a person typed, or null when it cannot be a code. Arabic digits, spaces and hyphens are fine. */
export function readCode(typed: unknown): TypedCode | null {
  if (typeof typed !== "string" || typed.length > 40) return null;
  const code = typed
    .replace(/[\u0660-\u0669]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) - 0x06F0))
    // Direction marks come along when a code is copied from Arabic text.
    .replace(/[\s\p{Pd}\p{Cf}]/gu, "")
    .toUpperCase();
  if (/^[0-9]{6}$/.test(code)) return { app: code };
  return code.length === recoveryLength && [...code].every(letter => recoveryLetters.includes(letter))
    ? { recovery: code } : null;
}

export function newSecret() {
  return randomBytes(20);
}

/** The secret as the person can type it into an app. */
export function secretText(secret: Uint8Array) {
  const bits = Array.from(secret, byte => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{5}/g) ?? []).map(five => appLetters[parseInt(five, 2)]).join("");
}

/** The link behind the picture that the app scans. It names no address: the server does not know it. */
export function secretLink(secret: Uint8Array) {
  return `otpauth://totp/Souqak?secret=${secretText(secret)}&issuer=Souqak&algorithm=SHA1&digits=6&period=30`;
}

export function appCode(secret: Uint8Array, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const number = mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/** The 30 seconds this code belongs to. One step early or late is accepted for a clock that is off. */
export function matchingStep(secret: Uint8Array, code: string, time: number) {
  const now = Math.floor(time / stepMs);
  return [now, now - 1, now + 1].find(step =>
    step >= 0 && timingSafeEqual(Buffer.from(appCode(secret, step)), Buffer.from(code)));
}

/** Ten codes of 50 random bits, for the day the phone is lost. */
export function newRecoveryCodes() {
  return Array.from({ length: 10 }, () =>
    Array.from(randomBytes(recoveryLength), byte => recoveryLetters[byte % recoveryLetters.length]).join(""));
}

/** The server's key from a setting of 64 hexadecimal characters, or null when it is not set. */
export function readTwoStepKey(setting: string | undefined) {
  if (!setting) return null;
  if (!/^[a-f0-9]{64}$/i.test(setting)) throw Error("SOUQAK_TWO_STEP_KEY must be 64 hexadecimal characters");
  return Buffer.from(setting, "hex");
}

/**
 * Two keys come from the server's one key. The account is part of each result, so a row copied
 * to another account opens nothing.
 */
export function createTwoStepKeys(key: Uint8Array) {
  if (key.length !== 32) throw Error("The two-step key must be 32 bytes");
  const derive = (purpose: string) =>
    Buffer.from(hkdfSync("sha256", key, new Uint8Array(), "souqak two-step " + purpose, 32));
  const secrets = derive("secret");
  const recovery = derive("recovery code");
  return Object.freeze({
    seal(accountId: string, secret: Uint8Array) {
      const start = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", secrets, start);
      cipher.setAAD(Buffer.from(accountId));
      return Buffer.concat([start, cipher.update(secret), cipher.final(), cipher.getAuthTag()]);
    },
    /** Throws when the text was sealed with another key or for another account. */
    open(accountId: string, sealed: Uint8Array) {
      const bytes = Buffer.from(sealed);
      const decipher = createDecipheriv("aes-256-gcm", secrets, bytes.subarray(0, 12), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(accountId));
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
    },
    recoveryHash(accountId: string, code: string) {
      return createHmac("sha256", recovery).update(accountId + ":" + code).digest("hex");
    },
  });
}

export type TwoStepKeys = ReturnType<typeof createTwoStepKeys>;
