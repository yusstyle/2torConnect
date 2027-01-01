export const ADMIN_PERMISSION_OPTIONS = [
  { value: "dashboard_security", label: "Dashboard & security logs" },
  { value: "user_management", label: "User management, verification & ID re-upload" },
  { value: "connectfeed_moderation", label: "ConnectFeed moderation" },
  { value: "transactions", label: "Transactions & financial controls" },
  { value: "communications", label: "Email & broadcasts" },
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSION_OPTIONS)[number]["value"];
export type AdminPermissionSelection = AdminPermission[] | ["all"];

const SUPER_ADMIN_EMAILS = new Set(["admin2-yusstyle@gmail.com", "yusstyle13@gmail.com"]);

export function hasAdminPermission(
  user: { email?: string; role?: string; adminPermissions?: string[] | null } | null,
  permission: AdminPermission,
): boolean {
  if (!user || user.role !== "admin") return false;
  if (SUPER_ADMIN_EMAILS.has(user.email?.toLowerCase() ?? "")) return true;
  if (user.adminPermissions == null) return true;
  return user.adminPermissions.includes("all") || user.adminPermissions.includes(permission);
}
