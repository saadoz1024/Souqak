import { localReviewRequest } from "./local-inventory-enabled.ts";

export const localAgreementReview = (headers: Pick<Headers, "get">) =>
  process.env.SOUQAK_LOCAL_AGREEMENT_REVIEW === "1" &&
  localReviewRequest(headers, process.env.SOUQAK_DASHBOARD_ORIGIN);
