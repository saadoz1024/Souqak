export const trackingCollectionId = "vendor-shipment-collection";

const detailAction = "vendor.shipping.tracking.read";
const listAction = "vendor.shipping.tracking.list";
const statuses = ["awaiting_dispatch", "in_transit", "delivered", "exception"] as const;
const reportingInstant = Date.parse("2026-12-15T00:00:00.000Z");
const riyadhMidnight = Date.parse("2026-12-15T00:00:00+03:00");
const dayLength = 86_400_000;

type ShipmentStatus = typeof statuses[number];
type ShipmentSummary = { shipment: string; status: ShipmentStatus };
type ShipmentDetail = ShipmentSummary & { trackingLabel: string | null; eta: string | null; carrier?: string };

type StoredShipmentSummary = ShipmentSummary & {
  merchantId: string;
  collectionId: string;
  occurredAt: string;
};

export type TrackingRecord = StoredShipmentSummary & {
  trackingLabel?: string | null;
  eta?: string | null;
  carrier?: string | null;
};

type Owner = { merchantId: string; parentId: string };
type Scope = Owner & { action: string };

export type TrackingSource = {
  loadShipment(owner: Owner): Promise<TrackingRecord | null>;
  loadCollection(owner: Owner): Promise<{ merchantId: string; id: string; rows: readonly StoredShipmentSummary[] } | null>;
};

type Answer = { kind: "ok"; data: ShipmentDetail | { total: number; shipments: ShipmentSummary[] } }
  | { kind: "denied" | "invalid" | "unavailable" };

function isOpaqueReference(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

function isShipmentStatus(value: unknown): value is ShipmentStatus {
  return statuses.some(status => status === value);
}

function optionalEta(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

async function readDetail(owner: Owner, input: Record<string, unknown>, source: TrackingSource): Promise<Answer> {
  if (owner.parentId === trackingCollectionId ||
      (Object.hasOwn(input, "shipment") && input.shipment !== owner.parentId)) return { kind: "denied" };
  if (Object.keys(input).some(key => key !== "shipment")) return { kind: "invalid" };

  const row = await source.loadShipment(owner);
  if (!row || row.merchantId !== owner.merchantId || row.shipment !== owner.parentId) return { kind: "denied" };
  const occurredAt = Date.parse(row.occurredAt);
  if (!isShipmentStatus(row.status) || !Number.isFinite(occurredAt)) return { kind: "unavailable" };
  if (occurredAt > reportingInstant) return { kind: "denied" };

  const trackingLabel = row.trackingLabel && /^SIM-[0-9A-Z]{12}$/.test(row.trackingLabel) ? row.trackingLabel : null;
  const carrier = row.carrier === "Orbit Express" || row.carrier === "Breeze Cargo" ? row.carrier : null;
  return { kind: "ok", data: {
    shipment: row.shipment,
    status: row.status,
    trackingLabel,
    eta: optionalEta(row.eta),
    ...(trackingLabel && carrier ? { carrier } : {}),
  } };
}

function validPageNumber(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= maximum;
}

async function readList(owner: Owner, input: Record<string, unknown>, source: TrackingSource): Promise<Answer> {
  if (owner.parentId !== trackingCollectionId || Object.hasOwn(input, "shipment")) return { kind: "denied" };
  if (Object.keys(input).some(key => !["status", "period", "page", "size"].includes(key))) return { kind: "invalid" };
  const { status = "all", period = 30, page = 1, size = 10 } = input;
  if ((status !== "all" && !isShipmentStatus(status)) || (period !== 7 && period !== 30 && period !== 90) ||
      !validPageNumber(page, 100_000) || !validPageNumber(size, 50)) return { kind: "invalid" };

  const collection = await source.loadCollection(owner);
  if (!collection) return { kind: "unavailable" };
  if (collection.merchantId !== owner.merchantId || collection.id !== owner.parentId) return { kind: "denied" };

  const first = riyadhMidnight - (period - 1) * dayLength;
  const seen = new Set<string>();
  const matches: Array<ShipmentSummary & { occurredAt: number }> = [];
  for (const row of collection.rows) {
    if (row.merchantId !== owner.merchantId || row.collectionId !== owner.parentId) continue;
    const occurredAt = Date.parse(row.occurredAt);
    if (!Number.isFinite(occurredAt)) return { kind: "unavailable" };
    if (occurredAt < first || occurredAt > reportingInstant) continue;
    if (!isOpaqueReference(row.shipment) || row.shipment === trackingCollectionId ||
        !isShipmentStatus(row.status) || seen.has(row.shipment)) return { kind: "unavailable" };
    seen.add(row.shipment);
    if (status === "all" || row.status === status) matches.push({ shipment: row.shipment, status: row.status, occurredAt });
  }

  matches.sort((a, b) => b.occurredAt - a.occurredAt || a.shipment.localeCompare(b.shipment, "en"));
  const offset = (page - 1) * size;
  const shipments = matches.slice(offset, offset + size).map(({ shipment, status }) => ({ shipment, status }));
  return { kind: "ok", data: { total: matches.length, shipments } };
}

/** The local review entry supplies the bound scope and rechecks it before disclosure. */
export async function readTracking(scope: Scope, input: Record<string, unknown>, source: TrackingSource): Promise<Answer> {
  const { merchantId, parentId, action } = scope;
  if (!merchantId || !isOpaqueReference(parentId)) return { kind: "denied" };

  try {
    if (action === detailAction) return await readDetail({ merchantId, parentId }, input, source);
    if (action === listAction) return await readList({ merchantId, parentId }, input, source);
    return { kind: "denied" };
  } catch {
    return { kind: "unavailable" };
  }
}
