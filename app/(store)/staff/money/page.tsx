import list from "../../../../components/store/staff-applications.module.css";
import { LatePayments, LedgerResult, MoneyTabs, PaymentTroubles, Requests } from "../../../../components/store/staff-money";
import { Failed } from "../../../../components/store/staff-parts";
import type { Locale } from "../../../../lib/catalog";
import { staffPermits } from "../../../../lib/membership";
import { checkLedger, listLatePayments, listRequests } from "../../../../lib/server/ledger";
import { listPaymentTroubles } from "../../../../lib/server/payment-troubles";
import type { Staff } from "../../../../lib/server/request";
import { moneyAddress, moneyAtOnce, readLateState, readMoneyPart, readPage, readRequestState, staffPlaces, type LatePage, type LedgerCheck, type RequestPage, type TroublePage } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle, type Search } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = () => staffTitle(staffPlaces.money.name);

/** Four lists: what stores want paid out, payments that came too late, payments with a problem, and what does not match in the ledger. */
export default async function MoneyPage({ searchParams }: { searchParams: Search }) {
  const search = await searchParams, part = readMoneyPart(search.part), page = readPage(search.page);
  const request = readRequestState(search.state), late = readLateState(search.state);
  const here = part === "check" || part === "payments" ? moneyAddress(part) : moneyAddress(part, part === "late" ? late : request, page);

  async function body(staff: Staff, lang: Locale) {
    const now = new Date().toISOString(), may = staffPermits(staff.granted, "staff.money.manage"), input = { page: String(page), size: String(moneyAtOnce) };
    if (part === "check") {
      const found = await checkLedger(staff);
      return found.ok ? <LedgerResult lang={lang} found={found.value as unknown as LedgerCheck} now={now} /> : <Failed lang={lang} />;
    }
    if (part === "payments") {
      const found = await listPaymentTroubles(staff);
      return found.ok ? <PaymentTroubles lang={lang} found={found.value as TroublePage} account={staff.accountId} maySolve={may} /> : <Failed lang={lang} />;
    }
    if (part === "late") {
      const found = await listLatePayments(staff, { ...input, state: late });
      return found.ok ? <LatePayments lang={lang} state={late} found={found.value as unknown as LatePage} account={staff.accountId} mayRecord={may} now={now} /> : <Failed lang={lang} />;
    }
    const found = await listRequests(staff, { ...input, state: request });
    return found.ok ? <Requests lang={lang} state={request} found={found.value as unknown as RequestPage} account={staff.accountId} mayClose={may} now={now} /> : <Failed lang={lang} />;
  }
  return openStaffPage("money", here, async (staff, lang) => <section className={list.list}><MoneyTabs lang={lang} part={part} />{await body(staff, lang)}</section>);
}
