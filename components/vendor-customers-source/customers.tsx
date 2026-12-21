"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  VendorPreviewChrome,
  VendorPreviewSidebar,
} from "../vendor-orders-source/orders";
import shell from "../vendor-orders-source/orders.module.css";
import type { CustomerArtwork } from "./artwork";
import styles from "./customers.module.css";

type Language = "ar" | "en";
type Translate = (ar: string, en: string) => string;

const customers = Array.from({ length: 7 }, (_, index) => ({
  number: index + 1,
  active: [false, false, true, true, false, true, true][index],
  city: index % 2,
  newThisMonth: index < 3,
  orders: 3 + index,
  spent: (3 + index) * (120 + index * 20),
  date: `${14 - index}/12/2026`,
}));

type Customer = (typeof customers)[number];

const customerName = (customer: Customer, t: Translate) =>
  t(`عميل تجريبي ${customer.number}`, `Demo customer ${customer.number}`);
const customerEmail = (customer: Customer) =>
  `customer-${customer.number}@example.invalid`;
const customerCity = (customer: Customer, t: Translate) =>
  customer.city === 0
    ? t("مدينة تجريبية أ", "Sample city A")
    : t("مدينة تجريبية ب", "Sample city B");

function CustomerStatus({ customer, t }: { customer: Customer; t: Translate }) {
  return (
    <span className={styles.badge} data-active={customer.active}>
      {customer.active ? t("نشط", "Active") : t("غير نشط", "Inactive")}
    </span>
  );
}

function Icon({ src }: { src: string }) {
  return <img src={src} alt="" />;
}

