"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  CreditCard,
  Globe,
  LogOut,
  Palette,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  UserRound,
} from "lucide-react";
import { copy } from "./copy";

// Display values from the design. Choosing one changes nothing.
const swatches = [
  "#1f1f20",
  "#0d9251",
  "#0c8ab1",
  "#3090fb",
  "#175cf1",
  "#464ce8",
  "#7639ef",
];
const custom = "#1fd195";

export function Appearance({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const icon = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const;
  const headerIcon = { ...icon, size: 24 };
  // Shape cue for the chosen swatch. The radio already announces "checked".
  const chosen = (
    <Check className="chosen" size={18} strokeWidth={3} aria-hidden="true" />
  );
  // Announced as unavailable links; with no href there is nothing to follow.
  const unavailable = {
    role: "link",
    "aria-disabled": true,
    "aria-describedby": "review-note",
  } as const;
  const items = [
    { icon: Store, label: t.store },
    { icon: CreditCard, label: t.payment },
    { icon: Truck, label: t.shipping },
    { icon: Bell, label: t.alerts },
    { icon: ShieldCheck, label: t.security },
  ];

  return (
    <>
      <a className="skip" href="#content">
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
            {lang === "ar" && <Globe size={16} aria-hidden="true" />}
            <span>{t.otherLanguage}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </a>
        </div>
        <div className="bar">
          {/* A text wordmark stands in for the brand artwork. */}
          <span className="logo" dir="ltr">
            Souqak
          </span>
          <div className="search">
            <span className="allCategories" aria-hidden="true">
              {t.allCategories}
              <ChevronDown size={16} />
            </span>
            <Search {...headerIcon} />
            <input
              disabled
              aria-label={t.search}
              aria-describedby="review-note"
              placeholder={t.search}
            />
          </div>
          <div className="account">
            <button
              type="button"
              disabled
              aria-label={t.account}
              aria-describedby="review-note"
            >
              <span className="avatar">
                <UserRound {...icon} />
              </span>
            </button>
            <button
              type="button"
              disabled
              aria-label={t.notifications}
              aria-describedby="review-note"
            >
              <Bell {...headerIcon} />
              <b aria-hidden="true">0</b>
            </button>
            <button
              type="button"
              disabled
              aria-label={t.cart}
              aria-describedby="review-note"
            >
              <ShoppingCart {...headerIcon} />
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
          <ul id="side-menu" className="menu">
            <li className="item back">
              <Back {...icon} />
              <span {...unavailable}>{t.back}</span>
            </li>
            {items.map(({ icon: Icon, label }) => (
              <li className="item" key={label}>
                <Icon {...icon} />
                <span {...unavailable}>{label}</span>
              </li>
            ))}
            <li className="item current" aria-current="page">
              <Palette {...icon} />
              <span>{t.appearance}</span>
            </li>
            <li className="item logout">
              <LogOut {...icon} />
              <span {...unavailable}>{t.logout}</span>
            </li>
          </ul>
        </nav>

        <main id="content" tabIndex={-1}>
          <h1>{t.title}</h1>
          <p className="subtitle">{t.subtitle}</p>

          <section className="card colorCard" aria-labelledby="color">
            <div className="label">
              <h2 id="color">{t.color}</h2>
              <p>{t.colorHint}</p>
            </div>
            <fieldset
              className="colors"
              disabled
              aria-labelledby="color"
              aria-describedby="review-note"
            >
              <div className="swatches">
                {swatches.map((value, i) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="color"
                      aria-label={t.colors[i]}
                      value={value}
                    />
                    <span style={{ background: value }}>{chosen}</span>
                  </label>
                ))}
              </div>
              <div className="custom">
                <span aria-hidden="true">{t.custom}</span>
                <span className="hex">
                  <span aria-hidden="true">#</span>
                  <input
                    type="text"
                    dir="ltr"
                    aria-label={t.customValue}
                    value={custom.slice(1).toUpperCase()}
                    readOnly
                  />
                </span>
                <label>
                  <input
                    type="radio"
                    name="color"
                    aria-label={t.customChoice}
                    value={custom}
                    defaultChecked
                  />
                  <span style={{ background: custom }}>{chosen}</span>
                </label>
              </div>
            </fieldset>
          </section>

          <section className="card" aria-labelledby="font">
            <div className="label">
              <h2 id="font">{t.font}</h2>
              <p>{t.fontHint}</p>
            </div>
            <div className="select">
              <select
                disabled
                aria-labelledby="font"
                aria-describedby="review-note"
                defaultValue="Cairo"
              >
                <option>Cairo</option>
              </select>
              <ChevronDown size={18} aria-hidden="true" />
            </div>
          </section>

          <section className="card" aria-labelledby="size">
            <div className="label">
              <h2 id="size">{t.size}</h2>
              <p>{t.sizeHint}</p>
            </div>
            <fieldset
              className="sizes"
              disabled
              aria-labelledby="size"
              aria-describedby="review-note"
            >
              {t.sizes.map((label, i) => (
                <label key={label}>
                  <input type="radio" name="size" defaultChecked={i === 1} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          </section>

          <p id="review-note">{t.review}</p>
        </main>
      </div>
    </>
  );
}
