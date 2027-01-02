"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { chooseVendorBusiness, confirmVendorBusiness } from "./vendor-business-choice-state";

export function VendorBusinessChoiceLink({ session, from, store, ...link }: {
  className: string; href: string; children: ReactNode;
  session: string; from?: string; store: string;
}) {
  return <a {...link} onClick={event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    try {
      chooseVendorBusiness(sessionStorage, session, from, store);
    } catch {
      // Navigation still works when the tab cannot store selections.
    }
  }} />;
}

export function currentChoiceGeneration(session: string, store: string | null) {
  try {
    return confirmVendorBusiness(sessionStorage, session, store);
  } catch {
    // Without tab storage, a prior choice cannot be checked after navigation.
    return undefined;
  }
}

export function ConfirmVendorBusinessChoice({ session, store }: { session: string; store: string | null }) {
  useLayoutEffect(() => { currentChoiceGeneration(session, store); }, [session, store]);
  return null;
}
