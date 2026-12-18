import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('both copay tables block direct Supabase client access', () => {
  const sql = readFileSync(new URL('../server/postgres/schema.sql',import.meta.url),'utf8');
  for (const table of ['copay_months','copay_events']) {
    assert.ok(sql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`));
    assert.ok(sql.includes(`REVOKE ALL ON TABLE public.${table} FROM PUBLIC, anon, authenticated;`));
  }
});
