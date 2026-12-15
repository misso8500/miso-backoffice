// Institution details for printed official sheets (기관명·주소·대표자). They are entered once on the
// 본인부담금 screen (기관 공통정보, saved per month); the most recent month that has a 기관명 wins.
export async function institutionInfo(q) {
  const meta = (await q('SELECT payload FROM copay_months ORDER BY month DESC', [])).rows
    .map(row => JSON.parse(row.payload).meta).find(value => value?.provider);
  return { name: meta?.provider ?? '', address: meta?.address ?? '', representative: meta?.representative ?? '' };
}
