import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StaffFrame } from "../../../components/store/staff-frame";
import { Denied, Loading, StaffHead } from "../../../components/store/staff-parts";
import list from "../../../components/store/staff-applications.module.css";
import type { Locale } from "../../../lib/catalog";
import type { Staff } from "../../../lib/server/request";
import { inWords, mayOpen, staffPlaces, type PlaceKey } from "../../../lib/staff-pages";
import { pageVisitor } from "./applications/visitor";

export type Search = Promise<Record<string, string | string[] | undefined>>;
export const staffLanguage = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

/** The title would tell a stranger what this address is. */
export async function staffTitle(name: readonly [ar: string, en: string]): Promise<Metadata> {
  if (!await pageVisitor()) return {};
  const lang = await staffLanguage();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + inWords(name, lang) };
}

/** What every page of the team does first: who is here, the language, the frame and the right. `body` reads the list. */
export async function openStaffPage(place: PlaceKey | "start", here: string, body: (staff: Staff, lang: Locale) => Promise<React.ReactNode>) {
  // Before anything is sent: once a part of the page has left, the answer can no longer be "not found".
  const staff = await pageVisitor();
  if (!staff) notFound();
  const lang = await staffLanguage();
  return (
    <StaffFrame lang={lang} here={here} granted={staff.granted}>
      <div className={list.page}>
        <StaffHead lang={lang} place={place} />
        {place === "start" || mayOpen(staff.granted, place) ? <Suspense key={here} fallback={<Loading lang={lang} />}><Body read={body} staff={staff} lang={lang} /></Suspense>
          : <section className={list.list} aria-label={inWords(staffPlaces[place].name, lang)}><Denied lang={lang} /></section>}
      </div>
    </StaffFrame>
  );
}
const Body = ({ read, staff, lang }: { read: (staff: Staff, lang: Locale) => Promise<React.ReactNode>; staff: Staff; lang: Locale }) => read(staff, lang);
