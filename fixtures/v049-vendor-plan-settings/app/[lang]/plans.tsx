"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Award,
  Bell,
  Briefcase,
  Calendar,
  Check,
  ChevronDown,
  CreditCard,
  Crown,
  EllipsisVertical,
  Globe,
  Info,
  Landmark,
  LogOut,
  Palette,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  UserRound,
  Wallet,
  WalletCards,
} from "lucide-react";
import { copy } from "./copy";

const navIcons = [Store, CreditCard, Truck, Bell, ShieldCheck, Palette];
const planIcons = [Crown, Briefcase, Award];
const planPrices = [null, "299", "399"];
// Generic art: no card, bank or wallet brand marks.
const accountIcons = [Landmark, CreditCard, Wallet];
const infoIcons = [ArrowLeftRight, WalletCards, ShieldCheck];
const transfers = [
  { amount: "1,250", pending: false },
  { amount: "980", pending: true },
  { amount: "1,100", pending: false },
  { amount: "1,250", pending: false },
];

// Controls stay focusable so their state can be read, but have no handler:
// this review has no billing, payment or navigation service.
const inert = {
  "aria-disabled": true,
  "aria-describedby": "review-note",
} as const;

function CardHead({
  id,
  title,
  lead,
  why,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  why?: string;
  children?: ReactNode;
}) {
  return (
    <div className="cardHead">
      <div className="headText">
        <div className="headTitle">
          <h2 id={id}>{title}</h2>
          {why && <span className="why">{why}</span>}
        </div>
        <p>{lead}</p>
      </div>
      {children}
    </div>
  );
}

