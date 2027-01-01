import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable, tutorsTable, studentsTable, otpCodesTable } from "@workspace/db";
import { eq, and, gt, lt } from "drizzle-orm";
import { randomInt } from "crypto";
import bcrypt from "bcryptjs";
import multer from "multer";
import path from "path";
import fs from "fs";
import { persistUpload } from "../lib/cloudinary";
import {
  RegisterStudentBody,
  LoginBody,
} from "@workspace/api-zod";
import { investorsTable } from "@workspace/db";
import { sendOtpEmail } from "../lib/email";
import { signToken, verifyToken } from "../lib/jwt";
import { requireAuth } from "../lib/auth-middleware";
import { authRateLimiter } from "../lib/rate-limiter";
import { extractClientMeta, validatePasswordStrength, isAccountLocked, recordFailedLogin, recordSuccessfulLogin, logSecurityEvent } from "../lib/security";

const router: IRouter = Router();
const SUPER_ADMIN_EMAIL = "admin2-yusstyle@gmail.com";

function serializeUser(u: any) {
  return { id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, status: u.status, avatarUrl: u.avatarUrl ?? null, username: u.username ?? null, adminPermissions: u.adminPermissions ?? null, createdAt: u.createdAt, lastLogin: u.lastLogin };
}

// Vercel's serverless filesystem is read-only outside /tmp, and /tmp is wiped
// between invocations -- writing avatars/ID documents to disk "succeeds" but
// the file is gone (404) by the time it's requested. We buffer uploads in
// memory and push them to Vercel Blob storage instead. Locally (no
// BLOB_READ_WRITE_TOKEN set) we fall back to writing to ./uploads/* so
// development keeps working without needing a Blob store.
const useBlobStorage = !!process.env.BLOB_READ_WRITE_TOKEN;

const BASE_UPLOAD_DIR = process.env.VERCEL
  ? "/tmp/uploads"
  : path.join(process.cwd(), "uploads");

const uploadDir = path.join(BASE_UPLOAD_DIR, "school-ids");
const investorUploadDir = path.join(BASE_UPLOAD_DIR, "investor-ids");
const avatarUploadDir = path.join(BASE_UPLOAD_DIR, "avatars");

if (!useBlobStorage) {
  [uploadDir, investorUploadDir, avatarUploadDir].forEach((dir) => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

/**
 * Persists an in-memory uploaded file (multer memoryStorage) either to
 * Vercel Blob (production) or to local disk under `localDir` (dev), and
 * returns the public URL to store on the record.
 */


const avatarStorage = multer.memoryStorage();
const uploadAvatar = multer({ storage: avatarStorage, limits: { fileSize: 5 * 1024 * 1024 } }).single("avatar");

const authMiddleware = requireAuth;

router.post("/avatar", authMiddleware, (req: any, res) => {
  uploadAvatar(req, res, async (err) => {
    if (err) { res.status(400).json({ error: "Upload failed", message: err.message }); return; }
    if (!req.file) { res.status(400).json({ error: "No file provided" }); return; }
    try {
      const ext = path.extname(req.file.originalname) || ".jpg";
      const filename = `avatar-${req.authUser?.id ?? "unknown"}-${Date.now()}${ext}`;
      const { url: avatarUrl } = await persistUpload(req.file.buffer, "avatars", filename);
      const [user] = await db.update(usersTable).set({ avatarUrl }).where(eq(usersTable.id, req.authUser.id)).returning();
      if (!user) { res.status(404).json({ error: "User not found" }); return; }
      res.json({ avatarUrl, user: serializeUser(user) });
    } catch (e: any) {
      req.log?.error?.({ err: e }, "avatar upload error");
      res.status(500).json({ error: "Failed to save avatar", message: e?.message });
    }
  });
});

router.post("/id-card", authMiddleware, (req: any, res) => {
  uploadSchoolId(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: "File upload failed", message: uploadErr.message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No file provided" });
      return;
    }
    if (!["student", "tutor"].includes(req.authUser?.role)) {
      res.status(403).json({ error: "Only students and tutors can upload a school ID" });
      return;
    }

    try {
      const userId = req.authUser.id;
      const ext = path.extname(req.file.originalname) || ".jpg";
      const filename = `school-id-${userId}-${Date.now()}${ext}`;
      const { url } = await persistUpload(req.file.buffer, "ids", filename);

      if (req.authUser.role === "student") {
        const [student] = await db.update(studentsTable)
          .set({ idCardUrl: url, idReuploadRequested: false })
          .where(eq(studentsTable.userId, userId))
          .returning({ userId: studentsTable.userId });
        if (!student) { res.status(404).json({ error: "Student profile not found" }); return; }
      } else {
        const [tutor] = await db.update(tutorsTable)
          .set({ schoolIdUrl: url, idReuploadRequested: false, isVerified: false })
          .where(eq(tutorsTable.userId, userId))
          .returning({ userId: tutorsTable.userId });
        if (!tutor) { res.status(404).json({ error: "Tutor profile not found" }); return; }
      }

      res.json({ success: true, documentUrl: url });
    } catch (err) {
      req.log.error({ err }, "school ID re-upload error");
      res.status(500).json({ error: "Failed to save school ID" });
    }
  });
});

