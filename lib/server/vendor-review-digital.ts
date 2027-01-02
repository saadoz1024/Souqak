type Period = keyof typeof periodStarts;
type Label = Readonly<{ ar: string; en: string }>;
type OrderStatus = "pending" | "fulfilled" | "cancelled" | "refunded";
type ProviderStatus = "healthy" | "degraded" | "unavailable";

type Refund = null
  | Readonly<{ kind: "partial" | "terminal"; units: number }>
  | Readonly<{ kind: "unknown"; units: null }>;

type DigitalLine = Readonly<{
  channel: "digital" | "physical";
  orderRef: string;
  lineRef: string;
  productId: string;
  label: Label;
  units: number;
  date: string;
  status: OrderStatus;
  fulfilledAt: string | null;
  refund: Refund;
}>;

type Owner = Readonly<{ merchantId: string; parentId: string }>;
type DigitalSnapshot = Owner & Readonly<{ coveredPeriods: readonly Period[]; lines: readonly DigitalLine[] }>;
type ProviderSnapshot = Owner & Readonly<{
  covered: boolean;
  roster: readonly Readonly<{ id: string; label: Label }>[];
  observations: readonly Readonly<{ id: string; status: string; observedAt: string }>[];
}>;

// Loaders are trusted server collaborators and must return records for the supplied owner only.
export type DigitalSource = Readonly<{
  loadDigital(merchantId: string, parentId: string): Promise<DigitalSnapshot | null>;
  loadProviders(merchantId: string, parentId: string): Promise<ProviderSnapshot | null>;
}>;

type Scope = Owner & Readonly<{ action: string }>;
type OrderRow = Pick<DigitalLine, "orderRef" | "lineRef" | "label" | "units" | "date" | "status">;
type ProductRank = Readonly<{ productId: string; label: Label; units: number; rank: number }>;
type ProviderRow = Readonly<{ label: Label; status: ProviderStatus | "unknown"; observedAt: string | null }>;
type Data<Row> =
  | { state: "uncovered"; asOf: string }
  | { state: "empty" | "ready"; asOf: string; rows: readonly Row[] };
type DigitalResult =
  | { kind: "ok"; data: (Data<OrderRow | ProductRank> & { period: Period }) | Data<ProviderRow> }
  | { kind: "denied" | "invalid" | "unavailable" };

const ordersAction = "vendor.digital.orders.read";
const rankingAction = "vendor.digital.ranking.read";
const providerAction = "vendor.provider.observation.read";
const asOf = "2026-12-15T00:00:00.000Z";
const cutoff = Date.parse(asOf);
const observationMaxAge = 15 * 60 * 1000;
const periodStarts = {
  "7d": Date.parse("2026-12-08T21:00:00Z"),
  "30d": Date.parse("2026-11-15T21:00:00Z"),
  "90d": Date.parse("2026-09-16T21:00:00Z"),
};

function instant(value: string | null): number {
  if (typeof value !== "string") return NaN;
  const millis = Date.parse(value);
  if (!Number.isFinite(millis)) return NaN;
  const canonical = new Date(millis).toISOString();
  return value === canonical || value === canonical.replace(".000Z", "Z") ? millis : NaN;
}

function requiredInstant(value: string | null): number {
  const millis = instant(value);
  if (!Number.isFinite(millis)) throw new Error("Invalid fixture instant");
  return millis;
}

function positiveUnits(units: number): number {
  if (!Number.isSafeInteger(units) || units <= 0) throw new Error("Invalid fixture units");
  return units;
}

