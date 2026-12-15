import { defineConfig } from "drizzle-kit";

// Migrations are applied with the owner role, never with api_user (R3).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_OWNER_URL ?? "" },
});
