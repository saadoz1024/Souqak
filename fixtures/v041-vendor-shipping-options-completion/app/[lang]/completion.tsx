"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  CreditCard,
  Gem,
  Globe,
  LogOut,
  MapPin,
  Package,
  Palette,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkle,
  Sparkles,
  Store,
  Truck,
  UserRound,
} from "lucide-react";
import { copy } from "./copy";

export function Completion({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const icon = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const;
  const rows = [
    { icon: Building2, label: t.company, value: <bdi>Qafilo</bdi> },
    {
      icon: UserRound,
      label: t.accountNumber,
      value: <bdi>123456789</bdi>,
    },
    {
      icon: CircleCheck,
      label: t.status,
      value: <span className="connected">{t.connected}</span>,
    },
    { icon: CalendarDays, label: t.lastTest, value: t.testedAt },
  ];

  return (
    <>
      <a className="skip" href="#result">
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
            href={lang === "ar" ? "/en" : "/ar"}
            aria-label={`${t.otherLanguage} - ${t.otherLanguageName}`}
          >
            <Globe size={16} aria-hidden="true" />
            <span>{t.otherLanguage}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="bar">
          {/* Invented identity: no brand artwork is used. */}
          <p className="logo">
            <ShoppingBag size={44} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.brand}</span>
          </p>
          <div className="search">
            <span className="allCategories" aria-hidden="true">
              {t.allCategories}
              <ChevronDown size={16} />
            </span>
            <Search size={22} strokeWidth={1.5} aria-hidden="true" />
            <input disabled aria-label={t.search} placeholder={t.search} />
          </div>
          <div className="account">
            <button type="button" disabled aria-label={t.account}>
              <span className="avatar">
                <UserRound size={20} strokeWidth={1.5} aria-hidden="true" />
              </span>
            </button>
            <button type="button" disabled aria-label={t.notifications}>
              <Bell size={24} strokeWidth={1.5} aria-hidden="true" />
              <b aria-hidden="true">0</b>
            </button>
            <button type="button" disabled aria-label={t.cart}>
              <ShoppingCart size={24} strokeWidth={1.5} aria-hidden="true" />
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
            disabled={!ready}
            aria-expanded={menuOpen}
            aria-controls="side-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {t.menu}
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          {/* Destinations are plain text, so none can be followed. */}
          <ul id="side-menu" className="menu">
            <li className="item back">
              <ArrowRight {...icon} />
              <span>{t.back}</span>
            </li>
            <li className="item">
              <Store {...icon} />
              <span>{t.store}</span>
            </li>
            <li className="item">
              <CreditCard {...icon} />
              <span>{t.plans}</span>
            </li>
            <li>
              <div className="item group">
                <Truck {...icon} />
                <span>{t.shipping}</span>
                <ChevronDown {...icon} />
              </div>
              <ul className="subnav">
                {t.shippingItems.map((label, i) => (
                  <li key={label} data-current={i === 1 || undefined}>
                    {label}
                  </li>
                ))}
              </ul>
            </li>
            <li className="item">
              <Bell {...icon} />
              <span>{t.alerts}</span>
            </li>
            <li className="item">
              <ShieldCheck {...icon} />
              <span>{t.security}</span>
            </li>
            <li className="item">
              <Palette {...icon} />
              <span>{t.appearance}</span>
            </li>
            <li className="item logout">
              <LogOut {...icon} />
              <span>{t.logout}</span>
            </li>
          </ul>
        </nav>

        <main id="result" tabIndex={-1}>
          <h1>{t.title}</h1>
          <p className="crumbs">
            <span>{t.crumbs[0]}</span>
            <span aria-hidden="true">/</span>
            <span>{t.crumbs[1]}</span>
            <span aria-hidden="true">/</span>
            <span className="here">{t.crumbs[2]}</span>
          </p>

          <ol className="steps card" aria-label={t.progress}>
            {t.steps.map((label, i) => (
              <li key={label} aria-current={i === 2 ? "step" : undefined}>
                <b>{i + 1}</b>
                <span>{label}</span>
              </li>
            ))}
          </ol>

          <section className="result card" aria-labelledby="success">
            {/* Stand-in: the designed hand-and-gem artwork is not available. */}
            <div className="art" aria-hidden="true">
              <Gem size={64} strokeWidth={1} />
              <Sparkle className="spark one" size={22} />
              <Sparkle className="spark two" size={16} />
            </div>
            <h2 id="success">{t.success}</h2>
            <p className="linked">
              {t.linkedBefore} <bdi>Qafilo</bdi> {t.linkedAfter}
            </p>

            <dl className="details">
              {rows.map(({ icon: Icon, label, value }) => (
                <div key={label}>
                  <dt>
                    <i>
                      <Icon size={14} strokeWidth={1.5} aria-hidden="true" />
                    </i>
                    {label}
                  </dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            <div className="next">
              <h3>
                <i>
                  <Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />
                </i>
                {t.next}
              </h3>
              <ul>
                {t.nextItems.map((item) => (
                  <li key={item}>
                    <CircleCheck size={15} aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              {/* Stand-in: the designed truck artwork is not available. */}
              <div className="delivery" aria-hidden="true">
                <Truck size={104} strokeWidth={0.8} />
                <MapPin className="pin" size={38} strokeWidth={1.2} />
                <Package className="box" size={46} strokeWidth={1} />
              </div>
            </div>

            <div className="actions">
              <button
                type="button"
                className="secondary"
                disabled
                aria-describedby="review-note"
              >
                {t.add}
                <Plus size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="primary"
                disabled
                aria-describedby="review-note"
              >
                {t.manage}
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
            </div>
            <p id="review-note">{t.review}</p>
          </section>
        </main>
      </div>
    </>
  );
}
