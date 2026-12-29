"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { FactoryProtected } from "./factory-protected-request";
import page from "./vendor-notifications.module.css";

type Typed = RefObject<Map<string, string>>;

/** Keeps what the person typed but has not sent, while FactoryProtected takes the page away to check the session.
 * A text field or a list needs an id: the values are kept by it, and FactoryAccess puts the keyboard back by it. */
export function KeepTyped({ children }: { children: ReactNode }) {
  const typed: Typed = useRef(new Map<string, string>());
  return <div className={page.keep} onChange={({ target }) => {
    if ((target instanceof HTMLInputElement || target instanceof HTMLSelectElement) && target.id) typed.current.set(target.id, target.value);
  }}>
    <FactoryProtected>
      {children}
      <PutBack typed={typed} />
    </FactoryProtected>
  </div>;
}

/** Comes into the page together with the fields, each time they are shown. */
function PutBack({ typed }: { typed: Typed }) {
  useLayoutEffect(() => {
    for (const [id, value] of typed.current) {
      const field = document.getElementById(id);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value;
    }
  }, [typed]);
  return null;
}
