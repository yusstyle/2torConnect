import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable, studentsTable, tutorsTable, investorsTable, notificationsTable } from "@workspace/db";
import { eq, ilike, or, count, and } from "drizzle-orm";
import { UpdateUserBody } from "@workspace/api-zod";
import { hasAdminPermission, requireAuth, requireAdminPermission } from "../lib/auth-middleware";
import { requireAdminActionReason } from "../lib/security";

const router: IRouter = Router();

// GET /users - Admin access only: lists all users with their full data & verification documents
router.get("/", requireAdminPermission("user_management"), async (req, res) => {
  try {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const { role, status, search } = req.query;

    const conditions = [];
    if (role) conditions.push(eq(usersTable.role, role as any));
    if (status) conditions.push(eq(usersTable.status, status as any));
    if (search) {
      conditions.push(or(
        ilike(usersTable.name, `%${search}%`),
        ilike(usersTable.email, `%${search}%`)
      )!);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const users = await db.select().from(usersTable).where(where).limit(limit).offset(offset).orderBy(usersTable.createdAt);
    const [{ value: total }] = await db.select({ value: count() }).from(usersTable).where(where);

    const userIds = users.map(u => u.id);
    const studentMap = new Map<number, any>();
    const tutorMap = new Map<number, any>();
    const investorMap = new Map<number, any>();
    if (userIds.length > 0) {
      const sRows = await db.select().from(studentsTable);
      for (const s of sRows) if (userIds.includes(s.userId)) studentMap.set(s.userId, s);
      const tRows = await db.select().from(tutorsTable);
      for (const t of tRows) if (userIds.includes(t.userId)) tutorMap.set(t.userId, t);
      const iRows = await db.select().from(investorsTable);
      for (const i of iRows) if (userIds.includes(i.userId)) investorMap.set(i.userId, i);
    }

    res.json({
      users: users.map(u => {
        const s = studentMap.get(u.id);
        const t = tutorMap.get(u.id);
        const inv = investorMap.get(u.id);
        const documentUrl = s?.idCardUrl ?? t?.schoolIdUrl ?? inv?.idCardUrl ?? null;
        return {
          id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, status: u.status,
          avatarUrl: u.avatarUrl ?? null, createdAt: u.createdAt, lastLogin: u.lastLogin,
          country: u.country ?? inv?.country ?? null,
          university: s?.university ?? t?.university ?? null,
          level: s?.admissionType ?? t?.level ?? null,
          subjects: t?.subjects ?? null,
          aboutYou: t?.aboutYou ?? null,
          isVerified: t?.isVerified ?? inv?.isVerified ?? null,
          documentUrl,
          idReuploadRequested: s?.idReuploadRequested ?? t?.idReuploadRequested ?? false,
        };
      }),
      total: Number(total),
      page,
      limit,
    });
  } catch (err) {
    req.log.error({ err }, "list users error");
    res.status(500).json({ error: "Failed to list users" });
  }
});

// GET /users/:id - Must be authenticated: user can view own profile, admin can view any
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const isSelf = req.user?.id === id;
    if (!isSelf && req.user?.role !== "admin") {
      res.status(403).json({ error: "Forbidden: You can only view your own profile" });
      return;
    }
    if (!isSelf && !await hasAdminPermission(req.user!.id, "user_management")) {
      res.status(403).json({ error: "Forbidden: User management access required" });
      return;
    }

    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json({ id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, status: user.status, avatarUrl: user.avatarUrl ?? null, createdAt: user.createdAt, lastLogin: user.lastLogin });
  } catch (err) {
    req.log.error({ err }, "get user error");
    res.status(500).json({ error: "Failed to get user" });
  }
});

// PATCH /users/:id - Must be authenticated: user can update own info, only admin can change status
router.patch("/:id", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const isSelf = req.user?.id === id;
    if (!isSelf && req.user?.role !== "admin") {
      res.status(403).json({ error: "Forbidden: You can only update your own profile" });
      return;
    }
    if (!isSelf && !await hasAdminPermission(req.user!.id, "user_management")) {
      res.status(403).json({ error: "Forbidden: User management access required" });
      return;
    }
    if (!isSelf && req.user?.role === "admin" && !requireAdminActionReason(req, res)) return;

    const body = UpdateUserBody.parse(req.body);
    const updateData: any = {};
    if (body.status) {
      if (req.user?.role !== "admin" || !await hasAdminPermission(req.user.id, "user_management")) {
        res.status(403).json({ error: "Forbidden: User management access required" });
        return;
      }
      updateData.status = body.status;
    }
    if (body.name) updateData.name = body.name;
    if ("phone" in body) updateData.phone = body.phone ?? null;

    const [user] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, id)).returning();
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res.json({ id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone, status: user.status, avatarUrl: user.avatarUrl ?? null, createdAt: user.createdAt, lastLogin: user.lastLogin });
  } catch (err) {
    req.log.error({ err }, "update user error");
    res.status(500).json({ error: "Failed to update user" });
  }
});

// PATCH /users/:id/username - Must be authenticated
router.patch("/:id/username", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const isSelf = req.user?.id === id;
    if (!isSelf && req.user?.role !== "admin") {
      res.status(403).json({ error: "Forbidden: You can only update your own username" });
      return;
    }
    if (!isSelf && !await hasAdminPermission(req.user!.id, "transactions")) {
      res.status(403).json({ error: "Forbidden: Transactions access required" });
      return;
    }
    if (!isSelf && req.user?.role === "admin" && !requireAdminActionReason(req, res)) return;

    const { username } = req.body;
    if (!username?.trim()) { res.status(400).json({ error: "Username is required" }); return; }
    const clean = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (clean.length < 3) { res.status(400).json({ error: "Username must be at least 3 characters (letters, numbers, underscores only)" }); return; }
    if (clean.length > 30) { res.status(400).json({ error: "Username must be 30 characters or less" }); return; }
    const [existing] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.username, clean)).limit(1);
    if (existing && existing.id !== id) { res.status(409).json({ error: "That username is already taken" }); return; }
    const [user] = await db.update(usersTable).set({ username: clean }).where(eq(usersTable.id, id)).returning();
    if (!user) { res.status(404).json({ error: "User not found" }); return; }
    res.json({ success: true, username: user.username });
  } catch (err) {
    req.log.error({ err }, "update username error");
    res.status(500).json({ error: "Failed to update username" });
  }
});

