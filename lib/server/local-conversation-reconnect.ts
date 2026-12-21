type ConversationArea = "vendor" | "supplier" | "investor";

type ConversationAuthority = Readonly<{
  principal: string;
  tenant: string;
  role: string;
  instance: string;
  generation: string;
  activeMembership: boolean;
  syntheticConversationRead?: boolean;
}>;

type Scope = ConversationAuthority & { role: ConversationArea };
type Participant = Pick<Scope, "principal" | "tenant" | "role">;

type Detail<Message extends { id: string }> = {
  area: ConversationArea;
  item: { id: string; messages: readonly Message[] };
};

type Binding<Message extends { id: string }> = {
  enabled?: boolean;
  resolveAuthority: () => ConversationAuthority | null;
  readDetail: (
    scope: Scope,
    input: { action: "detail"; id: string },
  ) => Detail<Message> | null | Promise<Detail<Message> | null>;
};

function activeScope(authority: ConversationAuthority | null): Scope | null {
  if (!authority || authority.activeMembership !== true ||
      authority.syntheticConversationRead !== true || !authority.principal || !authority.tenant ||
      !authority.instance || !authority.generation) return null;

  const { role } = authority;
  if (role !== "vendor" && role !== "supplier" && role !== "investor") return null;
  return { ...authority, role };
}

function sameParticipant(first: Participant, current: Participant) {
  return first.principal === current.principal && first.tenant === current.tenant &&
    first.role === current.role;
}

/** Create one in-memory reader per synthetic conversation view. */
export function createLocalConversationReconnect<Message extends { id: string }>(binding: Binding<Message>) {
  let attempt = 0;
  let cursor: { participant: Participant; threadId: string; messageId: string } | undefined;

  function clear() {
    attempt += 1;
    cursor = undefined;
  }

  // Hide the previous view before calling. Null clears it, and undefined means a newer read owns it.
  async function reconnect(threadId: string, afterMessageId?: string) {
    const started = ++attempt;

    try {
      const scope = binding.enabled === true && threadId ? activeScope(binding.resolveAuthority()) : null;
      if (!scope) {
        cursor = undefined;
        return null;
      }
      if (cursor && (cursor.threadId !== threadId || !sameParticipant(cursor.participant, scope))) {
        cursor = undefined;
      }

      const detail = await binding.readDetail(scope, { action: "detail", id: threadId });
      if (started !== attempt) return undefined;

      const current = activeScope(binding.resolveAuthority());
      if (binding.enabled !== true || !current || !sameParticipant(scope, current) ||
          scope.instance !== current.instance || scope.generation !== current.generation ||
          detail?.area !== scope.role || detail.item.id !== threadId) {
        cursor = undefined;
        return null;
      }

      const { messages } = detail.item;
      const previous = afterMessageId ?? cursor?.messageId;
      const after = previous === undefined ? -1 : messages.findIndex(({ id }) => id === previous);
      const last = messages.at(-1);
      const { principal, tenant, role } = scope;
      cursor = last ? { participant: { principal, tenant, role }, threadId, messageId: last.id } : undefined;
      return { area: detail.area, threadId, resumed: after >= 0, messages: messages.slice(after + 1) };
    } catch {
      if (started !== attempt) return undefined;
      cursor = undefined;
      return null;
    }
  }

  return { reconnect, clear };
}
