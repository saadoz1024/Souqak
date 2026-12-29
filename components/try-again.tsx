"use client";

/** Loads the same page again. A reload keeps the history entry in every browser, and with it the place
 * that Back returns to. Following the link, which is there without scripts, may start a new entry. */
export function TryAgain({ ar, className }: { ar: boolean; className?: string }) {
  return (
    <a
      className={className}
      href=""
      onClick={(event) => {
        event.preventDefault();
        location.reload();
      }}
    >
      {ar ? "حاول مرة أخرى" : "Try again"}
    </a>
  );
}