function CustomerDrawer({
  art,
  t,
  onClose,
}: {
  art: CustomerArtwork;
  t: Translate;
  onClose: () => void;
}) {
  const customer = customers[2];
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    close.current?.focus({ preventScroll: true });
    return () => modal?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`${shell.modal} ${styles.modal}`}
      aria-labelledby="customer-details-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        className={`${shell.panel} ${styles.panel}`}
        role="region"
        aria-labelledby="customer-details-title"
        tabIndex={0}
      >
        <div className={styles.drawerHeader}>
          <h2 id="customer-details-title">
            {t("تفاصيل العميل", "Customer details")}
          </h2>
          <CustomerStatus customer={customer} t={t} />
          <button
            ref={close}
            type="button"
            className={shell.dismiss}
            aria-label={t("إغلاق تفاصيل العميل", "Close customer details")}
            onClick={onClose}
          >
            <Icon src={art.close} />
          </button>
        </div>
        <section
          className={styles.profile}
          aria-label={t("ملف العميل", "Customer profile")}
        >
          <div className={styles.identity}>
            <span className={styles.avatar} aria-hidden="true">
              {customer.number}
            </span>
            <div>
              <strong>{customerName(customer, t)}</strong>
              <p>
                <bdi>{customerEmail(customer)}</bdi>
              </p>
              <p>{customerCity(customer, t)}</p>
            </div>
          </div>
          <dl className={styles.stats}>
            <div>
              <dt>{t("آخر طلب", "Last order")}</dt>
              <dd>
                <bdi>{customer.date}</bdi>
              </dd>
            </div>
            <div>
              <dt>{t("عدد الطلبات", "Order count")}</dt>
              <dd>{customer.orders}</dd>
            </div>
            <div>
              <dt>{t("إجمالي الإنفاق", "Total spend")}</dt>
              <dd>
                {customer.spent} {t("ر.س", "SAR")}
              </dd>
            </div>
          </dl>
        </section>
        <section
          className={styles.recent}
          aria-labelledby="recent-customer-orders"
        >
          <h3 id="recent-customer-orders">
            {t("الطلبات الأخيرة", "Recent orders")}
          </h3>
          <ul>
            {[
              t("مكتمل", "Completed"),
              t("قيد التنفيذ", "In progress"),
              t("ملغى", "Cancelled"),
            ].map((status, index) => (
              <li key={status}>
                <div>
                  <strong>
                    <bdi>DEMO-{1041 + index}</bdi>
                  </strong>
                  <p>
                    <bdi>{12 - index}/12/2026</bdi>
                  </p>
                </div>
                <span className={styles.badge} data-active={index === 0}>
                  {status}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" disabled aria-describedby="drawer-read-only">
            {t("عرض كل الطلبات", "View all orders")}
          </button>
        </section>
        <div className={styles.drawerActions}>
          <button type="button" disabled aria-describedby="drawer-read-only">
            {t("تواصل مع العميل", "Contact customer")}
          </button>
          <button type="button" disabled aria-describedby="drawer-read-only">
            {t("حظر العميل", "Block customer")}
          </button>
          <p id="drawer-read-only">
            {t("هذه المعاينة للقراءة فقط.", "This preview is read-only.")}
          </p>
        </div>
      </div>
    </dialog>
  );
}

export function VendorCustomers({
  art,
  language,
  drawerReview,
}: {
  art: CustomerArtwork;
  language: Language;
  drawerReview: boolean;
}) {
  const t: Translate = (ar, en) => (language === "ar" ? ar : en);
  const [drawer, setDrawer] = useState(drawerReview);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [city, setCity] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const activeCount = customers.filter((customer) => customer.active).length;
  const needle = query.trim().toLowerCase();
  const visible = customers.filter(
    (customer) =>
      (status === "" || status === String(customer.active)) &&
      (city === "" || city === String(customer.city)) &&
      (customerName(customer, t).toLowerCase().includes(needle) ||
        customerEmail(customer).includes(needle)),
  );
  const columns = [
    t("العميل", "Customer"),
    t("الطلبات", "Orders"),
    t("إجمالي الإنفاق", "Total spend"),
    t("آخر طلب", "Last order"),
    t("الحالة", "Status"),
    t("الإجراءات", "Actions"),
  ];

  useLayoutEffect(() => {
    if (drawerReview && !drawer) title.current?.focus({ preventScroll: true });
  }, [drawerReview, drawer]);

  function closeReview() {
    window.history.replaceState(
      null,
      "",
      language === "en" ? "?lang=en" : "/vendor/customers",
    );
    setDrawer(false);
  }

  return (
    <div
      className={`${shell.root} ${styles.root}`}
      dir={language === "ar" ? "rtl" : "ltr"}
      lang={language}
    >
      <VendorPreviewChrome art={art} t={t} language={language} />
      <div className={shell.layout}>
        <VendorPreviewSidebar art={art} t={t} active="side9" />
        <main className={`${shell.main} ${styles.main}`}>
          <div className={styles.intro}>
            <div>
              <h1 ref={title} tabIndex={-1}>
                {t("العملاء", "Customers")}
              </h1>
              <p>
                {t("إدارة ومتابعة عملائك", "Manage and track your customers")}
              </p>
            </div>
            <button
              type="button"
              disabled
              aria-describedby="customer-preview-note"
            >
              {t("إضافة عميل", "Add customer")}
            </button>
          </div>
          <ul className={styles.metrics}>
            {[
              {
                name: t("متوسط عدد الطلبات", "Average orders"),
                value:
                  customers.reduce(
                    (sum, customer) => sum + customer.orders,
                    0,
                  ) / customers.length,
                icon: art.average,
              },
              {
                name: t("عملاء جدد (هذا الشهر)", "New customers (this month)"),
                value: customers.filter((customer) => customer.newThisMonth)
                  .length,
                icon: art.newCustomer,
              },
              {
                name: t("عملاء نشطون", "Active customers"),
                value: activeCount,
                icon: art.active,
                watermark: art.activeWatermark,
              },
              {
                name: t("إجمالي العملاء", "Total customers"),
                value: customers.length,
                icon: art.total,
                watermark: art.totalWatermark,
              },
            ].map(({ name, value, icon, watermark }) => (
              <li key={name}>
                {watermark && (
                  <span className={styles.watermark}>
                    <Icon src={watermark} />
                  </span>
                )}
                <div className={styles.metricCaption}>
                  <Icon src={icon} />
                  <div>
                    <p>{name}</p>
                    <strong>{value}</strong>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className={styles.filters}>
            <input
              type="search"
              aria-label={t("بحث عن عميل", "Search customers")}
              placeholder={t(
                "ابحث بالاسم أو البريد الإلكتروني",
                "Search by name or email",
              )}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <label>
              <span id="customer-city">{t("المدينة", "City")}</span>
              <select
                aria-labelledby="customer-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
              >
                <option value="">{t("الكل", "All")}</option>
                <option value="0">
                  {t("مدينة تجريبية أ", "Sample city A")}
                </option>
                <option value="1">
                  {t("مدينة تجريبية ب", "Sample city B")}
                </option>
              </select>
            </label>
            <label>
              <span id="customer-status">{t("الحالة", "Status")}</span>
              <select
                aria-labelledby="customer-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="">{t("الكل", "All")}</option>
                <option value="true">{t("نشط", "Active")}</option>
                <option value="false">{t("غير نشط", "Inactive")}</option>
              </select>
            </label>
            <button
              type="button"
              disabled
              aria-describedby="customer-preview-note"
            >
              {t("تصدير", "Export")}
            </button>
          </div>
          <div className={styles.tableBlock}>
            <div className={styles.statusSummary}>
              <span>
                {t("الكل", "All")} {customers.length}
              </span>
              <span>
                {t("نشط", "Active")} {activeCount}
              </span>
              <span>
                {t("غير نشط", "Inactive")} {customers.length - activeCount}
              </span>
            </div>
            <table
              className={styles.table}
              role="table"
              aria-label={t("قائمة العملاء التجريبية", "Demo customer list")}
            >
              <thead role="rowgroup">
                <tr role="row">
                  {columns.map((label) => (
                    <th key={label} role="columnheader" scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {visible.map((customer) => (
                  <tr key={customer.number} role="row">
                    {[
                      <div key="name" className={styles.identity}>
                        <span className={styles.avatar} aria-hidden="true">
                          {customer.number}
                        </span>
                        <div>
                          <strong>{customerName(customer, t)}</strong>
                          <p>
                            <bdi>{customerEmail(customer)}</bdi>
                          </p>
                        </div>
                      </div>,
                      customer.orders,
                      `${customer.spent} ${t("ر.س", "SAR")}`,
                      <bdi key="date">{customer.date}</bdi>,
                      <CustomerStatus key="status" customer={customer} t={t} />,
                      <div key="actions" className={styles.rowActions}>
                        {[
                          [art.mail, t("تواصل مع العميل", "Contact customer")],
                          [
                            art.view,
                            t("عرض تفاصيل العميل", "View customer details"),
                          ],
                          [
                            art.more,
                            t("إجراءات أخرى", "More customer actions"),
                          ],
                        ].map(([icon, label]) => (
                          <button
                            key={label}
                            type="button"
                            disabled
                            aria-label={label}
                            aria-describedby="customer-preview-note"
                          >
                            <Icon src={icon} />
                          </button>
                        ))}
                      </div>,
                    ].map((cell, index) => (
                      <td
                        key={columns[index]}
                        role="cell"
                        data-label={columns[index]}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length === 0 && (
              <p className={styles.empty} role="status">
                {t("لا توجد نتائج مطابقة", "No matching customers")}
              </p>
            )}
          </div>
          <footer className={styles.footer}>
            <span>
              {t(
                `عرض ${visible.length} من ${customers.length}`,
                `Showing ${visible.length} of ${customers.length}`,
              )}
            </span>
            <p id="customer-preview-note">
              {t(
                "سجلات وهمية للمعاينة. الإجراءات غير متاحة.",
                "Fictional records for review. Customer actions are unavailable.",
              )}
            </p>
          </footer>
        </main>
      </div>
      {drawer && <CustomerDrawer art={art} t={t} onClose={closeReview} />}
    </div>
  );
}
