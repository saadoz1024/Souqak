"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import type { VendorOrdersArtwork } from "./artwork";
import styles from "./orders.module.css";

const orders = Array.from({ length: 7 }, (_, index) => ({
  number: `DEMO-${1041 + index}`,
  customerIndex: index + 1,
  status: [0, 1, 2, 2, 1, 3, 2][index],
  amount: 240 + 30 * index,
  date: `${14 - index}/12/2026`,
}));
type Order = (typeof orders)[number];
type Language = "ar" | "en";
type Translate = (arabic: string, english: string) => string;

function customerName(order: Order, t: Translate) {
  return t(
    `عميل تجريبي ${order.customerIndex}`,
    `Demo customer ${order.customerIndex}`,
  );
}

function statusNames(t: Translate) {
  return [
    t("جديد", "New"),
    t("قيد التنفيذ", "In progress"),
    t("مكتمل", "Completed"),
    t("ملغى", "Cancelled"),
  ];
}

function Art({ src, name = "" }: { src: string; name?: string }) {
  return <img src={src} alt={name} draggable={false} />;
}

export function VendorPreviewChrome({
  art,
  t,
  language,
}: {
  art: Pick<VendorOrdersArtwork, "flag" | "logo" | "search" | "cart" | "bell">;
  t: Translate;
  language: Language;
}) {
  return (
    <header className={styles.masthead}>
      <div className={styles.utility}>
        <div>
          {t(
            "مول　　عضويتنا　　من نحن　　اتصل بنا　　اكواد خصم",
            "Mall　　Membership　　About us　　Contact us　　Discount codes",
          )}
        </div>
        <a
          className={styles.language}
          href={language === "ar" ? "?lang=en" : "?lang=ar"}
          lang={language === "ar" ? "en" : "ar"}
        >
          <Art src={art.flag} />
          {t("English", "العربية")}
        </a>
      </div>
      <div className={styles.navigation}>
        <div className={styles.brand}>
          <Art src={art.logo} name={t("سوقك", "Souqak")} />
        </div>
        <div className={styles.shopSearch}>
          <span>{t("جميع الفئات　⌄", "All categories　⌄")}</span>
          <Art src={art.search} />
          {t(
            "ابحث عن منتج أو علامة تجارية هنا",
            "Search for a product or brand",
          )}
        </div>
        <div className={styles.tools}>
          <span>
            <Art src={art.cart} />
            <b>0</b>
          </span>
          <span>
            <Art src={art.bell} />
            <b>0</b>
          </span>
          <span>
            <i className={styles.avatar} />
          </span>
        </div>
      </div>
    </header>
  );
}

const sidebarLinks = (t: Translate) =>
  [
    ["home", t("الرئيسية", "Home")],
    ["orders", t("الطلبات", "Orders")],
    ["catalog", t("المنتجات", "Products")],
    ["suppliers", t("الموردين", "Suppliers")],
    ["investment", t("الاستثمار", "Investment")],
    ["factories", t("المصانع", "Factories")],
    ["digital", t("المنتجات الرقمية", "Digital products")],
    ["side8", t("الفئات والسمات", "Categories and attributes")],
    ["side9", t("العملاء", "Customers")],
    ["side10", t("المحفظة", "Wallet")],
    ["side11", t("شراء من متاجر اخرى", "Shop other stores")],
    ["side12", t("إعدادات المتجر", "Store settings")],
  ] as const;

type SidebarIcon = ReturnType<typeof sidebarLinks>[number][0] | "logout";

export function VendorPreviewSidebar({
  art,
  t,
  active = "orders",
}: {
  art: Pick<VendorOrdersArtwork, SidebarIcon>;
  t: Translate;
  active?: "orders" | "side9";
}) {
  return (
    <aside
      className={styles.sidebar}
      aria-label={t("لوحة التحكم", "Dashboard")}
    >
      <h2>{t("لوحة التحكم", "Dashboard")}</h2>
      <div className={styles.sideMenu}>
        {sidebarLinks(t).map(([icon, label]) => (
          <div key={icon} aria-current={icon === active ? "page" : undefined}>
            <Art src={art[icon]} />
            {label}
            {icon === "orders" && (
              <span className={styles.sideCount}>{orders.length}</span>
            )}
          </div>
        ))}
        <div className={styles.signOut}>
          <Art src={art.logout} />
          {t("تسجيل الخروج", "Sign out")}
        </div>
      </div>
    </aside>
  );
}

function DetailSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.detailSection}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function OrderDrawer({
  order,
  art,
  onClose,
  t,
}: {
  order: Order;
  art: VendorOrdersArtwork;
  onClose: () => void;
  t: Translate;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const actionReason = useId();

  useLayoutEffect(() => {
    const element = modal.current;
    element?.showModal();
    dismiss.current?.focus({ preventScroll: true });
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={modal}
      className={styles.modal}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={styles.panel}
        tabIndex={0}
        role="region"
        aria-labelledby={heading}
      >
        <div className={styles.drawerHeader}>
          <div>
            <h2 id={heading}>
              {t("طلب ", "Order ")}
              <bdi>#{order.number}</bdi>
            </h2>
            <p>
              {t("تم إنشاء الطلب في ", "Order placed on ")}
              <bdi>{order.date}</bdi>
            </p>
          </div>
          <span className={styles.status} data-status={order.status}>
            {statusNames(t)[order.status]}
          </span>
          <button
            ref={dismiss}
            type="button"
            className={styles.dismiss}
            aria-label={t("إغلاق تفاصيل الطلب", "Close order details")}
            onClick={onClose}
          >
            <Art src={art.close} />
          </button>
        </div>
        <DetailSection title={t("معلومات العميل", "Customer information")}>
          <div className={styles.customerDetails}>
            <span className={styles.customerIcon}>
              <Art src={art.customer} />
            </span>
            <div>
              <strong>{customerName(order, t)}</strong>
              <p>
                <Art src={art.email} />
                {t("بريد تجريبي", "Sample email")}
              </p>
              <p>
                <Art src={art.customerDate} />
                <bdi>{order.date}</bdi>
              </p>
              <p>
                <Art src={art.location} />
                {t("العنوان التجريبي", "Sample address")}
              </p>
            </div>
          </div>
        </DetailSection>
        <DetailSection title={t("المنتجات (2)", "Products (2)")}>
          <div className={styles.products}>
            {Array.from({ length: 2 }, (_, index) => (
              <article key={index} className={styles.product}>
                <div className={styles.productImage}>
                  <Art src={art.product} name={t("سماعات رأس", "Headphones")} />
                </div>
                <div className={styles.itemInfo}>
                  <span>{t("أسود", "Black")}</span>
                  <strong>{t("سماعات رأس تجريبية", "Demo headphones")}</strong>
                  <div>
                    <b>
                      <bdi>{order.amount / 2} USD</bdi>
                    </b>
                    <span>{t("الكمية: ١", "Qty: 1")}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </DetailSection>
        <DetailSection title={t("ملخص الطلب", "Order summary")}>
          <dl className={styles.summary}>
            <div>
              <dt>{t("المجموع الفرعي", "Subtotal")}</dt>
              <dd>
                <bdi>{order.amount} USD</bdi>
              </dd>
            </div>
            <div>
              <dt>{t("الخصم", "Discount")}</dt>
              <dd>{t("٠ دولار", "0 USD")}</dd>
            </div>
            <div>
              <dt>{t("الشحن", "Shipping")}</dt>
              <dd>{t("٢٠ دولار", "20 USD")}</dd>
            </div>
            <div>
              <dt>{t("الإجمالي المقدر", "Estimated total")}</dt>
              <dd>
                <bdi>{order.amount + 20} USD</bdi>
              </dd>
            </div>
          </dl>
        </DetailSection>
        <DetailSection title={t("طريقة الدفع", "Payment method")}>
          <div className={styles.payment}>
            <span>
              <Art src={art.payment} />
            </span>
            <div>
              <strong>{t("بطاقة تجريبية", "Demo card")}</strong>
              <p dir="ltr">•••• 0000</p>
            </div>
          </div>
        </DetailSection>
        <div className={styles.actions}>
          <button type="button" disabled aria-describedby={actionReason}>
            {t("تأكيد", "Confirm")}
          </button>
          <button type="button" disabled aria-describedby={actionReason}>
            {t("تغيير الحالة　⌄", "Change status　⌄")}
          </button>
          <button type="button" disabled aria-describedby={actionReason}>
            {t("رفض الطلب", "Reject order")}
          </button>
          <p id={actionReason} className={styles.actionReason}>
            {t(
              "يعرض هذا العرض التجريبي تفاصيل الطلب فقط.",
              "This demo only shows order details.",
            )}
          </p>
        </div>
      </div>
    </dialog>
  );
}

const columns = (t: Translate) =>
  [
    ["number", t("رقم الطلب", "Order number")],
    ["customer", t("العميل", "Customer")],
    ["price", t("السعر", "Price")],
    ["discount", t("كود الخصم", "Discount code")],
    ["net", t("السعر بعد الخصم", "Price after discount")],
    ["status", t("الحالة", "Status")],
    ["date", t("تاريخ الطلب", "Order date")],
    ["actions", t("الإجراءات", "Actions")],
  ] as const;

export function VendorOrdersSource({
  artwork,
  language,
}: {
  artwork: VendorOrdersArtwork;
  language: Language;
}) {
  const t: Translate = (arabic, english) =>
    language === "ar" ? arabic : english;
  const statusLabels = statusNames(t);
  const [order, setOrder] = useState<Order | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const lastOpenedOrder = useRef<Order>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const direction = language === "ar" ? "rtl" : "ltr";
  const activeColumns = columns(t).filter(
    ([key]) => !order || (key !== "price" && key !== "net"),
  );
  const visibleOrders = orders.filter(
    (item) =>
      (!filter || item.status === Number(filter)) &&
      `${item.number} ${customerName(item, t)}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  useLayoutEffect(() => {
    const html = document.documentElement;
    const previous = { lang: html.lang, dir: html.dir };
    html.lang = language;
    html.dir = direction;
    return () => {
      Object.assign(html, previous);
    };
  }, [language, direction]);

  useEffect(() => {
    function followHistory(event: PopStateEvent) {
      const nextOrder = event.state?.vendorOrdersDrawer
        ? lastOpenedOrder.current
        : null;
      setOrder(nextOrder);
      if (!nextOrder)
        requestAnimationFrame(() => {
          const target = trigger.current?.isConnected
            ? trigger.current
            : search.current;
          target?.focus({ preventScroll: true });
        });
    }

    // Reload always starts at the list, even on a previous drawer history entry.
    if (window.history.state?.vendorOrdersDrawer) {
      window.history.replaceState(
        { ...window.history.state, vendorOrdersDrawer: false },
        "",
      );
    }
    window.addEventListener("popstate", followHistory);
    return () => window.removeEventListener("popstate", followHistory);
  }, []);

  function open(event: MouseEvent<HTMLButtonElement>, item: Order) {
    trigger.current = event.currentTarget;
    lastOpenedOrder.current = item;
    window.history.pushState(
      { ...window.history.state, vendorOrdersDrawer: true },
      "",
    );
    setOrder(item);
  }

  function close() {
    window.history.back();
  }

  return (
    <div
      className={styles.root}
      dir={direction}
      lang={language}
      data-drawer={Boolean(order)}
    >
      <VendorPreviewChrome art={artwork} t={t} language={language} />
      <div className={styles.layout}>
        <VendorPreviewSidebar art={artwork} t={t} />
        <main className={styles.main}>
          <header className={styles.intro}>
            <h1>{t("الطلبات", "Orders")}</h1>
            <p>
              {t(
                "إدارة ومتابعة جميع طلباتك من مكان واحد",
                "Manage and track your orders in one place",
              )}
            </p>
          </header>
          <div className={styles.metrics}>
            {(
              [
                [
                  t("الطلبات الجديدة", "New orders"),
                  artwork.basket,
                  artwork.metricNew,
                  0,
                ],
                [
                  t("الطلبات المكتملة", "Completed orders"),
                  artwork.complete,
                  artwork.metricDone,
                  2,
                ],
                [
                  t("قيد التنفيذ", "In progress"),
                  artwork.truck,
                  artwork.metricTransit,
                  1,
                ],
              ] as const
            ).map(([label, src, icon, status]) => (
              <div className={styles.metric} key={label}>
                <div className={styles.metricWatermark}>
                  <Art src={src} />
                </div>
                <div className={styles.metricCaption}>
                  <Art src={icon} />
                  <div>
                    <span>{label}</span>
                    <strong>
                      {orders.filter((item) => item.status === status).length}
                    </strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className={styles.filters}>
            <label className={styles.query}>
              <Art src={artwork.search} />
              <input
                ref={search}
                aria-label={t(
                  "ابحث برقم الطلب أو اسم العميل",
                  "Search by order number or customer",
                )}
                placeholder={t(
                  "ابحث برقم الطلب أو اسم العميل...",
                  "Search by order number or customer…",
                )}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              aria-label={t("حالة الطلب", "Order status")}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="">{t("كل الطلبات", "All orders")}</option>
              {statusLabels.map((label, index) => (
                <option key={label} value={index}>
                  {label}
                </option>
              ))}
            </select>
            <label className={styles.period}>
              <Art src={artwork.calendar} />
              <select aria-label={t("الفترة", "Period")} disabled>
                <option>{t("كل الفترات", "All periods")}</option>
              </select>
            </label>
          </div>
          <div
            className={styles.tabs}
            role="group"
            aria-label={t("حالات الطلب", "Order statuses")}
          >
            {statusLabels.map((label, index) => (
              <button
                type="button"
                key={label}
                aria-pressed={filter === String(index)}
                onClick={() =>
                  setFilter(filter === String(index) ? "" : String(index))
                }
              >
                {label}
                <span>
                  {orders.filter((item) => item.status === index).length}
                </span>
              </button>
            ))}
          </div>
          <table
            role="table"
            className={styles.table}
            aria-label={t("قائمة الطلبات", "Order list")}
          >
            <colgroup>
              {activeColumns.map(([key]) => (
                <col key={key} className={styles[key]} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {activeColumns.map(([key, label]) => (
                  <th scope="col" key={key}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {visibleOrders.map((item) => {
                const cells: Record<
                  (typeof activeColumns)[number][0],
                  ReactNode
                > = {
                  number: <bdi>#{item.number}</bdi>,
                  customer: (
                    <span className={styles.person}>
                      <span className={styles.avatar} />
                      {customerName(item, t)}
                    </span>
                  ),
                  price: <bdi>{item.amount} USD</bdi>,
                  discount: "—",
                  net: <bdi>{item.amount} USD</bdi>,
                  status: (
                    <span className={styles.status} data-status={item.status}>
                      {statusLabels[item.status]}
                    </span>
                  ),
                  date: <bdi>{item.date}</bdi>,
                  actions: (
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        aria-label={t(
                          `عرض الطلب ${item.number}`,
                          `View order ${item.number}`,
                        )}
                        aria-haspopup="dialog"
                        onClick={(event) => open(event, item)}
                      >
                        <Art src={artwork.view} />
                      </button>
                      <button
                        type="button"
                        aria-label={t(
                          "المزيد من إجراءات الطلب",
                          "More order actions",
                        )}
                        disabled
                      >
                        <Art src={artwork.more} />
                      </button>
                    </div>
                  ),
                };
                return (
                  <tr role="row" key={item.number}>
                    {activeColumns.map(([key, label]) => (
                      <td role="cell" key={key} data-label={label}>
                        {cells[key]}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {visibleOrders.length === 0 && (
                <tr role="row">
                  <td role="cell" colSpan={activeColumns.length}>
                    {t("لا توجد طلبات مطابقة", "No matching orders")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <footer className={styles.pagination}>
            <span>
              {t(
                `عرض ${visibleOrders.length} من ${orders.length} طلبات`,
                `Showing ${visibleOrders.length} of ${orders.length} orders`,
              )}
            </span>
            <div aria-label={t("ترقيم الصفحات", "Pagination")}>
              <button type="button" disabled>
                {t("السابق", "Previous")}
              </button>
              <span aria-current="page">{t("١", "1")}</span>
              <button type="button" disabled>
                {t("التالي", "Next")}
              </button>
            </div>
            <label>
              {t("عرض　", "Show　")}
              <select disabled>
                <option>{t("١٠", "10")}</option>
              </select>
            </label>
          </footer>
        </main>
      </div>
      {order && (
        <OrderDrawer order={order} art={artwork} onClose={close} t={t} />
      )}
    </div>
  );
}
