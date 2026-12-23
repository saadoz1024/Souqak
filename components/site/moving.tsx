"use client";
// The parts of a store that move by themselves. Each one stands still for people who asked for less movement.
import { useEffect, useRef, useState } from "react";

const calm = (view: Window) => view.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts up once, when it comes into view. In the editor the page lives in a frame, so it asks its own window. */
export function Count({ to }: { to: number }) {
  const place = useRef<HTMLElement>(null), [shown, setShown] = useState(to);
  useEffect(() => {
    const view = place.current!.ownerDocument.defaultView as (Window & typeof globalThis) | null;
    setShown(to);
    if (!view || calm(view)) return;
    let frame = 0;
    const watch = new view.IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      watch.disconnect();
      let began: number | null = null;
      const step = (now: number) => {
        began ??= now;
        const part = Math.min(1, (now - began) / 1200);
        setShown(part < 1 ? Math.round(to * (1 - (1 - part) ** 3)) : to);
        if (part < 1) frame = view.requestAnimationFrame(step);
      };
      frame = view.requestAnimationFrame(step);
    });
    watch.observe(place.current!);
    return () => { watch.disconnect(); view.cancelAnimationFrame(frame); };
  }, [to]);
  return <b ref={place}><span aria-hidden="true">{shown.toLocaleString("en-US")}</span><span className="shop-spoken">{to.toLocaleString("en-US")}</span></b>;
}

/** The time that is left. Nothing before the page runs in the browser, because the server's second is an older one. */
export function Clock({ endsAt, words }: { endsAt: string; words: [days: string, hours: string, minutes: string, seconds: string] }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = now === null ? 0 : Math.floor((Date.parse(endsAt) - now) / 1000);
  if (!(left > 0)) return null;
  const parts = [Math.floor(left / 86_400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return <div className="shop-clock" role="timer">{parts.map((part, at) => <span key={at}><b>{String(part).padStart(2, "0")}</b> {words[at]}</span>)}</div>;
}

/** One row that runs without an end. `width`: about how wide one round is, so that there is never a gap. */
export function Moving({ children, seconds, back, width, words, className = "" }: {
  children: React.ReactNode; seconds: number; back?: boolean; width: number; words: [stop: string, go: string]; className?: string;
}) {
  const [still, setStill] = useState(false);
  const rounds = Math.min(40, Math.ceil(2600 / Math.max(width, 60)) + 1);
  return (
    <div className={"shop-moving " + className} data-still={still || undefined} style={{ "--shop-round": seconds + "s" } as React.CSSProperties}>
      {Array.from({ length: rounds }, (_, at) => <div key={at} aria-hidden={at > 0 || undefined} className={back ? "back" : undefined}>{children}</div>)}
      <button type="button" className="shop-stop" aria-label={words[still ? 1 : 0]} onClick={() => setStill(!still)}>
        <svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true">{still ? <path d="M6 4v12l10-6z" /> : <path d="M5 4h3.500v12H5zM11.500 4H15v12h-3.500z" />}</svg>
      </button>
    </div>
  );
}
