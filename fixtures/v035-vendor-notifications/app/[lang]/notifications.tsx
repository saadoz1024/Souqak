"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bell,
  Check,
  ChevronDown,
  CircleCheckBig,
  CircleX,
  Clock,
  CreditCard,
  Globe,
  Info,
  Landmark,
  LogOut,
  Mail,
  MessageCircleMore,
  MessageSquareText,
  Package,
  Palette,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Truck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { copy } from "./copy";

const navIcons = [Store, CreditCard, Truck, Bell, ShieldCheck, Palette];
const current = 3;

function Question({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <path d="M9.5 9.2a2.5 2.5 0 1 1 3.4 2.4c-.6.3-.9.7-.9 1.4v.3M12 16.8v.1" />
    </svg>
  );
}

// Two-tone card marks, drawn for this fixture.
const marks = {
  customers: (
    <>
      <circle cx="17" cy="9" r="3" className="soft" />
      <path d="M13 19c.5-4 8.500-4 9 0z" className="soft" />
      <circle cx="9" cy="8" r="4" />
      <path d="M2 18c0-6 14-6 14 0 0 2-14 2-14 0z" />
    </>
  ),
  payments: (
    <>
      <path d="M8 3h8l-2 4h-4z" />
      <path d="M10 8h4c9 7 8 13-2 13S1 15 10 8z" className="soft" />
      <path d="M11.300 10.500h1.400v1.300h1.600v1.400h-3.600v1h3.600v3.600h-1.600v1.200h-1.400v-1.200H9.700v-1.400h3.600v-1H9.700v-3.600h1.600z" />
    </>
  ),
  orders: (
    <>
      <path d="M4 8h16l-1.500 13h-13z" className="soft" />
      <path d="M8 9V7a4 4 0 0 1 8 0v2h-2V7a2 2 0 0 0-4 0v2z" />
    </>
  ),
  quiet: (
    <>
      <path
        d="M7 20a5 5 0 0 1-.500-10 6 6 0 0 1 11.500 2 4 4 0 0 1-1 8z"
        className="soft"
      />
      <path d="M8 3a5 5 0 0 0 6 6.500C11 12 6 9 8 3z" />
    </>
  ),
  channels: (
    <>
      <rect
        x="3"
        y="5"
        width="18"
        height="15"
        rx="4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.800"
      />
      <path d="M4 7.500C7 3 17 3 20 7.500L12 13z" className="soft" />
    </>
  ),
};

type Item = [Icon: LucideIcon | typeof Question, on: boolean, key?: boolean];
const groups: Record<"customers" | "payments" | "orders", Item[]> = {
  customers: [
    [MessageCircleMore, true],
    [Star, true],
    [Question, true],
  ],
  payments: [
    [Banknote, true, true],
    [CircleX, false],
    [Landmark, false],
  ],
  orders: [
    [ShoppingCart, true, true],
    [CircleCheckBig, true, true],
    [Truck, true],
    [Package, true],
  ],
};

const channelIcons = [Mail, MessageSquareText, Bell];
// One row per alert type, in the order email, SMS, push.
const channelState = [
  [true, true, true],
  [false, true, true],
  [false, false, true],
  [true, true, false],
  [true, false, true],
];

// Controls stay focusable so their state can be read, but have no handler:
// this review has nothing to read from or write to.
function Switch({ on, label }: { on: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={on}
      aria-disabled="true"
      aria-label={label}
      aria-describedby="review-note"
    >
      <span />
    </button>
  );
}

function CardHead({
  id,
  mark,
  title,
  lead,
}: {
  id: string;
  mark: keyof typeof marks;
  title: string;
  lead: string;
}) {
  return (
    <div className="cardHead">
      <span className="mark">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          {marks[mark]}
        </svg>
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{lead}</p>
      </div>
    </div>
  );
}

export function Notifications({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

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
          {/* Synthetic identity: this review carries no real brand artwork. */}
          <span className="logo">
            <ShoppingBag aria-hidden="true" />
            {t.store}
          </span>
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
              <span className="avatar">
                <UserRound size={20} aria-hidden="true" />
              </span>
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
                  aria-current={i === current ? "page" : undefined}
                >
                  <Icon
                    size={20}
                    aria-hidden="true"
                    fill={i === current ? "currentColor" : "none"}
                  />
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
            {(["customers", "payments", "orders"] as const).map((group) => (
              <section
                key={group}
                className="card"
                aria-labelledby={`${group}-title`}
              >
                <CardHead
                  id={`${group}-title`}
                  mark={group}
                  title={t[group].title}
                  lead={t[group].lead}
                />
                <ul className="rows">
                  {groups[group].map(([Icon, on, important], i) => {
                    const label = t[group].items[i];
                    return (
                      <li key={label}>
                        <Icon size={20} aria-hidden="true" />
                        <span className="name">{label}</span>
                        {important && (
                          <span className="badge">{t.important}</span>
                        )}
                        <Switch
                          on={on}
                          label={important ? `${label}, ${t.important}` : label}
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            <section className="card quiet" aria-labelledby="quiet-title">
              <CardHead
                id="quiet-title"
                mark="quiet"
                title={t.quiet.title}
                lead={t.quiet.lead}
              />
              <div className="body">
                <div className="enable">
                  <div>
                    <strong>{t.quiet.enable}</strong>
                    <span>{t.quiet.enableLead}</span>
                  </div>
                  <Switch on label={t.quiet.enable} />
                </div>
                {(
                  [
                    [t.quiet.from, t.quiet.fromValue],
                    [t.quiet.to, t.quiet.toValue],
                  ] as const
                ).map(([label, value]) => (
                  <label key={label} className="time">
                    <span>{label}</span>
                    <span className="field">
                      <input
                        readOnly
                        aria-disabled="true"
                        aria-describedby="review-note"
                        value={value}
                      />
                      <Clock size={20} aria-hidden="true" />
                    </span>
                  </label>
                ))}
                <p className="note warning">
                  <Info size={18} aria-hidden="true" />
                  {t.quiet.note}
                </p>
              </div>
            </section>

            <section className="card channels" aria-labelledby="channels-title">
              <CardHead
                id="channels-title"
                mark="channels"
                title={t.channels.title}
                lead={t.channels.lead}
              />
              <div className="body">
                {/* Explicit roles keep table semantics when phones restyle it as cards. */}
                <table role="table" aria-labelledby="channels-title">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">
                        {t.channels.type}
                      </th>
                      {t.channels.names.map((name, i) => {
                        const Icon = channelIcons[i];
                        return (
                          <th role="columnheader" scope="col" key={name}>
                            <span>
                              <Icon size={18} aria-hidden="true" />
                              {name}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {t.channels.rows.map((row, r) => (
                      <tr role="row" key={row}>
                        <th role="rowheader" scope="row">
                          {row}
                        </th>
                        {t.channels.names.map((name, c) => (
                          <td role="cell" key={name}>
                            <span className="channelName" aria-hidden="true">
                              {name}
                            </span>
                            <button
                              type="button"
                              role="checkbox"
                              className="check"
                              aria-checked={channelState[r][c]}
                              aria-disabled="true"
                              aria-label={`${row}: ${name}`}
                              aria-describedby="review-note"
                            >
                              <span>
                                {channelState[r][c] && (
                                  <Check
                                    size={12}
                                    strokeWidth={3}
                                    aria-hidden="true"
                                  />
                                )}
                              </span>
                            </button>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="note info">
                  <Info size={18} aria-hidden="true" />
                  {t.channels.note}
                </p>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
