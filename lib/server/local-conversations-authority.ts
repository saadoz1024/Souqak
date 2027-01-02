import { randomBytes } from "node:crypto";
import { isConversationArea, type ConversationAuthority } from "./local-conversations.ts";

export type LocalConversationAssignment = Readonly<{
  source: string;
  permission: string;
  replyPermission?: string;
  activeMembership: boolean;
  principal: string;
  role: string;
  tenant: string;
}>;

const runtime = globalThis as typeof globalThis & {
  souqakLocalConversationSelections?: WeakMap<object, ConversationAuthority>;
};

// Use the existing dashboard record as the key so expiry or replacement
// cannot transfer a selection to another session or retain old records.
const selections = runtime.souqakLocalConversationSelections ??= new WeakMap<
  object,
  ConversationAuthority
>();

export function readLocalConversationSelection(session: object): ConversationAuthority | null {
  return selections.get(session) ?? null;
}

export function selectLocalConversationScope(
  session: object,
  instance: string,
  assignment: LocalConversationAssignment | null,
): boolean {
  if (assignment === null) {
    selections.delete(session);
    return true;
  }

  const { source, permission, activeMembership, principal, role, tenant } = assignment;
  if (source !== "synthetic" || permission !== "local.conversations.read" ||
      activeMembership !== true || !principal || !tenant || !isConversationArea(role)) {
    selections.delete(session);
    return false;
  }

  selections.set(session, Object.freeze({
    principal,
    role,
    tenant,
    instance,
    generation: randomBytes(16).toString("hex"),
    activeMembership: true,
    syntheticConversationRead: true,
    ...(assignment.replyPermission === "local.conversations.reply.simulate" &&
      (role === "supplier" || role === "investor") ? { syntheticConversationReply: true } : {}),
  }));
  return true;
}
