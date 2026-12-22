// The only place that reads and writes the cookies of a person's browser. Server only.
import { limits } from "./auth.ts";

export type Cookie = Readonly<{
  /** The value, or null when there is none that could be ours. */
  read(headers: Headers): string | null;
  /** The value for Set-Cookie. Null removes the cookie. */
  write(value: string | null): string;
}>;

/** Who is signed in. */
export const sessionCookie = (origin: string) =>
  cookie(origin, "souqak-session", /^[a-f0-9]{64}$/, limits.sessionMs / 1000);

/**
 * Shows that this browser has signed in to an account before, so that strangers who use up the tries
 * for that account do not stop it. It opens nothing and stays after signing out.
 */
export const deviceCookie = (origin: string) =>
  cookie(origin, "souqak-device", /^[a-f0-9]{32}\.[a-f0-9]{64}$/, 180 * 24 * 60 * 60);

function cookie(origin: string, plain: string, shape: RegExp, seconds: number): Cookie {
  const { protocol, port } = new URL(origin);
  // Browsers refuse a __Host- cookie that another subdomain planted, but they want https for it.
  // Cookies ignore the port, so two local servers need two names.
  const name = protocol === "https:" ? "__Host-" + plain : plain + "-" + port;
  return {
    read(headers) {
      const found = (headers.get("cookie") ?? "").split(";").map(pair => pair.trim())
        .filter(pair => pair.startsWith(name + "="));
      // Two of them means that one was planted. Trust neither.
      const value = found.length === 1 ? found[0]!.slice(name.length + 1) : "";
      return shape.test(value) ? value : null;
    },
    write: value => `${name}=${value ?? ""}; Path=/; Max-Age=${value ? seconds : 0}`
      + "; HttpOnly; Secure; SameSite=Lax",
  };
}
