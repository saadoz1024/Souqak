"use client";
// How each block of lib/site-blocks.ts looks in a store. Text goes in as text, never as HTML or code.
import { createContext, useContext } from "react";
import type { Locale, Text } from "../../lib/catalog";
import type { BlockName } from "../../lib/site-blocks";
import { blockClass, lookCss, siteFonts } from "../../lib/site-css";
import { say } from "../../lib/site-editor";
import { blockWords } from "../../lib/site-words";
import "./site.css";

export type ShopProduct = { id: string; name: Text; priceMinor: number; originalMinor: number; picture: string | null };
export type Shop = {
  /** From the store itself, never from the page. */
  name: Text;
  /** Everything a block may show, the newest first. */
  products: ShopProduct[];
  /** The language the store is shown in. */
  view: Locale;
};
export const ShopContext = createContext<Shop>({ name: { ar: "", en: "" }, products: [], view: "ar" });

// The page was checked against the list, and every field of it may still be missing or null.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type View = (props: Props & { cls: string }) => React.ReactNode;

const useSay = () => {
  const { view } = useContext(ShopContext);
  return { t: (text: unknown) => say(text, view), ui: (ar: string, en: string) => view === "ar" ? ar : en };
};

function Price({ minor }: { minor: number }) {
  const { ui } = useSay();
  return <bdi>{(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} {ui("ر.س", "SAR")}</bdi>;
}

function Card({ product, price = true, badge, button }: { product: ShopProduct; price?: boolean; badge?: string; button?: string }) {
  const { t, ui } = useSay();
  const { priceMinor, originalMinor } = product;
  const off = originalMinor > priceMinor ? Math.round((1 - priceMinor / originalMinor) * 100) : 0;
  return (
    <article className="shop-card">
      <div className="shop-picture">{product.picture && <img src={product.picture} alt="" />}
        {badge ? <small>{badge}</small> : off > 0 && <small>{ui("خصم", "Save")} <bdi>{off}%</bdi></small>}</div>
      <b>{t(product.name)}</b>
      {price && <div className="shop-price"><Price minor={priceMinor} />{off > 0 && <s><Price minor={originalMinor} /></s>}</div>}
      {button && <span className="shop-button">{button}</span>}
    </article>
  );
}

function Grid({ pick, products, count, row, ...card }: Props) {
  const shop = useContext(ShopContext), { ui } = useSay();
  const chosen = pick === "chosen"
    ? (products ?? []).flatMap(({ product }: { product: string }) => shop.products.filter(({ id }) => id === product)) as ShopProduct[]
    : shop.products;
  const shown = chosen.slice(0, count ?? 4);
  if (!shown.length) return <p className="shop-empty">{ui("تظهر منتجاتك المنشورة هنا", "Your published products appear here")}</p>;
  return <div className="shop-grid" style={{ "--shop-row": row ?? 4 } as React.CSSProperties}>{shown.map(product => <Card key={product.id} product={product} {...card} />)}</div>;
}

function Banner({ title, accent, text, button, tone }: Props) {
  const { t } = useSay();
  return (
    <div className={`shop-banner bare ${tone ?? "dark"}`}><div>
      <h2>{t(title)} {t(accent) && <em>{t(accent)}</em>}</h2>
      {t(text) && <p>{t(text)}</p>}
      {t(button) && <span className="shop-button">{t(button)}</span>}
    </div></div>
  );
}

function Name() {
  const { name } = useContext(ShopContext), { t } = useSay();
  return <span className="shop-name">{t(name)}</span>;
}

const Head: View = ({ links, search, basket, hint, cls }) => {
  const { t, ui } = useSay();
  return (
    <header className={"shop-head " + cls}>
      {links?.length > 0 && <nav>{links.map((link: Props, at: number) => <span key={at}>{t(link.title)}</span>)}</nav>}
      <div><Name />{search && <span className="shop-search">{t(hint) || ui("ابحث عن منتج", "Search for a product")}</span>}
        {basket && <span style={{ marginInlineStart: "auto" }}>{ui("السلة", "Basket")} <bdi>0</bdi></span>}</div>
    </header>
  );
};

const views: Partial<Record<BlockName, View>> = {
  SqHeader: Head,
  Header: Head,
  SqBanner: ({ cls, ...banner }) => <section className={"shop-section " + cls}><Banner {...banner} /></section>,
  SqTwo: ({ rows, cls }) => <section className={"shop-section shop-two " + cls}>{(rows ?? []).map((row: Props, at: number) => <Banner key={at} {...row} />)}</section>,
  SqDeals: function Deals({ title, cls, pick, products, count }) {
    const { t } = useSay();
    return <section className={"shop-section " + cls}><div className="shop-title"><h2>{t(title)}</h2></div><Grid {...{ pick, products, count }} /></section>;
  },
  Products: function Products({ title, cls, pick, products, count, row, price, badge, button }) {
    const { t } = useSay();
    return <section className={"shop-section " + cls}><div className="shop-title"><h2>{t(title)}</h2></div>
      <Grid {...{ pick, products, count, row, price: price ?? true, badge: t(badge), button: t(button) }} /></section>;
  },
  SqFooter: function Foot({ cols, note, cls }) {
    const { t } = useSay();
    return (
      <footer className={"shop-foot " + cls}>
        <div><Name />{(cols ?? []).map((col: Props, at: number) => <div key={at}><b>{t(col.title)}</b>{t(col.text) && <p>{t(col.text)}</p>}
          {(col.links ?? []).map((link: Props, n: number) => <span key={n}>{t(link.title)}</span>)}</div>)}</div>
        {t(note) && <p>{t(note)}</p>}
      </footer>
    );
  },
  Heading: function Heading({ value, level, cls }) {
    const { t } = useSay(), H = (level ?? "h2") as "h1" | "h2" | "h3";
    return <H className={"shop-block " + cls}>{t(value)}</H>;
  },
  Words: function Words({ value, cls }) { return <p className={"shop-block " + cls}>{useSay().t(value)}</p>; },
  Button: function Button({ value, kind, cls }) {
    return <div className="shop-block"><span className={`shop-button ${kind ?? "full"} ${cls}`}>{useSay().t(value)}</span></div>;
  },
  Space: ({ size, cls }) => <div className={cls} style={{ height: Number(size ?? 40) }} />,
};

/** One block of the page with its own design. */
export function BlockView({ type, id, look, ...props }: Props & { type: BlockName }) {
  const View = views[type], { t } = useSay(), css = lookCss(id, look);
  return <>{css && <style>{css}</style>}{View ? <View {...props} cls={blockClass(id)} /> : <div className={"shop-block " + blockClass(id)}><p className="shop-empty">{t(blockWords[type])}</p></div>}</>;
}

/** The whole store around its blocks. */
export function ShopFrame({ accent, fontAr, fontEn, children }: Props) {
  const { view } = useContext(ShopContext);
  const font = siteFonts[(view === "ar" ? fontAr : fontEn) ?? "readex-pro"] ?? siteFonts["readex-pro"];
  const colour = /^#[0-9a-f]{6}$/i.test(accent ?? "") ? accent : "#674096";
  return <div className="shop" dir={view === "ar" ? "rtl" : "ltr"} lang={view} style={{ "--shop-accent": colour, "--shop-font": font } as React.CSSProperties}>{children}</div>;
}
