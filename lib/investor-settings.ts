// The investor's own details in the settings. They are the details of the person's account, so the boxes and their rules are those of
// lib/my-account.ts. Here is only what happens after "Save". No words of a screen here.
import { hasChanges, readProfile, refused, saveProfile, type ProfileChanges, type Refused } from "./my-account.ts";
import type { Profile } from "./server/profile.ts";

type Send = (address: string, init?: RequestInit) => Promise<Response>;
/** `now`: what is saved, as far as this page knows. `read`: whether that is certain, or the reading after a refusal failed as well. */
export type Kept = { now: Profile; trouble: Refused | null; read: boolean };

export async function savePerson(account: string, seen: Profile, changes: ProfileChanges, send: Send = fetch): Promise<Kept> {
  if (!Object.keys(changes).length) return { now: seen, trouble: null, read: true };
  const told = await saveProfile(account, seen.revision, changes, send);
  if (!refused(told)) return { now: told.value, trouble: null, read: true };
  // After any other refusal nothing was changed. After these two nobody knows what is saved, so it is read again.
  if (told.problem !== "stale" && told.problem !== "unconfirmed") return { now: seen, trouble: told, read: true };
  const again = await readProfile(account, send);
  if (refused(again)) return { now: seen, trouble: told, read: false };
  return { now: again.value, trouble: told.problem === "unconfirmed" && hasChanges(again.value, changes) ? null : told, read: true };
}
