CREATE TABLE `enrollments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`language_id` integer NOT NULL,
	`current_level` text NOT NULL,
	`placement_completed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`language_id`) REFERENCES `languages`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_enrollment_level" CHECK("enrollments"."current_level" in ('a1','a2','b1','b2','c1','c2'))
);
--> statement-breakpoint
CREATE INDEX `ix_enrollments_user` ON `enrollments` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_enrollment_user_language` ON `enrollments` (`user_id`,`language_id`);--> statement-breakpoint
CREATE TABLE `error_patterns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enrollment_id` integer NOT NULL,
	`category` text NOT NULL,
	`example` text,
	`frequency` integer DEFAULT 1 NOT NULL,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_error_patterns_frequency" CHECK("error_patterns"."frequency" >= 1)
);
--> statement-breakpoint
CREATE INDEX `ix_error_patterns_enrollment_last_seen` ON `error_patterns` (`enrollment_id`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `exercise_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enrollment_id` integer NOT NULL,
	`skill` text NOT NULL,
	`prompt` text NOT NULL,
	`response` text,
	`feedback_json` text,
	`score` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_exercise_log_skill" CHECK("exercise_log"."skill" in ('writing','speaking','listening','reading')),
	CONSTRAINT "ck_exercise_log_score" CHECK("exercise_log"."score" is null or ("exercise_log"."score" >= 0 and "exercise_log"."score" <= 100))
);
--> statement-breakpoint
CREATE INDEX `ix_exercise_log_enrollment_created` ON `exercise_log` (`enrollment_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `languages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `languages_code_unique` ON `languages` (`code`);--> statement-breakpoint
CREATE TABLE `level_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enrollment_id` integer NOT NULL,
	`from_level` text,
	`to_level` text NOT NULL,
	`reason` text,
	`decided_at` integer NOT NULL,
	FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_level_history_from" CHECK("level_history"."from_level" is null or "level_history"."from_level" in ('a1','a2','b1','b2','c1','c2')),
	CONSTRAINT "ck_level_history_to" CHECK("level_history"."to_level" in ('a1','a2','b1','b2','c1','c2'))
);
--> statement-breakpoint
CREATE TABLE `skill_scores` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`enrollment_id` integer NOT NULL,
	`skill` text NOT NULL,
	`score` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	FOREIGN KEY (`enrollment_id`) REFERENCES `enrollments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_skill_scores_skill" CHECK("skill_scores"."skill" in ('writing','speaking','listening','reading')),
	CONSTRAINT "ck_skill_scores_score" CHECK("skill_scores"."score" >= 0 and "skill_scores"."score" <= 100)
);
--> statement-breakpoint
CREATE INDEX `ix_skill_scores_enrollment_skill_recorded` ON `skill_scores` (`enrollment_id`,`skill`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer NOT NULL
);
