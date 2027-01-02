const frozenInstant = "2026-12-15T00:00:00Z";
const eligibilityAction = "vendor.shipping.eligibility.read";
const estimateAction = "vendor.shipping.estimate.read";
const maxGrams = 5000;

type Zone = "A" | "B";
type ShippingAction = typeof eligibilityAction | typeof estimateAction;
type ShippingScope = Readonly<{ merchantId: string; action: string; parentId: string }>;
type ShippingRate = Readonly<{ zone: Zone; minGrams: number; maxGrams: number; minor: number }>;
type ShippingService = Readonly<{
  parent: Readonly<{ kind: "shipping-service"; id: string; merchantId: string }>;
  recordedAt: string;
  enabled: boolean;
  zones: readonly Zone[];
  rates: readonly ShippingRate[];
}>;
type ShippingLoad = Readonly<{
  merchantId: string;
  parentId: string;
  action: ShippingAction;
  asOf: typeof frozenInstant;
}>;

export type ShippingSource = Readonly<{
  load: (request: ShippingLoad) => Promise<ShippingService | null>;
}>;

type Eligibility = "eligible" | "disabled" | "unsupported" | "ineligible";
type Estimate = Readonly<{ minor: number; currency: "SAR" }>;
type ShippingResult =
  | { kind: "ok"; data: { eligibility: Eligibility } | { estimate: Estimate | null } }
  | { kind: "denied" | "invalid" | "unavailable" };

function isZone(zone: unknown): zone is Zone {
  return zone === "A" || zone === "B";
}

function isInWeightRange(grams: unknown): grams is number {
  return typeof grams === "number" && Number.isInteger(grams) && grams >= 1 && grams <= maxGrams;
}

function eligibilityOf(service: ShippingService, zone: unknown, grams: unknown): Eligibility {
  if (!service.enabled) return "disabled";
  if (!isZone(zone) || !service.zones.includes(zone)) return "unsupported";
  return isInWeightRange(grams) ? "eligible" : "ineligible";
}

function estimateOf(service: ShippingService, zone: unknown, grams: unknown): ShippingResult {
  const ratesByZone: Record<Zone, ShippingRate[]> = { A: [], B: [] };
  for (const rate of service.rates) {
    if (!isZone(rate.zone) || !service.zones.includes(rate.zone) ||
        !isInWeightRange(rate.minGrams) || !isInWeightRange(rate.maxGrams) ||
        rate.minGrams > rate.maxGrams || !Number.isSafeInteger(rate.minor) || rate.minor < 0) {
      return { kind: "unavailable" };
    }

    const rates = ratesByZone[rate.zone];
    if (rates.some(other => rate.minGrams <= other.maxGrams && other.minGrams <= rate.maxGrams)) {
      return { kind: "unavailable" };
    }
    rates.push(rate);
  }

  if (!isZone(zone) || !isInWeightRange(grams) || eligibilityOf(service, zone, grams) !== "eligible") {
    return { kind: "ok", data: { estimate: null } };
  }
  const rate = ratesByZone[zone].find(row => grams >= row.minGrams && grams <= row.maxGrams);
  return { kind: "ok", data: { estimate: rate ? { minor: rate.minor, currency: "SAR" } : null } };
}

// The default-off local entry supplies the authorized scope and rechecks it before disclosure.
export async function readShipping(
  { merchantId, action, parentId }: ShippingScope,
  input: Record<string, unknown>,
  source: ShippingSource,
): Promise<ShippingResult> {
  if ((action !== eligibilityAction && action !== estimateAction) ||
      typeof merchantId !== "string" || !merchantId.trim() ||
      typeof parentId !== "string" || !parentId.trim()) {
    return { kind: "denied" };
  }

  const { zone, grams } = input;
  if ((zone != null && typeof zone !== "string") || (grams != null && typeof grams !== "number")) {
    return { kind: "invalid" };
  }

  try {
    const service = await source.load({ merchantId, parentId, action, asOf: frozenInstant });
    if (!service || service.parent?.kind !== "shipping-service" ||
        service.parent.id !== parentId || service.parent.merchantId !== merchantId) {
      return { kind: "denied" };
    }
    if (!(Date.parse(service.recordedAt) <= Date.parse(frozenInstant)) ||
        typeof service.enabled !== "boolean" || !Array.isArray(service.zones) ||
        !service.zones.every(isZone) || new Set(service.zones).size !== service.zones.length) {
      return { kind: "unavailable" };
    }

    if (action === eligibilityAction) {
      return { kind: "ok", data: { eligibility: eligibilityOf(service, zone, grams) } };
    }
    return estimateOf(service, zone, grams);
  } catch {
    return { kind: "unavailable" };
  }
}
