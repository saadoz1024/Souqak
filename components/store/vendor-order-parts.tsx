// What the store's orders (V011), one order (V012) and the store's home (V010, V053) show in the same way.
import type { Locale } from "../../lib/catalog";
import { countOf, stageWords, type Stage } from "../../lib/vendor-orders";
import { FigureIcon } from "./dashboard-icons";
import shared from "./products.module.css";
import seller from "./supplier-orders.module.css";
import css from "./vendor-order-parts.module.css";

const tones: Record<Stage, string> = {
  new: css.fresh!, being_prepared: seller.care!, ready_to_ship: seller.care!, shipped: seller.care!, completed: shared.on!, cancelled: shared.off!,
};

export function StagePill({ stage, lang }: { stage: Stage; lang: Locale }) {
  return <span className={shared.pill + " " + tones[stage]}>{stageWords[stage][lang === "ar" ? 0 : 1]}</span>;
}

/** The drawings show a truck for "in progress". dashboard-icons.tsx has none yet, so it is drawn here in the same two tones. */
function Truck({ size, className, soft }: { size: number; className?: string; soft?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path className={soft} d="M3.500 5h9.500c.8 0 1.500.7 1.500 1.500V16h-3.200a3.300 3.300 0 0 0-6.600 0H3.500C2.700 16 2 15.300 2 14.500v-8C2 5.700 2.700 5 3.500 5Z" />
      <path d="M15.500 8.500h2.700c.6 0 1.100.3 1.500.8l1.900 2.600c.3.400.4.800.4 1.200v1.900c0 .6-.4 1-1 1h-.2a3.300 3.300 0 0 0-5.300-2.600ZM8 14.200a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400Zm9.500 0a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400Z" />
    </svg>
  );
}

const figures = [
  { key: "new", tone: "", ar: "الطلبات الجديدة", en: "New orders" },
  { key: "completed", tone: shared.green, ar: "الطلبات المكتملة", en: "Completed orders" },
  { key: "in_progress", tone: shared.yellow, ar: "قيد التنفيذ", en: "In progress" },
] as const;

/** `counts` is about the whole store, whatever a list beside it shows. `small`: one low row, as the home of a store that is being set up. */
export function OrderFigures({ lang, counts, small = false }: { lang: Locale; counts: Partial<Record<Stage, number>>; small?: boolean }) {
  const picture = (key: typeof figures[number]["key"], size: number, look: { className?: string; soft?: string; cut?: string }) =>
    key === "in_progress" ? <Truck size={size} className={look.className} soft={look.soft} />
      : <FigureIcon name={key === "new" ? "bag" : "done"} size={size} {...look} />;
  return (
    <ul className={[shared.figures, small && css.small].filter(Boolean).join(" ")} data-n="3">
      {figures.map(({ key, tone, ...words }) => (
        <li key={key} className={[shared.figure, tone].filter(Boolean).join(" ")} data-figure={key}>
          {picture(key, 76, { className: shared.mark, cut: shared.cut })}
          <span className={shared.round}>{picture(key, 27, { soft: shared.soft })}</span>
          <span className={shared.figureText}><span>{words[lang]}</span><b><bdi>{countOf(counts, key).toLocaleString("en-US")}</bdi></b></span>
        </li>
      ))}
    </ul>
  );
}
