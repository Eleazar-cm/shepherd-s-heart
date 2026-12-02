import type { Role } from "../models/UserRole.js";

const ROLE_RANK: Record<Role, number> = {
  admin: 9,
  pastor: 8,
  finance: 7,
  family_head: 6,
  aux_secretary: 5,
  guest_preacher: 4,
  staff: 3,
  media_publicity: 2,
};

export function sortRoles(roles: Role[]): Role[] {
  return [...new Set(roles)].sort((a, b) => (ROLE_RANK[b] ?? 0) - (ROLE_RANK[a] ?? 0));
}

export function isPastorOrAdmin(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "pastor"].includes(r));
}

export function isStaffOrAdmin(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "staff"].includes(r));
}

export function isFinance(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "finance"].includes(r));
}

/** Members/Groups CRUD, Services CRUD — org-structure writes. Finance is excluded (scope: Finance & Attendance only). */
export function canManageMembership(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "staff", "pastor"].includes(r));
}

/** Events CRUD, attendance read/write, Groups attendance-summary/memberships. */
export function canManageAttendance(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "staff", "pastor", "finance"].includes(r));
}

/** Finance ledger writes. Pastor is excluded (financial read-only). */
export function canWriteFinance(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "staff", "finance"].includes(r));
}

/** Finance inquiries — pastor can still raise/respond to inquiries even though they can't mutate the ledger. */
export function canManageFinanceInquiries(roles: Role[]): boolean {
  return roles.some((r) => ["admin", "staff", "pastor", "finance"].includes(r));
}

export function isFamilyHead(roles: Role[]): boolean {
  return roles.includes("family_head");
}

export function isAuxSecretary(roles: Role[]): boolean {
  return roles.includes("aux_secretary");
}

export function isGuestPreacher(roles: Role[]): boolean {
  return roles.includes("guest_preacher");
}

export function isMediaPublicity(roles: Role[]): boolean {
  return roles.includes("media_publicity");
}
