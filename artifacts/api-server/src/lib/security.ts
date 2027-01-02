import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";

export function extractClientMeta(req: Request) {
  const forwarded = req.headers["x-forwarded-for"];
  const ipAddress = (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : req.socket.remoteAddress) || "unknown";
  const userAgent = (req.headers["user-agent"] as string) || "unknown";
  return { ipAddress, userAgent };
}

export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter (A-Z).";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number (0-9).";
  }
  return null;
}

// --- Account Lockout Store (Anti-Credential Stuffing) ---
interface LockoutRecord {
  attempts: number;
  lockedUntil: number | null;
}
const lockoutStore = new Map<string, LockoutRecord>();

export function isAccountLocked(email: string): { locked: boolean; remainingMinutes: number } {
  const normalized = email.toLowerCase().trim();
  const record = lockoutStore.get(normalized);
  if (!record || !record.lockedUntil) return { locked: false, remainingMinutes: 0 };
  if (Date.now() > record.lockedUntil) {
    lockoutStore.delete(normalized);
    return { locked: false, remainingMinutes: 0 };
  }
  const remainingMinutes = Math.max(1, Math.ceil((record.lockedUntil - Date.now()) / (60 * 1000)));
  return { locked: true, remainingMinutes };
}

export function recordFailedLogin(email: string): { locked: boolean; remainingAttempts: number } {
  const normalized = email.toLowerCase().trim();
  const record = lockoutStore.get(normalized) || { attempts: 0, lockedUntil: null };
  record.attempts += 1;
  if (record.attempts >= 5) {
    record.lockedUntil = Date.now() + 15 * 60 * 1000; // 15-minute lockout
    lockoutStore.set(normalized, record);
    return { locked: true, remainingAttempts: 0 };
  }
  lockoutStore.set(normalized, record);
  return { locked: false, remainingAttempts: 5 - record.attempts };
}

export function recordSuccessfulLogin(email: string): void {
  const normalized = email.toLowerCase().trim();
  lockoutStore.delete(normalized);
}

// --- Security Audit Logging ---
let tableInitialized = false;