const uploadSchoolId = multer({
  storage: multer.memoryStorage(),
  // Raised from 10MB: modern phone camera photos routinely exceed 10MB,
  // which was rejecting valid ID photos immediately on selection.
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [".jpg", ".jpeg", ".png", ".pdf"];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  },
}).single("schoolIdCard");

const uploadInvestorId = multer({
  storage: multer.memoryStorage(),
  // Raised from 10MB: modern phone camera photos routinely exceed 10MB,
  // which was rejecting valid ID photos immediately on selection.
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [".jpg", ".jpeg", ".png", ".pdf"];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  },
}).single("idCard");

router.post("/register/student", authRateLimiter, async (req, res) => {
  try {
    const body = RegisterStudentBody.parse(req.body);
    const pwdErr = validatePasswordStrength(body.password);
    if (pwdErr) { res.status(400).json({ error: pwdErr }); return; }
    const existing = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
    if (existing.length > 0) {
      res.status(400).json({ error: "Email already in use" });
      return;
    }
    const passwordHash = await bcrypt.hash(body.password.trim(), 10);
    const [user] = await db.insert(usersTable).values({
      name: body.name,
      email: body.email,
      passwordHash,
      role: "student",
      phone: body.phone ?? null,
      status: "active",
      country: (body as any).country ?? null,
    }).returning();
    await db.insert(studentsTable).values({
      userId: user.id,
      university: body.university ?? null,
      admissionType: body.admissionType ?? null,
      jambScore: body.jambScore ?? null,
      accountPlan: "free",
    });
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    res.status(201).json({ user: serializeUser(user), token });
  } catch (err: any) {
    console.error(err);
    console.error("REGISTER ERROR:", err); req.log.error({ err }, "register student error");
    res.status(400).json({ error: "Registration failed" });
  }
});

router.post("/register/tutor", authRateLimiter, (req, res) => {
  uploadSchoolId(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: "File upload failed", message: uploadErr.message });
      return;
    }
    try {
      const body = req.body;
      if (!body.name || !body.email || !body.password) {
        res.status(400).json({ error: "Name, email and password are required" });
        return;
      }
      const pwdErr = validatePasswordStrength(body.password);
      if (pwdErr) { res.status(400).json({ error: pwdErr }); return; }
      if (body.password !== body.confirmPassword) {
        res.status(400).json({ error: "Passwords do not match" });
        return;
      }
      if (body.cgpa && (Number(body.cgpa) < 0 || Number(body.cgpa) > 5)) {
        res.status(400).json({ error: "CGPA must be between 0 and 5" });
        return;
      }
      const existing = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
      if (existing.length > 0) {
        res.status(400).json({ error: "Email already in use" });
        return;
      }
      const passwordHash = await bcrypt.hash(body.password.trim(), 10);
      const [user] = await db.insert(usersTable).values({
        name: body.name,
        email: body.email,
        passwordHash,
        role: "tutor",
        phone: body.phone ?? null,
        status: "pending",
        country: body.country ?? null,
      }).returning();
      const subjects = body.subjects
        ? (typeof body.subjects === "string" ? JSON.parse(body.subjects) : body.subjects)
        : null;
      const schoolIdUrl = req.file
        ? (await persistUpload(req.file.buffer, "ids", `school-id-${user.id}-${Date.now()}${path.extname(req.file.originalname) || ".jpg"}`)).url
        : null;
      await db.insert(tutorsTable).values({
        userId: user.id,
        university: body.university ?? null,
        faculty: body.faculty ?? null,
        department: body.department ?? null,
        level: body.level ?? null,
        aboutYou: body.aboutYou ?? null,
        subjects,
        cgpa: body.cgpa ? String(Number(body.cgpa).toFixed(2)) : null,
        schoolIdUrl,
        isVerified: false,
      });
      const token = signToken({ id: user.id, role: user.role, email: user.email });
      res.status(201).json({ user: serializeUser(user), token });
    } catch (err: any) {
    console.error(err);
      req.log.error({ err }, "register tutor error");
      res.status(400).json({ error: "Registration failed" });
    }
  });
});

