import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import { db } from "@workspace/db";
import { sessionsTable, sessionParticipantsTable, sessionGuestParticipantsTable, usersTable } from "@workspace/db";
import { eq, and, count, sql } from "drizzle-orm";
import { pushNotification } from "./notifications";
import { hasAdminPermission, requireAuth } from "../lib/auth-middleware";

const router = Router();

async function getJoinedCount(sessionId: number) {
  const [registered, guests] = await Promise.all([
    db
      .select({ value: count() })
      .from(sessionParticipantsTable)
      .where(and(eq(sessionParticipantsTable.sessionId, sessionId), eq(sessionParticipantsTable.status, "accepted"))),
    db
      .select({ value: count() })
      .from(sessionGuestParticipantsTable)
      .where(eq(sessionGuestParticipantsTable.sessionId, sessionId)),
  ]);
  return Number(registered[0]?.value ?? 0) + Number(guests[0]?.value ?? 0);
}

// 1. List active group sessions with accepted participant count
router.get("/", async (req, res) => {
  try {
    const rows = await db
      .select({
        id: sessionsTable.id,
        subject: sessionsTable.subject,
        scheduledAt: sessionsTable.scheduledAt,
        durationMinutes: sessionsTable.durationMinutes,
        maxStudents: sessionsTable.maxStudents,
        notes: sessionsTable.notes,
        tutorId: sessionsTable.tutorId,
        tutorName: usersTable.name,
        tutorUsername: usersTable.username,
        tutorAvatar: usersTable.avatarUrl,
        amount: sessionsTable.amount,
      })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.tutorId, usersTable.id))
      .where(and(eq(sessionsTable.isGroupSession, true), eq(sessionsTable.status, "confirmed")))
      .orderBy(sessionsTable.scheduledAt)
      .limit(50);

    const enriched = await Promise.all(rows.map(async (s) => {
      if (s.id === undefined) throw new Error("Group session is missing its ID");
      return {
        ...s,
        joinedCount: await getJoinedCount(s.id),
      };
    }));

    return res.json(enriched);
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch group sessions" });
  }
});

router.get("/:id/public", async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const [session] = await db
      .select({
        id: sessionsTable.id,
        subject: sessionsTable.subject,
        scheduledAt: sessionsTable.scheduledAt,
        durationMinutes: sessionsTable.durationMinutes,
        maxStudents: sessionsTable.maxStudents,
        notes: sessionsTable.notes,
        amount: sessionsTable.amount,
        tutorName: usersTable.name,
      })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.tutorId, usersTable.id))
      .where(and(eq(sessionsTable.id, sessionId), eq(sessionsTable.isGroupSession, true), eq(sessionsTable.status, "confirmed")))
      .limit(1);

    if (!session) return res.status(404).json({ error: "Group session not found" });
    if (Number(session.amount ?? 0) > 0) {
      return res.status(403).json({ error: "Paid group sessions require a 2torConnect account" });
    }

    return res.json({ ...session, joinedCount: await getJoinedCount(sessionId) });
  } catch (err) {
    req.log.error({ err }, "get public group session error");
    return res.status(500).json({ error: "Failed to get group session" });
  }
});

