export type ConversationArea = "vendor" | "supplier" | "investor";

export type LocalizedConversationText = {
  ar: string;
  en: string;
};

export type ConversationListItem = {
  id: string;
  subject: LocalizedConversationText;
  counterparty: LocalizedConversationText;
  unread: boolean;
  favorite: boolean;
};

export type ConversationMessage = {
  id: string;
  text: LocalizedConversationText;
  direction: "incoming" | "outgoing";
};

export type ConversationDetailItem = ConversationListItem & {
  messages: ConversationMessage[];
  canSimulateReply?: true;
};

export const conversationReplyLimit = 2000;

export type ConversationsRequest =
  | { action: "list" }
  | { action: "detail"; id: string };

export type ConversationsListResponse = {
  area: ConversationArea;
  items: ConversationListItem[];
};

export type ConversationsDetailResponse = {
  area: ConversationArea;
  item: ConversationDetailItem;
};

export const FACTORY_CONTACT_UNAVAILABLE_REASON: Readonly<LocalizedConversationText> =
  Object.freeze({
    ar: "التواصل مع مقدّم الطلب غير متاح.",
    en: "Contacting the requester is unavailable.",
  });
