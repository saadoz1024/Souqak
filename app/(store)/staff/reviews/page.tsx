import { Failed } from "../../../../components/store/staff-parts";
import { ReviewList, ReviewTabs } from "../../../../components/store/staff-reviews";
import list from "../../../../components/store/staff-applications.module.css";
import { listAllReviews } from "../../../../lib/server/reviews";
import { readPage, readReviewState, reviewsAddress, reviewsAtOnce, staffPlaces, type ReviewPage } from "../../../../lib/staff-pages";
import { openStaffPage, staffTitle, type Search } from "../open-page";

export const dynamic = "force-dynamic";
export const generateMetadata = () => staffTitle(staffPlaces.reviews.name);

/** Every review of every store, the newest first, with hiding and showing again. */
export default async function ReviewsPage({ searchParams }: { searchParams: Search }) {
  const search = await searchParams, state = readReviewState(search.state), page = readPage(search.page);
  return openStaffPage("reviews", reviewsAddress(state, page), async (staff, lang) => {
    const found = await listAllReviews(staff, { page: String(page), size: String(reviewsAtOnce), ...(state !== "all" && { state }) });
    return (
      <section className={list.list}>
        <ReviewTabs lang={lang} state={state} />
        {found.ok ? <ReviewList lang={lang} state={state} found={found.value as unknown as ReviewPage} account={staff.accountId} /> : <Failed lang={lang} />}
      </section>
    );
  });
}
