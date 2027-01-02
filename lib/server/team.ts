import { createHash, randomBytes, randomUUID } from "node:crypto";
import { permits, type Membership } from "../membership.ts";
import type { SessionResolver } from "./auth.ts";

type Grant = { permissions: string[]; manage: boolean; owner: boolean };
type Member = Grant & { membershipVersion: string };

function issueMember(grant: Grant): Member {
  return { ...grant, membershipVersion: randomUUID() };
}

type Seed = Grant & { userId: string; merchantId: string };
type Invitation = { inviter: string; grant: Grant; digest: string; expires: number; requiresInvitePermission?: true };
type Action = "invite" | "accept" | "cancel" | "change" | "remove";
type Event = { action: Action; merchantId: string; actor: string; target: string; at: number };
type State = {
  members: Map<string, Member>;
  pending: Map<string, Invitation>;
  events: Event[];
};

function digest(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

function covers(actor: Grant | undefined, grant: Grant) {
  return actor?.manage === true && (!grant.owner || actor.owner)
    && grant.permissions.every(p => actor.permissions.includes(p));
}

/** One trusted instance per synthetic business. Only its membership projection goes to J2. */
export function createTeam(auth: SessionResolver, merchantId: string, seeds: readonly Seed[],
  clock: () => number, deliver: (recipient: string, code: string) => boolean) {
  return teamEngine(auth, merchantId, seeds, clock, deliver).team;
}

type Snapshot = {
  members: [string, Member][];
  pending: [string, Invitation][];
  events: Event[];
};

// Only the private repository supplies a stored snapshot. Never accept one from a request.
export function teamEngine(auth: SessionResolver, merchantId: string, seeds: readonly Seed[],
  clock: () => number, deliver: (recipient: string, code: string) => boolean, stored?: Snapshot) {
  const row = (userId: string, grant: Grant): Membership =>
    ({ userId, merchantId, active: true, permissions: [...grant.permissions] });

  function canIssue(userId: string, member: Member | undefined) {
    return !!member && permits({ userId, merchantId }, [row(userId, member)], "vendor.team.invite", merchantId);
  }

  function coversInvitation(members: State["members"], item: Invitation) {
    const issuer = members.get(item.inviter);
    return covers(issuer, item.grant) && (!item.requiresInvitePermission || canIssue(item.inviter, issuer));
  }

  function parse(userId: string, input: unknown): Grant | null {
    if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype
      || Reflect.ownKeys(input).length !== 3) return null;
    const field = (key: string): unknown => Object.getOwnPropertyDescriptor(input, key)?.value;
    const manage = field("manage"), owner = field("owner"), list = field("permissions");
    if (typeof manage !== "boolean" || typeof owner !== "boolean" || (owner && !manage)
      || !Array.isArray(list) || !list.length) return null;
    const permissions = [...list];
    if (!permissions.length || new Set(permissions).size !== permissions.length) return null;
    const grant = { manage, owner, permissions };
    const member = row(userId, grant);
    return permits(member, [member], permissions[0], merchantId) ? grant : null;
  }

  let state: State = { members: new Map(), pending: new Map(), events: [] };
  if (stored) {
    state = { members: new Map(stored.members), pending: new Map(stored.pending), events: stored.events };
  }
  for (const { merchantId: business, userId, ...input } of seeds) {
    const grant = parse(userId, input);
    if (!grant || business !== merchantId || state.members.has(userId)) throw new Error("Invalid team");
    state.members.set(userId, issueMember(grant));
  }
  const hasOwner = (s: State) => [...s.members.values()].some(g => g.owner);
  if (!hasOwner(state)) throw new Error("Missing owner");

  // Synchronous copy-on-write. The test inbox must acknowledge before the single commit.
  let busy = false;
  let previous = state.events.at(-1)?.at ?? 0;
  function transact(session: string, action: Action, target: string | null,
    apply: (draft: State, event: Event) => boolean): boolean {
    if (busy) return false;
    busy = true;
    try {
      const principal = auth.resolve(session);
      if (!principal) return false;
      const actor = principal.accountId;
      const at = clock();
      if (!Number.isSafeInteger(at) || at < previous || at > Number.MAX_SAFE_INTEGER - 3_600_000
        || at >= principal.expiresAt) return false;
      previous = at;
      if (action !== "accept" && !state.members.get(actor)?.manage) return false;
      const event = { action, merchantId, actor, target: action === "accept" ? actor : target, at };
      if (typeof event.target !== "string") return false;
      const draft = structuredClone(state);
      for (const [id, invite] of draft.pending) {
        if (invite.expires <= at) draft.pending.delete(id);
      }
      const entry = { ...event, target: event.target };
      if (!apply(draft, entry) || !hasOwner(draft)) return false;
      draft.events.push(entry);
      state = draft;
      return true;
    } catch {
      return false;
    } finally {
      busy = false;
    }
  }

  function invite(session: string, target: string, input: unknown, requiresInvitePermission: boolean) {
    return transact(session, "invite", target, ({ members, pending }, { actor, at }) => {
      // J1 account IDs are UUIDs. Only J1 resolution at acceptance proves ownership.
      if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(target)
        || members.has(target) || pending.has(target)) return false;
      const grant = parse(target, input);
      const issuer = members.get(actor);
      if (!grant || !covers(issuer, grant) || (requiresInvitePermission && !canIssue(actor, issuer))) return false;
      const code = randomBytes(32).toString("hex");
      pending.set(target, {
        inviter: actor, grant, digest: digest(code), expires: at + 3_600_000,
        ...(requiresInvitePermission ? { requiresInvitePermission: true } : {}),
      });
      return deliver(target, code) === true;
    });
  }

  function accept(session: string, code: string) {
    return transact(session, "accept", null, ({ members, pending }, { actor }) => {
      const item = pending.get(actor);
      if (!item || members.has(actor) || typeof code !== "string" || !/^[a-f0-9]{64}$/.test(code)
        || digest(code) !== item.digest || !coversInvitation(members, item)) return false;
      pending.delete(actor);
      members.set(actor, issueMember(item.grant));
      return true;
    });
  }

  function cancel(session: string, target: string) {
    return transact(session, "cancel", target, ({ members, pending }, { actor }) => {
      const item = pending.get(target);
      return !!item && covers(members.get(actor), item.grant) && pending.delete(target);
    });
  }

  function edit(session: string, target: string, action: "change" | "remove", input?: unknown) {
    return transact(session, action, target, ({ members, pending }, { actor }) => {
      const current = members.get(target), authority = members.get(actor);
      if (!current || !covers(authority, current)) return false;
      if (action === "remove") members.delete(target);
      else {
        const grant = parse(target, input);
        if (actor === target || !grant || !covers(authority, grant)) return false;
        if (current.owner === grant.owner && current.manage === grant.manage
          && current.permissions.length === grant.permissions.length
          && grant.permissions.every(p => current.permissions.includes(p))) return false;
        members.set(target, issueMember(grant));
      }
      for (const [id, item] of pending) {
        if (item.inviter === target && !coversInvitation(members, item)) pending.delete(id);
      }
      return true;
    });
  }

  function ownerReview(session: string) {
    const userId = auth.resolve(session)?.accountId;
    const actor = userId && state.members.get(userId);
    if (!actor || !actor.owner || !actor.manage) return null;
    return {
      permissions: [...actor.permissions],
      people: Array.from(state.members, ([id, member]) => ({
        id,
        permissions: [...member.permissions],
        owner: member.owner,
        editable: !member.owner && !member.manage && covers(actor, member),
      })),
    };
  }

  const team = {
    invite: (session: string, target: string, input: unknown) => invite(session, target, input, false),
    issueInvitation: (session: string, target: string, input: unknown) => invite(session, target, input, true),
    accept, cancel,
    ownerReview,
    change: (session: string, target: string, input: unknown) => edit(session, target, "change", input),
    remove: (session: string, target: string) => edit(session, target, "remove"),
    memberships: (): Membership[] => Array.from(state.members, ([id, member]) => ({
      ...row(id, member), membershipVersion: member.membershipVersion,
    })),
    audit: () => structuredClone(state.events),
  };
  function snapshot(): Snapshot {
    return { members: [...state.members], pending: [...state.pending], events: state.events };
  }
  return { team, snapshot };
}
