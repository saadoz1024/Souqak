"use client";
import { ReadOnlyChats } from "./message-chat";
import { Messages, type MessagesProps } from "./messages";
import css from "./supplier-messages.module.css";

/** S008: the chats of a supplier's store, to read. */
export function SupplierMessages(props: MessagesProps) {
  return <ReadOnlyChats value={true}><div className={css.room}><Messages {...props} /></div></ReadOnlyChats>;
}
