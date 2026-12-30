import { db, transactionsTable, usersTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { SUPER_ADMIN_EMAIL } from "./auth-middleware";

export const ADMIN_COMMISSION_RATE = 0.05;

export function calculatePayoutSplit(grossAmount: number) {
  const gross = Math.max(0, Math.round(grossAmount * 100) / 100);
  const adminFee = Math.round(gross * ADMIN_COMMISSION_RATE * 100) / 100;
  const tutorNet = Math.round((gross - adminFee) * 100) / 100;
  return { gross, adminFee, tutorNet };
}

async function getAdminRecipientId(): Promise<number | null> {
  const [superAdmin] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(and(eq(usersTable.email, SUPER_ADMIN_EMAIL), eq(usersTable.role, "admin"), eq(usersTable.status, "active")))
    .limit(1);
  if (superAdmin) return superAdmin.id;

  const [anyAdmin] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(and(eq(usersTable.role, "admin"), eq(usersTable.status, "active")))
    .limit(1);
  return anyAdmin?.id ?? null;
}

/**
 * Credits 95% of a session payment to the tutor and records the 5% admin
 * platform commission on an active admin account (when available).
 */
export async function recordTutorEarningsAndAdminFee(params: {
  tutorId: number;
  sessionId: number;
  subject: string;
  grossAmount: number;
  reference?: string;
}) {
  const { tutorId, sessionId, subject, grossAmount, reference } = params;
  const { adminFee, tutorNet } = calculatePayoutSplit(grossAmount);

  await db.insert(transactionsTable).values({
    userId: tutorId,
    sessionId,
    type: "payment",
    amount: tutorNet.toFixed(2),
    description: `Earnings for session #${sessionId} — ${subject} (95% after 5% platform fee)`,
    reference: reference ? `earn-${reference}` : undefined,
    status: "completed",
  });

  if (adminFee > 0) {
    const adminUserId = await getAdminRecipientId();
    if (adminUserId) {
      await db.insert(transactionsTable).values({
        userId: adminUserId,
        sessionId,
        type: "bonus",
        amount: adminFee.toFixed(2),
        description: `Platform commission (5%) for session #${sessionId} — ${subject}`,
        reference: reference ? `fee-${reference}` : undefined,
        status: "completed",
      });
    }
  }

  return { adminFee, tutorNet };
}
