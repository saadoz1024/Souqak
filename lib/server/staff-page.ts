// What every page of Souqak's team asks first: who is here, and with which staff rights. Server only.
import { cache } from "react";
import { headers } from "next/headers";
import { staffPermits } from "../membership.ts";
import { pageSize, type HistoryLine, type Row, type StaffApplication, type Status } from "../staff-applications.ts";
import { app, type App, type Staff } from "./request.ts";
import { listApplications, openApplication } from "./staff.ts";

/** Null for everybody who is not on the team: a guest, a shopper, a vendor. The page then answers like an address that does
 * not exist. A failure is thrown on, because nobody knows then whether this person may learn that the page exists. */
export async function staffVisitor(sent: Headers, open: () => Promise<App | null> = app): Promise<Staff | null> {
  const staff = await (await open())?.who.staff(sent);
  return staff?.granted.length ? staff : null;
}

/** Once for each request, for the title and the page together. */
export const pageVisitor = cache(async () => staffVisitor(await headers()));

export const mayRead = (staff: Staff) => staffPermits(staff.granted, "staff.application.read");
export const mayDecide = (staff: Staff) => staffPermits(staff.granted, "staff.application.review");

export type ListPage = { rows: Row[]; more: boolean };
/** The first page, and whether another one follows. Null when it could not be read. */
export async function readList(staff: Staff, status: Status): Promise<ListPage | null> {
  const first = await listApplications(staff, status);
  if (!first.ok) return null;
  const rows = first.value as Row[], last = rows.at(-1);
  if (rows.length < pageSize || !last) return { rows, more: false };
  const next = await listApplications(staff, status, last.id, last.sentAt);
  return { rows, more: next.ok && next.value.length > 0 };
}

export type OnePage = { kind: "missing" | "denied" | "failed" } | { kind: "open"; application: StaffApplication; history: HistoryLine[] };
/** Leaves a line in the history each time. Call it once for a page. */
export async function readOne(staff: Staff, id: string): Promise<OnePage> {
  const found = await openApplication(staff, id);
  if (!found.ok) return { kind: found.code === "missing" || found.code === "denied" ? found.code : "failed" };
  return { kind: "open", application: found.value.application as unknown as StaffApplication, history: found.value.history };
}
