"use client";
import { useEffect, useRef, useState } from "react";
import { readAddresses, shownPhone } from "../../lib/checkout";
import { addressLine, addressName, changeAddress, mostAddresses, problemWords, refused, type NamedAddress } from "../../lib/my-account";
import { AccountFrame, goneBy, type AccountPage, type Gone } from "./account-frame";
import { AccountQuestion } from "./account-question";
import { AddressDialog } from "./address-form";
import { moved } from "./question";
import css from "./my-addresses.module.css";

const here = "/account/addresses";

/** W050: the person's own address book. */
export function MyAddresses({ book, ...page }: AccountPage & {
  /** The default first, then the newest. Null when it could not be read. */
  book: NamedAddress[] | null;
}) {
  const { lang, owner } = page;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [rows, setRows] = useState(book);
  const [editing, setEditing] = useState<NamedAddress | "new" | null>(null);
  const [asked, setAsked] = useState<NamedAddress | null>(null);
  const [note, setNote] = useState<{ good: boolean; words: string } | null>(null);
  /** The address that is being changed. */
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<Gone | null>(null);
  const working = useRef(false);
  /** What gets the keyboard's place when the button that was pressed has left the page. */
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (next.current) document.getElementById(next.current)?.focus();
    next.current = null;
  }, [rows, note]);

  // Everything private leaves the page, also what stands in an open form.
  function lose(why: Gone) { setRows(null); setEditing(null); setAsked(null); setNote(null); setGone(why); }
  /** Another address may lie under the pointer now. */
  function put(now: NamedAddress[]) { setRows(now); moved(); }

  async function change(address: NamedAddress, action: "default" | "delete") {
    if (working.current || owner === null) return;
    working.current = true; setBusy(address.id); setNote(null);
    const told = await changeAddress(owner, address, action);
    if (!refused(told)) {
      next.current = action === "delete" ? "count-title" : "address-" + address.id;
      put(told.value);
      setNote({ good: true, words: action === "delete" ? t("حُذف العنوان.", "The address is deleted.")
        : t("تغيّر عنوانك الافتراضي.", "Your default address has changed.") });
    } else {
      const why = goneBy(told.problem);
      if (why) lose(why); else {
        // What stands on the page is read again before anything is said about it.
        const now = await readAddresses(owner);
        if ("addresses" in now) put(now.addresses);
        next.current = "count-title";
        setNote({ good: false, words: problemWords(told, "address", lang, "addresses" in now) });
      }
    }
    setAsked(null); setBusy(null); working.current = false;
  }

  const count = rows?.length ?? 0;
  const card = (address: NamedAddress) => {
    const name = addressName(address), spoken = t("، ", ", ") + address.city, off = busy === address.id || undefined;
    return (
      <li className={css.card} key={address.id}>
        <div className={css.names}>
          <h3 id={"address-" + address.id} tabIndex={-1}><bdi>{name}</bdi></h3>
          {address.isDefault && <span className={css.chip}>{t("افتراضي", "Default")}</span>}
        </div>
        <p className={css.line + " " + css.where}><Icon name="pin" /><bdi>{addressLine(address, lang)}</bdi></p>
        <p className={css.line}><Icon name="phone" /><bdi dir="ltr">{shownPhone(address.phone)}</bdi></p>
        <div className={css.buttons}>
          {!address.isDefault && (
            <button type="button" className={css.press} aria-disabled={off} aria-label={t("تعيين كافتراضي: ", "Set as default: ") + name + spoken}
              onClick={() => change(address, "default")}>{t("تعيين كافتراضي", "Set as default")}</button>
          )}
          <button type="button" className={css.press} aria-haspopup="dialog" aria-disabled={off} aria-label={t("تعديل: ", "Edit: ") + name + spoken}
            onClick={() => { if (!working.current) { setNote(null); setEditing(address); } }}><Icon name="pen" /><span>{t("تعديل", "Edit")}</span></button>
          <button type="button" className={css.remove} aria-haspopup="dialog" aria-disabled={off} aria-label={t("حذف: ", "Delete: ") + name + spoken}
            onClick={() => { if (!working.current) { setNote(null); setAsked(address); } }}><Icon name="bin" /></button>
        </div>
      </li>
    );
  };

  return (
    <AccountFrame {...page} here={here} current="address" gone={gone} title={t("قدّم العنوان", "Add an address")}
      intro={t("إدارة عنوان الشحن المحفوظ وإضافة عنوانك الجديد للطلبات المستقبلية", "Manage your saved shipping address and add a new one for future orders.")}>
      <div className={css.body}>
        <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
        <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}</div>
        {!rows ? (
          <div className={css.unread} role="alert"><p>{t("تعذّرت قراءة عناوينك الآن. لم يتغيّر شيء فيها.", "Your addresses could not be read just now. Nothing about them has changed.")}</p>
            <button type="button" className={css.press} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button></div>
        ) : <>
          <h2 id="count-title" tabIndex={-1}>{t("عنوانك", "Your addresses")} ({count})</h2>
          {!count && <p className={css.none}>{t("لا يوجد عنوان محفوظ بعد. أضف عنوانًا لنعرف أين نوصل طلبك.", "No saved address yet. Add one so that we know where to deliver your order.")}</p>}
          <ul className={css.addresses} aria-labelledby="count-title">
            {/* The approved page has the way to a new one in the third place. */}
            {rows.slice(0, 2).map(card)}
            <li className={css.add}>
              {count < mostAddresses ? (
                <button type="button" aria-haspopup="dialog" onClick={() => { if (!working.current) { setNote(null); setEditing("new"); } }}>
                  <span className={css.plus} aria-hidden="true"><Icon name="plus" /></span><span>{t("إضافة عنوان جديد", "Add a new address")}</span></button>
              ) : <p>{t(`وصلت إلى ${mostAddresses} عنوانًا، وهو الحد الأقصى. احذف عنوانًا لتضيف غيره.`, `You have ${mostAddresses} addresses, which is the most. Delete one to add another.`)}</p>}
            </li>
            {rows.slice(2).map(card)}
          </ul>
        </>}
      </div>
      {editing && owner !== null && (
        <AddressDialog key={editing === "new" ? "new" : editing.id} lang={lang} owner={owner} here={here} editing={editing === "new" ? undefined : editing} first={!count}
          saved={(now, id) => { next.current = "address-" + id; setEditing(null); put(now); setNote({ good: true, words: t("حُفظ العنوان.", "The address is saved.") }); }}
          refreshed={put} lost={() => lose("other_account")} close={() => setEditing(null)} />
      )}
      {asked && (
        <AccountQuestion title={<>{t("حذف ", "Delete ")}<bdi>{addressName(asked)}</bdi>{t("؟", "?")}</>}
          text={(asked.isDefault && count > 1 ? t("هذا عنوانك الافتراضي. بعد حذفه يصير أحدث عنوان لديك هو الافتراضي. ", "This is your default address. After it, your newest address becomes the default. ") : "")
            + t("الطلبات السابقة تحتفظ بعنوانها.", "Earlier orders keep their address.")}
          keep={t("الاحتفاظ بالعنوان", "Keep the address")} act={busy ? t("جارٍ الحذف…", "Deleting…") : t("حذف العنوان", "Delete address")}
          busy={!!busy} close={() => { if (!working.current) setAsked(null); }} go={() => change(asked, "delete")} />
      )}
    </AccountFrame>
  );
}

