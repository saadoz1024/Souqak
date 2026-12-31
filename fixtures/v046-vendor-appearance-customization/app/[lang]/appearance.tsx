"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Globe,
  LogOut,
  Palette,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  UserRound,
} from "lucide-react";
import { copy } from "./copy";

const navIcons = [Store, CreditCard, Truck, Bell, ShieldCheck, Palette];
const current = 5;
// Same order as copy.themes.
const tints = ["default", "blue", "green", "yellow"];

// Unavailable actions stay focusable so their reason is announced, but have no
// handler: this review has nothing to read from or write to.
const unavailable = {
  type: "button",
  "aria-disabled": true,
  "aria-describedby": "review-note",
} as const;

export function Appearance({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;

  return (
    <div className="page">
      <a className="skip" href="#appearance">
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
          {/* A generic stand-in: this review carries no brand artwork. */}
          <div className="logo" dir="ltr">
            <ShoppingBag size={32} aria-hidden="true" />
            <span>Souqak</span>
          </div>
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

        <main id="appearance" tabIndex={-1}>
          <div className="heading">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <p id="review-note" className="review">
              {t.review}
            </p>
          </div>

          <section className="card current" aria-labelledby="current-title">
            <span className="chip default" aria-hidden="true" />
            <div>
              <h2 id="current-title">{t.current}</h2>
              <p>{t.currentName}</p>
            </div>
            <button {...unavailable} className="action outline view">
              <ExternalLink size={18} aria-hidden="true" />
              {t.viewStore}
            </button>
          </section>

          <section className="card all" aria-labelledby="all-title">
            <h2 id="all-title">{t.all}</h2>
            <p>{t.allLead}</p>
            <ul className="themes">
              {t.themes.map((name, i) => (
                <li key={name} className="theme">
                  <span className={`swatch ${tints[i]}`} aria-hidden="true" />
                  <h3>{name}</h3>
                  <div className="row">
                    <span className="free">{t.free}</span>
                    <button
                      {...unavailable}
                      className="action outline"
                      aria-label={`${t.preview} ${name}`}
                    >
                      {t.preview}
                    </button>
                    <button
                      {...unavailable}
                      className="action solid"
                      aria-label={`${t.activate} ${name}`}
                    >
                      {t.activate}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </main>
      </div>
    </div>
  );
}
