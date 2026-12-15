import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
import { sessionsTable } from "./sessions";

export const sessionGuestParticipantsTable = pgTable("session_guest_participants", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => sessionsTable.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  accessTokenHash: text("access_token_hash").notNull().unique(),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
});

export type SessionGuestParticipant = typeof sessionGuestParticipantsTable.$inferSelect;
