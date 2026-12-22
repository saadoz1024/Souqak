export type Session = { userId: string; merchantId: string };

export type Membership = Session & {
  active: boolean;
  permissions: readonly string[];
};

const privateActions = new Set([
  "vendor.catalog.read",
  "vendor.catalog.write",
  "vendor.catalog.publish",
  "vendor.catalog.archive",
  "vendor.team.invite",
  "supplier.order.read",
  "supplier.document.read",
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
