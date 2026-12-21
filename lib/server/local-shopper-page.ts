import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { localReviewRequest } from "./local-inventory-enabled";

export async function requireLocalShopperPage() {
  if (process.env.SOUQAK_LOCAL_SHOPPER !== "1"
    || !localReviewRequest(await headers(), process.env.SOUQAK_DASHBOARD_ORIGIN)) notFound();
}
