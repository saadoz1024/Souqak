"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  CircleAlert,
  Globe,
  ImagePlus,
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

const current = 1;

const navIcons = [Store, Store, Truck, Truck, Bell, ShieldCheck, Palette];

export function StoreStep({ lang }: { lang: "ar" | "en" }) {
  const t = copy[lang];
  const [menuOpen, setMenuOpen] = useState(false);
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const Forward = lang === "ar" ? ArrowLeft : ArrowRight;
  const unavailable = {
    "aria-disabled": true,
    "aria-describedby": "review-note",
  } as const;

  // Without this the browser opens a dropped file and leaves the page.
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    window.addEventListener("dragover", refuse);
    window.addEventListener("drop", refuse);
    return () => {
      window.removeEventListener("dragover", refuse);
      window.removeEventListener("drop", refuse);
    };
  }, []);

  return (
    <div className="page">
      <a className="skip" href="#verification">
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
          {/* A generic stand-in: no brand artwork belongs in this fixture. */}
          <div className="logo" role="img" aria-label={t.logoStandIn}>
            <Store size={24} aria-hidden="true" />
            <span aria-hidden="true">{t.logoStandInText}</span>
          </div>
          <div className="search">
            <span className="allCategories" aria-hidden="true">
              {t.allCategories}
              <ChevronDown size={16} />
            </span>
            <Search className="searchIcon" size={24} aria-hidden="true" />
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
                // The design repeats one label, so the position is the key.
                <li
                  key={i}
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

        <main id="verification" tabIndex={-1}>
          <div className="heading">
            <div>
              <h1>{t.title}</h1>
              <p>{t.lead}</p>
            </div>
            <p id="review-note" className="review">
              {t.review}
            </p>
          </div>

          <div className="card">
            <label htmlFor="store-name">{t.name}</label>
            <input
              id="store-name"
              className="field"
              readOnly
              placeholder={t.namePlaceholder}
              {...unavailable}
            />

            <label htmlFor="store-link">{t.link}</label>
            <div className="field group">
              {/* A web address reads left to right in both languages. */}
              <span className="prefix" dir="ltr">
                https://
              </span>
              <input
                id="store-link"
                readOnly
                placeholder={t.linkPlaceholder}
                aria-disabled="true"
                aria-describedby="link-hint review-note"
              />
            </div>
            <div className="hint">
              <p id="link-hint">
                {t.linkHint} <bdi dir="ltr">yourplatform.com/yourstore</bdi>
              </p>
              <CircleAlert size={14} aria-hidden="true" />
            </div>

            <div className="drops">
              {(
                [
                  ["logo", t.logo, t.logoFormats],
                  ["cover", t.cover, t.coverFormats],
                ] as const
              ).map(([id, title, formats]) => (
                <button
                  key={id}
                  id={`${id}-upload`}
                  type="button"
                  className="drop"
                  aria-disabled="true"
                  aria-describedby="review-note"
                >
                  <ImagePlus size={20} strokeWidth={1.6} aria-hidden="true" />
                  <strong>{title}</strong>
                  <span>{formats}</span>
                </button>
              ))}
            </div>

            <label htmlFor="store-description">{t.description}</label>
            <textarea
              id="store-description"
              className="field"
              readOnly
              placeholder={t.descriptionPlaceholder}
              {...unavailable}
            />

            <button type="button" className="next" {...unavailable}>
              {t.next}
              <Forward size={18} aria-hidden="true" />
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
