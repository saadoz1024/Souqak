import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import styles from "../../../../components/dashboards/vendor-home.module.css";
import type { Locale } from "../../../../lib/catalog";
import { permits, shopperPermits } from "../../../../lib/membership";
import { localAgreementReview } from "../../../../lib/server/local-agreement-review";
import { localProductReview } from "../../../../lib/server/local-product-review";
import { localTaxonomyPreview } from "../../../../lib/server/local-taxonomy-preview";
import { messagesOpen } from "../../../../lib/server/messages";
import { countNotices } from "../../../../lib/server/notifications";
import { findStoreOrders } from "../../../../lib/server/orders";
import { accountHeader, accounts, type Business, type Member } from "../../../../lib/server/request";
import { maySaveVendorThreshold, readVendorThreshold } from "../../../../lib/server/vendor-stock";
import { walletReadRight } from "../../../../lib/server/vendor-wallet";
import { FactoryAccess, FactoryAccessStatus, FactoryLoadRetry, FactoryProtected } from "./factory-protected-request";
import { ConfirmVendorBusinessChoice, VendorBusinessChoiceLink } from "./vendor-business-choice";
import { VendorFrameB, type VendorFrameLinks } from "./vendor-frame-b";
import { KeepTyped } from "./vendor-keep-typed";
import { VendorProductReviewAccess } from "./vendor-product-review-access";
import page from "./vendor-notifications.module.css";
import products from "./vendor-products.module.css";
import { vendorPages } from "./vendor-pages";
import type { VendorTab } from "./vendor-tabs";

// What every stored page of the vendor home shares: the navigation, sign-in, the choice of a store, and the rights.
export type VendorQuery = Record<string, string | string[] | undefined>;
type Access = "allowed" | "ended" | "failed";
export type VendorPage =
  /** `view` says why nothing else is shown. Return it as it is. */
  | { open: false; view: ReactNode }
  | {
    open: true;
    store: string;
    /** Its name in both languages, and what the person may do there. */
    business: Business;
    member: Member;
    choiceSession: string;
    /** The page in its frame, under the name of the store. It is hidden while the session is checked again, which
     * keeps what was typed, and gone when the session or a right has ended. */
    show: (content: ReactNode, headingAction?: ReactNode) => ReactNode;
    /** The same without the name, for a form that has to keep what was typed. It uses FactoryProtected itself. */
    showForm: (content: ReactNode, heading?: ReactNode) => ReactNode;
    failed: () => ReactNode;
    /** A refusal, with this page's own words if it has any. It stands outside the check of the session, which would load a
     * page without the right again and again. */
    denied: (why?: string) => ReactNode;
  };

/** The rights behind the order and product lists of the vendor home. As in lib/demo-policy.ts, one that is missing
 * refuses the whole home. The right behind the third list, the notices, belongs to every account (lib/membership.ts). */
const required = ["vendor.order.read", "vendor.catalog.read"];
const hasRights = ({ active, permissions }: Business, rights: readonly string[]) =>
  active && rights.every(name => permissions.includes(name));
const rightsIn = ({ permissions }: Business) => [...permissions].sort().join();
const storeId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const sessionBinding = (cookie: string) => createHash("sha256").update("vendor-home\0").update(cookie).digest("hex");

export const vendorLang = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

/** The store in the address, or nothing. Only openVendorPage() decides whether the person may see it. */
export const storeOf = ({ store }: VendorQuery) => typeof store === "string" && storeId.test(store) ? store : "";

/** Whether the vendor home may link to its stored pages for the person who is signed in. */
export async function canOpenVendorPages() {
  if (!process.env.SOUQAK_DATABASE_URL) return false;
  try {
    const running = await accounts();
    const businesses = await running?.who.businesses(await headers());
    return businesses?.some(business => hasRights(business, required)) ?? false;
  } catch {
    console.error("The vendor home could not check the links to its stored pages.");
    return false;
  }
}

