import { recipientNotDeleted } from '../recipient-deletions.mjs';
import { attachRecipientPlan } from '../recipient-plans.mjs';

// Keep each one-to-many relationship independent so joins cannot multiply rows.
// Each list (or detail) is read from a single PostgreSQL statement snapshot.
export async function contractRows(pool, ids) {
  const { rows } = await pool.query(`
    SELECT c.*,
      (SELECT json_agg(r ORDER BY r.recipient_name) FROM (
        SELECT p.id AS recipient_id, p.name AS recipient_name, p.care_grade, p.address
        FROM employment_contract_recipient_assignments a JOIN recipients p ON p.id=a.recipient_id
        WHERE a.employment_contract_id=c.id
      ) r) AS assignments,
      (SELECT json_agg(s ORDER BY s.effective_start_date DESC, s.created_at DESC)
       FROM employment_insurance_snapshots s WHERE s.employment_contract_id=c.id) AS snapshots,
      (SELECT json_agg(t ORDER BY t.created_at)
       FROM employment_contract_terms t WHERE t.employment_contract_id=c.id) AS terms
    FROM employment_contracts c
    ${ids ? 'WHERE c.id=ANY($1::text[])' : ''}
    ORDER BY c.contract_start_date DESC, c.worker_name`, ids ? [ids] : []);
  return rows;
}

export async function recipientRows(pool, fromRow, id) {
  const { rows } = await pool.query(`
    SELECT r.*,
      (SELECT count(*) FROM recipient_contract_events e
       WHERE e.recipient_id=r.id AND e.type IN ('restored','recontracted')) AS recontract_count,
      EXISTS (SELECT 1 FROM recipient_service_pauses s
              WHERE s.recipient_id=r.id AND s.returned_date IS NULL) AS paused,
      (SELECT d.payload->'periods' FROM recipient_documents d WHERE d.recipient_id=r.id) AS periods,
      (SELECT json_agg(latest) FROM (
        SELECT DISTINCT ON (COALESCE(p.plan_id,p.id)) p.*
        FROM recipient_plans p WHERE p.recipient_id=r.id
        ORDER BY COALESCE(p.plan_id,p.id), p.revision DESC
      ) latest) AS plans
    FROM recipients r WHERE ${recipientNotDeleted('r')} ${id === undefined ? '' : 'AND r.id=$1'}
    ORDER BY r.contract_expired_date, r.name`, id === undefined ? [] : [id]);
  return rows.map(row => ({
    ...attachRecipientPlan(fromRow(row), row.plans ?? []),
    recognitionPeriods: (row.periods ?? []).map(({ id, startDate, endDate }) => ({ id, startDate, endDate })),
    servicePaused: row.paused
  }));
}
