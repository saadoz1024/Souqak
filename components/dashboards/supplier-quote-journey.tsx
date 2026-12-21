"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { supplierPreviewQuoteId } from "../../lib/supplier-quote-preview-contract";
import Drawer from "./drawer";
import SupplierQuotePreview, { SupplierQuoteEditor, SupplierQuoteTerms } from "./supplier-quote-preview";
import { halalasToSar } from "./supplier-quote-preview-client";
import { SupplierQuoteConfirmation, SupplierQuoteFrames, SupplierQuoteProductPicker } from "./supplier-quote-frames";
import styles from "./supplier-home.module.css";

const copy = {
  ar: {
    exit: "إغلاق المعاينة التجريبية",
    products: "معاينة المنتجات المخصصة", review: "عرض السعر جاهز للمراجعة",
    selected: "اختيارات المعاينة", selectionHint: "اختيار المعاينة لا يغير بنود الحساب التجريبية.",
    currency: "ر.س", total: "الإجمالي المحسوب", awaiting: "احسب الإجمالي في خطوة المنتجات.",
  },
  en: {
    exit: "Close demo preview",
    products: "Assigned product preview", review: "Quote ready for review",
    selected: "Preview selection", selectionHint: "Picker selections leave the assigned calculation lines as they are.",
    currency: "SAR", total: "Calculated total", awaiting: "Calculate the total in the products step.",
  },
} as const;

type Lang = keyof typeof copy;
type Frame = "S004" | "S005";
type EditorProps = ComponentProps<typeof SupplierQuoteEditor>;

function QuoteFrames({ lang, preview, calculate }: EditorProps) {
  const text = copy[lang];
  const [frame, setFrame] = useState<Frame>("S004");
  const [overlay, setOverlay] = useState<"S006" | "S007" | null>(null);
  const [savedProducts, setSavedProducts] = useState<string[]>([]);
  const [pickingProducts, setPickingProducts] = useState<string[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const heading = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    heading.current?.focus();
  }, [frame]);

  useLayoutEffect(() => {
    if (!overlay && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [overlay]);

  function openOverlay(next: "S006" | "S007") {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (next === "S007") setPickingProducts(savedProducts);
    setOverlay(next);
  }

  const products = preview.lines.map(line => ({
    id: line.id,
    name: line.label[lang],
    price: line.unitPriceHalalas === null ? undefined : halalasToSar(line.unitPriceHalalas) + " " + text.currency,
  }));
  const summary = (
    <>
      <p>{total === null ? text.awaiting : <>{text.total} <bdi>{halalasToSar(total)} {text.currency}</bdi></>}</p>
      {savedProducts.length > 0 && (
        <div>
          <p>{text.selected}</p>
          <ul>{products.filter(product => savedProducts.includes(product.id)).map(product => (
            <li key={product.id}>{product.name}</li>
          ))}</ul>
        </div>
      )}
    </>
  );

  return (
    <div ref={heading} tabIndex={-1}>
      <div hidden={frame !== "S004"}>
        <SupplierQuoteFrames lang={lang} frame="S004" summary={summary}
          onNext={() => setFrame("S005")} onOpenProducts={() => openOverlay("S007")}>
          <SupplierQuoteEditor lang={lang} preview={preview} calculate={calculate} showTerms={false} onTotalChange={setTotal} />
        </SupplierQuoteFrames>
      </div>
      <div hidden={frame !== "S005"}>
        <SupplierQuoteFrames lang={lang} frame="S005" summary={summary}
          onBack={() => setFrame("S004")} onNext={() => openOverlay("S006")}>
          <SupplierQuoteTerms lang={lang} />
        </SupplierQuoteFrames>
      </div>
      {overlay === "S006" && (
        <Drawer lang={lang} title={text.review} centered={{ width: 424, height: 620, headerHeight: 72, titleInBody: true }}
          onClose={() => setOverlay(null)}>
          <SupplierQuoteConfirmation lang={lang} />
        </Drawer>
      )}
      {overlay === "S007" && (
        <Drawer lang={lang} title={text.products} centered={{ width: 852, height: 1046, headerHeight: 88, titleInBody: true }}
          onClose={() => setOverlay(null)}>
          <p className={styles.pickerScope}>{text.selectionHint}</p>
          <SupplierQuoteProductPicker lang={lang} products={products} selectedIds={pickingProducts}
            onToggle={id => setPickingProducts(current => current.includes(id)
              ? current.filter(item => item !== id) : [...current, id])}
            onApply={() => {
              setSavedProducts(pickingProducts);
              setOverlay(null);
            }} />
        </Drawer>
      )}
    </div>
  );
}

export default function SupplierQuoteJourney({ lang, onExit }: { lang: Lang; onExit: () => void }) {
  const exit = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => exit.current?.focus(), []);

  return (
    <>
      <button ref={exit} className={styles.back} type="button" onClick={onExit}>{copy[lang].exit}</button>
      <SupplierQuotePreview lang={lang} quoteId={supplierPreviewQuoteId}
        renderEditor={(preview, calculate) => <QuoteFrames lang={lang} preview={preview} calculate={calculate} />} />
    </>
  );
}
