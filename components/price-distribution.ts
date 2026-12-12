type Bucket = { from: number; to: number; count: number };

export function priceDistribution(
  prices: number[],
  low = Math.min(...prices),
  high = Math.max(...prices),
): Bucket[] {
  if (!prices.length) return [];
  // Count in whole halalas so adjacent ranges never overlap at a boundary.
  const width = Math.ceil((high - low + 1) / 12);
  const buckets: Bucket[] = [];
  for (let from = low; from <= high; from += width) {
    buckets.push({ from, to: Math.min(from + width - 1, high), count: 0 });
  }
  for (const price of prices) {
    buckets[Math.floor((price - low) / width)].count++;
  }
  return buckets;
}

export type Boundary = "min" | "max";
export type Scale = { start: number; end: number; low: number; high: number };

// Prices and all arithmetic stay in halalas. Extend the rail to an explicit
// out-of-catalog bound rather than silently displaying a different price.
export function priceSelection(
  prices: number[],
  { min, max, invalid }: { min?: number; max?: number; invalid?: boolean },
) {
  if (!prices.length || invalid) return null;
  const start = Math.min(...prices, min ?? Infinity, max ?? Infinity);
  const end = Math.max(...prices, min ?? -Infinity, max ?? -Infinity);
  const low = min ?? start;
  const high = max ?? end;
  return {
    start,
    end,
    low,
    high,
    selected: prices.filter((n) => low <= n && n <= high),
  };
}

export function priceAt({ start, end }: Scale, x: number, width: number) {
  if (width <= 0) return start;
  return (
    start + Math.round(Math.max(0, Math.min(1, x / width)) * (end - start))
  );
}
export function nearestBoundary(
  { low, high }: Scale,
  price: number,
  tie: Boundary = "min",
): Boundary {
  if (price < low) return "min";
  if (price > high) return "max";
  const diff = price - low - (high - price);
  return diff === 0 ? tie : diff < 0 ? "min" : "max";
}
export function limits(scale: Scale, boundary: Boundary) {
  return boundary === "min"
    ? { min: scale.start, max: scale.high, value: scale.low }
    : { min: scale.low, max: scale.end, value: scale.high };
}
export function keyPrice(
  scale: Scale,
  boundary: Boundary,
  key: string,
  shift = false,
) {
  const { min, max, value } = limits(scale, boundary);
  // One riyal for arrows and ten for page keys or shifted arrows. The
  // numeric fields and native range step still support a single halala.
  const step = shift ? 1000 : 100;
  switch (key) {
    case "Home":
      return min;
    case "End":
      return max;
    case "ArrowUp":
    case "ArrowRight":
      return Math.min(value + step, max);
    case "ArrowDown":
    case "ArrowLeft":
      return Math.max(value - step, min);
    case "PageUp":
      return Math.min(value + 1000, max);
    case "PageDown":
      return Math.max(value - 1000, min);
  }
}
