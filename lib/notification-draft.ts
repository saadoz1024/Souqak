// What a person has chosen on a notification settings form and not saved yet. No server code, so a page
// in the browser may use it. The rules themselves are in db/migrations/2026-12-24-04-shared-notifications.sql.
import type { Channel, Settings } from "./server/notifications.ts";

export type SettingKind = Settings["kinds"][number];
export type Draft = Pick<Settings, "quiet" | "quietFrom" | "quietTo"> & { kinds: Record<string, Record<Channel, boolean>> };
/** What changeSettings() accepts besides the revision. */
export type Changes = Partial<Pick<Settings, "quiet" | "quietFrom" | "quietTo">> & {
  choices?: Record<string, Partial<Record<Channel, boolean>>>;
};

export const channels: readonly Channel[] = ["on", "email", "sms", "push"];

export function draftOf({ quiet, quietFrom, quietTo, kinds }: Settings): Draft {
  return { quiet, quietFrom, quietTo,
    kinds: Object.fromEntries(kinds.map(({ kind, on, email, sms, push }) => [kind, { on, email, sms, push }])) };
}

/** Only what differs from the saved settings, so that nothing else is written. Never what is fixed. */
export function changesOf(saved: Settings, draft: Draft): Changes {
  const changes: Changes = {};
  if (draft.quiet !== saved.quiet) changes.quiet = draft.quiet;
  if (draft.quietFrom !== saved.quietFrom) changes.quietFrom = draft.quietFrom;
  if (draft.quietTo !== saved.quietTo) changes.quietTo = draft.quietTo;
  for (const kind of saved.kinds) {
    const chosen = draft.kinds[kind.kind];
    const changed = channels.filter(channel => chosen && chosen[channel] !== kind[channel] && !kind.fixed.includes(channel));
    if (changed.length) (changes.choices ??= {})[kind.kind] = Object.fromEntries(changed.map(channel => [channel, chosen[channel]]));
  }
  return changes;
}

/** Why the times cannot be saved. The database refuses equal times also while quiet hours are off. */
export function timeProblem({ quietFrom, quietTo }: Draft): "missing" | "equal" | null {
  return !quietFrom || !quietTo ? "missing" : quietFrom === quietTo ? "equal" : null;
}
