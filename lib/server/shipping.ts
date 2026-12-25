// The contract with a delivery company, and a SIMULATED one: nothing is collected and nobody is told. A real
// company gets its own implementation of the same shape. Server only.
import { createHash } from "node:crypto";

export type Step = { step: "label_created" | "handed_over" | "delivered"; at: string };

/** Where a shipment stands at the company. "other" is everything else, such as a failed attempt. */
export type ShipmentState =
  "registered" | "collected" | "in_transit" | "out_for_delivery" | "delivered" | "other" | "cancelled";

export type ShipTo = Readonly<{
  name: string;
  /** The whole address as one text. */
  address: string;
  /** Null for a wholesale order: its address is one text that the vendor wrote. */
  city: string | null;
  /** The short address of the National Address. A company that needs one says so by rejecting. */
  shortAddress: string | null;
  /** With country code, for the driver alone. A store never gets it: not in an answer, not in a log and not on a label. */
  phone: string | null;
}>;

export type ShipmentRequest = Readonly<{
  /** Ours, for this one shipment. */
  key: string;
  /** The number that the buyer and the store see. */
  order: string;
  /** The store's id. The adapter knows where the company collects its parcels. */
  store: string;
  to: ShipTo;
  /** How many things are in this one parcel. */
  pieces: number;
}>;

/** One shipment by both of its names: ours and the company's. */
export type Asked = Readonly<{ key: string; reference: string }>;

export type Label = Readonly<{ type: "application/pdf" | "image/png"; bytes: Uint8Array } | { url: string }>;

/** Every call ends within 10 seconds or rejects, and a rejection never means "not shipped": ask again with the
 * same key, or look(). */
export type ShippingCompany = Readonly<{
  /** Also the {provider} in /api/delivery/{provider}/notice, and kept with every parcel. */
  name: string;
  /** The same key never makes a second shipment, however much later it comes again. */
  create(shipment: ShipmentRequest): Promise<Readonly<{ reference: string; number: string }>>;
  /** Without the buyer's phone: the store prints it. */
  label(asked: Asked): Promise<Label>;
  /** Twice is one cancellation. "too_late": the company has the parcel already. */
  cancel(asked: Asked): Promise<"cancelled" | "too_late">;
  /** Changes nothing. */
  look(asked: Asked): Promise<Readonly<{ state: ShipmentState; at: string }>>;
}>;

/** An invented parcel, also after a real company is connected. The database keeps real ones off this name. */
export const isTrial = (number: string) => number.startsWith("SIM-");
/** The two companies that give such numbers: this one, and the test version in delivery.ts. */
export const isTrialCompany = ({ name }: ShippingCompany) => name === "simulated" || name === "test";

/** One page that says only what it is. Plain PDF, so that nothing has to be installed for it. */
function trialLabel(reference: string): Uint8Array {
  const text = `BT /F1 24 Tf 40 340 Td (TRIAL - NOT FOR SHIPPING) Tj 0 -40 Td /F1 12 Tf (${reference}) Tj ET`;
  const parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 420] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let page = "%PDF-1.4\n";
  const starts = parts.map((part, at) => {
    const start = page.length;
    page += `${at + 1} 0 obj\n${part}\nendobj\n`;
    return String(start).padStart(10, "0") + " 00000 n \n";
  });
  return Buffer.from(`${page}xref\n0 6\n0000000000 65535 f \n${starts.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\n`
    + `startxref\n${page.length}\n%%EOF\n`, "latin1");
}

const letters = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
// Only while this process runs. After a restart every shipment stands as new again, but keeps its number: that
// comes from the key alone.
const known = new Map<string, { state: ShipmentState; at: string }>();
const standing = (key: string) => {
  const now = known.get(key) ?? { state: "registered" as const, at: new Date().toISOString() };
  known.set(key, now);
  return now;
};

export const simulatedShippingCompany: ShippingCompany = Object.freeze({
  name: "simulated",
  async create({ key }: ShipmentRequest) {
    standing(key);
    const bytes = createHash("sha256").update(key).digest().subarray(0, 12);
    return { reference: "sim-" + key, number: "SIM-" + [...bytes].map(byte => letters[byte & 31]).join("") };
  },
  label: async ({ reference }: Asked) => ({ type: "application/pdf" as const, bytes: trialLabel(reference) }),
  async cancel({ key }: Asked) {
    if (standing(key).state !== "cancelled") known.set(key, { state: "cancelled", at: new Date().toISOString() });
    return "cancelled" as const;
  },
  look: async ({ key }: Asked) => standing(key),
});