/** The drawings of the approved page. */
const icons = {
  pin: [24, 1.5, "M12 10a3.600 3.600 0 1 0 0-7.200 3.600 3.600 0 0 0 0 7.200zM12 10v4.600M6 13.400c-2.200.9-3.500 2.200-3.500 3.600 0 2.300 4.200 4.100 9.500 4.100s9.500-1.800 9.500-4.100c0-1.400-1.300-2.700-3.500-3.600M8.600 17c1.800 1.300 5 1.300 6.800 0"],
  phone: [20, 1.3, "M5.200 3.500h2.200l1.300 3-1.500 1.300q1.600 3.300 5 5l1.300-1.500 3 1.300v2.200q0 1.800-1.800 1.800C9.200 16.200 3.800 10.800 3.400 5.300q0-1.800 1.800-1.800z"],
  pen: [24, 1.56, "M3.400 20.200v-5.400L15 3.200a1.600 1.600 0 0 1 2.200 0l3.600 3.400a1.600 1.600 0 0 1 0 2.200L9 20.200zM13.200 5.200l5.600 5.400M9.200 14.800l2.400-2.400"],
  bin: [20, 1.3, "M3.500 5.500h13M7.500 5.300V4q0-1 1-1h3q1 0 1 1v1.300M5 5.800l.7 10q.1 1.200 1.300 1.200h6q1.200 0 1.300-1.200l.7-10M8.300 9v4.500M11.700 9v4.500"],
  plus: [20, 1.3, "M4.500 10h11M10 4.500v11"],
} as const;
function Icon({ name }: { name: keyof typeof icons }) {
  const [box, stroke, path] = icons[name];
  return <svg viewBox={`0 0 ${box} ${box}`} width="20" height="20" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}
