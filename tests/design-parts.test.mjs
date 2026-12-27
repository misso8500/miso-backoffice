import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { statusMeta } from '../src/design/status.ts';

test('statusMeta maps tones', () => {
  assert.equal(statusMeta('late').symbol, '●');
  assert.equal(statusMeta('done').colorVar, '--state-success');
  for (const t of ['late', 'warn', 'done', 'todo', 'pending']) assert.ok(statusMeta(t).defaultLabel.length > 0);
});

test('design components never say 미등록', () => {
  const dir = new URL('../src/design/', import.meta.url);
  for (const n of readdirSync(dir).filter(n => n.endsWith('.tsx'))) {
    assert.ok(!readFileSync(new URL(n, dir), 'utf8').includes('미등록'), n);
  }
});
