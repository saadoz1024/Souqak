// The seller's steps with the invented delivery company, for tests that are about something else.
import * as fulfilment from "../../lib/server/fulfilment.ts";
import { simulatedShippingCompany } from "../../lib/server/shipping.ts";

export const readSellerOrder = (member, side, id, company = simulatedShippingCompany) =>
  fulfilment.readSellerOrder(member, side, id, company);
export const changeSellerOrder = (member, side, id, input, company = simulatedShippingCompany, ms) =>
  fulfilment.changeSellerOrder(member, side, id, input, company, ms);
