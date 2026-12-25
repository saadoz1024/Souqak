// A new account, and a new password when the old one is forgotten. auth.ts holds the rules, this file speaks HTTP.
// Closed without SOUQAK_REGISTRATION=1 and a mailbox (see access-switches.ts and mailbox.ts). Server only.
//
// No answer says whether an address has an account: the person reads that in their own mailbox, or not at all.
import { isOpen } from "./access-switches.ts";
import { readTexts, refused } from "./account.ts";
import { leastPassword, normalizeEmail } from "./auth.ts";
import type { Accounts } from "./request.ts";
import { answer, refuse } from "./route.ts";
import { passwordError } from "./security.ts";

const open = (parts: Accounts) => isOpen("registration") && parts.mail !== null;

/** What the screens need before anybody types. */
export async function registrationRules(parts: Accounts): Promise<Response> {
  return answer({ open: open(parts), passwordLength: leastPassword(), codeDigits: parts.mail?.digits ?? null });
}

function step<Name extends string>(names: (parts: Accounts) => readonly Name[],
  work: (parts: Accounts, input: Record<Name, string>, request: Request) => Promise<Response>) {
  return async (parts: Accounts, request: Request): Promise<Response> => {
    if (!open(parts)) return refuse(503, "registration_closed");
    const input = await readTexts(request, names(parts));
    return input instanceof Response ? input : work(parts, input, request);
  };
}

// auth.ts asks the mail server itself, after its limit of requests. Asked here, every request of a guest would reach it.
const notDone = (done: Parameters<typeof refused>[0] & { unavailable?: true }) =>
  done.unavailable ? refuse(503, "mail_unavailable") : refused(done);

function wrongFields({ email, password }: { email?: string; password?: string }) {
  const fields = {
    ...(email !== undefined && !normalizeEmail(email) && { email: "invalid" }),
    ...(password !== undefined && passwordError(password) && { password: passwordError(password) }),
  };
  return Object.keys(fields).length ? refuse(400, "invalid", { fields }) : null;
}

/** Answers the same for an address with an account, which then gets no mail. 429 when the mails are used up, also for both. */
export const register = step(() => ["email", "password"], async (parts, input, { headers }) => {
  const stopped = wrongFields(input);
  if (stopped) return stopped;
  const done = await parts.authFor(headers).register(input.email, input.password, parts.address(headers));
  return done.ok ? answer({ next: "confirm", ...(done.ticket && { ticket: done.ticket }) }) : notDone(done);
});

/** The password is asked again: a code alone could confirm the password of a stranger who used this address. */
export const confirmRegistration = step<"code" | "password" | "ticket">(
  ({ mail }) => mail?.digits ? ["code", "password", "ticket"] : ["code", "password"],
  async (parts, { code, password, ticket }, { headers }) => {
    const done = await parts.authFor(headers).confirm(code, password, parts.address(headers), ticket);
    return done.ok ? answer({ next: "sign-in" }) : refused(done);
  });

export const requestRecovery = step(() => ["email"], async (parts, { email }, { headers }) => {
  const stopped = wrongFields({ email });
  if (stopped) return stopped;
  const done = await parts.authFor(headers).requestRecovery(email, parts.address(headers));
  return done.ok ? answer({ next: "reset" }) : notDone(done);
});

/** Every session of the account ends with the old password. */
export const resetPassword = step(() => ["code", "password"], async (parts, { code, password }, { headers }) => {
  const stopped = wrongFields({ password });
  if (stopped) return stopped;
  const done = await parts.authFor(headers).reset(code, password, parts.address(headers));
  return done.ok ? answer({ next: "sign-in" }, 200, { "Set-Cookie": parts.device.write(done.device) }) : refused(done);
});
