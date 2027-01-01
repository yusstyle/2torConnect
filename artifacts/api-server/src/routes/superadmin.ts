import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable, notificationsTable } from "@workspace/db";
import { otpCodesTable } from "@workspace/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { randomBytes, randomInt } from "crypto";
import { sendOtpEmail } from "../lib/email";
import { requireSuperAdmin, SUPER_ADMIN_EMAIL } from "../lib/auth-middleware";
import { parseAdminPermissions } from "../lib/admin-permissions";
import { initSecurityTable } from "../lib/security";

const router: IRouter = Router();

router.get("/activity", requireSuperAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Math.trunc(Number(req.query.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit) || 50)));
    const offset = (page - 1) * limit;
    await initSecurityTable();

    const [activityResult, countResult] = await Promise.all([
      db.execute(sql`
        SELECT id, severity, ip_address as "ipAddress", user_agent as "userAgent",
               email, details, created_at as "createdAt"
        FROM security_audit_logs
        WHERE event_type = 'admin_action'
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `),
      db.execute(sql`
        SELECT COUNT(*) AS total
        FROM security_audit_logs
        WHERE event_type = 'admin_action'
      `),
    ]);

    res.json({
      activity: activityResult.rows,
      total: Number(countResult.rows[0]?.total ?? 0),
      page,
      limit,
    });
  } catch (err) {
    req.log.error({ err }, "failed to fetch admin activity");
    res.status(500).json({ error: "Failed to fetch admin activity" });
  }
});

router.get("/admins", requireSuperAdmin, async (req, res) => {
  try {
    const admins = await db
      .select({ id: usersTable.id, name: usersTable.name, email: usersTable.email, status: usersTable.status, roleBeforeAdmin: usersTable.roleBeforeAdmin, adminPermissions: usersTable.adminPermissions, createdAt: usersTable.createdAt, lastLogin: usersTable.lastLogin })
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
    const permissions = req.body.permissions === undefined
      ? ["all"] as const
      : parseAdminPermissions(req.body.permissions);
    if (!permissions) {
      res.status(400).json({ error: "Admin permissions are invalid" });
      return;
    }

    const isAssignment = req.body.userId !== undefined || (
      typeof req.body.email === "string" &&
      req.body.name === undefined &&
      req.body.password === undefined
    );
    if (isAssignment) {
      let existing: typeof usersTable.$inferSelect | undefined;
      let email = "";
      let createByEmail = false;
      if (req.body.userId !== undefined) {
        const userId = Number(req.body.userId);
        if (!Number.isInteger(userId) || userId < 1) {
          res.status(400).json({ error: "A valid userId is required" });
          return;
        }
        [existing] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
      } else {
        createByEmail = true;
        email = req.body.email.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({ error: "A valid email is required" });
          return;
        }
        if ([SUPER_ADMIN_EMAIL, "yusstyle13@gmail.com"].includes(email)) {
          res.status(400).json({ error: "Cannot assign a protected super admin account" });
          return;
        }
        [existing] = await db.select().from(usersTable).where(eq(usersTable.email, email)).limit(1);
      }

      if (!existing && createByEmail) {
        const localPart = email.split("@")[0] ?? "";
        const name = localPart
          .split(/[._+-]+/)
          .filter(Boolean)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(" ") || "New Admin";
        const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
        const setupCode = randomInt(100000, 1000000).toString();
        const [createdUser] = await db.transaction(async (tx) => {
          const [user] = await tx.insert(usersTable).values({
            name,
            email,
            passwordHash,
            role: "admin",
            status: "active",
            adminPermissions: [...permissions],
          }).returning();
          await tx.delete(otpCodesTable).where(and(
            eq(otpCodesTable.email, email),
            eq(otpCodesTable.purpose, "password_reset"),
          ));
          await tx.insert(otpCodesTable).values({
            email,
            code: setupCode,
            purpose: "password_reset",
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          });
          return [user];
        });
        const emailSent = await sendOtpEmail(email, setupCode, "password_reset");
        if (!emailSent) {
          await db.transaction(async (tx) => {
            await tx.delete(otpCodesTable).where(and(
              eq(otpCodesTable.email, email),
              eq(otpCodesTable.code, setupCode),
            ));
            await tx.delete(usersTable).where(eq(usersTable.id, createdUser.id));
          });
          res.status(502).json({ error: "Could not send the password setup email, so the admin account was not created" });
          return;
        }
        res.status(201).json({
          admin: { id: createdUser.id, name: createdUser.name, email: createdUser.email, status: createdUser.status, createdAt: createdUser.createdAt },
          created: true,
        });
        return;
      }

      if (!existing || !["student", "tutor", "investor"].includes(existing.role) || existing.status !== "active") {
        res.status(400).json({ error: "No active student, tutor, or investor account found for that email" });
        return;
      }
      if ([SUPER_ADMIN_EMAIL, "yusstyle13@gmail.com"].includes(existing.email.toLowerCase())) {
        res.status(400).json({ error: "Cannot assign a protected super admin account" });
        return;
      }
      const user = await db.transaction(async (tx) => {
        const [updatedUser] = await tx.update(usersTable)
          .set({ role: "admin", roleBeforeAdmin: existing.role, adminPermissions: [...permissions] })
          .where(and(
            eq(usersTable.id, existing.id),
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
      adminPermissions: [...permissions],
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
    if (req.body.permissions !== undefined) {
      const permissions = parseAdminPermissions(req.body.permissions);
      if (!permissions) {
        res.status(400).json({ error: "Admin permissions are invalid" });
        return;
      }
      updates.adminPermissions = [...permissions];
    }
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
        .set({ role: existing.roleBeforeAdmin, roleBeforeAdmin: null, adminPermissions: null })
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