router.post("/register/investor", authRateLimiter, (req, res) => {
  uploadInvestorId(req, res, async (uploadErr) => {
    if (uploadErr) { res.status(400).json({ error: "File upload failed", message: uploadErr.message }); return; }
    try {
      const body = req.body;
      if (!body.name || !body.email || !body.password) { res.status(400).json({ error: "Name, email and password are required" }); return; }
      if (body.password !== body.confirmPassword) { res.status(400).json({ error: "Passwords do not match" }); return; }
      const pwdErr = validatePasswordStrength(body.password);
      if (pwdErr) { res.status(400).json({ error: pwdErr }); return; }
      if (!body.businessName?.trim()) { res.status(400).json({ error: "Business name is required" }); return; }
      const existing = await db.select().from(usersTable).where(eq(usersTable.email, body.email)).limit(1);
      if (existing.length > 0) {
        res.status(400).json({ error: "Email already in use" }); return;
      }
      const passwordHash = await bcrypt.hash(body.password.trim(), 10);
      const [user] = await db.insert(usersTable).values({
        name: body.name, email: body.email, passwordHash, role: "investor",
        phone: body.phone ?? null, status: "pending",
        country: body.country ?? null,
      }).returning();
      const idCardUrl = req.file
        ? (await persistUpload(req.file.buffer, "ids", `investor-id-${user.id}-${Date.now()}${path.extname(req.file.originalname) || ".jpg"}`)).url
        : null;
      await db.insert(investorsTable).values({
        userId: user.id,
        businessName: body.businessName,
        country: body.country ?? null,
        bio: body.bio ?? null,
        websiteUrl: body.websiteUrl ?? null,
        idCardUrl,
      });
      const token = signToken({ id: user.id, role: user.role, email: user.email });
      res.status(201).json({ user: serializeUser(user), token });
    } catch (err: any) {
    console.error(err);
      req.log.error({ err }, "register investor error");
      res.status(400).json({ error: "Registration failed" });
    }
  });
});

