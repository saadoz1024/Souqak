export type Inventory = {
  productName: { ar: string; en: string };
  onHand: number | null;
  revision: string;
};

type Failure = { status: "invalid" | "denied" | "conflict" | "unavailable" };
type Ready = { status: "ready"; inventory: Inventory };
type Result = (Ready & { instance?: string }) | Failure;

const inventoryUrl = "/api/vendor/inventory";
const sessionHeader = "X-Session-Instance";
const options = {
  cache: "no-store",
  credentials: "same-origin",
  mode: "same-origin",
  redirect: "error",
} as const;

export function parseQuantity(input: string): number | null {
  const digits = input
    .trim()
    .replace(/[٠-٩۰-۹]/g, (digit) =>
      String(digit.charCodeAt(0) - (digit <= "٩" ? 0x660 : 0x6f0)),
    );
  if (!/^[0-9]+$/.test(digits)) return null;
  const quantity = Number(digits);
  return Number.isSafeInteger(quantity) ? quantity : null;
}

function isInventory(value: unknown): value is Inventory {
  if (!value || typeof value !== "object") return false;
  const { productName, onHand, revision } = value as Partial<Inventory>;
  return (
    !!productName &&
    typeof productName.ar === "string" &&
    productName.ar.trim() !== "" &&
    typeof productName.en === "string" &&
    productName.en.trim() !== "" &&
    (onHand === null ||
      (typeof onHand === "number" &&
        Number.isSafeInteger(onHand) &&
        onHand >= 0)) &&
    typeof revision === "string" &&
    /^(0|[1-9][0-9]{0,18})$/.test(revision) &&
    BigInt(revision) <= 9223372036854775807n
  );
}

async function inventoryRequest(
  request: typeof fetch,
  init: RequestInit,
): Promise<Result> {
  try {
    const response = await request(inventoryUrl, { ...options, ...init });
    if (response.status === 403) return { status: "denied" };
    if (response.status === 400) return { status: "invalid" };
    if (response.status === 409) return { status: "conflict" };
    if (!response.ok) return { status: "unavailable" };
    const inventory: unknown = await response.json();
    if (isInventory(inventory)) {
      const instance = response.headers.get(sessionHeader);
      return instance ? { status: "ready", inventory, instance } : { status: "ready", inventory };
    }
  } catch {
    // A dropped response may follow a committed write. The editor requires a read.
  }
  return { status: "unavailable" };
}

export function readInventory(
  signal: AbortSignal,
  request: typeof fetch = fetch,
  instance?: string,
) {
  return inventoryRequest(request, {
    method: "GET",
    headers: instance ? { [sessionHeader]: instance } : undefined,
    signal,
  });
}

export async function openInventory(
  signal: AbortSignal,
  request: typeof fetch = fetch,
  merchantSession = false,
): Promise<(Ready & { instance: string }) | Failure> {
  if (merchantSession) {
    const result = await readInventory(signal, request);
    if (result.status !== "ready") return result;
    return result.instance
      ? { ...result, instance: result.instance }
      : { status: "denied" };
  }
  try {
    const response = await request("/api/dashboard/session", {
      ...options,
      method: "POST",
      signal,
    });
    if (response.status === 403) return { status: "denied" };
    if (response.status !== 204) return { status: "unavailable" };
    const instance = response.headers.get(sessionHeader);
    if (!instance) return { status: "denied" };
    const result = await readInventory(signal, request);
    return result.status === "ready" ? { ...result, instance } : result;
  } catch {
    return { status: "unavailable" };
  }
}

export function saveInventory(
  instance: string,
  expectedRevision: string,
  onHand: number,
  signal: AbortSignal,
  request: typeof fetch = fetch,
) {
  return inventoryRequest(request, {
    method: "POST",
    headers: { "Content-Type": "application/json", [sessionHeader]: instance },
    body: JSON.stringify({ expectedRevision, onHand }),
    signal,
  });
}
