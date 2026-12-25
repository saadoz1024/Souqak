"use client";
import { useId, useLayoutEffect, useRef } from "react";
import { changed, openQuestion } from "./question";
import css from "./account-question.module.css";

/** The question before something of the person's own is cancelled or removed. Draw it only while it is open. */
export function AccountQuestion({ title, text, keep, act, busy, close, go }: {
  title: React.ReactNode;
  text: string;
  /** The words of the button that loses nothing. It has the keyboard's place first. */
  keep: string;
  /** The words of the button that does it. While it is `busy` they say so. */
  act: string;
  busy: boolean;
  close: () => void;
  go: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    openQuestion(dialog.current!);
    return () => {
      // It leaves the page while it is open: the next press must not reach what lies below, and the keyboard gets its place back.
      changed();
      setTimeout(() => { if (opener?.isConnected && document.activeElement === document.body) opener.focus(); });
    };
  }, []);
  return (
    <dialog ref={dialog} className={css.ask} aria-labelledby={id} aria-describedby={id + "text"} onClose={close}>
      <h2 id={id}>{title}</h2>
      <p id={id + "text"}>{text}</p>
      <div>
        <button type="button" className={css.keep} data-safe="" onClick={close}>{keep}</button>
        <button type="button" className={css.act} aria-disabled={busy || undefined} onClick={go}>{act}</button>
      </div>
    </dialog>
  );
}
