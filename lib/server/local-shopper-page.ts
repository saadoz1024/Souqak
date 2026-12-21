import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { localReviewRequest } from "./local-inventory-enabled";

export async function requireLocalShopperPage() {
  // Read the request first. Otherwise a build without the switch prerenders a permanent 404.
  const requestHeaders = await headers();
  if (process.env.SOUQAK_LOCAL_SHOPPER !== "1"
    || !localReviewRequest(requestHeaders, process.env.SOUQAK_DASHBOARD_ORIGIN)) notFound();
}
