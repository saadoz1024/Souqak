import { readTexts, refused } from "./account.ts";
import { normalizeEmail, validPassword } from "./auth.ts";
import type { Accounts } from "./request.ts";
import { answer, refuse } from "./route.ts";

const testEmail = (value: string) => normalizeEmail(value).endsWith("@example.invalid");

export async function register(parts: Accounts, request: Request): Promise<Response> {
  if (!parts.testVerification) return refuse(503, "registration_closed");
  const input = await readTexts(request, ["email", "password"]);
  if (input instanceof Response) return input;
  const fields = {
    ...(!testEmail(input.email) && { email: "invalid" }),
    ...(!validPassword(input.password) && { password: "invalid" }),
  };
  if (Object.keys(fields).length) return refuse(400, "invalid", { fields });
  const { headers } = request;
  const done = await parts.authFor(headers).register(input.email, input.password, parts.address(headers));
  return done.ok ? answer({ next: "confirm" }) : refused(done);
}

export async function confirmRegistration(parts: Accounts, request: Request): Promise<Response> {
  if (!parts.testVerification) return refuse(503, "registration_closed");
  const input = await readTexts(request, ["code", "password"]);
  if (input instanceof Response) return input;
  const { headers } = request;
  const done = await parts.authFor(headers).confirm(input.code, input.password, parts.address(headers));
  return done.ok ? answer({ next: "sign-in" }) : refused(done);
}

type ContactStep = (parts: Accounts, request: Request, session: string) => Promise<Response>;

function forContact(step: ContactStep) {
  return async (parts: Accounts, request: Request): Promise<Response> => {
    if (!parts.testVerification) return refuse(503, "unavailable");
    const person = await parts.who.person(request.headers);
    const session = parts.cookie.read(request.headers);
    if (!person || !session) return refuse(401, "signed_out");
    return step(parts, request, session);
  };
}

export const requestContactChange = forContact(async (parts, request, session) => {
  const input = await readTexts(request, ["email", "password"]);
  if (input instanceof Response) return input;
  if (!testEmail(input.email)) return refuse(400, "invalid", { fields: { email: "invalid" } });
  const { headers } = request;
  const done = await parts.authFor(headers).requestContactChange(session, input.password, input.email, parts.address(headers));
  return done.ok ? answer({ next: "confirm" }) : refused(done);
});

export const confirmContactChange = forContact(async (parts, request, session) => {
  const input = await readTexts(request, ["code"]);
  if (input instanceof Response) return input;
  const { headers } = request;
  const done = await parts.authFor(headers).confirmContactChange(session, input.code, parts.address(headers));
  return done.ok ? answer({ next: "sign-in" }, 200, { "Set-Cookie": parts.cookie.write(null) }) : refused(done);
});
