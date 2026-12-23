// The routes under /api/account/security. security.ts holds the rules, this file speaks HTTP. Server only.
import { readTexts } from "./account.ts";
import type { Accounts, Person } from "./request.ts";
import { answer, refuse, send } from "./route.ts";
import { deviceOf, type AccountSecurity, type Caller, type Result } from "./security.ts";

const callerOf = ({ address }: Accounts, { headers }: Request): Caller =>
  ({ device: deviceOf(headers), from: address(headers) });

/** The signed-in person, with the session itself: the database checks it again for every step. */
async function askerOf(parts: Accounts, { headers }: Request) {
  const person = await parts.who.person(headers);
  const session = parts.cookie.read(headers);
  return person && session ? { person, session } : null;
}

// A 401 never removes the cookie. After a double click the first answer has already set a new one,
// and a session that waits for its code must keep its cookie as well.
const signedOut = () => refuse(401, "signed_out");

function refused(result: Extract<Result<unknown>, { ok: false }>): Response {
  if (result.code === "signed_out") return signedOut();
  if (result.code === "wrong") return refuse(403, "wrong", { field: result.field });
  if (result.code !== "too_many") return send(result);
  const { code, retryAfterMs } = result;
  return refuse(429, code, { retryAfterMs }, { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) });
}

type Step<Name extends string> = (person: Person, session: string, input: Record<Name, string>, caller: Caller) =>
  Promise<Result<object | undefined>>;

/** One change by a signed-in person, with the texts that its body must hold. */
function change<Name extends string>(names: readonly Name[], pick: (security: AccountSecurity) => Step<Name>) {
  return async (parts: Accounts, request: Request): Promise<Response> => {
    const asker = await askerOf(parts, request);
    if (!asker) return signedOut();
    const input = await readTexts(request, names);
    if (input instanceof Response) return input;
    const result = await pick(parts.security)(asker.person, asker.session, input, callerOf(parts, request));
    if (!result.ok) return refused(result);
    // The browser gets a new session as a cookie only. It loses the cookie when its own has ended.
    const { session, own, ...shown } = (result.value ?? {}) as { session?: string; own?: boolean };
    const cookie = session || own ? { "Set-Cookie": parts.cookie.write(session ?? null) } : undefined;
    return answer({ next: own ? "sign-in" : "done", ...shown }, 200, cookie);
  };
}

export const changePassword = change(["password", "newPassword"], security => security.changePassword);
export const beginTwoStep = change(["password"], security => security.beginTwoStep);
export const confirmTwoStep = change(["code"], security => security.confirmTwoStep);
export const endTwoStep = change(["password", "code"], security => security.endTwoStep);
export const renewRecoveryCodes = change(["password", "code"], security => security.renewRecoveryCodes);
export const endSessions = change(["end"], security => security.endSessions);

export async function securityPage(parts: Accounts, request: Request): Promise<Response> {
  const asker = await askerOf(parts, request);
  if (!asker) return signedOut();
  const result = await parts.security.page(asker.person, asker.session);
  return result.ok ? answer(result.value) : refused(result);
}

/** The second step of signing in. The cookie holds a session that still waits for its code. */
export async function finishSignIn(parts: Accounts, request: Request): Promise<Response> {
  const held = parts.cookie.read(request.headers);
  if (!held) return signedOut();
  const input = await readTexts(request, ["code"]);
  if (input instanceof Response) return input;
  const result = await parts.security.finishSignIn(held, input, callerOf(parts, request));
  if (!result.ok) return refused(result);
  return answer({ next: "done" }, 200, { "Set-Cookie": parts.cookie.write(result.value.session) });
}
