"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  Copy,
  CreditCard,
  Globe,
  LogOut,
  Palette,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  TreePalm,
  Truck,
  Upload,
  User,
} from "lucide-react";
import { Choice } from "../../../../components/choice";
import { copy } from "./copy";

const navIcons = [Store, CreditCard, Truck, Bell, ShieldCheck, Palette];
// Reserved .example name, so the sample link can never resolve.
const storeLink = "souqak.example/demo-store";

// Controls stay focusable so their state can be read, but have no handler:
// this review has nothing to read from or write to.
const inert = {
  "aria-disabled": true,
  "aria-describedby": "review-note",
} as const;

// Two-tone storefront mark, drawn for this fixture.
function CardHead({
  id,
  title,
  lead,
}: {
  id: string;
  title: string;
  lead: string;
}) {
  return (
    <div className="cardHead">
      <span className="mark">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path className="soft" d="M5 3h14l2 7H3z" />
          <path d="M3 10h18a3 3 0 0 1-2 2.800V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7.200A3 3 0 0 1 3 10zm6 5c.500 3 5.500 3 6 0z" />
        </svg>
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{lead}</p>
      </div>
    </div>
  );
}

export function StoreProfile({ lang }: { lang: "ar" | "en" }) {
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
          {/* Text identity: this review ships no brand artwork. */}
          <div className="brand" role="img" aria-label="Souqak">
            <span aria-hidden="true">
              <b lang="ar">سوقك</b>
              <small lang="en">souqak</small>
            </span>
            <ShoppingBag aria-hidden="true" />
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
                <User size={20} aria-hidden="true" />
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
                  aria-current={i === 0 ? "page" : undefined}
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
            <section className="card basics" aria-labelledby="basics-title">
              <CardHead
                id="basics-title"
                title={t.basics.title}
                lead={t.basics.lead}
              />
              <div className="fields">
                <label>
                  <span>{t.basics.name}</span>
                  <input
                    className="field"
                    readOnly
                    value={t.basics.nameValue}
                    {...inert}
                  />
                </label>
                <div className="group">
                  <label htmlFor="store-link">{t.basics.link}</label>
                  <span className="field linkField">
                    <input
                      id="store-link"
                      dir="ltr"
                      readOnly
                      value={storeLink}
                      {...inert}
                    />
                    <button
                      type="button"
                      className="copy"
                      aria-label={t.basics.copyLink}
                      {...inert}
                    >
                      <Copy size={20} aria-hidden="true" />
                    </button>
                  </span>
                </div>
                <label className="wide">
                  <span>{t.basics.description}</span>
                  <textarea
                    className="field"
                    readOnly
                    placeholder={t.basics.descriptionHint}
                    {...inert}
                  />
                </label>
              </div>
            </section>

            <section className="card address" aria-labelledby="address-title">
              <CardHead
                id="address-title"
                title={t.address.title}
                lead={t.address.lead}
              />
              <div className="fields">
                {(
                  [
                    ["country", t.address.country, t.address.countryValue],
                    ["city", t.address.city, t.address.cityValue],
                  ] as const
                ).map(([id, label, value]) => (
                  <div className="group" key={id}>
                    <label htmlFor={id}>{label}</label>
                    <Choice id={id} disabled aria-describedby="review-note">
                      <option>{value}</option>
                    </Choice>
                  </div>
                ))}
                <label className="wide">
                  <span>{t.address.postal}</span>
                  <input
                    className="field"
                    readOnly
                    inputMode="numeric"
                    value="00000"
                    {...inert}
                  />
                </label>
                <label className="wide">
                  <span>{t.address.full}</span>
                  <textarea
                    className="field"
                    readOnly
                    value={t.address.fullValue}
                    {...inert}
                  />
                </label>
              </div>
            </section>

            <section className="card identity" aria-labelledby="identity-title">
              <CardHead
                id="identity-title"
                title={t.identity.title}
                lead={t.identity.lead}
              />
              <div className="media">
                <div className="logoSlot">
                  <h3>{t.identity.logo}</h3>
                  <div
                    className="preview"
                    role="img"
                    aria-label={t.identity.logoAlt}
                  >
                    <span className="storeMark" aria-hidden="true">
                      <TreePalm size={32} />
                      <b>{t.identity.storeMark}</b>
                    </span>
                  </div>
                  <button type="button" className="upload" {...inert}>
                    <Upload size={17} aria-hidden="true" />
                    {t.identity.changeLogo}
                  </button>
                </div>
                <div className="coverSlot">
                  <h3>{t.identity.cover}</h3>
                  <div
                    className="preview cover"
                    role="img"
                    aria-label={t.identity.coverAlt}
                  />
                  <button type="button" className="upload" {...inert}>
                    <Upload size={17} aria-hidden="true" />
                    {t.identity.changeCover}
                  </button>
                </div>
              </div>
              <p className="formats">{t.identity.formats}</p>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