export async function initSecurityTable(): Promise<void> {
  if (tableInitialized) return;
  try {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS security_audit_logs (
        id SERIAL PRIMARY KEY,
        event_type VARCHAR(64) NOT NULL,
        severity VARCHAR(32) NOT NULL DEFAULT 'info',
        ip_address VARCHAR(128),
        user_agent TEXT,
        email VARCHAR(255),
        details TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_security_logs_created ON security_audit_logs(created_at DESC);
    `);
    tableInitialized = true;
  } catch (e) {
    console.warn("Security table init notice:", e);
  }
}

export async function logSecurityEvent(params: {
  eventType: "failed_login" | "successful_login" | "account_locked" | "unauthorized_probe" | "password_reset" | "admin_action";
  severity: "info" | "warning" | "critical";
  ipAddress?: string;
  userAgent?: string;
  email?: string;
  details?: string;
}): Promise<number | null> {
  try {
    await initSecurityTable();
    const result = await db.execute(sql`
      INSERT INTO security_audit_logs (event_type, severity, ip_address, user_agent, email, details)
      VALUES (${params.eventType}, ${params.severity}, ${params.ipAddress || "unknown"}, ${params.userAgent || "unknown"}, ${params.email || null}, ${params.details || null})
      RETURNING id
    `);
    return Number(result.rows[0]?.id) || null;
  } catch (err) {
    console.error("Security audit logging error:", err);
    return null;
  }
}

export function getAdminActionReason(req: Request): string | null {
  const reason = req.get("x-admin-action-reason")?.replace(/\s+/g, " ").trim();
  return reason && reason.length <= 500 ? reason : null;
}

export function requireAdminActionReason(req: Request, res: Response): boolean {
  if (getAdminActionReason(req)) return true;
  res.status(400).json({ error: "A reason is required for this user-related action (maximum 500 characters)" });
  return false;
}

async function completeAdminAction(id: number, statusCode: number, details: string): Promise<void> {
  const severity = statusCode >= 500 ? "critical" : statusCode >= 400 ? "warning" : "info";
  try {
    await db.execute(sql`
      UPDATE security_audit_logs
      SET severity = ${severity}, details = ${`${details} — HTTP ${statusCode}`}
      WHERE id = ${id} AND event_type = 'admin_action'
    `);
  } catch (err) {
    console.error("Admin activity status update error:", err);
  }
}

export async function auditAdminApiRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
  const admin = req.user;
  if (admin?.role !== "admin" || req.method === "OPTIONS") {
    next();
    return;
  }

  const { ipAddress, userAgent } = extractClientMeta(req);
  const route = (req.originalUrl || req.path).split("?")[0];
  if (route.endsWith("/superadmin/activity")) {
    next();
    return;
  }
  let details = `Admin #${admin.id}: ${req.method} ${route}`;
  const userRoute = route.match(/^\/api\/users\/(\d+)(?:\/(?:verify|request-id-reupload|username|bank-details))?$/);
  const userId = userRoute ? Number(userRoute[1]) : null;
  const singleRecipientId = route === "/api/admin/send-email" && req.body?.recipientType === "single"
    ? Number(req.body?.userId)
    : null;
  const moderatedPost = route.match(/^\/api\/social\/admin\/posts\/(\d+)$/);
  const dismissedReport = route.match(/^\/api\/social\/admin\/reports\/(\d+)\/dismiss$/);
  let targetDetails: string | null = null;

  try {
    if (userId && userId !== admin.id) {
      const target = await db.execute(sql`
        SELECT name, email FROM users WHERE id = ${userId} LIMIT 1
      `);
      const user = target.rows[0];
      targetDetails = user
        ? `Target user #${userId}: ${user.name} <${user.email}>`
        : `Target user #${userId}`;
    } else if (singleRecipientId && Number.isInteger(singleRecipientId)) {
      const target = await db.execute(sql`
        SELECT name, email FROM users WHERE id = ${singleRecipientId} LIMIT 1
      `);
      const user = target.rows[0];
      targetDetails = user
        ? `Target user #${singleRecipientId}: ${user.name} <${user.email}>`
        : `Target user #${singleRecipientId}`;
    } else if (moderatedPost) {
      const target = await db.execute(sql`
        SELECT users.id, users.name, users.email
        FROM social_posts
        JOIN users ON users.id = social_posts.user_id
        WHERE social_posts.id = ${Number(moderatedPost[1])}
        LIMIT 1
      `);
      const user = target.rows[0];
      if (user) targetDetails = `Post author #${user.id}: ${user.name} <${user.email}>`;
    } else if (dismissedReport) {
      const target = await db.execute(sql`
        SELECT users.id, users.name, users.email
        FROM social_post_reports
        JOIN social_posts ON social_posts.id = social_post_reports.post_id
        JOIN users ON users.id = social_posts.user_id
        WHERE social_post_reports.id = ${Number(dismissedReport[1])}
        LIMIT 1
      `);
      const user = target.rows[0];
      if (user) targetDetails = `Reported post author #${user.id}: ${user.name} <${user.email}>`;
    }
  } catch (err) {
    console.error("Could not resolve admin activity target:", err);
  }

  if (targetDetails) details += ` — ${targetDetails}`;
  if (route === "/api/admin/send-email" && req.body?.recipientType !== "single") {
    details += ` — Audience: ${String(req.body?.recipientType || "unspecified")}`;
  }
  const reason = getAdminActionReason(req);
  if (reason) details += ` — Reason: ${reason}`;

  const auditId = await logSecurityEvent({
    eventType: "admin_action",
    severity: "info",
    ipAddress,
    userAgent,
    email: admin.email,
    details: `${details} — request received`,
  });

  if (auditId !== null) {
    res.once("finish", () => {
      void completeAdminAction(auditId, res.statusCode, details);
    });
  }
  next();
}