router.post("/login", authRateLimiter, async (req, res) => {
  try {
    const { ipAddress, userAgent } = extractClientMeta(req);
    const { email, password } = req.body;
    if (!email || !password) {
      res.status(400).json({ error: "Email and password are required" }); return;
    }
    const normalizedEmail = email.trim().toLowerCase();

    // 1. Account Lockout verification (anti-brute force)
    const { locked, remainingMinutes } = isAccountLocked(normalizedEmail);
    if (locked) {
      await logSecurityEvent({
        eventType: "account_locked",
        severity: "critical",
        ipAddress,
        userAgent,
        email: normalizedEmail,
        details: `Login attempt blocked: account locked for ${remainingMinutes} more minutes`,
      });
      res.status(423).json({
        error: "Account Locked",
        message: `This account is temporarily locked due to 5 consecutive failed login attempts. Please try again in ${remainingMinutes} minutes.`,
      });
      return;
    }

    const [user] = await db.select().from(usersTable).where(eq(usersTable.email, normalizedEmail)).limit(1);
    if (!user) {
      const { locked: nowLocked, remainingAttempts } = recordFailedLogin(normalizedEmail);
      await logSecurityEvent({
        eventType: nowLocked ? "account_locked" : "failed_login",
        severity: nowLocked ? "critical" : "warning",
        ipAddress,
        userAgent,
        email: normalizedEmail,
        details: nowLocked ? "Account locked after 5 failed attempts" : `Failed login attempt. ${remainingAttempts} attempts remaining`,
      });
      res.status(401).json({
        error: "Invalid email or password",
        message: nowLocked
          ? "Account is now locked for 15 minutes due to 5 failed attempts."
          : `Invalid email or password. ${remainingAttempts} attempts remaining.`,
      });
      return;
    }

    const valid = await bcrypt.compare(password.trim(), user.passwordHash);
    if (!valid) {
      const { locked: nowLocked, remainingAttempts } = recordFailedLogin(normalizedEmail);
      await logSecurityEvent({
        eventType: nowLocked ? "account_locked" : "failed_login",
        severity: nowLocked ? "critical" : "warning",
        ipAddress,
        userAgent,
        email: normalizedEmail,
        details: nowLocked ? "Account locked after 5 failed attempts" : `Failed login attempt. ${remainingAttempts} attempts remaining`,
      });
      res.status(401).json({
        error: "Invalid email or password",
        message: nowLocked
          ? "Account is now locked for 15 minutes due to 5 failed attempts."
          : `Invalid email or password. ${remainingAttempts} attempts remaining.`,
      });
      return;
    }

    if (user.status !== "active") {
      await logSecurityEvent({
        eventType: "unauthorized_probe",
        severity: "warning",
        ipAddress,
        userAgent,
        email: normalizedEmail,
        details: `Suspended/inactive account attempted login (${user.status})`,
      });
      res.status(403).json({ error: "Account is suspended or inactive. Please contact support." });
      return;
    }

    // Login successful
    recordSuccessfulLogin(normalizedEmail);
    await logSecurityEvent({
      eventType: "successful_login",
      severity: "info",
      ipAddress,
      userAgent,
      email: normalizedEmail,
      details: `User ${user.name} (${user.role}) logged in successfully`,
    });
    if (user.role === "admin") {
      await logSecurityEvent({
        eventType: "admin_action",
        severity: "info",
        ipAddress,
        userAgent,
        email: normalizedEmail,
        details: `Admin #${user.id}: authenticated login`,
      });
    }

    await db.update(usersTable).set({ lastLogin: new Date() }).where(eq(usersTable.id, user.id));
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    res.json({ user: serializeUser(user), token });
  } catch (err: any) {
    console.error(err);
    req.log.error({ err }, "login error");
    res.status(500).json({ error: "Login failed. Please try again." });
  }
});

function generateOtp(): string {
  return randomInt(100000, 1000000).toString();
}

router.post("/send-otp", authRateLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email?.trim()) {
      res.status(400).json({ error: "Email is required" }); return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const [user] = await db.select().from(usersTable).where(eq(usersTable.email, normalizedEmail)).limit(1);
    if (!user) {
      res.status(200).json({ success: true, message: "If that email is registered, an OTP has been sent." }); return;
    }

    await db.delete(otpCodesTable).where(and(eq(otpCodesTable.email, normalizedEmail), eq(otpCodesTable.purpose, "login")));

    const code = generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.insert(otpCodesTable).values({ email: normalizedEmail, code, purpose: "login", expiresAt });

    const emailSent = await sendOtpEmail(normalizedEmail, code);
    const emailConfigured = !!(process.env["SMTP_USER"] && process.env["SMTP_PASS"]);

    res.json({ success: true, emailConfigured, emailSent, message: "OTP sent to your email. It expires in 10 minutes." });
  } catch (err: any) {
    console.error(err);
    req.log.error({ err }, "send otp error");
    res.status(500).json({ error: "Failed to send OTP" });
  }
});

