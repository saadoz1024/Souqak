import type { ComponentProps } from "react";

// Adapted from shadcn/ui Card under MIT. See shadcn-LICENSE.md.
type CardProps =
  | ({ as?: "div" } & ComponentProps<"div">)
  | ({ as: "section" } & ComponentProps<"section">);

export function Card(card: CardProps) {
  if (card.as === "section") {
    const { as: Element, className, ...props } = card;
    return <Element data-slot="card" className={className} {...props} />;
  }
  const { as: Element = "div", className, ...props } = card;
  return <Element data-slot="card" className={className} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 data-slot="card-title" className={className} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-content" className={className} {...props} />;
}
