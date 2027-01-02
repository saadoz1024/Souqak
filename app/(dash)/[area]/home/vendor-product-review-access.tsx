"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Locale } from "../../../../lib/catalog";
import { FactoryAccess } from "./factory-protected-request";

const ReviewEnded = createContext(false);
export const useVendorReviewEnded = () => useContext(ReviewEnded);

export function VendorReviewActive({ children }: { children: ReactNode }) {
  return useVendorReviewEnded() ? null : children;
}

export function VendorProductReviewAccess({ lang, expiresAt, verifyAction, children }: {
  lang: Locale;
  expiresAt: number;
  verifyAction: () => Promise<"allowed" | "ended" | "failed">;
  children: ReactNode;
}) {
  const [ended, setEnded] = useState(false);
  const closed = useRef(false);
  const isClosed = useCallback(() => closed.current, []);
  const end = useCallback(() => {
    closed.current = true;
    setEnded(true);
  }, []);

  const verify = useCallback(async () => {
    if (closed.current || Date.now() >= expiresAt) {
      end();
      return "failed";
    }
    const access = await verifyAction();
    if (access === "ended" || closed.current || Date.now() >= expiresAt) {
      end();
      // Keep the shared access boundary closed while Vendor shows its own terminal state.
      return "failed";
    }
    return access;
  }, [end, expiresAt, verifyAction]);

  useEffect(() => {
    let timer: number | undefined;
    function schedule() {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) end();
      else timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [end, expiresAt]);

  return <ReviewEnded value={ended}>
    <FactoryAccess lang={lang} status={false} verifyAction={verify} isClosed={isClosed}>{children}</FactoryAccess>
  </ReviewEnded>;
}
