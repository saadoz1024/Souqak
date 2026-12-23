"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  Bell,
  ChevronDown,
  CircleUserRound,
  Eye,
  Globe,
  LayoutGrid,
  LogOut,
  MoreVertical,
  Package,
  PackageCheck,
  PackageMinus,
  PackageX,
  Plus,
  Search,
  ShoppingCart,
  SquarePen,
  Trash2,
} from "lucide-react";
import { copy } from "./copy";

const current = 2;
const statIcons = [PackageX, PackageMinus, PackageCheck, Package];
const statValues = [3, 7, 14, 24];
const rows = [
  ["hidden", 220, 12],
  ["out", 180, 0],
  ["published", 340, 27],
  ["published", 95, 43],
  ["out", 130, 0],
  ["hidden", 60, 33],
  ["published", 45, 58],
] as const;

// Native modal dialogs make the page inert; Tab is still wrapped so focus does
// not leave for the browser chrome (same approach as the shared Drawer).
function wrapTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const stops = event.currentTarget.querySelectorAll<HTMLElement>("button");
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function Screen({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [open, setOpen] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const dismissed = useRef(false);

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open) {
      panel.showModal();
      // Focus starts on the safe choice.
      keep.current?.focus();
      return () => panel.close();
    }
    if (dismissed.current) opener.current?.focus();
  }, [open]);

  const dismiss = () => {
    dismissed.current = true;
    setOpen(false);
  };

  return (
    <div className="page">
      <a className="skip" href="#products">
        {t.skip}
      </a>
      <header>
        <div className="top">
          <ul className="topLinks">
            {t.topLinks.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
          <a
            className="language"
            lang={lang === "ar" ? "en" : "ar"}
            href={lang === "ar" ? "/en" : "/ar"}
          >
            <Globe size={18} aria-hidden="true" />
            <span>{t.otherLanguage}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="bar">
          <span className="logo">{t.brand}</span>
          <div className="search">
            <span className="allCategories" aria-hidden="true">
              {t.allCategories}
              <ChevronDown size={16} />
            </span>
            <Search size={22} aria-hidden="true" />
            <input disabled aria-label={t.search} placeholder={t.search} />
          </div>
          <div className="account">
            {(
              [
                [t.account, CircleUserRound],
                [`${t.notifications} 0`, Bell],
                [`${t.cart} 0`, ShoppingCart],
              ] as const
            ).map(([label, Icon]) => (
              <button key={label} type="button" disabled aria-label={label}>
                <Icon size={24} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="shell">
        {/* Destinations are plain text: none is reachable from this review. */}
        <nav aria-label={t.menu}>
          <p className="menuTitle">{t.menu}</p>
          <ul>
            {t.nav.map((label, i) => (
              <li
                key={label}
                className="item"
                aria-current={i === current ? "page" : undefined}
              >
                <LayoutGrid size={20} aria-hidden="true" />
                <span>{label}</span>
              </li>
            ))}
            <li className="item logout">
              <LogOut size={20} aria-hidden="true" />
              <span>{t.logout}</span>
            </li>
          </ul>
        </nav>

        <main id="products" tabIndex={-1}>
          <div className="heading">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <p id="review-note" className="review">
              {t.review}
            </p>
            <button type="button" className="add" disabled>
              <Plus size={20} aria-hidden="true" />
              {t.add}
            </button>
          </div>

          <ul className="stats">
            {t.stats.map((label, i) => {
              const Icon = statIcons[i];
              return (
                <li key={label} className={`panel stat stat${i}`}>
                  <Icon size={24} aria-hidden="true" />
                  <span>{label}</span>
                  <strong>{statValues[i]}</strong>
                </li>
              );
            })}
          </ul>

          <div className="panel filters">
            <input
              disabled
              aria-label={t.searchProducts}
              placeholder={t.searchProducts}
            />
            {t.filters.map((label) => (
              <button key={label} type="button" disabled>
                {label}
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            ))}
          </div>

          <div className="panel list">
            <div className="bulk">
              <label>
                <input type="checkbox" disabled />
                {t.selectAll}
              </label>
              <div>
                {t.bulk.map((label) => (
                  <button key={label} type="button" disabled>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <table role="table">
              <thead role="rowgroup">
                <tr role="row">
                  {t.columns.map((label) => (
                    <th key={label} role="columnheader" scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.map(([status, price, stock], i) => {
                  const [name, category] = t.products[i];
                  return (
                    <tr key={name} role="row">
                      <th role="rowheader" scope="row">
                        <span className="product">
                          <span className="thumb">
                            <Package size={20} aria-hidden="true" />
                          </span>
                          <span className="name">
                            <span title={name}>{name}</span>
                            <small dir="ltr">SKU: DEMO-{101 + i}</small>
                          </span>
                        </span>
                      </th>
                      <td role="cell" data-label={t.columns[1]}>
                        {price} {t.currency}
                      </td>
                      <td role="cell" data-label={t.columns[2]}>
                        {category}
                      </td>
                      <td role="cell" data-label={t.columns[3]}>
                        {stock}
                      </td>
                      <td role="cell" data-label={t.columns[4]}>
                        <span className={`status ${status}`}>
                          {t.statuses[status]}
                        </span>
                      </td>
                      <td role="cell" data-label={t.columns[5]}>
                        <button
                          type="button"
                          role="switch"
                          className="switch"
                          aria-checked={status !== "hidden" && i !== 4}
                          aria-label={`${t.publish} ${name}`}
                          disabled
                        />
                      </td>
                      <td role="cell" className="actions">
                        <button
                          type="button"
                          disabled
                          aria-label={`${t.edit} ${name}`}
                        >
                          <SquarePen size={18} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled
                          aria-label={`${t.view} ${name}`}
                        >
                          <Eye size={18} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          ref={i === 0 ? opener : undefined}
                          disabled={i !== 0}
                          aria-label={`${t.askDelete} ${name}`}
                          aria-haspopup="dialog"
                          onClick={() => setOpen(true)}
                        >
                          <MoreVertical size={18} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pages">
            <p>{t.shown}</p>
            <div>
              <button type="button" disabled>
                {t.previous}
              </button>
              <button type="button" disabled aria-current="page">
                1
              </button>
              <button type="button" disabled>
                2
              </button>
              <button type="button" disabled>
                {t.next}
              </button>
            </div>
          </div>
        </main>
      </div>

      <dialog
        ref={dialog}
        role="alertdialog"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-text"
        onKeyDown={wrapTab}
        onCancel={(event) => {
          event.preventDefault();
          dismiss();
        }}
      >
        <div className="disc">
          <Trash2 size={52} aria-hidden="true" />
        </div>
        <h2 id="confirm-title">{t.confirmTitle}</h2>
        <p id="confirm-text">{t.confirmText}</p>
        <button
          type="button"
          className="remove"
          aria-disabled="true"
          aria-describedby="remove-note"
        >
          {t.remove}
        </button>
        <button type="button" className="keep" ref={keep} onClick={dismiss}>
          {t.keep}
        </button>
        <p id="remove-note" className="note">
          {t.unavailable}
        </p>
      </dialog>
    </div>
  );
}