function compareRefs(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isOwned(snapshot: Owner, owner: Owner): boolean {
  return snapshot.merchantId === owner.merchantId && snapshot.parentId === owner.parentId;
}

function stateFor<Row>(rows: readonly Row[]): Data<Row> {
  return { state: rows.length ? "ready" : "empty", asOf, rows };
}

function getPeriod(input: Record<string, unknown>): Period | null {
  if (Object.keys(input).some((key) => key !== "period")) return null;
  if (!Object.hasOwn(input, "period")) return "30d";
  const period = input.period;
  return period === "7d" || period === "30d" || period === "90d" ? period : null;
}

function projectOrders(lines: readonly DigitalLine[], start: number): OrderRow[] {
  return lines.flatMap(({ channel, orderRef, lineRef, label, units, date, status }) => {
    if (channel !== "digital") return [];
    const time = requiredInstant(date);
    if (time < start || time > cutoff) return [];
    if (!["pending", "fulfilled", "cancelled", "refunded"].includes(status)) throw new Error("Invalid fixture status");
    return [{ orderRef, lineRef, label: { ar: label.ar, en: label.en }, units: positiveUnits(units), date, status }];
  }).sort((left, right) => Date.parse(right.date) - Date.parse(left.date)
    || compareRefs(left.lineRef, right.lineRef) || compareRefs(left.orderRef, right.orderRef));
}

function eligibleUnits(line: DigitalLine): number {
  const units = positiveUnits(line.units);
  const refund = line.refund;
  if (line.status === "fulfilled" && refund === null) return units;
  if (line.status === "fulfilled" && refund?.kind === "partial"
    && Number.isSafeInteger(refund.units) && refund.units > 0 && refund.units < units) {
    return units - refund.units;
  }
  if (line.status === "refunded" && refund?.kind === "terminal" && refund.units === units) return 0;
  throw new Error("Unconfirmed eligible quantity");
}

function projectRanking(lines: readonly DigitalLine[], start: number): ProductRank[] {
  const totals = new Map<string, Omit<ProductRank, "rank">>();
  const counted = new Set<string>();
  for (const line of lines) {
    if (line.channel !== "digital" || (line.status !== "fulfilled" && line.status !== "refunded")) continue;
    const time = requiredInstant(line.fulfilledAt);
    if (time < start || time > cutoff) continue;
    const key = JSON.stringify([line.orderRef, line.lineRef]);
    if (counted.has(key)) throw new Error("Duplicate fixture line");
    counted.add(key);
    const units = eligibleUnits(line);
    if (units === 0) continue;
    const previous = totals.get(line.productId);
    totals.set(line.productId, {
      productId: line.productId,
      label: previous?.label ?? { ar: line.label.ar, en: line.label.en },
      units: positiveUnits((previous?.units ?? 0) + units),
    });
  }
  const sorted = [...totals.values()].sort((left, right) => right.units - left.units
    || compareRefs(left.productId, right.productId));
  let rank = 0;
  return sorted.map((row, index) => {
    if (row.units !== sorted[index - 1]?.units) rank = index + 1;
    return { ...row, rank };
  });
}

function isProviderStatus(status: string): status is ProviderStatus {
  return status === "healthy" || status === "degraded" || status === "unavailable";
}

function projectProviders(snapshot: ProviderSnapshot): ProviderRow[] {
  const observations = new Map<string, ProviderSnapshot["observations"][number] | null>();
  for (const row of snapshot.observations) {
    observations.set(row.id, observations.has(row.id) ? null : row);
  }
  return snapshot.roster.map(({ id, label }) => {
    const observation = observations.get(id);
    const age = cutoff - instant(observation?.observedAt ?? null);
    const safeLabel = { ar: label.ar, en: label.en };
    return observation && age >= 0 && age <= observationMaxAge && isProviderStatus(observation.status)
      ? { label: safeLabel, status: observation.status, observedAt: observation.observedAt }
      : { label: safeLabel, status: "unknown", observedAt: null };
  });
}

// The entry supplies an exact server-bound scope and revalidates it before returning the result.
export async function readDigital(scope: Scope, input: Record<string, unknown>, source: DigitalSource): Promise<DigitalResult> {
  const { action, merchantId, parentId } = scope;
  if (!merchantId.trim() || !parentId.trim()
    || (action !== ordersAction && action !== rankingAction && action !== providerAction)) return { kind: "denied" };

  try {
    if (action === providerAction) {
      if (Object.keys(input).length !== 0) return { kind: "invalid" };
      const snapshot = await source.loadProviders(merchantId, parentId);
      if (!snapshot || !isOwned(snapshot, scope)) return { kind: "denied" };
      return { kind: "ok", data: snapshot.covered ? stateFor(projectProviders(snapshot)) : { state: "uncovered", asOf } };
    }

    const period = getPeriod(input);
    if (!period) return { kind: "invalid" };
    const snapshot = await source.loadDigital(merchantId, parentId);
    if (!snapshot || !isOwned(snapshot, scope)) return { kind: "denied" };
    if (!snapshot.coveredPeriods.includes(period)) return { kind: "ok", data: { state: "uncovered", asOf, period } };
    const start = periodStarts[period];
    const data = action === ordersAction ? stateFor(projectOrders(snapshot.lines, start)) : stateFor(projectRanking(snapshot.lines, start));
    return { kind: "ok", data: { ...data, period } };
  } catch {
    return { kind: "unavailable" };
  }
}
