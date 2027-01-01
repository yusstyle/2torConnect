import express, { type Express } from "express";
import cors from "cors";
import { pinoHttp } from "pino-http";
import path from "path";
import router from "./routes";
import { logger } from "./lib/logger";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { optionalAuth, requireAuth } from "./lib/auth-middleware";
import { globalApiRateLimiter } from "./lib/rate-limiter";
import { auditAdminApiRequest } from "./lib/security";

let schemaEnsured = false;
let schemaPromise: Promise<void> | null = null;

export async function ensureDbSchema() {
  if (schemaEnsured) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      try {
        await db.execute(sql`ALTER TABLE session_participants ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'accepted'`);
        await db.execute(sql`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMP`);
        await db.execute(sql`CREATE TABLE IF NOT EXISTS session_guest_participants (
          id SERIAL PRIMARY KEY,
          session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
          display_name TEXT NOT NULL,
          access_token_hash TEXT NOT NULL UNIQUE,
          joined_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`);
        await db.execute(sql`ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'login'`);
        await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_permissions JSONB`);
        await db.execute(sql`CREATE TABLE IF NOT EXISTS push_subscriptions (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          endpoint TEXT NOT NULL UNIQUE,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )`);
        schemaEnsured = true;
      } catch (err) {
        logger.error({ err }, "Failed to ensure session_participants status column");
      }
    })();
  }
  return schemaPromise;
}

ensureDbSchema().catch(() => {});

export async function seedAdmins() {
  const seedPass = process.env.ADMIN_SEED_PASSWORD;
  if (!seedPass) return;

  const ADMIN_ACCOUNTS = [
    { email: "admin2-yusstyle@gmail.com", password: seedPass, name: "Super Admin" },
    { email: "admin@2torconnect.com", password: seedPass, name: "Admin" },
  ];

  for (const account of ADMIN_ACCOUNTS) {
    try {
      const existing = await db.select().from(usersTable).where(eq(usersTable.email, account.email)).limit(1);
      if (existing.length === 0) {
        const passwordHash = await bcrypt.hash(account.password, 10);
        await db.insert(usersTable).values({
          name: account.name,
          email: account.email,
          passwordHash,
          role: "admin",
          status: "active",
        });
        logger.info({ email: account.email }, "Admin account created");
      }
    } catch (err) {
      logger.error({ err, email: account.email }, "Failed to seed admin");
    }
  }
}

const app: Express = express();

// 1. Enterprise Security Headers (Defense-in-depth against MIME sniffing, clickjacking & XSS)
app.use((_req, res, next) => {
  res.removeHeader("X-Powered-By");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  next();
});

// 2. HTTP Request Logger
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req: any) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res: any) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// 3. Strict CORS Whitelist
const ALLOWED_ORIGIN_PATTERNS = [
  /^https?:\/\/localhost(:\d+)?$/,
  /^https?:\/\/127\.0\.0\.1(:\d+)?$/,
  /^https:\/\/([a-zA-Z0-9-]+\.)*2torconnect\.com$/,
  /^https:\/\/([a-zA-Z0-9-]+\.)*vercel\.app$/,
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const allowed = ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin));
      if (allowed) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  }),
);

// 4. Input Protection: Restrict payload size to prevent memory flood denial-of-service
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// 5. Global API Rate Limiter: max 150 requests/min per IP
app.use("/api", globalApiRateLimiter);

// 6. Global verified auth middleware (HMAC-SHA256 signed JWTs)
app.use(optionalAuth);

// 7. Record authenticated admin API activity for Super Admin review.
app.use("/api", auditAdminApiRequest);

// 8. Core Application Routes
app.use("/api", router);

// 9. Protected File Storage: Avatars are public, but ID cards require authentication
const uploadDir = path.join(process.cwd(), "uploads");
const avatarDir = path.join(uploadDir, "avatars");
const schoolIdDir = path.join(uploadDir, "school-ids");
const investorIdDir = path.join(uploadDir, "investor-ids");

app.use("/uploads/avatars", express.static(avatarDir));
app.use("/api/uploads/avatars", express.static(avatarDir));

app.use("/uploads/school-ids", requireAuth, express.static(schoolIdDir));
app.use("/api/uploads/school-ids", requireAuth, express.static(schoolIdDir));
app.use("/uploads/investor-ids", requireAuth, express.static(investorIdDir));
app.use("/api/uploads/investor-ids", requireAuth, express.static(investorIdDir));

// Fallback for general non-sensitive uploads
app.use("/uploads", express.static(uploadDir));
app.use("/api/uploads", express.static(uploadDir));

export default app;
