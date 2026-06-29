/**
 * Drizzle SQLite schema — models SPEC §7 exactly. Integrity enforced in the DB (NOT NULL / FK /
 * CHECK / UNIQUE), not only in app code. Indexes + migration generation: TASK-02.01.01.02.
 *
 * NOTE: this is the app DB, separate from the mejalin-memory MCP DB.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const SKILLS = ["writing", "speaking", "listening", "reading"] as const;
export const LEVELS = ["a1", "a2", "b1", "b2", "c1", "c2"] as const;
export type Skill = (typeof SKILLS)[number];
export type Level = (typeof LEVELS)[number];

const skillList = sql`('writing','speaking','listening','reading')`;
const levelList = sql`('a1','a2','b1','b2','c1','c2')`;
const now = () => new Date();

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(now),
});

export const languages = sqliteTable("languages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
});

export const enrollments = sqliteTable(
  "enrollments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    languageId: integer("language_id")
      .notNull()
      .references(() => languages.id, { onDelete: "restrict" }),
    currentLevel: text("current_level").notNull(),
    placementCompletedAt: integer("placement_completed_at", { mode: "timestamp" }),
  },
  (t) => [
    unique("uq_enrollment_user_language").on(t.userId, t.languageId),
    check("ck_enrollment_level", sql`${t.currentLevel} in ${levelList}`),
    index("ix_enrollments_user").on(t.userId),
  ],
);

export const skillScores = sqliteTable(
  "skill_scores",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    skill: text("skill").notNull(),
    score: integer("score").notNull(),
    recordedAt: integer("recorded_at", { mode: "timestamp" }).notNull().$defaultFn(now),
  },
  (t) => [
    check("ck_skill_scores_skill", sql`${t.skill} in ${skillList}`),
    check("ck_skill_scores_score", sql`${t.score} >= 0 and ${t.score} <= 100`),
    index("ix_skill_scores_enrollment_skill_recorded").on(t.enrollmentId, t.skill, t.recordedAt),
  ],
);

export const exerciseLog = sqliteTable(
  "exercise_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    skill: text("skill").notNull(),
    prompt: text("prompt").notNull(),
    response: text("response"),
    feedbackJson: text("feedback_json"),
    score: integer("score"),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull().$defaultFn(now),
  },
  (t) => [
    check("ck_exercise_log_skill", sql`${t.skill} in ${skillList}`),
    check(
      "ck_exercise_log_score",
      sql`${t.score} is null or (${t.score} >= 0 and ${t.score} <= 100)`,
    ),
    index("ix_exercise_log_enrollment_created").on(t.enrollmentId, t.createdAt),
  ],
);

export const levelHistory = sqliteTable(
  "level_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    fromLevel: text("from_level"),
    toLevel: text("to_level").notNull(),
    reason: text("reason"),
    decidedAt: integer("decided_at", { mode: "timestamp" }).notNull().$defaultFn(now),
  },
  (t) => [
    check("ck_level_history_from", sql`${t.fromLevel} is null or ${t.fromLevel} in ${levelList}`),
    check("ck_level_history_to", sql`${t.toLevel} in ${levelList}`),
  ],
);

export const errorPatterns = sqliteTable(
  "error_patterns",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    example: text("example"),
    frequency: integer("frequency").notNull().default(1),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp" }).notNull().$defaultFn(now),
  },
  (t) => [
    check("ck_error_patterns_frequency", sql`${t.frequency} >= 1`),
    index("ix_error_patterns_enrollment_last_seen").on(t.enrollmentId, t.lastSeenAt),
  ],
);

export type User = typeof users.$inferSelect;
export type Language = typeof languages.$inferSelect;
export type Enrollment = typeof enrollments.$inferSelect;
export type SkillScore = typeof skillScores.$inferSelect;
export type ExerciseLogRow = typeof exerciseLog.$inferSelect;
export type LevelHistoryRow = typeof levelHistory.$inferSelect;
export type ErrorPattern = typeof errorPatterns.$inferSelect;
