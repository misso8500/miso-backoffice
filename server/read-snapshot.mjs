// Only compose internal SELECT statements. All values are bound parameters.
// SQLite and nested write transactions retain their existing connection.
export async function readRows(q, statements, values) {
  const sets = [];
  for (const sql of statements) sets.push((await q(sql, values)).rows);
  return sets;
}

export function snapshotReader(transaction, pool) {
  if (!pool?.query) return (statements, values = []) => transaction(q => readRows(q, statements, values));
  return async (statements, values = []) => {
    if (statements.length === 1) return [(await pool.query(statements[0], values)).rows];
    // Each independent collection is aggregated separately, without a cartesian join.
    const columns = statements.map((sql, i) =>
      `(SELECT json_agg(items) FROM (${sql}) items) AS part${i}`);
    const { rows: [row] } = await pool.query('SELECT ' + columns.join(',\n'), values);
    return statements.map((_, i) => row['part' + i] ?? []);
  };
}
