import { Image as ImageIcon, ImagePlus } from "lucide-react";
import type { Locale } from "../../lib/catalog";
import css from "./supplier-manufacturing.module.css";

export function DesignMaterialsNotice({ lang }: { lang: Locale }) {
  const ar = lang === "ar";
  return (
    <div className={css.needsImages} role="group" aria-labelledby="draft-images">
      <b id="draft-images">{ar ? "صور المنتج" : "Product images"}</b>
      <p id="draft-images-why">
        {ar ? "لا يمكن إضافة صور إلى هذه المسودة، ولا يمكن إرفاق ملفات التصميم أو معاينتها."
          : "Images cannot be added to this draft. Design files cannot be attached or previewed."}
      </p>
      <div className={css.needsTiles}>
        {[0, 1, 2].map(position => (
          <span key={position} aria-hidden="true"><ImageIcon size={24} strokeWidth={1.5} /></span>
        ))}
        <button type="button" disabled aria-describedby="draft-images-why">
          <ImagePlus size={24} strokeWidth={1.5} aria-hidden="true" />
          <span>{ar ? "إضافة صورة" : "Add image"}</span>
        </button>
      </div>
    </div>
  );
}
