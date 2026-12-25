"use client";
import { CreditCard, Smartphone, Trash2, Wallet } from "lucide-react";
import { brandWords, changeMethod, isExpired, readMethods, refused, shownExpiry, type KeptMethod, type MethodBox } from "../../lib/my-account";
import { AccountFrame, type AccountPage } from "./account-frame";
import { AccountQuestion } from "./account-question";
import { useOwnList } from "./own-list";
import css from "./payment-methods.module.css";

/** Nothing links one of these to an account yet: they are used on the page where an order is paid. */
const wallets = [
  { name: "paypal", ar: "باي بال", en: "PayPal", Shape: Wallet },
  { name: "apple_pay", ar: "أبل باي", en: "Apple Pay", Shape: Smartphone },
  { name: "google_pay", ar: "جوجل باي", en: "Google Pay", Shape: Smartphone },
] as const;

/** W049: the cards that the payment company keeps for this person. Souqak knows the name of the card and its last four digits, no more. */
export function PaymentMethods({ box, ...page }: AccountPage & {
  /** The default first, then the newest. Null when they could not be read. */
  box: MethodBox | null;
}) {
  const { lang, owner } = page;
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const { list, asked, ask, note, quiet, busy, gone, change } = useOwnList<MethodBox, KeptMethod>({
    first: box, lang, doing: "method", title: "saved-title",
    reread: async () => { const now = await readMethods(owner!); return refused(now) ? null : now.value; },
  });
  const methods = list?.methods ?? [];
  // No way to add a card exists yet, with a company or without one. The page says why and draws no button that does nothing.
  const why = list?.company
    ? t("لا يمكن إضافة بطاقة من هذه الصفحة بعد.", "A card cannot be added from this page yet.")
    : t("لا توجد شركة دفع متصلة بسوقك بعد، لذلك لا يمكن حفظ أي بطاقة الآن.", "No payment company is connected to Souqak yet, so no card can be saved now.");

  const card = (method: KeptMethod, n: number) => {
    const brand = t(...brandWords[method.brand]), name = t("بطاقة ", "Card ") + (n + 1), old = isExpired(method.expires), off = busy === method.id || undefined;
    const spoken = `${name}${t("، ", ", ")}${brand} ${method.lastFour}`;
    return (
      <li className={css.card} key={method.id}>
        <div className={css.backdrop}>
          <div className={css.face} data-brand={method.brand}>
            <p className={css.brand}>{brand}</p>
            <div className={css.numbers}>
              <bdi dir="ltr"><span className="spoken">{t("تنتهي بالأرقام", "Ends in")} </span><span aria-hidden="true">•••• </span>{method.lastFour}</bdi>
              <span>{t("تاريخ انتهاء", "Expires")} <bdi dir="ltr">{shownExpiry(method.expires)}</bdi></span>
            </div>
          </div>
        </div>
        <div className={css.foot}>
          <div>
            <h3 id={"method-" + method.id} tabIndex={-1}>{name}</h3>
            <p>{brand}</p>
          </div>
          <div className={css.marks}>
            {old && <span className={css.chip} data-tone="bad">{t("منتهية", "Expired")}</span>}
            {method.isDefault && <span className={css.chip}>{t("افتراضية", "Default")}</span>}
            {!method.isDefault && !old && (
              <button type="button" className={css.press} aria-disabled={off} aria-label={t("تعيين كافتراضية: ", "Set as default: ") + spoken}
                onClick={() => change(method.id, () => changeMethod(owner!, method, "default"), "method-" + method.id, t("تغيّرت بطاقتك الافتراضية.", "Your default card has changed."))}>
                {t("تعيين كافتراضية", "Set as default")}</button>
            )}
            <button type="button" className={css.remove} aria-haspopup="dialog" aria-disabled={off} aria-label={t("حذف: ", "Delete: ") + spoken}
              onClick={() => { if (!busy) { quiet(); ask(method); } }}><Trash2 size={20} strokeWidth={1.5} aria-hidden="true" /></button>
          </div>
        </div>
      </li>
    );
  };

  return (
    <AccountFrame {...page} here="/account/payment" current="payment" gone={gone} title={t("طريقة الدفع", "Payment method")}
      intro={t("إدارة بطاقاتك المحفوظة والحسابات المرتبطة لتسهيل عملية الدفع", "Manage your saved cards and linked accounts to make payments easier.")}>
      <div className={css.body}>
        <div role="status">{note?.good && <p className={css.good}>{note.words}</p>}</div>
        <div role="alert">{note && !note.good && <p className={css.failed}>{note.words}</p>}</div>
        {!list ? (
          <div className={css.unread} role="alert"><p>{t("تعذّرت قراءة بطاقاتك الآن. لم يتغيّر شيء فيها.", "Your cards could not be read just now. Nothing about them has changed.")}</p>
            <button type="button" className={css.press} onClick={() => location.reload()}>{t("حاول مرة أخرى", "Try again")}</button></div>
        ) : <>
          <section aria-labelledby="saved-title">
            <h2 id="saved-title" tabIndex={-1}>{t("بطاقتك المحفوظة", "Your saved cards")} ({methods.length})</h2>
            <ul className={css.cards}>
              {methods.map(card)}
              <li className={css.none}><span className={css.sign}><CreditCard size={20} strokeWidth={1.5} aria-hidden="true" /></span><p>{why}</p></li>
            </ul>
          </section>
          <section className={css.others} aria-labelledby="others-title">
            <h2 id="others-title">{t("خيارات دفع أخرى", "Other payment options")}</h2>
            <ul className={css.cards}>
              {wallets.map(({ name, ar, en, Shape }) => (
                <li className={css.wallet} key={name}>
                  <div className={css.top}><span className={css.shape}><Shape size={28} strokeWidth={1.25} aria-hidden="true" /></span><span className={css.kind}>{t("محفظة إلكترونية", "Digital wallet")}</span></div>
                  <h3>{t(ar, en)}</h3>
                  <p>{t("غير مرتبطة بحسابك. الربط غير متاح بعد.", "Not linked to your account. Linking is not available yet.")}</p>
                </li>
              ))}
            </ul>
          </section>
        </>}
      </div>
      {asked && (
        <AccountQuestion title={<>{t("حذف البطاقة التي تنتهي بالأرقام ", "Delete the card ending in ")}<bdi dir="ltr">{asked.lastFour}</bdi>{t("؟", "?")}</>}
          text={t("تخرج من حسابك، ولا يُدفع بها أي طلب جديد.", "It leaves your account, and no new order is paid with it.")
            + (asked.isDefault && methods.length > 1 ? t(" بعدها تصير أحدث بطاقة لديك هي الافتراضية.", " After that your newest card becomes the default.") : "")}
          keep={t("الاحتفاظ بالبطاقة", "Keep the card")} act={busy ? t("جارٍ الحذف…", "Deleting…") : t("حذف البطاقة", "Delete card")}
          busy={!!busy} close={() => { if (!busy) ask(null); }}
          go={() => change(asked.id, () => changeMethod(owner!, asked, "remove"), "saved-title", t("حُذفت البطاقة من حسابك.", "The card is deleted from your account."))} />
      )}
    </AccountFrame>
  );
}
