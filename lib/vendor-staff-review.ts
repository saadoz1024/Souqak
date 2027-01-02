export const staffReviewPermissions = ["vendor.catalog.read", "vendor.order.read"] as const;
export type StaffReviewPermission = (typeof staffReviewPermissions)[number];

export function isStaffReviewPermission(value: unknown): value is StaffReviewPermission {
  return staffReviewPermissions.some(permission => permission === value);
}

export type StaffReview = {
  revision: string;
  permissions: StaffReviewPermission[];
  people: { id: string; owner: boolean; editable: boolean; permissions: StaffReviewPermission[] }[];
};
