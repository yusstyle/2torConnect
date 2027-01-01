import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable, notificationsTable } from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { requireSuperAdmin, SUPER_ADMIN_EMAIL } from "../lib/auth-middleware";

const router: IRouter = Router();

router.get("/eligible-users", requireSuperAdmin, async (_req, res) => {
  try {
    const users = await db
      .select({ id: usersTable.id, name: usersTable.name, email: usersTable.email, role: usersTable.role })
      .from(usersTable)
      .where(and(
        inArray(usersTable.role, ["student", "tutor", "investor"]),
        eq(usersTable.status, "active"),
      ));
    res.json({ users: users.filter(u => u.email !== SUPER_ADMIN_EMAIL && u.email !== "yusstyle13@gmail.com") });
  } catch {
    res.status(500).json({ error: "Failed to list eligible users" });
  }
});

router.get("/admins", requireSuperAdmin, async (req, res) => {
  try {
    const admins = await db
      .select({ id: usersTable.id, name: usersTable.name, email: usersTable.email, status: usersTable.status, roleBeforeAdmin: usersTable.roleBeforeAdmin, createdAt: usersTable.createdAt, lastLogin: usersTable.lastLogin })
      .from(usersTable)
      .where(eq(usersTable.role, "admin"));
    const filtered = admins.filter(a => a.email !== SUPER_ADMIN_EMAIL && a.email !== "yusstyle13@gmail.com");
    res.json({ admins: filtered });
  } catch (err) {
    res.status(500).json({ error: "Failed to list admins" });
  }
});

router.post("/admins", requireSuperAdmin, async (req, res) => {
  try {
    if (req.body.userId !== undefined) {
      const userId = Number(req.body.userId);
      if (!Number.isInteger(userId) || userId < 1) {
        res.status(400).json({ error: "A valid userId is required" });
        return;
      }
      const [existing] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
      if (!existing || !["student", "tutor", "investor"].includes(existing.role) || existing.status !== "active") {
        res.status(400).json({ error: "Only active student, tutor, or investor accounts can be assigned as admins" });
        return;
      }
      if (existing.email === SUPER_ADMIN_EMAIL || existing.email === "yusstyle13@gmail.com") {
        res.status(400).json({ error: "Cannot assign a protected super admin account" });
        return;
      }
      const user = await db.transaction(async (tx) => {
        const [updatedUser] = await tx.update(usersTable)
          .set({ role: "admin", roleBeforeAdmin: existing.role })
          .where(and(
            eq(usersTable.id, userId),
            inArray(usersTable.role, ["student", "tutor", "investor"]),
            eq(usersTable.status, "active"),
          ))
          .returning();
        if (!updatedUser) return null;
        await tx.insert(notificationsTable).values({
          userId: updatedUser.id,
          type: "admin_access_assigned",
          title: "Admin access assigned",
          message: "Your account has been given admin access. Sign out and sign back in to open the Admin Dashboard.",
          link: "/admin/dashboard",
        });
        return updatedUser;
      });
      if (!user) {
        res.status(409).json({ error: "This account can no longer be assigned as an admin" });
        return;
      }
      res.status(201).json({ admin: { id: user.id, name: user.name, email: user.email, status: user.status, createdAt: user.createdAt } });
      return;
    }

    const { name, email, password } = req.body;
    if (!name?.trim() || !email?.trim() || !password?.trim()) {
      res.status(400).json({ error: "Name, email and password are required" });
      return;
    }
    if (email.trim().toLowerCase() === SUPER_ADMIN_EMAIL || email.trim().toLowerCase() === "yusstyle13@gmail.com") {
      res.status(400).json({ error: "Cannot create an admin with this email" });
      return;
    }
    const existing = await db.select().from(usersTable).where(eq(usersTable.email, email.trim().toLowerCase())).limit(1);
    if (existing.length > 0) {
      res.status(400).json({ error: "Email already in use" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const [user] = await db.insert(usersTable).values({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role: "admin",
      status: "active",
    }).returning();
    res.status(201).json({ admin: { id: user.id, name: user.name, email: user.email, status: user.status, createdAt: user.createdAt } });
  } catch (err) {
    res.status(500).json({ error: "Failed to create admin", message: String(err) });
  }
});

router.patch("/admins/:id", requireSuperAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { password, status } = req.body;
    const updates: any = {};
    if (password?.trim()) updates.passwordHash = await bcrypt.hash(password, 10);
    if (status) updates.status = status;
    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "Nothing to update" });
      return;
    }
    const [user] = await db.update(usersTable).set(updates).where(and(eq(usersTable.id, id), eq(usersTable.role, "admin"))).returning();
    if (!user) {
      res.status(404).json({ error: "Admin not found" });
      return;
    }
    res.json({ admin: { id: user.id, name: user.name, email: user.email, status: user.status } });
  } catch (err) {
    res.status(500).json({ error: "Failed to update admin" });
  }
});

router.delete("/admins/:id", requireSuperAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(usersTable).where(and(eq(usersTable.id, id), eq(usersTable.role, "admin"))).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Admin not found" });
      return;
    }
    if (existing.email === SUPER_ADMIN_EMAIL || existing.email === "yusstyle13@gmail.com") {
      res.status(403).json({ error: "Cannot delete the super admin" });
      return;
    }
    if (existing.roleBeforeAdmin) {
      await db.update(usersTable)
        .set({ role: existing.roleBeforeAdmin, roleBeforeAdmin: null })
        .where(eq(usersTable.id, id));
      res.json({ success: true, restoredRole: existing.roleBeforeAdmin });
      return;
    }
    await db.delete(usersTable).where(eq(usersTable.id, id));
    res.json({ success: true, deletedAccount: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete admin" });
  }
});

export default router;
