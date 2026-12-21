import type { ConversationListItem } from "../../lib/conversations-contract.ts";

export type ConversationFilter = "all" | "unread" | "favorite";

function searchText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{M}|ـ/gu, "")
    .toLowerCase()
    .trim();
}

export function filterConversations(
  items: ConversationListItem[],
  filter: ConversationFilter,
  query: string,
) {
  const needle = searchText(query);
  return items.filter(
    (item) =>
      (filter === "all" || item[filter]) &&
      (!needle ||
        [item.subject, item.counterparty].some(
          ({ ar, en }) =>
            searchText(ar).includes(needle) || searchText(en).includes(needle),
        )),
  );
}

export type Draft = { phase: "edit" | "review"; text: string } | null;
type DraftAction =
  | { action: "open" | "review" | "edit" | "cancel" }
  | { action: "type"; text: string };

export function updateDraft(draft: Draft, command: DraftAction): Draft {
  switch (command.action) {
    case "open":
      return { phase: "edit", text: "" };
    case "type":
      return draft?.phase === "edit" ? { ...draft, text: command.text } : draft;
    case "review":
      return draft?.phase === "edit" && draft.text.trim()
        ? { ...draft, phase: "review" }
        : draft;
    case "edit":
      return draft?.phase === "review" ? { ...draft, phase: "edit" } : draft;
    case "cancel":
      return null;
  }
}
