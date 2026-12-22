// Who is asking. Every route gets the person from here and from nowhere else. Server only.
import type { Membership } from "../membership.ts";
import type { Query } from "./db.ts";

/** A signed-in person. Both ways to the database carry this person, so the row rules apply. */
export type Person = Readonly<{
  accountId: string;
  /** One statement, saved once it resolves. */
  query: Query;
  /** Several statements, saved together or not at all. */
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
}>;

/** The same person acting for one store. `memberships` is empty when they have no active one there. */
export type Member = Person & Readonly<{ merchantId: string; memberships: readonly Membership[] }>;

/** The same person as Souqak staff. `granted` is empty when they are not active staff. */
export type Staff = Person & Readonly<{ granted: readonly string[] }>;

/** Each answers null when nobody is signed in. None checks a permission: that is the caller's job. */
export type Who = Readonly<{
  person(headers: Headers): Promise<Person | null>;
  member(headers: Headers, store: string): Promise<Member | null>;
  staff(headers: Headers): Promise<Staff | null>;
}>;

/** `guest` reads public data only. `origin` comes from the settings, never from a request header. */
export type App = Readonly<{ who: Who; guest: Query; origin: string }>;

/** Null without a database. The route then answers 404. */
export async function app(): Promise<App | null> {
  // Signing in with stored accounts is not joined yet, so every route stays closed.
  return null;
}
