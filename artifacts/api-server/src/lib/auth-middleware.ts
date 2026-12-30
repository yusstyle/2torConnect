import type { Request, Response, NextFunction } from "express";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { verifyToken, type TokenPayload } from "./jwt";
import { logSecurityEvent, extractClientMeta } from "./security";

export const SUPER_ADMIN_EMAIL = "admin2-yusstyle@gmail.com";
const SUPER_ADMIN_EMAILS = new Set([SUPER_ADMIN_EMAIL, "yusstyle13@gmail.com"]);

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
      authUser?: TokenPayload;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    const { ipAddress, userAgent } = extractClientMeta(req);
    logSecurityEvent({
      eventType: "unauthorized_probe",
      severity: "warning",
      ipAddress,
      userAgent,
      details: `Unauthenticated access to protected route: ${req.method} ${req.originalUrl || req.path}`,
    });
    res.status(401).json({ error: "Unauthorized: Access token required" });
    return;
  }

  const payload = verifyToken(authHeader);
  if (!payload) {
    const { ipAddress, userAgent } = extractClientMeta(req);
    logSecurityEvent({
      eventType: "unauthorized_probe",
      severity: "critical",
      ipAddress,
      userAgent,
      details: `Forged/expired token rejected on route: ${req.method} ${req.originalUrl || req.path}`,
    });
    res.status(401).json({ error: "Unauthorized: Invalid or expired token" });
    return;
  }

  req.user = payload;
  req.authUser = payload;
  next();
}

export async function verifyActiveAdminInDb(userId: number) {
  const [dbUser] = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      role: usersTable.role,
      status: usersTable.status,
    })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);

  if (!dbUser || dbUser.role !== "admin" || dbUser.status !== "active") {
    return null;
  }
  return dbUser;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== "admin") {
      const { ipAddress, userAgent } = extractClientMeta(req);
      logSecurityEvent({
        eventType: "unauthorized_probe",
        severity: "critical",
        ipAddress,
        userAgent,
        email: req.user?.email,
        details: `Non-admin user (ID: ${req.user?.id}) attempted admin access: ${req.method} ${req.originalUrl || req.path}`,
      });
      res.status(403).json({ error: "Forbidden: Admin access required" });
      return;
    }

    verifyActiveAdminInDb(req.user.id)
      .then((activeAdmin) => {
        if (!activeAdmin) {
          const { ipAddress, userAgent } = extractClientMeta(req);
          logSecurityEvent({
            eventType: "unauthorized_probe",
            severity: "critical",
            ipAddress,
            userAgent,
            email: req.user?.email,
            details: `Inactive, suspended, or deleted admin token rejected (ID: ${req.user?.id}): ${req.method} ${req.originalUrl || req.path}`,
          });
          res.status(403).json({ error: "Forbidden: Admin account is inactive or revoked" });
          return;
        }
        next();
      })
      .catch((err) => {
        next(err);
      });
  });
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.user?.role !== "admin" || !SUPER_ADMIN_EMAILS.has(req.user?.email ?? "")) {
      const { ipAddress, userAgent } = extractClientMeta(req);
      logSecurityEvent({
        eventType: "unauthorized_probe",
        severity: "critical",
        ipAddress,
        userAgent,
        email: req.user?.email,
        details: `Non-superadmin attempted superadmin access: ${req.method} ${req.originalUrl || req.path}`,
      });
      res.status(403).json({ error: "Forbidden: Super Admin access required" });
      return;
    }

    verifyActiveAdminInDb(req.user.id)
      .then((activeAdmin) => {
        if (!activeAdmin || !SUPER_ADMIN_EMAILS.has(activeAdmin.email)) {
          const { ipAddress, userAgent } = extractClientMeta(req);
          logSecurityEvent({
            eventType: "unauthorized_probe",
            severity: "critical",
            ipAddress,
            userAgent,
            email: req.user?.email,
            details: `Inactive or invalid superadmin token rejected (ID: ${req.user?.id}): ${req.method} ${req.originalUrl || req.path}`,
          });
          res.status(403).json({ error: "Forbidden: Super Admin access required" });
          return;
        }
        next();
      })
      .catch((err) => {
        next(err);
      });
  });
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const payload = verifyToken(authHeader);
    if (payload) {
      req.user = payload;
      req.authUser = payload;
    }
  }
  next();
}
