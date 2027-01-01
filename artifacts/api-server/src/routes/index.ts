import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import usersRouter from "./users";
import tutorsRouter from "./tutors";
import sessionsRouter from "./sessions";
import transactionsRouter from "./transactions";
import messagesRouter from "./messages";
import adminRouter from "./admin";
import materialsRouter from "./materials";
import socialRouter from "./social";
import universitiesRouter from "./universities";
import statsRouter from "./stats";
import superadminRouter from "./superadmin";
import sponsorshipRouter from "./sponsorship";
import walletRouter from "./wallet";
import aiRouter from "./ai";
import notificationsRouter from "./notifications";
import reviewsRouter from "./reviews";
import assignmentsRouter from "./assignments";
import leaderboardRouter from "./leaderboard";
import referralsRouter from "./referrals";
import groupsRouter from "./groups";
import pastQuestionsRouter from "./past-questions";
import { processEmailQueue } from "../lib/email-queue";
import { requireAdminPermission } from "../lib/auth-middleware";
import { timingSafeEqual } from "node:crypto";
import { db } from "@workspace/db";
import { notificationsTable, sessionsTable } from "@workspace/db";
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { sendWebPushNotification } from "../lib/web-push";

const router: IRouter = Router();

async function processSessionReminders() {
  const now = new Date();
  const reminderWindowStart = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const reminderWindowEnd = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const dueSessions = await db
    .select({
      id: sessionsTable.id,
      tutorId: sessionsTable.tutorId,
      studentId: sessionsTable.studentId,
      subject: sessionsTable.subject,
      scheduledAt: sessionsTable.scheduledAt,
    })
    .from(sessionsTable)
    .where(and(
      eq(sessionsTable.status, "confirmed"),
      eq(sessionsTable.isGroupSession, false),
      gte(sessionsTable.scheduledAt, reminderWindowStart),
      lte(sessionsTable.scheduledAt, reminderWindowEnd),
      isNull(sessionsTable.reminderSentAt)
    ));

  let sessionsReminded = 0;
  for (const session of dueSessions) {
    const reminderTime = session.scheduledAt.toLocaleString("en-NG", {
      timeZone: "Africa/Lagos",
      weekday: "long",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const recipients = [
      {
        userId: session.studentId,
        title: "Session coming up",
        message: `Your ${session.subject} session starts ${reminderTime}. Open My Sessions to join.`,
        link: "/student/sessions",
      },
      {
        userId: session.tutorId,
        title: "Session coming up",
        message: `Your ${session.subject} session starts ${reminderTime}. Open My Sessions to prepare.`,
        link: "/tutor/sessions",
      },
    ];

    const claimed = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(sessionsTable)
        .set({ reminderSentAt: now })
        .where(and(
          eq(sessionsTable.id, session.id),
          isNull(sessionsTable.reminderSentAt)
        ))
        .returning({ id: sessionsTable.id });
      if (!updated) return false;

      await tx.insert(notificationsTable).values(
        recipients.map(({ userId, title, message, link }) => ({
          userId,
          type: "session_reminder",
          title,
          message,
          link,
        }))
      );
      return true;
    });

    if (!claimed) continue;
    sessionsReminded += 1;
    for (const recipient of recipients) {
      try {
        await sendWebPushNotification(recipient.userId, recipient.title, recipient.message, recipient.link);
      } catch (err) {
        console.warn("Could not send session reminder push notification", { sessionId: session.id, err });
      }
    }
  }

  return sessionsReminded;
}

router.use(healthRouter);
router.use("/stats", statsRouter);
router.use("/auth", authRouter);
router.use("/users", usersRouter);
router.use("/tutors", tutorsRouter);
router.use("/sessions", sessionsRouter);
router.use("/transactions", transactionsRouter);
router.use("/messages", messagesRouter);
router.use("/admin", adminRouter);
router.use("/materials", materialsRouter);
router.use("/social", socialRouter);
router.use("/universities", universitiesRouter);
router.use("/superadmin", superadminRouter);
router.use("/sponsorship-requests", sponsorshipRouter);
router.use("/wallet", walletRouter);
router.use("/ai", aiRouter);
router.use("/notifications", notificationsRouter);
router.use("/reviews", reviewsRouter);
router.use("/assignments", assignmentsRouter);
router.use("/leaderboard", leaderboardRouter);
router.use("/referrals", referralsRouter);
router.use("/groups", groupsRouter);
router.use("/past-questions", pastQuestionsRouter);

// Vercel Cron can authenticate with CRON_SECRET. Admins can also trigger the
// worker manually when the deployment has no cron secret configured.
router.get("/cron/process-email-queue", (req, res, next) => {
  const configuredSecret = process.env.CRON_SECRET;
  const authorization = req.get("authorization") ?? "";
  const suppliedSecret = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";

  if (configuredSecret && suppliedSecret) {
    const expected = Buffer.from(configuredSecret);
    const supplied = Buffer.from(suppliedSecret);
    if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) {
      next();
      return;
    }
  }

  requireAdminPermission("communications")(req, res, next);
}, async (req, res) => {
  try {
    const result = await processEmailQueue(85);
    const sessionsReminded = await processSessionReminders();
    res.json({ success: true, result, sessionsReminded });
  } catch (err) {
    req.log.error({ err }, "scheduled worker failed");
    res.status(500).json({ error: "Failed to run scheduled tasks" });
  }
});

export default router;
