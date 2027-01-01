export const ADMIN_PERMISSION_KEYS = [
  "dashboard_security",
  "user_management",
  "connectfeed_moderation",
  "transactions",
  "communications",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSION_KEYS)[number];
export type AdminPermissionSelection = AdminPermission[] | ["all"];

const allowedPermissions = new Set<string>(ADMIN_PERMISSION_KEYS);

export function parseAdminPermissions(value: unknown): AdminPermissionSelection | null {
  if (!Array.isArray(value) || value.some((permission) =>
    typeof permission !== "string" ||
    (permission !== "all" && !allowedPermissions.has(permission))
  )) {
    return null;
  }

  if (value.includes("all")) return ["all"];
  return [...new Set(value)] as AdminPermission[];
}
