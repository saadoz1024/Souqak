// What a shop page needs to know about the person who opens it. Server only.
import { app } from "./server/request.ts";

/** `closed` means that this app runs without accounts. */
export type Visitor = "closed" | "out" | "in";

export async function visitor(headers: Headers): Promise<Visitor> {
  try {
    const running = await app();
    if (!running) return "closed";
    return await running.who.person(headers) ? "in" : "out";
  } catch {
    // The page itself still works for a guest. Signing in then says what is wrong.
    return "out";
  }
}