/** Asks who is here and for which store, before anything of the store is read. */
export async function openVendorPage({
  query, lang, tab, title, failure, here, stock = false, sameRights = false, extraRights = [], contentClassName, productReview = false,
}: {
  query: VendorQuery;
  lang: Locale;
  tab: VendorTab | "preferences";
  title: string;
  /** What to say when the page could not be loaded. */
  failure: string;
  /** This page's own address for a store, with everything the person chose. Sign-in comes back to it. */
  here: (store: string) => string;
  /** The page shows stock numbers. Their own right, and the right to change them, are then checked again with the session. */
  stock?: boolean;
  /** The page holds something that ends with any change of the person's rights in the store. It is then loaded again. */
  sameRights?: boolean;
  extraRights?: readonly string[];
  contentClassName?: string;
  productReview?: boolean;
}): Promise<VendorPage> {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const store = storeOf(query);
  const layoutB = tab === "products" || tab === "notifications" || tab === "wallet" || tab === "categories";
  const tabRights = tab === "wallet" ? [walletReadRight]
    : tab === "categories" ? ["vendor.taxonomy.read"] : required;
  const rights = [...tabRights, ...extraRights];
  // Only a store whose messages the person may read. Without one, Messages finds the right store itself.
  let writes = false;
  let walletVisible = false;
  let quotesVisible = false;
  let choiceSession: string | undefined;
  const body = (content: ReactNode, heading?: ReactNode) => <div className={`${styles.home} ${page.page}${tab === "products" ? " " + products.productsPage : ""}`} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
    {heading ?? <h1>{title}</h1>}
    {content}
  </div>;
  const frame = (content: ReactNode) => layoutB
    ? <VendorFrameB lang={lang} title={title} productReview={productReview}>{body(content)}</VendorFrameB>
    : <main className="overview">
    <title>{`${title} | ${t("سوقك", "Souqak")}`}</title>
    <div className={`${styles.home} ${page.page}`} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <nav className={page.links} aria-label={t("التنقل في لوحة التاجر", "Vendor dashboard navigation")}>
        {links(store, walletVisible).map(({ key, href, ar, en }) =>
          <a key={key} href={href} aria-current={key === tab ? "page" : undefined}>{t(ar, en)}</a>)}
        <a href={`/vendor/conversations?lang=${lang}${writes ? "&store=" + store : ""}`}>{t("الرسائل", "Messages")}</a>
        {quotesVisible && <a href={"/vendor/quotes?" + new URLSearchParams({ store })}>{t("عروض الأسعار", "Quotes")}</a>}
      </nav>
      {contentClassName ? <div className={contentClassName}><h1>{title}</h1>{content}</div>
        : <><h1>{title}</h1>{content}</>}
    </div>
  </main>;
  const problem = (message: string, retry = false) => frame(<div className={styles.empty}>
    {!productReview && choiceSession && <ConfirmVendorBusinessChoice session={choiceSession} store={null} />}
    <p role="alert">{message}</p>
    {retry && <FactoryLoadRetry lang={lang} />}
  </div>);
  const failed = () => problem(failure, true);
  const denied = (why = t("لا يمكنك عرض هذه اللوحة.", "You can’t view this dashboard.")) => problem(why);
  const closed = (view: ReactNode): VendorPage => ({ open: false, view });
  const jar = await cookies();
  const signIn = () => redirect("/sign-in?next=" + encodeURIComponent(here(store)) +
    (jar.getAll().some(({ name }) => name.startsWith("souqak-session")) ? "&ended=1" : ""));

  const sent = await headers();
  const running = await accounts().catch(() => undefined);
  if (!running) return closed(failed());
  if (query.store !== undefined && !store) return closed(denied());
  const businesses = await running.who.businesses(sent).catch(() => undefined);
  if (businesses === undefined) return closed(failed());
  const signed = running.cookie.read(sent);
  if (businesses === null || !signed) return signIn();
  const choiceSessionId = createHash("sha256").update("vendor-product-choice\0").update(signed).digest("hex");
  choiceSession = choiceSessionId;
  const choices = businesses.filter(business => hasRights(business, rights));
  const from = choices.find(({ id }) => id === query.from)?.id;
  if (!store && choices.length > 1) return closed(frame(<section className={styles.panel}>
    <h2>{t("اختر المتجر", "Choose a store")}</h2>
    <ul className={page.list}>{choices.map(({ id, name }) => <li key={id}>
      <VendorBusinessChoiceLink className={page.open} href={here(id)} session={choiceSessionId} from={from} store={id}>
        <bdi>{name[lang]}</bdi>
      </VendorBusinessChoiceLink>
    </li>)}</ul>
  </section>));
  const business = store ? choices.find(({ id }) => id === store) : choices[0];
  if (!business) return closed(denied());
  if (!store) redirect(here(business.id));
  writes = business.permissions.includes("business.message.read");
  walletVisible = business.permissions.includes(walletReadRight);
  quotesVisible = localAgreementReview(sent) && business.permissions.includes("vendor.quote.read");

  const member = await running.who.member(sent, business.id).catch(() => undefined);
  if (member === undefined) return closed(failed());
  if (member === null) return signIn();
  if (!rights.every(name => permits({ userId: member.accountId, merchantId: store }, member.memberships, name, store))) {
    return closed(denied());
  }
  const openedFor = member.accountId, maySave = maySaveVendorThreshold(member);
  const binding = sessionBinding(signed), openedWith = rightsIn(business);
  const principal = productReview ? await running.authFor(sent).resolve(signed).catch(() => undefined) : undefined;
  if (productReview && principal === undefined) return closed(failed());
  if (productReview && principal?.accountId !== openedFor) return signIn();
  const reviewExpiresAt = principal?.expiresAt;
  async function verifyAccess(): Promise<Access> {
    "use server";
    try {
      const now = await accounts();
      if (!now) return "failed";
      const incoming = new Headers(await headers());
      if (productReview && !localProductReview(incoming)) return "ended";
      const presented = now.cookie.read(incoming);
      if (!presented || sessionBinding(presented) !== binding) return "ended";
      incoming.set(accountHeader, openedFor);
      const held = await now.who.businesses(incoming);
      const current = held?.find(item => item.id === store && hasRights(item, rights));
      if (!current || ((sameRights || layoutB) && rightsIn(current) !== openedWith)) return "ended";
      if (!stock) return "allowed";
      const reader = await now.who.member(incoming, store);
      // Loaded again when the right to change came or went, so that the page never offers what is refused.
      if (!reader || maySaveVendorThreshold(reader) !== maySave) return "ended";
      const read = await readVendorThreshold(reader);
      return read.ok ? "allowed" : read.code === "denied" ? "ended" : "failed";
    } catch {
      return "failed";
    }
  }

  const showForm = (content: ReactNode, heading?: ReactNode) => {
    const confirm = productReview ? null
      : <FactoryProtected><ConfirmVendorBusinessChoice session={choiceSessionId} store={store} /></FactoryProtected>;
    if (!layoutB) return frame(<FactoryAccess lang={lang} verifyAction={verifyAccess}>{confirm}{content}</FactoryAccess>);
    const dashboard = <VendorPageFrameB lang={lang} title={title} current={tab} member={member} productReview={productReview}
        chooseStore={choices.length > 1
          ? tab === "categories" ? here("") + "&from=" + store : `/vendor/home?tab=${tab}&from=${store}`
          : undefined}>
        {body(<>{!productReview && <FactoryAccessStatus lang={lang} />}{confirm}{content}</>, heading)}
      </VendorPageFrameB>;
    return reviewExpiresAt !== undefined
      ? <VendorProductReviewAccess key={choiceSessionId + ":" + store} lang={lang}
          verifyAction={verifyAccess} expiresAt={reviewExpiresAt}>{dashboard}</VendorProductReviewAccess>
      : <FactoryAccess lang={lang} verifyAction={verifyAccess} status={false}>{dashboard}</FactoryAccess>;
  };
  const caption = <p className={tab === "products" ? `${styles.caption} ${products.storeCaption}` : styles.caption}>
    {tab === "products" && <span className={products.storePrefix}>{t("منتجات متجر", "Products for")}{" "}</span>}
    <bdi>{business.name[lang]}</bdi>
  </p>;
  return {
    open: true, store, business, member, choiceSession: choiceSessionId, failed, denied, showForm,
    show: (content, headingAction) => {
      if (!headingAction) return showForm(<KeepTyped>{caption}{content}</KeepTyped>);
      return showForm(<KeepTyped>{content}</KeepTyped>, <header className={products.reviewHeading}>
        <div>
          <h1>{title}</h1>
          <FactoryProtected>{caption}</FactoryProtected>
        </div>
        <FactoryProtected>{headingAction}</FactoryProtected>
      </header>);
    },
  };
}