router.post("/verify-otp", authRateLimiter, async (req, res) => {
  try {
    const { email, code } = req.body;
    if (!email?.trim() || !code?.trim()) {
      res.status(400).json({ error: "Email and OTP code are required" }); return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const now = new Date();

    const [otpRecord] = await db.select().from(otpCodesTable)
      .where(and(
        eq(otpCodesTable.email, normalizedEmail),
        eq(otpCodesTable.code, code.trim()),
        eq(otpCodesTable.purpose, "login"),
        eq(otpCodesTable.used, false)
      ))
      .limit(1);

    if (!otpRecord) {
      res.status(400).json({ error: "Invalid OTP code" }); return;
    }
    if (otpRecord.expiresAt < now) {
      res.status(400).json({ error: "OTP has expired. Please request a new one." }); return;
    }

    await db.update(otpCodesTable).set({ used: true }).where(eq(otpCodesTable.id, otpRecord.id));

    const [user] = await db.select().from(usersTable).where(eq(usersTable.email, normalizedEmail)).limit(1);
    if (!user) {
      res.status(404).json({ error: "User not found" }); return;
    }
    if (user.status !== "active") {
      res.status(403).json({ error: "Account is suspended or inactive. Please contact support." }); return;
    }

    await db.update(usersTable).set({ lastLogin: new Date() }).where(eq(usersTable.id, user.id));
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    res.json({ success: true, user: serializeUser(user), token });
  } catch (err: any) {
    console.error(err);
    req.log.error({ err }, "verify otp error");
    res.status(500).json({ error: "Failed to verify OTP" });
  }
});

router.post("/forgot-password", authRateLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email) return res.status(400).json({ error: "Email is required" });
    const [user] = await db.select({ email: usersTable.email }).from(usersTable).where(eq(usersTable.email, email)).limit(1);
    if (user) {
      await db.delete(otpCodesTable).where(and(eq(otpCodesTable.email, email), eq(otpCodesTable.purpose, "password_reset")));
      const code = generateOtp();
      await db.insert(otpCodesTable).values({ email, code, purpose: "password_reset", expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
      await sendOtpEmail(email, code, "password_reset");
    }
    return res.json({ success: true, message: "If an account exists for that email, a password reset code has been sent." });
  } catch (err: any) {
    req.log.error({ err }, "forgot password error");
    return res.status(500).json({ error: "Could not start password reset" });
  }
});

router.post("/reset-password", authRateLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password.trim() : "";
    if (!email || !code || !password) return res.status(400).json({ error: "Email, reset code, and new password are required" });
    const passwordError = validatePasswordStrength(password);
    if (passwordError) return res.status(400).json({ error: passwordError });
    const [otpRecord] = await db.select().from(otpCodesTable).where(and(
      eq(otpCodesTable.email, email),
      eq(otpCodesTable.code, code),
      eq(otpCodesTable.purpose, "password_reset"),
      eq(otpCodesTable.used, false)
    )).limit(1);
    if (!otpRecord) return res.status(400).json({ error: "Invalid reset code" });
    if (otpRecord.expiresAt < new Date()) return res.status(400).json({ error: "Reset code expired. Request a new one." });
    const passwordHash = await bcrypt.hash(password, 10);
    const resetCompleted = await db.transaction(async (tx) => {
      const [claimedCode] = await tx.update(otpCodesTable)
        .set({ used: true })
        .where(and(
          eq(otpCodesTable.id, otpRecord.id),
          eq(otpCodesTable.used, false),
          gt(otpCodesTable.expiresAt, new Date())
        ))
        .returning({ id: otpCodesTable.id });
      if (!claimedCode) return false;

      const [updatedUser] = await tx.update(usersTable)
        .set({ passwordHash })
        .where(eq(usersTable.email, email))
        .returning({ id: usersTable.id });
      if (!updatedUser) throw new Error("Account no longer exists");

      await tx.update(otpCodesTable).set({ used: true }).where(eq(otpCodesTable.email, email));
      return true;
    });
    if (!resetCompleted) return res.status(400).json({ error: "Reset code is invalid, expired, or already used" });
    return res.json({ success: true, message: "Password reset successfully. You can now sign in." });
  } catch (err: any) {
    req.log.error({ err }, "reset password error");
    return res.status(500).json({ error: "Could not reset password" });
  }
});

router.post("/logout", (_req, res) => {
  res.json({ success: true, message: "Logged out" });
});

router.get("/me", async (req, res) => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized" }); return;
  }
  const payload = verifyToken(auth);
  if (!payload) {
    res.status(401).json({ error: "Unauthorized: Invalid or expired token" }); return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, payload.id)).limit(1);
  if (!user) { res.status(401).json({ error: "Unauthorized" }); return; }
  res.json(serializeUser(user));
});

export default router;







