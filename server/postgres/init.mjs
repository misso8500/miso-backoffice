import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadEnv } from "../load-env.mjs";
import { ensureSchema } from "./schema-version.mjs";

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "../..");

loadEnv(rootDir);

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("Supabase DATABASE_URL 환경 변수를 설정하세요.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: databaseUrl,
  max: 1,
  ssl:
    process.env.PGSSLMODE === "require" || databaseUrl.includes("sslmode=require")
      ? { rejectUnauthorized: false }
      : undefined
});

try {
  // Always re-apply here: this is the explicit repair/initialize command.
  await ensureSchema(pool, { force: true });
  console.log("Supabase schema initialized.");
} finally {
  await pool.end();
}
