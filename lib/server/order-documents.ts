// The reference of a document that is paired with one wholesale order, and nothing else about it. Server only.
import { permits } from "../membership.ts";
import { exact } from "./document-repository.ts";
import type { Member } from "./request.ts";

const rights = ["supplier.order.read", "supplier.document.read"] as const;

// One statement sees one moment: both rights, the person's place in the store's team, the order and the pairing.
// As in document-service.ts the team record must name the rights too. It is copied to the membership only when it changes,
// so the two can differ. The row rules of document_private.metadata leave out what is not ready: not scanned, incomplete,
// revoked, expired, or no longer paired.
const sql = `
  SELECT asked.held, CASE WHEN asked.held THEN ARRAY(
    SELECT m.document_id FROM document_private.metadata m
    WHERE m.merchant_id = $1 AND m.order_id = $2 AND m.request_id IS NULL
      AND EXISTS (SELECT FROM souqak.orders o WHERE o.id = $2) AND ${exact}
    ORDER BY m.document_id COLLATE "C") END AS found
  FROM (
    SELECT coalesce((SELECT bool_and(souqak.allowed($1, name)) FROM unnest($3::text[]) AS name)
      AND team.place->'permissions' ?& $3::text[]
      AND jsonb_typeof(team.place->'membershipVersion') = 'string' AND team.place->>'membershipVersion' <> '', false) AS held
    FROM (SELECT souqak.my_team_place($1) AS place) AS team
  ) AS asked`;

/** For an order that readSellerOrder has just found for this store. An empty list means that no document is ready.
 * "denied" says nothing about whether there is one: without the right nothing is asked. */
export async function readOrderDocuments(member: Member, orderId: string): Promise<string[] | "denied" | "failed"> {
  const { accountId, merchantId, memberships } = member;
  if (!rights.every(right => permits({ userId: accountId, merchantId }, memberships, right, merchantId))) return "denied";
  try {
    const { rows: [answer] } = await member.query(sql, [merchantId, orderId, rights]);
    if (answer?.held === false) return "denied";
    if (answer?.held !== true || !Array.isArray(answer.found)) throw Error("Unexpected answer");
    return answer.found as string[];
  } catch (error) {
    console.error("The documents of an order could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return "failed";
  }
}
