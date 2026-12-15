import { Router } from "express";
import { db } from "@workspace/db";
import { reviewsTable, sessionsTable, tutorsTable, usersTable } from "@workspace/db";
import { eq, avg, count, desc, and, isNotNull, sql } from "drizzle-orm";
import { pushNotification } from "./notifications";
import { requireAuth } from "../lib/auth-middleware";

const router = Router();

router.get("/session-status", requireAuth, async (req: any, res) => {
  try {
    if (req.user?.role !== "student") return res.status(403).json({ error: "Student account required" });
    const rows = await db
      .select({ sessionId: reviewsTable.sessionId })
      .from(reviewsTable)
      .where(and(
        eq(reviewsTable.studentId, req.user.id),
        isNotNull(reviewsTable.sessionId)
      ));
    return res.json({ sessionIds: rows.map((row) => row.sessionId) });
  } catch (err) {
    req.log.error({ err }, "get reviewed sessions error");
    return res.status(500).json({ error: "Failed to get review status" });
  }
});

router.get("/", async (req, res) => {
  try {
    const tutorId = Number(req.query.tutorId);
    if (!tutorId) return res.status(400).json({ error: "tutorId required" });
    const rows = await db
      .select({
        id: reviewsTable.id,
        rating: reviewsTable.rating,
        comment: reviewsTable.comment,
        createdAt: reviewsTable.createdAt,
        studentName: usersTable.name,
        studentAvatar: usersTable.avatarUrl,
      })
      .from(reviewsTable)
      .innerJoin(usersTable, eq(reviewsTable.studentId, usersTable.id))
      .where(eq(reviewsTable.tutorId, tutorId))
      .orderBy(desc(reviewsTable.createdAt))
      .limit(50);

    const [stats] = await db
      .select({ avg: avg(reviewsTable.rating), total: count() })
      .from(reviewsTable)
      .where(eq(reviewsTable.tutorId, tutorId));

    return res.json({ reviews: rows, avgRating: stats?.avg ?? null, total: Number(stats?.total ?? 0) });
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch reviews" });
  }
});

router.post("/", async (req, res) => {
  try {
    const { tutorId, sessionId, rating, comment } = req.body;
    const user = (req as any).user;
    const studentId = Number(user?.id);
    const parsedTutorId = Number(tutorId);
    const parsedRating = Number(rating);
    const hasSessionId = sessionId !== undefined && sessionId !== null && sessionId !== "";
    const parsedSessionId = hasSessionId ? Number(sessionId) : null;
    if (!studentId) return res.status(401).json({ error: "Unauthorized" });
    if (!Number.isSafeInteger(parsedTutorId) || parsedTutorId <= 0 ||
      !Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return res.status(400).json({ error: "tutorId and rating (1–5) required" });
    }
    if (hasSessionId && (!Number.isSafeInteger(parsedSessionId) || Number(parsedSessionId) <= 0)) {
      return res.status(400).json({ error: "Invalid sessionId" });
    }
    if (comment !== undefined && comment !== null && typeof comment !== "string") {
      return res.status(400).json({ error: "Review comment must be text" });
    }

    const outcome = await db.transaction(async (tx) => {
      if (parsedSessionId !== null) {
        if (user?.role !== "student") {
          return { success: false as const, error: "Only students can review a completed session", status: 403 };
        }

        await tx.execute(sql`SELECT id FROM sessions WHERE id = ${parsedSessionId} FOR UPDATE`);
        const [session] = await tx
          .select()
          .from(sessionsTable)
          .where(eq(sessionsTable.id, parsedSessionId))
          .limit(1);
        if (!session) return { success: false as const, error: "Session not found", status: 404 };
        if (session.studentId !== studentId) {
          return { success: false as const, error: "You can only review your own sessions", status: 403 };
        }
        if (session.tutorId !== parsedTutorId) {
          return { success: false as const, error: "Tutor does not match this session", status: 400 };
        }
        if (session.status !== "completed") {
          return { success: false as const, error: "You can review after the session is completed", status: 409 };
        }

        const [existingReview] = await tx
          .select({ id: reviewsTable.id })
          .from(reviewsTable)
          .where(eq(reviewsTable.sessionId, parsedSessionId))
          .limit(1);
        if (existingReview) {
          return { success: false as const, error: "This session has already been reviewed", status: 409 };
        }
      }

      const [review] = await tx.insert(reviewsTable).values({
        tutorId: parsedTutorId,
        studentId,
        sessionId: parsedSessionId,
        rating: parsedRating,
        comment: comment?.trim() || null,
      }).returning();

      const [stats] = await tx
        .select({ avg: avg(reviewsTable.rating) })
        .from(reviewsTable)
        .where(eq(reviewsTable.tutorId, parsedTutorId));
      if (stats?.avg !== null && stats?.avg !== undefined) {
        await tx
          .update(tutorsTable)
          .set({ rating: String(Number(stats.avg).toFixed(1)) })
          .where(eq(tutorsTable.userId, parsedTutorId));
      }

      return { success: true as const, review };
    });

    if (!outcome.success) {
      return res.status(outcome.status).json({ error: outcome.error });
    }

    const [student] = await db.select({ name: usersTable.name }).from(usersTable).where(eq(usersTable.id, studentId));
    await pushNotification(
      parsedTutorId,
      "review",
      "New Review Received",
      `${student?.name ?? "A student"} left you a ${parsedRating}-star review.`,
      "/tutor/dashboard"
    );

    return res.status(201).json(outcome.review);
  } catch (err) {
    req.log.error({ err }, "submit review error");
    return res.status(500).json({ error: "Failed to submit review" });
  }
});

export default router;
