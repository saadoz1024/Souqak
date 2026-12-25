// The delivery company's own label of one parcel, to print. An invented parcel has none: the pages draw its trial waybill.
import { closed, createFulfilmentDoor, readParcelLabel, type Side } from "./fulfilment.ts";
import { integrations } from "./integrations.ts";
import { app } from "./request.ts";
import { failed } from "./route.ts";
import type { Label } from "./shipping.ts";

/** A file goes out as the company made it. A company that keeps the file itself names its address, and the browser goes there. */
export function labelResponse(label: Label): Response {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  if ("url" in label) {
    if (new URL(label.url).protocol !== "https:") throw new Error("The address of the label is not https");
    return new Response(null, { status: 303, headers: { ...headers, Location: label.url } });
  }
  // The name is ours: the company's number may hold any sign.
  const ending = label.type === "image/png" ? "png" : "pdf";
  return new Response(Buffer.from(label.bytes), { headers: { ...headers, "Content-Type": label.type,
    "Content-Disposition": `inline; filename="label.${ending}"` } });
}

/** readParcelLabel checks the right to read the order. Every refusal is the usual answer of the order routes. */
export async function sendParcelLabel(request: Request, side: Side, { store, order, number }: Readonly<{ store: string; order: string; number: string }>) {
  const running = await app();
  if (!running) return closed();
  const found: { label?: Label } = {};
  const answer = await createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(request, ["GET"], async member => {
    const read = await readParcelLabel(member, side, order, number, integrations().delivery);
    if (!read.ok) return read;
    found.label = read.value;
    return { ok: true, value: null };
  });
  try {
    return found.label ? labelResponse(found.label) : answer;
  } catch (error) {
    return failed(error);
  }
}