router.post("/:id/guest-join", async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
    if (!displayName || displayName.length > 80) {
      return res.status(400).json({ error: "Enter a name of 1 to 80 characters" });
    }

    const accessToken = randomBytes(32).toString("base64url");
    const accessTokenHash = createHash("sha256").update(accessToken).digest("hex");
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE`);
      const [session] = await tx
        .select()
        .from(sessionsTable)
        .where(and(eq(sessionsTable.id, sessionId), eq(sessionsTable.isGroupSession, true), eq(sessionsTable.status, "confirmed")))
        .limit(1);

      if (!session) return { error: "Group session not found", status: 404 };
      if (Number(session.amount ?? 0) > 0) {
        return { error: "Paid group sessions require a 2torConnect account", status: 403 };
      }

      const [registered, guests] = await Promise.all([
        tx
          .select({ value: count() })
          .from(sessionParticipantsTable)
          .where(and(eq(sessionParticipantsTable.sessionId, sessionId), eq(sessionParticipantsTable.status, "accepted"))),
        tx
          .select({ value: count() })
          .from(sessionGuestParticipantsTable)
          .where(eq(sessionGuestParticipantsTable.sessionId, sessionId)),
      ]);
      const joinedCount = Number(registered[0]?.value ?? 0) + Number(guests[0]?.value ?? 0);
      if (joinedCount >= session.maxStudents) return { error: "This group session is full", status: 409 };

      const [guest] = await tx
        .insert(sessionGuestParticipantsTable)
        .values({ sessionId, displayName, accessTokenHash })
        .returning();
      return { guest };
    });

    if ("error" in result) {
      if (typeof result.status !== "number") throw new Error("Guest join returned an invalid error status");
      return res.status(result.status).json({ error: result.error });
    }
    return res.status(201).json({
      accessToken,
      guestName: result.guest.displayName,
      roomId: `2torconnect-session-${sessionId}`,
    });
  } catch (err) {
    req.log.error({ err }, "guest join group session error");
    return res.status(500).json({ error: "Failed to join group session" });
  }
});

router.get("/:id/guest-access/:token", async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const accessTokenHash = createHash("sha256").update(req.params.token).digest("hex");
    const [guest] = await db
      .select()
      .from(sessionGuestParticipantsTable)
      .where(and(eq(sessionGuestParticipantsTable.sessionId, sessionId), eq(sessionGuestParticipantsTable.accessTokenHash, accessTokenHash)))
      .limit(1);

    if (!guest) return res.status(404).json({ error: "Guest session link is invalid" });
    const [session] = await db
      .select({
        id: sessionsTable.id,
        subject: sessionsTable.subject,
        scheduledAt: sessionsTable.scheduledAt,
        durationMinutes: sessionsTable.durationMinutes,
        tutorName: usersTable.name,
      })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.tutorId, usersTable.id))
      .where(and(eq(sessionsTable.id, sessionId), eq(sessionsTable.isGroupSession, true), eq(sessionsTable.status, "confirmed")))
      .limit(1);

    if (!session) return res.status(404).json({ error: "Group session not found" });
    return res.json({ ...session, guestName: guest.displayName, roomId: `2torconnect-session-${sessionId}` });
  } catch (err) {
    req.log.error({ err }, "validate guest group access error");
    return res.status(500).json({ error: "Failed to open group session" });
  }
});

// 2. Student gets their pending group invitations
router.get("/my-invitations", requireAuth, async (req, res) => {
  try {
    const studentId = Number((req as any).user?.id);
    if (!studentId) return res.status(401).json({ error: "Unauthorized" });

    const rows = await db
      .select({
        participantId: sessionParticipantsTable.id,
        status: sessionParticipantsTable.status,
        invitedAt: sessionParticipantsTable.joinedAt,
        sessionId: sessionsTable.id,
        subject: sessionsTable.subject,
        scheduledAt: sessionsTable.scheduledAt,
        durationMinutes: sessionsTable.durationMinutes,
        maxStudents: sessionsTable.maxStudents,
        notes: sessionsTable.notes,
        amount: sessionsTable.amount,
        tutorId: sessionsTable.tutorId,
        tutorName: usersTable.name,
        tutorAvatar: usersTable.avatarUrl,
        tutorUsername: usersTable.username,
      })
      .from(sessionParticipantsTable)
      .innerJoin(sessionsTable, eq(sessionParticipantsTable.sessionId, sessionsTable.id))
      .innerJoin(usersTable, eq(sessionsTable.tutorId, usersTable.id))
      .where(
        and(
          eq(sessionParticipantsTable.studentId, studentId),
          eq(sessionParticipantsTable.status, "pending"),
          eq(sessionsTable.status, "confirmed")
        )
      )
      .orderBy(sessionsTable.scheduledAt);

    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch invitations" });
  }
});

// 3. Tutor creates group session (with optional initial invited usernames)
router.post("/", requireAuth, async (req, res) => {
  try {
    const tutorId = Number((req as any).user?.id);
    if (!tutorId) return res.status(401).json({ error: "Unauthorized" });
    const { subject, scheduledAt, durationMinutes, maxStudents, notes, amount, inviteUsernames } = req.body;
    if (!subject || !scheduledAt || !maxStudents) {
      return res.status(400).json({ error: "subject, scheduledAt, maxStudents required" });
    }

    const [tutorUser] = await db
      .select({ name: usersTable.name, username: usersTable.username })
      .from(usersTable)
      .where(eq(usersTable.id, tutorId));

    const [session] = await db
      .insert(sessionsTable)
      .values({
        tutorId,
        studentId: tutorId,
        subject,
        scheduledAt: new Date(scheduledAt),
        durationMinutes: durationMinutes ?? 60,
        isGroupSession: true,
        maxStudents: Number(maxStudents),
        status: "confirmed",
        notes: notes ?? null,
        amount: amount ? String(amount) : null,
      })
      .returning();

    // If inviteUsernames provided, invite each valid student
    const invitedList: string[] = [];
    if (Array.isArray(inviteUsernames) && inviteUsernames.length > 0) {
      for (const rawUsername of inviteUsernames) {
        const clean = String(rawUsername).trim().replace(/^@+/, "");
        if (!clean) continue;

        const [targetUser] = await db
          .select({ id: usersTable.id, name: usersTable.name, username: usersTable.username })
          .from(usersTable)
          .where(sql`lower(${usersTable.username}) = lower(${clean})`)
          .limit(1);

        if (targetUser && targetUser.id !== tutorId) {
          await db
            .insert(sessionParticipantsTable)
            .values({
              sessionId: session.id,
              studentId: targetUser.id,
              status: "pending",
            })
            .onConflictDoNothing?.();

          await pushNotification(
            targetUser.id,
            "group",
            "Group Session Invitation",
            `Tutor ${tutorUser?.name ?? "A tutor"} invited you to join the group session: ${subject}`,
            "/group-sessions"
          );
          invitedList.push(targetUser.username ?? clean);
        }
      }
    }

    return res.status(201).json({ ...session, invitedUsernames: invitedList });
  } catch (err) {
    return res.status(500).json({ error: "Failed to create group session" });
  }
});

// 4. Tutor invites student by username only
router.post("/:id/invite", requireAuth, async (req, res) => {
  try {
    const tutorId = Number((req as any).user?.id);
    const sessionId = Number(req.params.id);
    const { username } = req.body;

    if (!tutorId) return res.status(401).json({ error: "Unauthorized" });
    if (!username || typeof username !== "string") {
      return res.status(400).json({ error: "Username is required" });
    }

    const cleanUsername = username.trim().replace(/^@+/, "");
    if (!cleanUsername) {
      return res.status(400).json({ error: "Please enter a valid username" });
    }

    // Check session exists & caller is tutor
    const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId));
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (!session.isGroupSession) return res.status(400).json({ error: "Not a group session" });
    if (session.tutorId !== tutorId) {
      return res.status(403).json({ error: "Only the session host tutor can invite students" });
    }

    // Look up student by username (case-insensitive)
    const [targetUser] = await db
      .select({
        id: usersTable.id,
        name: usersTable.name,
        username: usersTable.username,
        avatarUrl: usersTable.avatarUrl,
        role: usersTable.role,
      })
      .from(usersTable)
      .where(sql`lower(${usersTable.username}) = lower(${cleanUsername})`)
      .limit(1);

    if (!targetUser) {
      return res.status(404).json({
        error: `User "@${cleanUsername}" was not found. Please verify the username.`,
      });
    }

    if (targetUser.id === tutorId) {
      return res.status(400).json({ error: "You cannot invite yourself to your own session" });
    }

    // Check existing participant record
    const [existing] = await db
      .select()
      .from(sessionParticipantsTable)
      .where(
        and(
          eq(sessionParticipantsTable.sessionId, sessionId),
          eq(sessionParticipantsTable.studentId, targetUser.id)
        )
      )
      .limit(1);

    if (existing) {
      if (existing.status === "accepted") {
        return res.status(400).json({ error: `@${cleanUsername} is already a confirmed participant in this session.` });
      }
      if (existing.status === "pending") {
        return res.status(400).json({ error: `An invitation is already pending for @${cleanUsername}.` });
      }
      // If declined previously, reset to pending
      await db
        .update(sessionParticipantsTable)
        .set({ status: "pending", joinedAt: new Date() })
        .where(eq(sessionParticipantsTable.id, existing.id));
    } else {
      await db.insert(sessionParticipantsTable).values({
        sessionId,
        studentId: targetUser.id,
        status: "pending",
      });
    }

    const [tutorUser] = await db
      .select({ name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, tutorId));

    await pushNotification(
      targetUser.id,
      "group",
      "Group Session Invitation",
      `Tutor ${tutorUser?.name ?? "A tutor"} invited you to join the group session: ${session.subject}`,
      "/group-sessions"
    );

    return res.json({
      success: true,
      message: `Invitation successfully sent to @${targetUser.username ?? cleanUsername}!`,
      participant: {
        id: targetUser.id,
        name: targetUser.name,
        username: targetUser.username ?? cleanUsername,
        avatarUrl: targetUser.avatarUrl,
        status: "pending",
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to invite user" });
  }
});

// 5. Student responds (Approve or Decline) to an invitation
router.post("/:id/respond", requireAuth, async (req, res) => {
  try {
    const studentId = Number((req as any).user?.id);
    const sessionId = Number(req.params.id);
    const { action } = req.body;

    if (!studentId) return res.status(401).json({ error: "Unauthorized" });
    if (!action || !["approve", "decline"].includes(action)) {
      return res.status(400).json({ error: "Action must be 'approve' or 'decline'" });
    }

    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE`);
      const [session] = await tx.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId));
      if (!session) return { ok: false as const, error: "Session not found", status: 404 as const };

      const [participant] = await tx
        .select()
        .from(sessionParticipantsTable)
        .where(
          and(
            eq(sessionParticipantsTable.sessionId, sessionId),
            eq(sessionParticipantsTable.studentId, studentId)
          )
        )
        .limit(1);
      if (!participant) return { ok: false as const, error: "Invitation not found", status: 404 as const };

      if (action === "approve") {
        const [registered, guests] = await Promise.all([
          tx
            .select({ value: count() })
            .from(sessionParticipantsTable)
            .where(and(eq(sessionParticipantsTable.sessionId, sessionId), eq(sessionParticipantsTable.status, "accepted"))),
          tx
            .select({ value: count() })
            .from(sessionGuestParticipantsTable)
            .where(eq(sessionGuestParticipantsTable.sessionId, sessionId)),
        ]);
        if (Number(registered[0]?.value ?? 0) + Number(guests[0]?.value ?? 0) >= session.maxStudents) {
          return { ok: false as const, error: "Sorry, this group session is already full.", status: 400 as const };
        }

        await tx
          .update(sessionParticipantsTable)
          .set({ status: "accepted", joinedAt: new Date() })
          .where(eq(sessionParticipantsTable.id, participant.id));
      } else {
        await tx
          .update(sessionParticipantsTable)
          .set({ status: "declined" })
          .where(eq(sessionParticipantsTable.id, participant.id));
      }

      return { ok: true as const, session };
    });

    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error });
    const [studentUser] = await db
      .select({ name: usersTable.name, username: usersTable.username })
      .from(usersTable)
      .where(eq(usersTable.id, studentId));

    if (action === "approve") {
      await pushNotification(
        outcome.session.tutorId,
        "group",
        "Invitation Approved",
        `${studentUser?.name ?? "A student"} (@${studentUser?.username ?? "student"}) approved your invitation to: ${outcome.session.subject}`,
        `/session/${sessionId}`
      );

      return res.json({
        success: true,
        status: "accepted",
        sessionId,
        roomId: `2torconnect-session-${sessionId}`,
        message: "Invitation approved! You have joined the group session.",
      });
    }

    await pushNotification(
      outcome.session.tutorId,
      "group",
      "Invitation Declined",
      `${studentUser?.name ?? "A student"} (@${studentUser?.username ?? "student"}) declined the invitation to: ${outcome.session.subject}`,
      "/group-sessions"
    );

    return res.json({
      success: true,
      status: "declined",
      message: "Invitation declined.",
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || "Failed to respond to invitation" });
  }
});

