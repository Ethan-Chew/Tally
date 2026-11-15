import { defineConfig } from "drizzle-kit";

// Only for creating an EMPTY throwaway database with the right tables (tests, demo data):
//   SCHEMA_URL=postgres://postgres@localhost:5433/tally_demo npx drizzle-kit push
// It deliberately ignores DATABASE_URL: pointing it at a real Maybe database would try to reshape that database.
if (!process.env.SCHEMA_URL) throw new Error("Set SCHEMA_URL to a throwaway database (never your real one).");

export default defineConfig({ dialect: "postgresql", schema: "./src/db/schema.ts", dbCredentials: { url: process.env.SCHEMA_URL } });
