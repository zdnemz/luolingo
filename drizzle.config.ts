import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./apps/server/db/schema.ts",
  out: "./apps/server/db/migrations",
  dbCredentials: { url: process.env.DB_PATH ?? "./data/luolingo.sqlite" },
});
