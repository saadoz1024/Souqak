import { redirect } from "next/navigation";
import { Messages, MessagesNotice } from "../../../../components/store/messages";
import shared from "../../../../components/store/products.module.css";
import css from "../../../../components/store/shell.module.css";
import type { Locale } from "../../../../lib/catalog";
import { chatAddress, problemWords, type ChatAddress } from "../../../../lib/messages";
import { readChats, type Door } from "../../../../lib/server/messages-page";

const path = "/vendor/conversations";

/** V036: the chats of a store with its suppliers, factories and customers. */
export async function VendorInbox({ door, address, lang }: { door: Exclude<Door, { kind: "closed" }>; address: ChatAddress; lang: Locale }) {
  return <main className={css.shell} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>{await content(door, address, lang)}</main>;
}

async function content(door: Exclude<Door, { kind: "closed" }>, address: ChatAddress, lang: Locale) {
  // "Load the page again" helps after signing in and after a failure, but not without the right.
  const notice = (kind: "signed_out" | "denied" | "failed" | "messages_closed") =>
    <MessagesNotice lang={lang} words={problemWords(kind, lang)} again={kind === "signed_out" || kind === "failed"} />;
  if (door.kind === "choose") return (
    <div className={shared.page}>
      <div className={shared.head}><div><h1>{lang === "ar" ? "الدردشات" : "Chats"}</h1><p>{lang === "ar" ? "اختر المتجر" : "Choose the store"}</p></div></div>
      <ul className={shared.stores}>
        {door.stores.map(({ id, name }) => <li key={id}><a href={chatAddress(path, id, address)}><bdi>{name[lang]}</bdi></a></li>)}
      </ul>
    </div>
  );
  if (door.kind !== "open") return notice(door.kind);
  const { member, business } = door, found = await readChats(member, address);
  if (found.kind === "moved") redirect(chatAddress(path, business.id, { ...address, about: null, chat: found.chat }));
  if (found.kind !== "open") return notice(found.kind);
  return <Messages lang={lang} desk={{ account: member.accountId, business: business.id }} path={path} own={business.name} address={address}
    list={found.list} page={found.page} opening={found.opening} now={found.now} />;
}
