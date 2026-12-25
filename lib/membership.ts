export type Session = { userId: string; merchantId: string };

export type Membership = Session & {
  active: boolean;
  permissions: readonly string[];
};

// Granted to a member of a store. The table souqak.permissions lists the same names, kind 'business'.
export const privateActions: ReadonlySet<string> = new Set([
  "vendor.catalog.read",
  "vendor.catalog.write",
  "vendor.catalog.publish",
  "vendor.catalog.archive",
  "vendor.taxonomy.read",
  "vendor.taxonomy.write",
  "vendor.taxonomy.publish",
  "vendor.taxonomy.delete",
  "vendor.stock.write",
  "supplier.stock.write",
  "supplier.catalog.read",
  "supplier.catalog.write",
  "supplier.catalog.publish",
  "supplier.catalog.archive",
  "vendor.store.read",
  "vendor.store.write",
  "vendor.store.publish",
  "vendor.store.open",
  "vendor.locations.write",
  "vendor.shipping.write",
  "vendor.tax.write",
  "vendor.investment.write",
  "vendor.workspace.look",
  "vendor.team.read",
  "vendor.team.invite",
  "vendor.team.manage",
  "vendor.quote.read",
  "vendor.quote.request",
  "vendor.quote.accept",
  "vendor.quote.decline",
  "vendor.favorite.own",
  "supplier.favorite.own",
  "investor.watchlist.own",
  "vendor.order.read",
  "vendor.order.accept",
  "vendor.order.ship",
  "vendor.order.receive",
  "supplier.order.accept",
  "supplier.order.ship",
  "vendor.coupon.read",
  "vendor.coupon.write",
  "vendor.coupon.publish",
  "vendor.review.answer",
  "supplier.order.read",
  "supplier.document.read",
  "supplier.quote.read",
  "supplier.quote.write",
  "supplier.quote.send",
  "supplier.quote.decline",
  "investor.metrics.read",
  "factory.request.read",
  "factory.attachment.read",
  "supplier.manufacturing.read",
  "supplier.manufacturing.write",
  "supplier.manufacturing.send",
  "supplier.manufacturing.accept",
  "supplier.manufacturing.receive",
  "factory.request.quote",
  "factory.request.reject",
  "factory.production.plan",
  "factory.production.progress",
  "factory.production.handover",
  "vendor.setup.read",
  "business.document.read",
  "business.document.write",
  "supplier.attachment.read",
  "supplier.attachment.write",
  "business.support.read",
  "business.support.write",
  "business.dispute.read",
  "business.dispute.write",
  "business.message.read",
  "business.message.send",
  "vendor.report.read",
  "vendor.investment.read",
  "vendor.investment.answer",
  "vendor.investment.consent",
  "investor.store.read",
  "investor.compare",
  "investor.enquiry.write",
  "investor.report.export",
  "vendor.customer.read",
  "vendor.customer.block",
  "vendor.customer.export",
  "vendor.order.export",
  "vendor.return.read",
  "vendor.return.decide",
  "vendor.return.receive",
  "supplier.report.read",
  "supplier.order.export",
  "factory.report.read",
  "vendor.money.read",
  "vendor.money.withdraw",
  "supplier.money.read",
  "supplier.money.withdraw",
  "business.plan.manage",
  "supplier.profile.read",
  "supplier.profile.write",
  "supplier.profile.list",
  "factory.profile.read",
  "factory.profile.write",
  "factory.profile.list",
  "vendor.supplier.read",
  "supplier.factory.read",
  "vendor.service.read",
  "vendor.affiliate.read",
  "vendor.affiliate.write",
  "vendor.booking.read",
  "vendor.booking.request",
]);

// Held by every confirmed account, for its own records only. Kind 'shopper' in the same table.
export const shopperActions: ReadonlySet<string> = new Set([
  "shopper.basket.own",
  "shopper.security.read",
  "shopper.password.change",
  "shopper.password.confirm",
  "shopper.two-step.change",
  "shopper.session.end",
  "shopper.checkout.submit",
  "shopper.order.read",
  "shopper.order.receive",
  "shopper.order.cancel",
  "shopper.return.request",
  "shopper.notification.read",
  "shopper.notification.write",
  "shopper.application.own",
  "shopper.file.own",
  "shopper.address.own",
  "shopper.profile.own",
  "shopper.saved.own",
  "shopper.follow.own",
  "shopper.search.own",
  "shopper.support.own",
  "shopper.dispute.own",
  "shopper.message.read",
  "shopper.message.send",
  "shopper.totals.read",
  "shopper.coupon.use",
  "shopper.review.write",
  "shopper.review.vote",
  "shopper.invitation.own",
  "shopper.payment-method.own",
]);

// Granted to a person who works for Souqak and belongs to no store. Kind 'staff' in the same table.
export const staffActions: ReadonlySet<string> = new Set<string>([
  "staff.application.read",
  "staff.application.review",
  "staff.rights.manage",
  "staff.listing.review",
  "staff.listing.manage",
  "staff.support.read",
  "staff.support.answer",
  "staff.support.assign",
  "staff.dispute.read",
  "staff.dispute.decide",
  "staff.dispute.assign",
  "staff.content.write",
  "staff.review.hide",
  "staff.money.read",
  "staff.money.manage",
  "staff.provider.write",
  "staff.provider.check",
  "staff.booking.decide",
]);

function validId(id: unknown): boolean {
  return typeof id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

function validPrincipal(record: Session | null): record is Session {
  return record !== null && typeof record === "object" && !Array.isArray(record)
    && Object.hasOwn(record, "userId") && validId(record.userId)
    && Object.hasOwn(record, "merchantId") && validId(record.merchantId);
}

function validMembership(record: Membership): boolean {
  if (!validPrincipal(record)
    || !Object.hasOwn(record, "active") || typeof record.active !== "boolean"
    || !Object.hasOwn(record, "permissions") || !Array.isArray(record.permissions)) {
    return false;
  }
  for (const permission of record.permissions) {
    if (!privateActions.has(permission)) return false;
  }
  return true;
}

export function permits(
  session: Session | null,
  memberships: readonly Membership[],
  action: string,
  ownerMerchantId: string,
): boolean {
  if (!validPrincipal(session) || session.merchantId !== ownerMerchantId
    || !Array.isArray(memberships) || !privateActions.has(action)) {
    return false;
  }

  let match: Membership | undefined;
  for (const membership of memberships) {
    if (!validMembership(membership)) return false;
    if (membership.userId !== session.userId || membership.merchantId !== session.merchantId) {
      continue;
    }
    if (match) return false;
    match = membership;
  }

  return match?.active === true && match.permissions.includes(action);
}

/** The account comes from a checked session. The caller still compares the owner of the record. */
export function shopperPermits(accountId: string, action: string): boolean {
  return validId(accountId) && shopperActions.has(action);
}

/** `granted` is what the database holds for an active staff member, never a caller's input. */
export function staffPermits(granted: readonly string[], action: string): boolean {
  return staffActions.has(action) && Array.isArray(granted) && granted.includes(action);
}