export function PlanSettings({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const Onward = lang === "ar" ? ArrowLeft : ArrowRight;

  return (
    <div className="page">
      <a className="skip" href="#settings">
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
            aria-label={`${t.otherLanguage} - ${t.otherLanguageLabel}`}
          >
            {lang === "ar" && <Globe size={20} aria-hidden="true" />}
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
            <Search size={24} aria-hidden="true" />
            <input disabled aria-label={t.search} placeholder={t.search} />
          </div>
          <div className="account">
            <button type="button" disabled aria-label={t.account}>
              <UserRound size={24} aria-hidden="true" />
            </button>
            <button type="button" disabled aria-label={`${t.notifications} 0`}>
              <Bell size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </button>
            <button type="button" disabled aria-label={`${t.cart} 0`}>
              <ShoppingCart size={24} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </button>
          </div>
        </div>
      </header>

      <div className="shell">
        <nav aria-label={t.menu} data-open={menuOpen}>
          <button
            type="button"
            className="menuToggle"
            aria-expanded={menuOpen}
            aria-controls="side-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.menu}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {/* Destinations are plain text: none is reachable from this review. */}
          <ul id="side-menu" className="menu">
            <li className="item back">
              <Back size={20} aria-hidden="true" />
              <span>{t.back}</span>
            </li>
            {t.nav.map((label, i) => {
              const Icon = navIcons[i];
              return (
                <li
                  key={label}
                  className="item"
                  aria-current={i === 1 ? "page" : undefined}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                </li>
              );
            })}
            <li className="item logout">
              <LogOut size={20} aria-hidden="true" />
              <span>{t.logout}</span>
            </li>
          </ul>
        </nav>

        <main id="settings" tabIndex={-1}>
          <div className="heading">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <p id="review-note" className="review">
              {t.review}
            </p>
          </div>

          <div className="grid">
            <section className="current wide" aria-labelledby="current-title">
              <div className="renewal">
                <p>
                  <Calendar size={16} aria-hidden="true" />
                  {t.current.renewal}
                  <span className="date">{t.current.date}</span>
                </p>
                <button
                  type="button"
                  className="kebab round"
                  aria-label={t.current.options}
                  {...inert}
                >
                  <EllipsisVertical size={20} aria-hidden="true" />
                </button>
              </div>
              <div className="currentBody">
                <div>
                  <h2 id="current-title">{t.current.title}</h2>
                  <p>{t.current.text}</p>
                </div>
                <p className="price">{t.currency("399")}</p>
              </div>
            </section>

            <section className="card plans wide" aria-labelledby="plans-title">
              <CardHead
                id="plans-title"
                title={t.plans.title}
                lead={t.plans.lead}
                why={t.unavailable}
              >
                <div
                  className="period"
                  role="group"
                  aria-label={t.plans.period}
                >
                  <button type="button" aria-pressed="true" {...inert}>
                    {t.plans.monthly}
                  </button>
                  <button type="button" aria-pressed="false" {...inert}>
                    {t.plans.yearly}
                    <small>{t.plans.discount}</small>
                  </button>
                </div>
              </CardHead>
              <ul className="planList">
                {t.plans.items.map((plan, i) => {
                  const Icon = planIcons[i];
                  const price = planPrices[i];
                  return (
                    <li key={plan.name} className="plan">
                      <span className={`mark tone${i}`}>
                        <Icon size={24} aria-hidden="true" />
                      </span>
                      {i === 0 && (
                        <span className="freeBadge">{t.plans.freeBadge}</span>
                      )}
                      <h3>{plan.name}</h3>
                      <p className="planText">{plan.text}</p>
                      <p className="price">
                        {price ? t.currency(price) : t.plans.free}
                      </p>
                      <p className="renews">
                        {price ? t.plans.renews : t.plans.freeNote}
                      </p>
                      <ul className="features">
                        {plan.features.map((feature) => (
                          <li key={feature}>
                            <Check size={15} aria-hidden="true" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        className={i === 0 ? "choose isCurrent" : "choose"}
                        aria-label={
                          i === 0
                            ? undefined
                            : `${t.plans.subscribe} - ${plan.name}`
                        }
                        {...inert}
                      >
                        {i === 0 ? t.plans.currentPlan : t.plans.subscribe}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card accounts" aria-labelledby="accounts-title">
              <CardHead
                id="accounts-title"
                title={t.accounts.title}
                lead={t.accounts.lead}
                why={t.unavailable}
              >
                <button type="button" className="add" {...inert}>
                  <WalletCards size={20} aria-hidden="true" />
                  {t.accounts.add}
                </button>
              </CardHead>
              <ul className="accountList">
                {t.accounts.items.map((account, i) => {
                  const Icon = accountIcons[i];
                  return (
                    <li key={account.name} data-row={i}>
                      <span className="tile">
                        <Icon size={24} aria-hidden="true" />
                      </span>
                      <div className="accountText">
                        <h3>{account.name}</h3>
                        <p>
                          {account.detail} <bdi dir="ltr">{account.number}</bdi>
                        </p>
                      </div>
                      {i === 0 && (
                        <span className="chip">{t.accounts.isDefault}</span>
                      )}
                      {i === 1 && (
                        <span className="expired">{t.accounts.expired}</span>
                      )}
                      {i === 2 && (
                        <button type="button" className="link" {...inert}>
                          {t.accounts.makeDefault}
                        </button>
                      )}
                      <button
                        type="button"
                        className="kebab"
                        aria-label={`${t.accounts.options} ${account.name}`}
                        {...inert}
                      >
                        <EllipsisVertical size={20} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card payout" aria-labelledby="payout-title">
              <CardHead
                id="payout-title"
                title={t.payout.title}
                lead={t.payout.lead}
                why={t.unavailable}
              />
              <div className="defaultAccount">
                <span className="tile">
                  <Landmark size={24} aria-hidden="true" />
                </span>
                <span className="badge">{t.accounts.isDefault}</span>
                <h3>{t.accounts.items[0].name}</h3>
                <p>
                  {t.accounts.items[0].detail}{" "}
                  <bdi dir="ltr">{t.accounts.items[0].number}</bdi>
                </p>
                <p className="iban">
                  <bdi dir="ltr">IBAN: {t.payout.iban}</bdi>
                </p>
              </div>
              <button type="button" className="soft change" {...inert}>
                <ArrowLeftRight size={18} aria-hidden="true" />
                {t.payout.change}
              </button>
            </section>

            <section className="card info" aria-labelledby="info-title">
              <div className="iconHead">
                <span className="mark">
                  <Info size={22} aria-hidden="true" />
                </span>
                <CardHead
                  id="info-title"
                  title={t.info.title}
                  lead={t.info.lead}
                />
              </div>
              <ul>
                {t.info.items.map((item, i) => {
                  const Icon = infoIcons[i];
                  return (
                    <li key={item}>
                      <Icon size={17} aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card withdraw" aria-labelledby="withdraw-title">
              <div className="iconHead">
                <span className="mark">
                  <Settings size={22} aria-hidden="true" />
                </span>
                <CardHead
                  id="withdraw-title"
                  title={t.withdraw.title}
                  lead={t.withdraw.lead}
                  why={t.unavailable}
                />
              </div>
              <div className="fields">
                <label>
                  <span>{t.withdraw.minimum}</span>
                  <span className="field">
                    <span>{t.withdraw.currencyUnit}</span>
                    <input readOnly value="100" {...inert} />
                  </span>
                </label>
                <label>
                  <span>{t.withdraw.duration}</span>
                  <span className="field">
                    <input
                      readOnly
                      value={t.withdraw.durationValue}
                      {...inert}
                    />
                  </span>
                </label>
              </div>
              <div className="auto">
                <button
                  type="button"
                  role="switch"
                  className="switch"
                  aria-checked="true"
                  aria-labelledby="auto-title"
                  {...inert}
                >
                  <span />
                </button>
                <div>
                  <h3 id="auto-title">{t.withdraw.auto}</h3>
                  <p>{t.withdraw.autoText}</p>
                </div>
              </div>
            </section>

            <section className="card history wide" aria-labelledby="hist-title">
              <CardHead
                id="hist-title"
                title={t.history.title}
                lead={t.history.lead}
                why={t.unavailable}
              >
                <button type="button" className="soft all" {...inert}>
                  {t.history.all}
                  <Onward size={18} aria-hidden="true" />
                </button>
              </CardHead>
              {/* Roles are explicit: phone cards change the display value. */}
              <table role="table" aria-labelledby="hist-title">
                <thead role="rowgroup">
                  <tr role="row">
                    {t.history.columns.map((column) => (
                      <th key={column} role="columnheader" scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {transfers.map((row, i) => {
                    const Icon = i === 2 ? Wallet : Landmark;
                    const cells = [
                      t.history.dates[i],
                      <b key="amount">{t.currency(row.amount)}</b>,
                      <span key="to" className="to">
                        <Icon size={20} aria-hidden="true" />
                        {t.history.to[i]}
                      </span>,
                      <span
                        key="state"
                        className={row.pending ? "state pending" : "state"}
                      >
                        {row.pending ? t.history.pending : t.history.done}
                      </span>,
                      <bdi key="ref" dir="ltr">
                        DEMO-2026-000{i + 1}
                      </bdi>,
                    ];
                    return (
                      <tr key={i} role="row">
                        {cells.map((cell, column) => (
                          <td
                            key={column}
                            role="cell"
                            data-label={t.history.columns[column]}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
