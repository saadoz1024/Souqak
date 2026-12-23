"use client";
// How each block of lib/site-blocks.ts looks in a store. Text goes in as text, never as HTML or code.
import { createContext, useContext } from "react";
import type { Locale, Text } from "../../lib/catalog";
import type { Block, BlockName, SitePage } from "../../lib/site-blocks";
import { blockClass, lookCss, onAccent, readable, siteFonts } from "../../lib/site-css";
import { say } from "../../lib/site-editor";
import { Clock, Count, Moving } from "./moving";
import "./site.css";

export type ShopProduct = { id: string; name: Text; priceMinor: number; originalMinor: number; picture: string | null; category: string; published: boolean };
export type Shop = {
  /** From the store itself, never from the page. */
  name: Text;
  /** Everything a block may show, the newest first. Shoppers see only the published ones. */
  products: ShopProduct[];
  /** The language the store is shown in. */
  view: Locale;
  /** In the editor an empty place says what belongs there. Shoppers never see such a place. */
  editing?: boolean;
};
export const ShopContext = createContext<Shop>({ name: { ar: "", en: "" }, products: [], view: "ar" });

// The page was checked against the list, and every field of it may still be missing or null.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type View = (props: Props & { cls: string }) => React.ReactNode;

const useSay = () => {
  const { view, editing = false } = useContext(ShopContext);
  return { editing, t: (text: unknown) => say(text, view), ui: (ar: string, en: string) => view === "ar" ? ar : en };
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

/** The products of a block, in the chosen order. */
function useProducts({ pick, products, count }: Props): ShopProduct[] {
  const shop = useContext(ShopContext), all = shop.products.filter(({ published }) => published);
  const chosen = pick === "chosen"
    ? (products ?? []).flatMap(({ product }: { product: string }) => all.filter(({ id }) => id === product)) as ShopProduct[]
    : all;
  return chosen.slice(0, count ?? 4);
}

function NoProducts() {
  const { ui } = useSay();
  return <p className="shop-empty">{ui("تظهر منتجاتك المنشورة هنا", "Your published products appear here")}</p>;
}

/** A title with products below it. Without products a shopper sees neither. */
function Shelf({ title, endsAt, cls, pick, products, count, row, ...card }: Props) {
  const { t, ui, editing } = useSay(), shown = useProducts({ pick, products, count });
  if (!shown.length && !editing) return null;
  return (
    <section className={"shop-section " + cls}>
      <div className="shop-title">{t(title) && <h2>{t(title)}</h2>}
        {endsAt && <Clock endsAt={endsAt} words={[ui("يوم", "days"), ui("ساعة", "hours"), ui("دقيقة", "minutes"), ui("ثانية", "seconds")]} />}</div>
      {shown.length ? <div className="shop-grid" style={{ "--shop-row": row ?? 4 } as React.CSSProperties}>{shown.map(product => <Card key={product.id} product={product} {...card} />)}</div> : <NoProducts />}
    </section>
  );
}

/** A picture of the store. `alt` stays empty where the words beside it say the same. */
function Pic({ pic, alt = "" }: { pic?: { file?: string } | null; alt?: string }) {
  const { ui, editing } = useSay();
  if (pic?.file) return <img src={"/api/files/" + encodeURIComponent(pic.file)} alt={alt} />;
  return editing ? <span className="shop-nopic">{ui("مكان الصورة", "A picture goes here")}</span> : null;
}

function Press({ children }: { children: string }) {
  return children ? <span className="shop-button">{children}</span> : null;
}

function Banner({ title, accent, text, button, tone, pic }: Props) {
  const { t } = useSay();
  return (
    <div className={`shop-banner ${pic?.file ? "" : "bare"} ${tone ?? "dark"}`}><div>
      <h2>{t(title)} {t(accent) && <em>{t(accent)}</em>}</h2>
      {t(text) && <p>{t(text)}</p>}
      <Press>{t(button)}</Press>
    </div>{pic?.file && <Pic pic={pic} />}</div>
  );
}

function Name() {
  const { name } = useContext(ShopContext), { t } = useSay();
  return <span className="shop-name">{t(name)}</span>;
}

const Head: View = ({ links, search, basket, hint, follow, chat, branches, share, cls }) => {
  const { t, ui } = useSay();
  const more = [follow && ui("متابعة", "Follow"), chat && ui("محادثة", "Chat"), branches && ui("الفروع", "Branches"), share && ui("مشاركة", "Share")].filter(Boolean);
  return (
    <header className={"shop-head " + cls}>
      {(links?.length > 0 || more.length > 0) && <nav aria-label={ui("روابط المتجر", "Links of the store")}>{(links ?? []).map((link: Props, at: number) => <span key={at}>{t(link.title)}</span>)}
        {more.length > 0 && <span className="shop-more">{more.map(one => <span key={one}>{one}</span>)}</span>}</nav>}
      <div><Name />{search && <span className="shop-search">{t(hint) || ui("ابحث عن منتج", "Search for a product")}</span>}
        {basket && <span className="shop-basket">{ui("السلة", "Basket")} <bdi>0</bdi></span>}</div>
    </header>
  );
};

function Tiles({ title, rows, cls }: Props) {
  const { t } = useSay();
  return (
    <section className={"shop-section " + cls}>
      {t(title) && <div className="shop-title"><h2>{t(title)}</h2></div>}
      <ul className="shop-cats">{(rows ?? []).map((row: Props, at: number) => <li key={at}><Pic pic={row.pic} /><b>{t(row.title)}</b></li>)}</ul>
    </section>
  );
}

/** Blocks inside a block. The editor gives a place that blocks can be dropped into, a saved page a list of blocks. */
function Inside({ of, className }: { of: unknown; className?: string }) {
  if (Array.isArray(of) || !of) return <div className={className}><Blocks list={(of ?? []) as Block[]} /></div>;
  const Place = of as React.ComponentType<{ className?: string; minEmptyHeight?: number }>;
  return <Place className={className} minEmptyHeight={90} />;
}

const views: Record<BlockName, View> = {
  SqHeader: Head,
  Header: Head,
  SqBanner: ({ cls, ...banner }) => <section className={"shop-section " + cls}><Banner {...banner} /></section>,
  SqTwo: ({ rows, cls }) => <section className={"shop-section shop-two " + cls}>{(rows ?? []).map((row: Props, at: number) => <Banner key={at} {...row} />)}</section>,
  SqTiles: ({ rows, cls }) => <section className={"shop-section shop-tiles " + cls}>{(rows ?? []).map((row: Props, at: number) => <Banner key={at} {...row} />)}</section>,
  SqCats: Tiles,
  Categories: ({ cls, ...props }) => <Tiles {...props} cls={"shop-round " + cls} />,
  SqDeals: Shelf,
  Products: function Products({ price, badge, button, ...props }) {
    const { t } = useSay();
    return <Shelf {...props} price={price ?? true} badge={t(badge)} button={t(button)} />;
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
  Footer: function Footer({ text, links, cls }) {
    const { t } = useSay();
    return <footer className={"shop-foot dark " + cls}><Name />{t(text) && <p>{t(text)}</p>}
      {links?.length > 0 && <nav>{links.map((link: Props, at: number) => <span key={at}>{t(link.title)}</span>)}</nav>}</footer>;
  },
  Bar: function Bar({ text, cls }) { return <div className={"shop-bar " + cls}>{useSay().t(text)}</div>; },
  MgHero: function Glow({ title, accent, text, button, pic, cls }) {
    const { t } = useSay();
    return (
      <section className={"shop-glow " + cls}><h1>{t(title)} {t(accent) && <em>{t(accent)}</em>}</h1>{t(text) && <p>{t(text)}</p>}
        {t(button) && <span className="shop-shine"><i>{t(button)}</i></span>}{pic?.file && <div className="shop-beam"><Pic pic={pic} /></div>}</section>
    );
  },
  MgBento: function Bento({ rows, cls }) {
    const { t } = useSay();
    return <section className={"shop-section shop-bento " + cls}>{(rows ?? []).map((row: Props, at: number) =>
      <article key={at} className={row.wide ? "wide" : undefined}><Pic pic={row.pic} /><div><h3>{t(row.title)}</h3>{t(row.text) && <p>{t(row.text)}</p>}</div></article>)}</section>;
  },
  MgMarquee: function Run({ cls, speed, back, ...which }) {
    const { ui, editing } = useSay(), shown = useProducts(which);
    if (!shown.length) return editing ? <section className={"shop-section " + cls}><NoProducts /></section> : null;
    return <section className={"shop-run " + cls}><Moving seconds={speed ?? 30} back={!!back} width={shown.length * 228} words={[ui("أوقف الحركة", "Stop the movement"), ui("شغّل الحركة", "Start the movement")]}>
      {shown.map(product => <Card key={product.id} product={product} />)}</Moving></section>;
  },
  Marquee: function Line({ text, cls }) {
    const { t, ui } = useSay(), words = t(text);
    return <div className={"shop-line " + cls}>{words && <Moving seconds={Math.max(12, Math.round(words.length / 4))} width={words.length * 9 + 60} words={[ui("أوقف الحركة", "Stop the movement"), ui("شغّل الحركة", "Start the movement")]}><span>{words}</span></Moving>}</div>;
  },
  MgNumbers: function Counting({ rows, cls }) {
    const { t } = useSay();
    return <section className={"shop-section shop-numbers " + cls}>{(rows ?? []).map((row: Props, at: number) => <div key={at}><Count to={Number(row.value) || 0} /><span>{t(row.title)}</span></div>)}</section>;
  },
  Numbers: function Numbers({ rows, cls }) {
    const { t } = useSay();
    return <section className={"shop-section shop-numbers " + cls}>{(rows ?? []).map((row: Props, at: number) => <div key={at}><b>{t(row.title)}</b><span>{t(row.text)}</span></div>)}</section>;
  },
  Box: ({ items, cls }) => <div className="shop-block"><Inside of={items} className={cls} /></div>,
  Columns: ({ first, second, ratio, cls }) => <section className={"shop-section " + cls}><div className={"shop-columns " + (ratio ?? "equal")}><Inside of={first} /><Inside of={second} /></div></section>,
  Free: function Free({ pieces, cls }) {
    const { t } = useSay();
    return <section className={"shop-free " + cls}>{(pieces ?? []).map((piece: Props, at: number) => {
      const x = piece.x ?? 0;
      return <div key={at} style={{ left: x + "%", top: (piece.y ?? 0) + "%", width: Math.min(piece.w ?? 40, 100 - x) + "%", "--shop-size": (piece.size ?? 24) + "px" } as React.CSSProperties}>
        {piece.kind === "pic" ? <Pic pic={piece.pic} alt={t(piece.text)} /> : <b>{t(piece.text)}</b>}</div>;
    })}</section>;
  },
  Space: ({ size, cls }) => <div className={cls} style={{ height: Number(size ?? 40) }} />,
  Line: ({ cls }) => <div className="shop-block"><hr className={cls} /></div>,
  Heading: function Heading({ value, level, cls }) {
    const { t } = useSay(), H = (level ?? "h2") as "h1" | "h2" | "h3";
    return <H className={"shop-block " + cls}>{t(value)}</H>;
  },
  Words: function Words({ value, cls }) { return <p className={"shop-block " + cls}>{useSay().t(value)}</p>; },
  Button: function Button({ value, kind, cls }) {
    return <div className="shop-block"><span className={`shop-button ${kind ?? "full"} ${cls}`}>{useSay().t(value)}</span></div>;
  },
  Picture: function Picture({ pic, alt, fit, ratio, cls }) {
    return <div className="shop-block"><div className={`shop-photo ${ratio ?? "square"} ${fit ?? "contain"} ${cls}`}><Pic pic={pic} alt={useSay().t(alt)} /></div></div>;
  },
  List: function List({ rows, cls }) {
    const { t } = useSay();
    return <ul className={"shop-block shop-list " + cls}>{(rows ?? []).map((row: Props, at: number) => <li key={at}>{t(row.title)}</li>)}</ul>;
  },
  Hero: function Hero({ title, words, button, pic, cls }) {
    const { t, editing } = useSay(), wide = pic?.file || editing;
    return <section className={"shop-section shop-hero " + (wide ? "" : "bare ") + cls}><div><h1>{t(title)}</h1>{t(words) && <p>{t(words)}</p>}<Press>{t(button)}</Press></div>{wide && <Pic pic={pic} />}</section>;
  },
  Offer: function Offer({ title, text, code, cls }) {
    const { t, ui } = useSay();
    return <section className={"shop-offer " + cls}><h2>{t(title)}</h2>{t(text) && <p>{t(text)}</p>}{t(code) && <p>{ui("الرمز", "Code")} <bdi>{t(code)}</bdi></p>}</section>;
  },
  Trust: function Trust({ rows, cls }) {
    const { t } = useSay();
    return <ul className={"shop-section shop-trust " + cls}>{(rows ?? []).map((row: Props, at: number) => <li key={at}><b>{t(row.title)}</b>{t(row.text) && <span>{t(row.text)}</span>}</li>)}</ul>;
  },
  Slides: function Slides({ rows, cls }) {
    const { t, ui } = useSay();
    return <section className={"shop-section " + cls}><div className="shop-slides" role="group" tabIndex={0} aria-label={ui("شرائح، تتحرك جانبًا", "Slides, they move sideways")}>{(rows ?? []).map((row: Props, at: number) =>
      <article key={at}>{row.pic?.file && <Pic pic={row.pic} />}<h2>{t(row.title)}</h2>{t(row.text) && <p>{t(row.text)}</p>}</article>)}</div></section>;
  },
  Questions: function Questions({ rows, cls }) {
    const { t, editing } = useSay();
    // Open in the editor, where a click chooses the block and so cannot open an answer.
    return <section className={"shop-section shop-questions " + cls}>{(rows ?? []).map((row: Props, at: number) => <details key={at} open={editing || undefined}><summary>{t(row.title)}</summary><p>{t(row.text)}</p></details>)}</section>;
  },
};

/** One block of the page with its own design. */
export function BlockView({ type, id, look, ...props }: Props & { type: BlockName }) {
  const View = views[type], css = lookCss(id, look);
  return <>{css && <style>{css}</style>}<View {...props} cls={blockClass(id)} /></>;
}

function Blocks({ list }: { list: Block[] }) {
  return list.map(({ type, props }) => <BlockView key={props.id} {...props} type={type} />);
}

/** A whole saved page, outside the editor. */
export function SiteView({ page }: { page: SitePage }) {
  return <ShopFrame {...page.root.props}><Blocks list={page.content} /></ShopFrame>;
}

/** The whole store around its blocks. */
export function ShopFrame({ accent, fontAr, fontEn, children }: Props) {
  const { view } = useContext(ShopContext);
  const font = siteFonts[(view === "ar" ? fontAr : fontEn) ?? "readex-pro"] ?? siteFonts["readex-pro"];
  const colour = /^#[0-9a-f]{6}$/i.test(accent ?? "") ? accent : "#674096";
  return <div className="shop" dir={view === "ar" ? "rtl" : "ltr"} lang={view}
    style={{ "--shop-accent": colour, "--shop-on-accent": onAccent(colour), "--shop-accent-text": readable(colour), "--shop-font": font } as React.CSSProperties}>{children}</div>;
}