// 6. Direct join (public join button)
router.post("/:id/join", requireAuth, async (req, res) => {
  try {
    const studentId = Number((req as any).user?.id);
    const sessionId = Number(req.params.id);
    if (!studentId) return res.status(401).json({ error: "Unauthorized" });

    const outcome = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT id FROM sessions WHERE id = ${sessionId} FOR UPDATE`);
      const [session] = await tx.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId));
      if (!session) return { ok: false as const, error: "Session not found", status: 404 as const };
      if (!session.isGroupSession) return { ok: false as const, error: "Not a group session", status: 400 as const };

      const [registered, guests] = await Promise.all([
        tx
          .select({ value: count() })
          .from(sessionParticipantsTable)
          .where(and(eq(sessionParticipantsTable.sessionId, sessionId), eq(sessionParticipantsTable.status, "accepted"))),
        tx
          .select({ value: count() })
          .from(sessionGuestParticipantsTable)
          .where(eq(sessionGuestParticipantsTable.sessionId, sessionId)),
      ]);
      if (Number(registered[0]?.value ?? 0) + Number(guests[0]?.value ?? 0) >= session.maxStudents) {
        return { ok: false as const, error: "Session is full", status: 400 as const };
      }

      const [existing] = await tx
        .select()
        .from(sessionParticipantsTable)
        .where(
          and(
            eq(sessionParticipantsTable.sessionId, sessionId),
            eq(sessionParticipantsTable.studentId, studentId)
          )
        )
        .limit(1);

      if (existing?.status === "accepted") {
        return { ok: false as const, error: "Already joined", status: 400 as const };
      }
      if (existing) {
        await tx
          .update(sessionParticipantsTable)
          .set({ status: "accepted", joinedAt: new Date() })
          .where(eq(sessionParticipantsTable.id, existing.id));
      } else {
        await tx.insert(sessionParticipantsTable).values({ sessionId, studentId, status: "accepted" });
      }
      return { ok: true as const, session };
    });

    if (!outcome.ok) return res.status(outcome.status).json({ error: outcome.error });

    const [student] = await db
      .select({ name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, studentId));

    await pushNotification(
      outcome.session.tutorId,
      "group",
      "Student Joined Group Session",
      `${student?.name ?? "A student"} joined your group session: ${outcome.session.subject}`,
      `/session/${sessionId}`
    );

    return res.json({ success: true, sessionId, roomId: `2torconnect-session-${sessionId}` });
  } catch (err) {
    return res.status(500).json({ error: "Failed to join group session" });
  }
});

// 7. Get participants of a group session (with username and status)
router.get("/:id/participants", requireAuth, async (req, res) => {
  try {
    const sessionId = Number(req.params.id);
    const user = (req as any).user;
    const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId)).limit(1);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const canManageUsers = user?.role === "admin" &&
      await hasAdminPermission(user.id, "user_management");
    if (!canManageUsers && session.tutorId !== user?.id) {
      return res.status(403).json({ error: "Only the session tutor can view participants" });
    }

    const rows = await db
      .select({
        id: sessionParticipantsTable.id,
        studentId: sessionParticipantsTable.studentId,
        status: sessionParticipantsTable.status,
        joinedAt: sessionParticipantsTable.joinedAt,
        name: usersTable.name,
        username: usersTable.username,
        avatarUrl: usersTable.avatarUrl,
      })
      .from(sessionParticipantsTable)
      .innerJoin(usersTable, eq(sessionParticipantsTable.studentId, usersTable.id))
      .where(eq(sessionParticipantsTable.sessionId, sessionId))
      .orderBy(sessionParticipantsTable.joinedAt);

    const guests = await db
      .select({
        id: sessionGuestParticipantsTable.id,
        joinedAt: sessionGuestParticipantsTable.joinedAt,
        name: sessionGuestParticipantsTable.displayName,
      })
      .from(sessionGuestParticipantsTable)
      .where(eq(sessionGuestParticipantsTable.sessionId, sessionId))
      .orderBy(sessionGuestParticipantsTable.joinedAt);

    return res.json([
      ...rows.map((participant) => ({ ...participant, isGuest: false })),
      ...guests.map((guest) => ({
        id: guest.id,
        studentId: 0,
        status: "accepted",
        joinedAt: guest.joinedAt,
        name: guest.name,
        username: null,
        avatarUrl: null,
        isGuest: true,
      })),
    ]);
  } catch (err) {
    return res.status(500).json({ error: "Failed to fetch participants" });
  }
});

// 8. Tutor removes participant or cancels pending invitation
router.delete("/:id/participants/:studentId", requireAuth, async (req, res) => {
  try {
    const tutorId = Number((req as any).user?.id);
    const sessionId = Number(req.params.id);
    const studentId = Number(req.params.studentId);

    const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId));
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (session.tutorId !== tutorId) {
      return res.status(403).json({ error: "Only the session tutor can remove participants" });
    }

    await db
      .delete(sessionParticipantsTable)
      .where(
        and(
          eq(sessionParticipantsTable.sessionId, sessionId),
          eq(sessionParticipantsTable.studentId, studentId)
        )
      );

    return res.json({ success: true, message: "Participant removed" });
  } catch (err) {
    return res.status(500).json({ error: "Failed to remove participant" });
  }
});

router.delete("/:id/guests/:guestId", requireAuth, async (req, res) => {
  try {
    const tutorId = Number((req as any).user?.id);
    const sessionId = Number(req.params.id);
    const guestId = Number(req.params.guestId);
    const [session] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, sessionId)).limit(1);
    if (!session) return res.status(404).json({ error: "Session not found" });
    const user = (req as any).user;
    const canManageUsers = user?.role === "admin" &&
      await hasAdminPermission(user.id, "user_management");
    if (session.tutorId !== tutorId && !canManageUsers) {
      return res.status(403).json({ error: "Only the session tutor can remove guests" });
    }

    await db
      .delete(sessionGuestParticipantsTable)
      .where(and(eq(sessionGuestParticipantsTable.id, guestId), eq(sessionGuestParticipantsTable.sessionId, sessionId)));

    return res.json({ success: true, message: "Guest removed from group session" });
  } catch (err) {
    req.log.error({ err }, "remove group guest error");
    return res.status(500).json({ error: "Failed to remove guest" });
  }
});

export default router;
