import { useState, useEffect } from "react";
import { useAuthStore } from "@/lib/auth";
import { useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { getApiUrl } from "@/lib/api";
import { ADMIN_PERMISSION_OPTIONS } from "@/lib/admin-permissions";
import {
  Shield, UserPlus, Trash2, Loader2, RefreshCw,
  Eye, EyeOff, CheckCircle, XCircle, Key, LogOut,
  Users, Mail, Lock, User, BadgeCheck, UserCheck, LayoutDashboard, Clock
} from "lucide-react";
import { format } from "date-fns";

const SUPER_ADMIN_EMAILS = new Set(["admin2-yusstyle@gmail.com", "yusstyle13@gmail.com"]);

interface Admin {
  id: number;
  name: string;
  email: string;
  status: string;
  roleBeforeAdmin?: string | null;
  adminPermissions?: string[] | null;
  createdAt: string;
  lastLogin?: string;
}

interface AdminActivity {
  id: number;
  severity: string;
  ipAddress: string;
  userAgent: string;
  email: string | null;
  details: string | null;
  createdAt: string;
}

function PermissionPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (permissions: string[]) => void;
}) {
  const allSelected = value.includes("all") ||
    ADMIN_PERMISSION_OPTIONS.every((option) => value.includes(option.value));

  const toggle = (permission: string) => {
    if (permission === "all") {
      onChange(allSelected ? [] : ["all"]);
      return;
    }

    const current = value.includes("all")
      ? ADMIN_PERMISSION_OPTIONS.map((option) => option.value)
      : value;
    onChange(
      current.includes(permission)
        ? current.filter((item) => item !== permission)
        : [...current, permission],
    );
  };

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm text-white font-semibold mb-2">Admin access</legend>
      <label className="flex items-center gap-2 text-sm text-accent font-semibold">
        <input type="checkbox" checked={allSelected} onChange={() => toggle("all")} />
        All Admin Access
      </label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-1">
        {ADMIN_PERMISSION_OPTIONS.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={value.includes("all") || value.includes(option.value)}
              onChange={() => toggle(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function describePermissions(permissions?: string[] | null): string {
  if (!permissions || permissions.includes("all")) return "All Admin Access";
  if (permissions.length === 0) return "No admin sections assigned";
  return permissions
    .map((permission) => ADMIN_PERMISSION_OPTIONS.find((option) => option.value === permission)?.label)
    .filter(Boolean)
    .join(", ");
}

export default function SuperAdminPage() {
  const { user, token, logout } = useAuthStore();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [admins, setAdmins] = useState<Admin[]>([]);
  const [loading, setLoading] = useState(true);
  const [activity, setActivity] = useState<AdminActivity[]>([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [assignmentEmail, setAssignmentEmail] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignmentPermissions, setAssignmentPermissions] = useState<string[]>(["all"]);
  const [showPassword, setShowPassword] = useState(false);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newAdminPermissions, setNewAdminPermissions] = useState<string[]>(["all"]);

  const [resetId, setResetId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [permissionEditId, setPermissionEditId] = useState<number | null>(null);
  const [editedPermissions, setEditedPermissions] = useState<string[]>([]);
  const [savingPermissions, setSavingPermissions] = useState(false);

  useEffect(() => {
    if (!user || !SUPER_ADMIN_EMAILS.has(user.email.toLowerCase())) {
      setLocation("/login");
      return;
    }
    loadAdmins();
    loadActivity(1);
  }, [user]);

  const authHeaders = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  });

  const loadAdmins = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins`, { headers: authHeaders() });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      setAdmins(data.admins);
    } catch {
      toast({ variant: "destructive", title: "Could not load admins" });
    } finally {
      setLoading(false);
    }
  };

  const loadActivity = async (page = activityPage) => {
    setActivityLoading(true);
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/activity?page=${page}&limit=50`, {
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Could not load admin activity");
      const data = await res.json();
      setActivity(data.activity);
      setActivityTotal(data.total);
      setActivityPage(page);
    } catch (e: any) {
      toast({ variant: "destructive", title: "Could not load admin activity", description: e.message });
    } finally {
      setActivityLoading(false);
    }
  };

  const assignAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignmentEmail.trim()) return;
    setAssigning(true);
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ email: assignmentEmail.trim(), permissions: assignmentPermissions }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      if (data.created) {
        toast({
          title: "Admin account created",
          description: `A password setup code was sent to ${data.admin.email}. On the Forgot Password page, choose “I already have a code” to set their password.`,
        });
      } else {
        toast({
          title: "Admin access assigned",
          description: `${data.admin.name} must sign out and back in to access the Admin Dashboard.`,
        });
      }
      setAssignmentEmail("");
      setAssignmentPermissions(["all"]);
      setShowAssignForm(false);
      loadAdmins();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Failed to assign admin", description: e.message });
    } finally {
      setAssigning(false);
    }
  };

  const createAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name, email, password, permissions: newAdminPermissions }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      toast({ title: "Admin created", description: `${name} can now log in as an admin.` });
      setName(""); setEmail(""); setPassword(""); setNewAdminPermissions(["all"]); setShowForm(false);
      loadAdmins();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Failed to create admin", description: e.message });
    } finally {
      setCreating(false);
    }
  };

  const deleteAdmin = async (id: number, adminName: string, roleBeforeAdmin?: string | null) => {
    const message = roleBeforeAdmin
      ? `Remove admin access from "${adminName}" and restore their ${roleBeforeAdmin} account?`
      : `Permanently remove admin account "${adminName}"?`;
    if (!confirm(message)) return;
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins/${id}`, { method: "DELETE", headers: authHeaders() });
      if (!res.ok) throw new Error("Failed");
      toast({ title: roleBeforeAdmin ? "Admin access removed" : "Admin account removed" });
      loadAdmins();
    } catch {
      toast({ variant: "destructive", title: "Failed to remove admin" });
    }
  };

  const toggleStatus = async (id: number, currentStatus: string) => {
    const newStatus = currentStatus === "active" ? "suspended" : "active";
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins/${id}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) throw new Error("Failed");
      toast({ title: `Admin ${newStatus === "active" ? "activated" : "suspended"}` });
      loadAdmins();
    } catch {
      toast({ variant: "destructive", title: "Failed to update admin" });
    }
  };

  const resetPassword = async (id: number) => {
    if (!newPassword.trim()) { toast({ variant: "destructive", title: "Enter a new password" }); return; }
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins/${id}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ password: newPassword }),
      });
      if (!res.ok) throw new Error("Failed");
      toast({ title: "Password updated successfully" });
      setResetId(null); setNewPassword("");
    } catch {
      toast({ variant: "destructive", title: "Failed to update password" });
    }
  };

  const savePermissions = async (id: number) => {
    setSavingPermissions(true);
    try {
      const res = await fetch(`${getApiUrl()}/superadmin/admins/${id}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ permissions: editedPermissions }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to update access");
      toast({ title: "Admin access updated", description: "The new permissions are enforced immediately. The admin may need to refresh to update their menu." });
      setPermissionEditId(null);
      loadAdmins();
    } catch (e: any) {
      toast({ variant: "destructive", title: "Failed to update access", description: e.message });
    } finally {
      setSavingPermissions(false);
    }
  };

  const handleLogout = () => { logout(); setLocation("/"); };

  if (!user || !SUPER_ADMIN_EMAILS.has(user.email.toLowerCase())) return null;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-white/10 bg-black/40 backdrop-blur sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-red-500 to-orange-500 flex items-center justify-center shadow-lg">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-white font-bold text-sm leading-tight">Super Admin Control</p>
              <p className="text-xs text-red-400 font-medium">Restricted Access</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-green-500/10 border border-green-500/20 text-green-400 text-xs font-semibold">
              <BadgeCheck className="w-3.5 h-3.5" />
              {user.email}
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-white transition-all text-sm"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">

        {/* Warning banner */}
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex items-start gap-3">
          <Shield className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-red-400 font-bold text-sm mb-1">Super Admin Exclusive Area</p>
            <p className="text-muted-foreground text-xs">
              This dashboard is only accessible by <strong className="text-white">{Array.from(SUPER_ADMIN_EMAILS).join(" or ")}</strong>.
              Admins you create here can access <code className="text-accent">/admin/dashboard</code> but NOT this page.
            </p>
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { icon: Users, label: "Total Admins", value: admins.length, color: "text-primary" },
            { icon: CheckCircle, label: "Active Admins", value: admins.filter(a => a.status === "active").length, color: "text-green-400" },
            { icon: XCircle, label: "Suspended", value: admins.filter(a => a.status !== "active").length, color: "text-red-400" },
          ].map(s => (
            <div key={s.label} className="glass-panel rounded-2xl p-5">
              <div className={`w-10 h-10 rounded-xl bg-white/5 flex items-center justify-center mb-3 ${s.color}`}>
                <s.icon className="w-5 h-5" />
              </div>
              <div className="text-2xl font-bold text-white">{s.value}</div>
              <div className="text-sm text-muted-foreground mt-1">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Actions row */}
        <div className="flex items-center justify-between">
          <h2 className="text-white font-bold text-lg">Manage Admins</h2>
          <div className="flex gap-2">
            <button
              onClick={() => setLocation("/admin/dashboard")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-sm transition-all"
            >
              <LayoutDashboard className="w-4 h-4" /> Admin Dashboard
            </button>
            <button onClick={loadAdmins} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-white transition-all text-sm">
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            <button
              onClick={() => { setShowAssignForm(v => !v); setShowForm(false); }}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-sm transition-all"
            >
              <UserCheck className="w-4 h-4" />
              {showAssignForm ? "Cancel" : "Assign or Create by Email"}
            </button>
            <button
              onClick={() => setShowForm(v => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm hover:opacity-90 transition-all shadow-lg shadow-primary/25"
            >
              <UserPlus className="w-4 h-4" />
              {showForm ? "Cancel" : "Create Admin"}
            </button>
          </div>
        </div>

        {showAssignForm && (
          <form onSubmit={assignAdmin} className="glass-panel rounded-2xl p-6 space-y-4 border border-accent/30">
            <h3 className="text-white font-bold flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-accent" /> Assign or Create Admin by Email
            </h3>
            <p className="text-muted-foreground text-sm">
              Enter an active student, tutor, or investor email to grant admin access while keeping their account. For a new email, an admin account is created and a one-time password setup code is sent to that address.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="email"
                value={assignmentEmail}
                onChange={e => setAssignmentEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="person@example.com"
                className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
              <button
                type="submit"
                disabled={assigning || !assignmentEmail.trim()}
                className="flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm disabled:opacity-50"
              >
                {assigning ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                Add Admin
              </button>
            </div>
            <PermissionPicker value={assignmentPermissions} onChange={setAssignmentPermissions} />
          </form>
        )}

        {/* Create admin form */}
        {showForm && (
          <form onSubmit={createAdmin} className="glass-panel rounded-2xl p-6 space-y-4 border border-primary/30">
            <h3 className="text-white font-bold flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-primary" /> Create New Admin
            </h3>
            <p className="text-muted-foreground text-sm">
              The new admin will receive their login credentials. They can access <code className="text-accent">/admin/dashboard</code> but not this page.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-sm text-muted-foreground mb-1.5 block flex items-center gap-1.5">
                  <User className="w-4 h-4" /> Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  placeholder="Admin Name"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-muted-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
              <div>
                <label className="text-sm text-muted-foreground mb-1.5 block flex items-center gap-1.5">
                  <Mail className="w-4 h-4" /> Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  placeholder="admin@example.com"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-muted-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block flex items-center gap-1.5">
                <Lock className="w-4 h-4" /> Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="Min 8 characters"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 pr-12 text-white placeholder:text-muted-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
                <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-4 top-3.5 text-muted-foreground hover:text-white">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <PermissionPicker value={newAdminPermissions} onChange={setNewAdminPermissions} />
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2.5 rounded-xl bg-white/5 text-muted-foreground hover:text-white transition-colors text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-primary to-accent text-white font-bold text-sm hover:opacity-90 transition-all disabled:opacity-50"
              >
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                Create Admin
              </button>
            </div>
          </form>
        )}

        {/* Admin list */}
        <div className="glass-panel rounded-2xl overflow-hidden">
          {loading ? (
            <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-accent" /></div>
          ) : admins.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-4 text-center">
              <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center">
                <Users className="w-8 h-8 text-muted-foreground" />
              </div>
              <div>
                <p className="text-white font-bold mb-1">No admins yet</p>
                <p className="text-muted-foreground text-sm">Click "Add Admin" to create your first admin account.</p>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {admins.map(admin => (
                <div key={admin.id} className="p-5">
                  <div className="flex items-start gap-4">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-primary/30 to-accent/30 flex items-center justify-center shrink-0">
                      <span className="text-white font-bold">{admin.name.charAt(0).toUpperCase()}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <span className="text-white font-semibold">{admin.name}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${admin.status === "active" ? "bg-green-500/20 text-green-400" : "bg-red-500/20 text-red-400"}`}>
                          {admin.status}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground">{admin.email}</p>
                      <p className="text-xs text-accent mt-1">Access: {describePermissions(admin.adminPermissions)}</p>
                      {admin.roleBeforeAdmin && (
                        <p className="text-xs text-muted-foreground mt-1">Assigned from a {admin.roleBeforeAdmin} account</p>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">
                        Created {format(new Date(admin.createdAt), "MMM d, yyyy")}
                        {admin.lastLogin && ` · Last login ${format(new Date(admin.lastLogin), "MMM d, yyyy")}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        onClick={() => {
                          setPermissionEditId(permissionEditId === admin.id ? null : admin.id);
                          setEditedPermissions(admin.adminPermissions ?? ["all"]);
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent/10 text-accent hover:bg-accent/20 transition-colors"
                      >
                        <Shield className="w-3.5 h-3.5" /> Access
                      </button>
                      <button
                        onClick={() => toggleStatus(admin.id, admin.status)}
                        className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          admin.status === "active"
                            ? "bg-yellow-500/10 text-yellow-400 hover:bg-yellow-500/20"
                            : "bg-green-500/10 text-green-400 hover:bg-green-500/20"
                        }`}
                      >
                        {admin.status === "active" ? <><XCircle className="w-3.5 h-3.5" /> Suspend</> : <><CheckCircle className="w-3.5 h-3.5" /> Activate</>}
                      </button>
                      <button
                        onClick={() => setResetId(resetId === admin.id ? null : admin.id)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors"
                      >
                        <Key className="w-3.5 h-3.5" /> Password
                      </button>
                      <button
                        onClick={() => deleteAdmin(admin.id, admin.name, admin.roleBeforeAdmin)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>

                  {permissionEditId === admin.id && (
                    <div className="mt-4 ml-15 pl-15 space-y-3">
                      <PermissionPicker value={editedPermissions} onChange={setEditedPermissions} />
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => setPermissionEditId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white/5 text-muted-foreground hover:text-white text-xs"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => savePermissions(admin.id)}
                          disabled={savingPermissions}
                          className="px-3 py-1.5 rounded-lg bg-accent/20 text-accent hover:bg-accent/30 text-xs font-semibold disabled:opacity-50"
                        >
                          {savingPermissions ? "Saving..." : "Save access"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Inline password reset */}
                  {resetId === admin.id && (
                    <div className="mt-4 ml-15 flex gap-3 items-center pl-15">
                      <div className="flex-1 relative">
                        <input
                          type="text"
                          value={newPassword}
                          onChange={e => setNewPassword(e.target.value)}
                          placeholder="New password for this admin..."
                          className="w-full bg-white/5 border border-blue-500/30 rounded-xl px-4 py-2.5 text-white placeholder:text-muted-foreground text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                        />
                      </div>
                      <button
                        onClick={() => resetPassword(admin.id)}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors text-sm font-medium"
                      >
                        <Key className="w-4 h-4" /> Update
                      </button>
                      <button onClick={() => { setResetId(null); setNewPassword(""); }} className="text-muted-foreground hover:text-white transition-colors text-sm px-2">
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <section className="glass-panel rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-white font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-accent" /> Admin Activity
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Admin requests and sign-ins are listed. User-related actions show the target account and required reason; message content and query values are not recorded.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{activityTotal} events</span>
              <button
                onClick={() => loadActivity()}
                disabled={activityLoading}
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-muted-foreground hover:text-white text-xs disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${activityLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>
          {activityLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-accent" /></div>
          ) : activity.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No admin activity recorded yet.</p>
          ) : (
            <>
              <div className="divide-y divide-white/5">
                {activity.map((entry) => (
                  <div key={entry.id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm text-white font-medium">{entry.email ?? "Admin"}</span>
                      <span className="text-xs text-muted-foreground">
                        {format(new Date(entry.createdAt), "MMM d, yyyy h:mm:ss a")}
                      </span>
                    </div>
                    <p className="text-sm text-accent mt-1 break-all">{entry.details}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      IP: {entry.ipAddress} · Severity: {entry.severity}
                    </p>
                  </div>
                ))}
              </div>
              <div className="p-4 border-t border-white/10 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  Page {activityPage} of {Math.max(1, Math.ceil(activityTotal / 50))}
                </span>
                <div className="flex gap-2">
                  <button
                    onClick={() => loadActivity(activityPage - 1)}
                    disabled={activityLoading || activityPage <= 1}
                    className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-white disabled:opacity-40"
                  >
                    Newer
                  </button>
                  <button
                    onClick={() => loadActivity(activityPage + 1)}
                    disabled={activityLoading || activityPage * 50 >= activityTotal}
                    className="px-3 py-1.5 rounded-lg bg-white/5 text-xs text-white disabled:opacity-40"
                  >
                    Older
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Note about regular admin dashboard */}
        <div className="glass-panel rounded-2xl p-5 border border-accent/20">
          <h3 className="text-white font-bold mb-2 text-sm flex items-center gap-2">
            <Shield className="w-4 h-4 text-accent" /> Access Control Summary
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-muted-foreground">
            <div className="bg-white/5 rounded-xl p-3">
              <p className="text-red-400 font-semibold mb-1">Super Admin (you)</p>
              <p>Full access: this page + all admin pages. Can create, suspend, and delete other admins.</p>
            </div>
            <div className="bg-white/5 rounded-xl p-3">
              <p className="text-accent font-semibold mb-1">Regular Admins</p>
              <p>Receive only the sections selected for them, or All Admin Access. They cannot access this Super Admin panel.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
