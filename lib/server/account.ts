// Signing in and out, and who is signed in. auth.ts holds the rules, this file speaks HTTP. Server only.
import { normalizeEmail } from "./auth.ts";
import { accounts, type Accounts } from "./request.ts";
import { answer, failed, readJson, refuse, stop } from "./route.ts";

type FieldError = "required" | "invalid" | "too_long" | "not_supported";

// Enough for the longest address and password, and nothing more.
const bodyLimit = 4096;

/** The named texts from the body, or the refusal to send back. */
export async function readTexts<Name extends string>(request: Request, names: readonly Name[]) {
  const input = await readJson(request, bodyLimit);
  if (input instanceof Response) return input;
  const errors: [string, FieldError][] = Object.keys(input)
    .filter(key => !(names as readonly string[]).includes(key)).map(key => [key, "not_supported"]);
  for (const name of names) {
    const value = Object.hasOwn(input, name) ? input[name] : undefined;
    if (value === undefined || value === "") errors.push([name, "required"]);
    else if (typeof value !== "string") errors.push([name, "invalid"]);
  }
  // fromEntries defines own properties, so a key such as __proto__ is reported like any other.
  return errors.length ? refuse(400, "invalid", { fields: Object.fromEntries(errors) })
    : input as Record<Name, string>;
}

/** A refusal of auth.ts. It never says whether the address has an account. */
export function refused({ retryAfterMs }: { retryAfterMs?: number }) {
  return retryAfterMs === undefined ? refuse(401, "refused")
    : refuse(429, "too_many", { retryAfterMs }, { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) });
}

export async function signIn(parts: Accounts, request: Request): Promise<Response> {
  const input = await readTexts(request, ["email", "password"]);
  if (input instanceof Response) return input;
  const auth = parts.authFor(request.headers);
  const login = await auth.signIn(input.email, input.password, parts.address(request.headers),
    parts.device.read(request.headers) ?? undefined);
  if (!login.ok) return refused(login);
  // Without an answer the password was right but the account also wants a code. Until that is given,
  // nobody is signed in with this cookie.
  const signedIn = await auth.resolve(login.session);
  if (signedIn) await parts.keepEmail(signedIn.accountId, normalizeEmail(input.email));
  // The browser forgets the session it had, so the server must not keep it open. This comes last:
  // until everything else has worked, the earlier session is the only one the browser has.
  const earlier = parts.cookie.read(request.headers);
  try {
    if (earlier) await auth.signOut(earlier);
  } catch {
    console.error("The earlier session of a browser could not be ended");
  }
  const response = answer({ next: signedIn ? "done" : "code" }, 200, { "Set-Cookie": parts.cookie.write(login.session) });
  response.headers.append("Set-Cookie", parts.device.write(login.device));
  return response;
}

export async function signOut(parts: Accounts, request: Request): Promise<Response> {
  const session = parts.cookie.read(request.headers);
  if (session) await parts.authFor(request.headers).signOut(session);
  return answer({ next: "sign-in" }, 200, { "Set-Cookie": parts.cookie.write(null) });
}

export async function whoAmI({ who }: Accounts, request: Request): Promise<Response> {
  const staff = await who.staff(request.headers);
  const businesses = staff && await who.businesses(request.headers);
  if (!businesses) return refuse(401, "signed_out");
  return answer({ accountId: staff.accountId, businesses, staff: staff.granted });
}

type Step = (parts: Accounts, request: Request) => Promise<Response>;

/** Puts the checks that every account route needs around one step. */
export function guarded(parts: Accounts, method: "GET" | "POST", step: Step) {
  return async (request: Request): Promise<Response> => {
    const stopped = stop(request, parts.origin, [method]);
    if (stopped) return stopped;
    try {
      return await step(parts, request);
    } catch (error) {
      return failed(error);
    }
  };
}

/** The same for a route file. Closed without a database. */
export function accountRoute(method: "GET" | "POST", step: Step) {
  return async (request: Request): Promise<Response> => {
    try {
      const parts = await accounts();
      return parts ? await guarded(parts, method, step)(request) : refuse(404, "missing");
    } catch (error) {
      return failed(error);
    }
  };
}
