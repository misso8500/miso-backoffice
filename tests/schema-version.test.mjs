import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureSchema, schemaHash } from "../server/postgres/schema-version.mjs";

const fakePool = ({ stored = null, missingTable = false } = {}) => {
  const log = [];
  let hash = stored, tableExists = !missingTable, released = [];
  const query = async (sql, params) => {
    log.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
    if (sql.startsWith("SELECT hash")) {
      if (!tableExists) throw Object.assign(new Error("missing"), { code: "42P01" });
      return { rows: hash ? [{ hash }] : [] };
    }
    if (sql.includes("CREATE TABLE IF NOT EXISTS miso_schema_version")) tableExists = true;
    if (sql.startsWith("INSERT INTO miso_schema_version")) hash = params[0];
    return { rows: [] };
  };
  return {
    log, released, get hash() { return hash; },
    query,
    connect: async () => ({ query, release: (discard) => released.push(discard) })
  };
};

test("an unchanged schema costs one lookup and runs no DDL", async () => {
  const sql = "CREATE TABLE IF NOT EXISTS t (id int);";
  const pool = fakePool({ stored: schemaHash(sql) });
  assert.deepEqual(await ensureSchema(pool, { sql }), { applied: false, hash: schemaHash(sql) });
  assert.deepEqual(pool.log, ["SELECT hash"]);
});

test("a new or changed schema is applied once under the lock and recorded", async () => {
  const sql = "CREATE TABLE IF NOT EXISTS t (id int);";
  for (const pool of [fakePool({ missingTable: true }), fakePool({ stored: "old" })]) {
    assert.equal((await ensureSchema(pool, { sql })).applied, true);
    assert.equal(pool.log[1], "BEGIN");
    assert.equal(pool.log[2], "SELECT pg_advisory_xact_lock($1)");
    assert.ok(pool.log.includes("CREATE TABLE"));
    assert.equal(pool.log.at(-1), "COMMIT");
    assert.ok(!pool.log.some(l => /pg_advisory_(lock|unlock)\(/.test(l)), "세션 잠금은 트랜잭션 모드에서 엉뚱한 연결에 남는다");
    assert.equal(pool.hash, schemaHash(sql));
    assert.deepEqual(pool.released, [undefined]);
    assert.equal((await ensureSchema(pool, { sql })).applied, false);
  }
});

test("force re-applies even when the stored hash matches", async () => {
  const sql = "SELECT 1;";
  const pool = fakePool({ stored: schemaHash(sql) });
  assert.equal((await ensureSchema(pool, { sql, force: true })).applied, true);
  assert.ok(!pool.log.slice(0, 1).includes("SELECT hash"), "force skips the pre-check");
});

test("a failing schema still unlocks and is not recorded", async () => {
  const pool = fakePool({ stored: "old" });
  const base = pool.query;
  const failing = async (sql, params) => { if (sql === "BROKEN") throw new Error("syntax"); return base(sql, params); };
  pool.query = failing;
  pool.connect = async () => ({ query: failing, release: (d) => pool.released.push(d) });
  await assert.rejects(ensureSchema(pool, { sql: "BROKEN" }), /syntax/);
  assert.equal(pool.hash, "old");
  assert.equal(pool.log.at(-1), "ROLLBACK");
});

test("a schema finished by another instance while waiting commits without DDL", async () => {
  const sql = "CREATE TABLE IF NOT EXISTS t (id int);";
  const pool = fakePool({ stored: "old" });
  const base = pool.query;
  let lookups = 0;
  const racing = async (s, p) => { if (s.startsWith("SELECT hash") && ++lookups === 2) return { rows: [{ hash: schemaHash(sql) }] }; return base(s, p); };
  pool.query = racing;
  pool.connect = async () => ({ query: racing, release: (d) => pool.released.push(d) });
  assert.equal((await ensureSchema(pool, { sql })).applied, false);
  assert.equal(pool.log.filter(l => l === "CREATE TABLE").length, 1, "only the version table, not schema.sql");
  assert.equal(pool.log.at(-1), "COMMIT");
});
