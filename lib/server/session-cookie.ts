// The only place that reads and writes the cookie of a signed-in person. Server only.
import { limits } from "./auth.ts";

export type SessionCookie = Readonly<{
  /** The session, or null when there is none that could be ours. */
  read(headers: Headers): string | null;
  /** The value for Set-Cookie. Null removes the cookie. */
  write(session: string | null): string;
}>;

export function sessionCookie(origin: string): SessionCookie {
  const { protocol, port } = new URL(origin);
  // Browsers refuse a __Host- cookie that another subdomain planted, but they want https for it.
  // Cookies ignore the port, so two local servers need two names.
  const name = protocol === "https:" ? "__Host-souqak-session" : "souqak-session-" + port;
  return {
    read(headers) {
      const found = (headers.get("cookie") ?? "").split(";").map(pair => pair.trim())
        .filter(pair => pair.startsWith(name + "="));
      // Two of them means that one was planted. Trust neither.
      const session = found.length === 1 ? found[0]!.slice(name.length + 1) : "";
      return /^[a-f0-9]{64}$/.test(session) ? session : null;
    },
    write: session => `${name}=${session ?? ""}; Path=/; Max-Age=${session ? limits.sessionMs / 1000 : 0}`
      + "; HttpOnly; Secure; SameSite=Lax",
  };
}
