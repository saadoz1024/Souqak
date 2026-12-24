// Makes the value of SOUQAK_OIDC_APPLE_CLIENT_SECRET from Apple's .p8 file. How to use it: docs/CONNECT.md, section 9.
// What Apple wants: https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret
// Only the secret goes to standard output. No message repeats what was typed, as Node's own errors do: somebody
// may paste the key itself where its path belongs.
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const usage = "Usage: node tools/apple-client-secret.mjs --file <path of the .p8 file> --team-id <Team ID> " +
  "--key-id <Key ID> --client-id <Services ID> [--days <number>]";
const day = 86_400;
// Apple's limit in seconds, measured by Apple's clock. 180 days leave room for a clock here that runs ahead.
const sixMonths = 15_777_000;
const usualDays = "180";

function readArguments() {
  const text = { type: "string" };
  try {
    const { values } = parseArgs({ options: {
      file: text, "team-id": text, "key-id": text, "client-id": text, days: { ...text, default: usualDays },
    } });
    if (values.file && values["team-id"] && values["key-id"] && values["client-id"]) return values;
  } catch { /* An unknown or half argument gets the same answer as a missing one. */ }
  throw new Error(usage);
}

function readKey(path) {
  let content, key;
  try { content = readFileSync(path); } catch (error) {
    throw new Error(`The key file could not be read (${error.code}). Check the path after --file.`);
  }
  try { key = createPrivateKey(content); } catch { /* No key at all gets the same answer as a key of another kind. */ }
  if (key?.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("This file holds no key for Apple sign-in. Use the .p8 file as it was downloaded from Apple.");
  }
  return key;
}

function makeSecret({ file, "team-id": team, "key-id": keyId, "client-id": client, days }) {
  for (const [name, value] of [["--team-id", team], ["--key-id", keyId]]) {
    if (!/^[A-Za-z0-9]{10}$/.test(value)) throw new Error(`${name} must be the 10 letters and digits that Apple shows.`);
  }
  if (!/^[\w.-]+$/.test(client)) throw new Error("--client-id must be the Services ID, such as com.example.web.");
  const seconds = Number(days) * day;
  if (!Number.isInteger(Number(days)) || seconds <= 0) throw new Error("--days must be a whole number, 1 or more.");
  if (seconds > sixMonths) throw new Error(`Apple allows six months at most: --days ${Math.floor(sixMonths / day)} or less.`);

  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + seconds;
  const part = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const content = part({ alg: "ES256", kid: keyId }) + "." +
    part({ iss: team, iat, exp, aud: "https://appleid.apple.com", sub: client });
  // Node's usual form of a signature is DER, and Apple refuses that.
  const signature = sign("sha256", Buffer.from(content), { key: readKey(file), dsaEncoding: "ieee-p1363" });
  return { secret: content + "." + signature.toString("base64url"), exp };
}

try {
  const { secret, exp } = makeSecret(readArguments());
  // Without a line end, which a secret store would keep as a part of the secret. So the message starts with one.
  process.stdout.write(secret);
  console.error(`\nWorks until ${new Date(exp * 1000).toISOString().slice(0, 10)}. Make a new one before that day.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