/** A page that is not built yet has no link. */
function links(store: string, walletVisible: boolean) {
  const pages = vendorPages();
  const at = (tab: string, more = "") => `/vendor/home?tab=${tab}${store && "&store=" + store}${more}`;
  const places: { key: VendorTab | "preferences"; href: string; ar: string; en: string }[] = [
    { key: "home", href: pages.home ? at("home") : "/vendor/home", ar: "نظرة عامة", en: "Overview" },
    { key: "orders", href: at("orders"), ar: "الطلبات", en: "Orders" },
    { key: "products", href: at("products"), ar: "المنتجات", en: "Products" },
    { key: "stock", href: at("stock"), ar: "المخزون", en: "Stock" },
    { key: "suppliers", href: at("suppliers"), ar: "المورّدون", en: "Suppliers" },
    { key: "wallet", href: at("wallet"), ar: "المحفظة", en: "Wallet" },
    { key: "notifications", href: at("notifications"), ar: "الإشعارات", en: "Notifications" },
    { key: "preferences", href: at("notifications", "&view=settings"), ar: "تفضيلات الإشعارات", en: "Notification preferences" },
    { key: "settings", href: at("settings"), ar: "إعدادات المتجر", en: "Store settings" },
  ];
  return places.filter(({ key }) => (key !== "wallet" || walletVisible)
    && (key === "home" || key === "preferences" || pages[key]));
}

