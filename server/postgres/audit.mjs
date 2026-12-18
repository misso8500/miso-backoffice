import { readFileSync } from 'node:fs';
import pg from 'pg';
import { loadEnv } from '../load-env.mjs';
import { getPublicAuthConfig } from '../auth.mjs';

loadEnv(process.cwd());
const url = new URL(process.env.DATABASE_URL);
const client = new pg.Client({
  host: url.hostname, port: Number(url.port || 5432), database: url.pathname.slice(1),
  user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
  ssl: { rejectUnauthorized: true, ca: readFileSync(new URL('./supabase-ca.crt', import.meta.url)) }, connectionTimeoutMillis: 10000, query_timeout: 15000
});
try {
  const auth = getPublicAuthConfig();
  console.log({ allowedAccounts: new Set((process.env.AUTH_ALLOWED_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)).size,
    authMatchesPooler: url.username.endsWith('.' + new URL(auth.url).hostname.split('.')[0]) });
  await client.connect();
  await client.query('BEGIN READ ONLY');
  const {rows:[summary]} = await client.query(`
    SELECT current_setting('server_version_num')::int AS version,
      current_setting('transaction_read_only') AS read_only,
      (SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname=current_user) AS bypass_rls,
      count(*) AS tables, count(*) FILTER (WHERE NOT relrowsecurity) AS missing_rls,
      count(*) FILTER (WHERE has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS anon_grants,
      count(*) FILTER (WHERE has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')) AS authenticated_grants,
      count(*) FILTER (WHERE relowner = current_user::regrole) AS owned,
      sum(pg_total_relation_size(oid)) AS bytes,
      (SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies,
      (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef
       AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE'))) AS public_definers
    FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')`);
  console.log(summary);
  const { rows } = await client.query(`
    SELECT relname, relrowsecurity, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS grants
    FROM pg_class LEFT JOIN information_schema.table_privileges ON table_schema='public'
      AND table_name=relname AND grantee IN ('anon','authenticated','PUBLIC')
    WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')
      AND (NOT relrowsecurity OR grantee IS NOT NULL)
    GROUP BY relname, relrowsecurity, grantee`);
  console.log(rows);
  await client.query('ROLLBACK');
  if (+summary.missing_rls || +summary.anon_grants || +summary.authenticated_grants || +summary.public_definers) process.exitCode=2;
} catch (err) {
  console.error('Audit failed', err.code || err.name);
  process.exitCode=1;
} finally { await client.end(); }