// PATCH /users/:id/bank-details - Must be authenticated
router.patch("/:id/bank-details", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const isSelf = req.user?.id === id;
    if (!isSelf && req.user?.role !== "admin") {
      res.status(403).json({ error: "Forbidden: You can only update your own bank details" });
      return;
    }
    if (!isSelf && !await hasAdminPermission(req.user!.id, "transactions")) {
      res.status(403).json({ error: "Forbidden: Transactions access required" });
      return;
    }
    if (!isSelf && req.user?.role === "admin" && !requireAdminActionReason(req, res)) return;

    const { bankName, bankAccountNumber, bankAccountName } = req.body;
    if (!bankName?.trim() || !bankAccountNumber?.trim() || !bankAccountName?.trim()) {
      res.status(400).json({ error: "Bank name, account number, and account name are all required" });
      return;
    }
    if (bankAccountNumber.replace(/\D/g, "").length < 10) {
      res.status(400).json({ error: "Account number must be at least 10 digits" });
      return;
    }
    const [user] = await db
      .update(usersTable)
      .set({ bankName: bankName.trim(), bankAccountNumber: bankAccountNumber.trim(), bankAccountName: bankAccountName.trim() })
      .where(eq(usersTable.id, id))
      .returning();
    if (!user) { res.status(404).json({ error: "User not found" }); return; }
    res.json({ success: true, bankName: user.bankName, bankAccountNumber: user.bankAccountNumber, bankAccountName: user.bankAccountName });
  } catch (err) {
    req.log.error({ err }, "update bank details error");
    res.status(500).json({ error: "Failed to update bank details" });
  }
});

// PATCH /users/:id/verify - Strictly Admin only
router.patch("/:id/verify", requireAdminPermission("user_management"), async (req, res) => {
  try {
    if (!requireAdminActionReason(req, res)) return;
    const userId = Number(req.params.id);
    const { isVerified } = req.body;
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (!user) { res.status(404).json({ error: "User not found" }); return; }

    if (user.role === "tutor") {
      const [updated] = await db.update(tutorsTable).set({ isVerified: !!isVerified }).where(eq(tutorsTable.userId, userId)).returning();
      if (!updated) { res.status(404).json({ error: "Tutor profile not found" }); return; }
      res.json({ isVerified: updated.isVerified });
    } else if (user.role === "investor") {
      const [updated] = await db.update(investorsTable).set({ isVerified: !!isVerified }).where(eq(investorsTable.userId, userId)).returning();
      if (!updated) { res.status(404).json({ error: "Investor profile not found" }); return; }
      res.json({ isVerified: updated.isVerified });
    } else {
      res.status(400).json({ error: "Only tutors and investors can be verified" });
    }
  } catch (err) {
    req.log.error({ err }, "verify user error");
    res.status(500).json({ error: "Failed to update verification status" });
  }
});

router.post("/:id/request-id-reupload", requireAdminPermission("user_management"), async (req, res) => {
  try {
    if (!requireAdminActionReason(req, res)) return;
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId < 1) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }

    const [user] = await db.select({
      id: usersTable.id,
      role: usersTable.role,
    }).from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (!user) { res.status(404).json({ error: "User not found" }); return; }
    if (user.role !== "student" && user.role !== "tutor") {
      res.status(400).json({ error: "ID re-upload requests are only available for students and tutors" });
      return;
    }

    const requestResult = await db.transaction(async (tx) => {
      if (user.role === "student") {
        const [updated] = await tx.update(studentsTable)
          .set({ idReuploadRequested: true })
          .where(and(eq(studentsTable.userId, userId), eq(studentsTable.idReuploadRequested, false)))
          .returning({ userId: studentsTable.userId });
        if (!updated) {
          const [profile] = await tx.select({ userId: studentsTable.userId })
            .from(studentsTable).where(eq(studentsTable.userId, userId)).limit(1);
          return !profile ? "missing" : "pending";
        }
      } else {
        const [updated] = await tx.update(tutorsTable)
          .set({ idReuploadRequested: true, isVerified: false })
          .where(and(eq(tutorsTable.userId, userId), eq(tutorsTable.idReuploadRequested, false)))
          .returning({ userId: tutorsTable.userId });
        if (!updated) {
          const [profile] = await tx.select({ userId: tutorsTable.userId })
            .from(tutorsTable).where(eq(tutorsTable.userId, userId)).limit(1);
          return !profile ? "missing" : "pending";
        }
      }

      await tx.insert(notificationsTable).values({
        userId,
        type: "id_reupload_requested",
        title: "Please upload your ID again",
        message: "An admin needs you to upload a clear, current school ID card. Open your profile to upload it.",
        link: "/profile",
      });
      return "requested";
    });

    if (requestResult === "missing") {
      res.status(404).json({ error: `${user.role === "student" ? "Student" : "Tutor"} profile not found` });
      return;
    }
    if (requestResult === "pending") {
      res.status(409).json({ error: "An ID re-upload request is already pending" });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "request ID re-upload error");
    res.status(500).json({ error: "Failed to request ID re-upload" });
  }
});

export default router;
