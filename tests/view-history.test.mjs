import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
// src/lib imports siblings without an extension (Vite style); let Node find the .ts file.
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.') && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context); throw error; }
} });
const { viewFromSearch, searchForView } = await import('../src/lib/view-history.ts');

test('view comes from ?view= only when known', () => {
  assert.equal(viewFromSearch('?view=training','recipients'),'training');
  assert.equal(viewFromSearch('?view=admin','recipients'),'recipients');
  assert.equal(viewFromSearch('','recipients'),'recipients');
  assert.equal(viewFromSearch('?key=1&view=visits','recipients'),'visits');
  assert.equal(viewFromSearch('?view=toString','recipients'),'recipients');
});
test('searchForView keeps other query values', () => {
  assert.equal(searchForView('?key=1&view=work','training'),'?key=1&view=training');
  assert.equal(searchForView('','visits'),'?view=visits');
  assert.equal(searchForView('?key=1','copay'),'?key=1&view=copay');
});
