import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const schemaPath = join(dirname(fileURLToPath(import.meta.url)), "schema.sql");

// Arbitrary constant shared by every API instance so concurrent cold starts apply the schema once.
const SCHEMA_LOCK_KEY = 4_620_731;

const versionTableSql = `
CREATE TABLE IF NOT EXISTS miso_schema_version (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hash TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE miso_schema_version ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE miso_schema_version FROM anon, authenticated;
`;

export const schemaHash = (sql) => createHash("sha256").update(sql).digest("hex");

const appliedHash = async (executor) => {
  try {
    return (await executor.query("SELECT hash FROM miso_schema_version WHERE id = 1")).rows[0]?.hash ?? null;
  } catch (error) {
    if (error?.code === "42P01") return null; // version table not created yet
    throw error;
  }
};

/**
 * Applies schema.sql only when its content changed since the last run.
 * A warm database costs one small SELECT instead of re-running the whole schema on every cold start.
 * `force` re-applies regardless (used by `npm run supabase:init`).
 */
export async function ensureSchema(pool, { sql = readFileSync(schemaPath, "utf8"), force = false } = {}) {
  const hash = schemaHash(sql);
  if (!force && (await appliedHash(pool)) === hash) return { applied: false, hash };
  const client = await pool.connect();
  let discard = false;
  try {
    // 트랜잭션 잠금(pg_advisory_xact_lock)은 COMMIT·ROLLBACK 때 풀린다. Supabase 트랜잭션 모드(6543)는
    // 문장마다 다른 DB 연결로 갈 수 있어 세션 잠금(pg_advisory_lock/unlock)이 엉뚱한 연결에 남는다.
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock($1)", [SCHEMA_LOCK_KEY]);
      // 표가 없을 때 SELECT가 실패하면 트랜잭션 전체가 막히므로 버전 표를 먼저 만든다(IF NOT EXISTS).
      await client.query(versionTableSql);
      // Another instance may have finished while this one waited for the lock.
      if (!force && (await appliedHash(client)) === hash) { await client.query("COMMIT"); return { applied: false, hash }; }
      await client.query(sql);
      await client.query(versionTableSql);
      await client.query(
        `INSERT INTO miso_schema_version (id, hash, applied_at) VALUES (1, $1, NOW())
         ON CONFLICT (id) DO UPDATE SET hash = EXCLUDED.hash, applied_at = EXCLUDED.applied_at`,
        [hash]
      );
      await client.query("COMMIT");
      return { applied: true, hash };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => { discard = true; });
      throw error;
    }
  } finally {
    client.release(discard || undefined);
  }
}

