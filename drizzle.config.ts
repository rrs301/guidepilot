import { loadEnvConfig } from "@next/env";
import { defineConfig } from "drizzle-kit";

loadEnvConfig(process.cwd());

// Migrations use DIRECT_URL, which bypasses the connection pooler.
export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL!,
  },
  // Only manage our own tables; CloudHike Auth keeps its tables in the "auth" schema.
  schemaFilter: ["public"],
  verbose: true,
});
