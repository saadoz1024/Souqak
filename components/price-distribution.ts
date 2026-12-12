type Bucket = { from: number; to: number; count: number };

export function priceDistribution(prices: number[]): Bucket[] {
  if (!prices.length) return [];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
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
