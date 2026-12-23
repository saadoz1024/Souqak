"use client";
// The free board: every piece can stand anywhere. Drag it, or choose it and use the arrow keys.
import { useContext, useRef, useState } from "react";
import { blocks, type Field } from "../../lib/site-blocks";
import { say } from "../../lib/site-editor";
import { fieldWords, nameOf } from "../../lib/site-words";
import { ShopContext } from "../site/views";
import { Box } from "./fields";
import { useWords } from "./words";
import css from "./editor.module.css";

type Piece = Record<string, unknown>;
const { max, of: fields } = blocks.Free.pieces as Extract<Field, { kind: "list" }>;
const most = (name: "x" | "y") => (fields[name] as Extract<Field, { kind: "number" }>).max;
const inside = (name: "x" | "y", value: number) => Math.min(most(name), Math.max(0, Math.round(value)));

export function Board({ label, value, onChange, readOnly }: { label: string; value: Piece[] | null | undefined; onChange: (value: Piece[]) => void; readOnly?: boolean }) {
  const { lang, t } = useWords(), { view } = useContext(ShopContext);
  const pieces = value ?? [], board = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  // The place under the finger. It goes into the page once, when the piece is let go.
  const [drag, setDrag] = useState<{ at: number; x: number; y: number; fromX: number; fromY: number } | null>(null);
  const piece = pieces[at];
  const put = (index: number, change: Piece) => onChange(pieces.map((one, n) => n === index ? { ...one, ...change } : one));
  const name = (one: Piece, index: number) => say(one.text, view) || (one.kind === "pic" ? t("صورة", "Picture") : t(`قطعة ${index + 1}`, `Piece ${index + 1}`));

  function press(event: React.PointerEvent<HTMLButtonElement>, index: number) {
    setAt(index);
    if (readOnly || event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { left, top, width, height } = board.current!.getBoundingClientRect(), one = pieces[index]!;
    const x = Number(one.x ?? 0), y = Number(one.y ?? 0);
    setDrag({ at: index, x, y, fromX: x - (event.clientX - left) / width * 100, fromY: y - (event.clientY - top) / height * 100 });
  }
  function move(event: React.PointerEvent) {
    if (!drag) return;
    const { left, top, width, height } = board.current!.getBoundingClientRect();
    setDrag({ ...drag, x: inside("x", drag.fromX + (event.clientX - left) / width * 100), y: inside("y", drag.fromY + (event.clientY - top) / height * 100) });
  }
  function drop(keep: boolean) {
    if (keep && drag && (drag.x !== Number(pieces[drag.at]?.x ?? 0) || drag.y !== Number(pieces[drag.at]?.y ?? 0))) put(drag.at, { x: drag.x, y: drag.y });
    setDrag(null);
  }
  function key(event: React.KeyboardEvent, index: number) {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way || readOnly) return;
    event.preventDefault();
    const by = event.shiftKey ? 10 : 1, one = pieces[index]!;
    put(index, { x: inside("x", Number(one.x ?? 0) + way[0]! * by), y: inside("y", Number(one.y ?? 0) + way[1]! * by) });
  }
  return (
    <fieldset className={css.boardField}>
      <legend>{label} <bdi>({pieces.length}/{max})</bdi></legend>
      <div className={css.board} ref={board} dir="ltr">
        {pieces.map((one, index) => {
          const { x, y } = drag?.at === index ? drag : { x: Number(one.x ?? 0), y: Number(one.y ?? 0) };
          return <button key={index} type="button" aria-pressed={index === at} aria-label={`${name(one, index)}، ${x}%، ${y}%`.replaceAll("،", lang === "ar" ? "،" : ",")} data-held={drag?.at === index || undefined}
            style={{ left: x + "%", top: y + "%", width: Math.min(Number(one.w ?? 40), 100 - x) + "%" }}
            onClick={() => setAt(index)} onPointerDown={event => press(event, index)} onPointerMove={move} onPointerUp={() => drop(true)} onPointerCancel={() => drop(false)} onKeyDown={event => key(event, index)}><bdi>{name(one, index)}</bdi></button>;
        })}
      </div>
      <p className={css.hint}>{t("اسحب القطعة، أو اخترها واستخدم الأسهم. على الجوال تقف القطع تحت بعضها.", "Drag a piece, or choose it and use the arrow keys. On a phone the pieces stand below each other.")}</p>
      {!readOnly && <div className={css.acts}>
        <button type="button" aria-disabled={pieces.length >= max || undefined} onClick={() => { if (pieces.length < max) { onChange([...pieces, { kind: "text", text: { ar: "اكتب هنا", en: "Write here" }, x: 10, y: 10, w: 40, size: 24 }]); setAt(pieces.length); } }}>{t("أضف قطعة", "Add a piece")}</button>
        {piece && <button type="button" onClick={() => { onChange(pieces.filter((_, n) => n !== at)); setAt(Math.max(0, at - 1)); }}>{t("احذف القطعة", "Remove the piece")}</button>}
      </div>}
      {piece && Object.entries(fields).map(([field, rule]) => field === "pic" && piece.kind !== "pic" ? null
        : <Box key={at + field} field={rule} name={nameOf(fieldWords, field, lang, "Free")} value={piece[field]} onChange={next => put(at, { [field]: next })} readOnly={readOnly} />)}
    </fieldset>
  );
}
