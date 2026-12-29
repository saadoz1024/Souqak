"use client";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

/** Rights, the session or the numbers may have changed while the person was away. The server decides again what the page
 * shows, as in supplier-list.tsx. Next opens the browser's own error page without a connection, so that is tried first. */
export function ReadAgain() {
  const router = useRouter();
  useEffect(() => {
    let asking = false;
    async function returned() {
      if (asking) return;
      asking = true;
      if (await fetch("/design/logo.svg", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(8000) }).then(({ ok }) => ok, () => false))
        startTransition(() => router.refresh());
      asking = false;
    }
    const kept = (event: PageTransitionEvent) => { if (event.persisted) void returned(); };
    addEventListener("focus", returned);
    addEventListener("pageshow", kept);
    return () => { removeEventListener("focus", returned); removeEventListener("pageshow", kept); };
  }, [router]);
  return null;
}