async function VendorPageFrameB({ lang, title, current, member, chooseStore, children, productReview }: {
  lang: Locale;
  title: string;
  current: "products" | "notifications" | "wallet" | "categories";
  member: Member;
  chooseStore?: string;
  productReview: boolean;
  children: ReactNode;
}) {
  const store = member.merchantId;
  const linksForStore: VendorFrameLinks = {};
  const may = (right: string) => permits({ userId: member.accountId, merchantId: store }, member.memberships, right, store);
  const walletVisible = may(walletReadRight);
  const mayOpenStoredPages = required.every(may);
  for (const { key, href } of links(store, walletVisible)) {
    if (key === "preferences") continue;
    // The notification bell and Wallet have their own visibility checks.
    if (key === "notifications" || key === "wallet" || mayOpenStoredPages) linksForStore[key] = href;
  }
  if (localTaxonomyPreview(await headers()) && may("vendor.taxonomy.read")) {
    linksForStore.categories = `/vendor/home?${new URLSearchParams({ tab: "categories", store, lang })}`;
  }
  const mayMessage = messagesOpen(process.env) && may("business.message.read");
  if (mayMessage) linksForStore.messages = `/vendor/conversations?${new URLSearchParams({ lang, store })}`;

  const mayReadNotices = shopperPermits(member.accountId, "shopper.notification.read");
  if (!mayReadNotices) delete linksForStore.notifications;

  const [orders, notices] = await Promise.all([
    !productReview && linksForStore.orders ? findStoreOrders(member, { status: "new", size: "1" }).catch(() => undefined) : undefined,
    !productReview && mayReadNotices ? countNotices(member).catch(() => undefined) : undefined,
  ]);
  const checked = (value: number | undefined) => value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  return <VendorFrameB lang={lang} title={title} current={current} links={linksForStore} chooseStore={chooseStore} productReview={productReview}
    counts={{ orders: checked(orders?.ok ? orders.value.counts.new : undefined),
      notices: checked(notices?.ok ? notices.value.unread : undefined) }}>{children}</VendorFrameB>;
}
