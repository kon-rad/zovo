import { checkDelivery } from './board-evidence.js';
import { createHash } from 'node:crypto';
import { BoardContractSchema } from '@secondbrain/contracts/board';
import type { PoolClient } from 'pg';
import { config } from '../config.js';

const instructions = BoardContractSchema.pick({
  requiredModel: true, evidence: true, objective: true, scope: true, returns: true, verification: true, budget: true, sourceRevision: true,
});

// Older paired briefs put this explicit fail-closed instruction in prose.
// Never use a ticket value as a runtime flag.
function requirement(card: { contract: Record<string, unknown>; body: string | null }, corrections: { body: string }[]) {
  if ('requiredModel' in card.contract) {
    const parsed = BoardContractSchema.shape.requiredModel.safeParse(card.contract.requiredModel);
    return parsed.success ? parsed.data : null;
  }
  // Only a direct instruction at the start of the brief can constrain a lease.
  function legacy(text: string) {
    const override = text.match(/^Use\s+([\w./:-]+)\s+if a per-run override exists[;,]\s*otherwise report (?:a )?blocker(?:\.|$)/i);
    if (override) return override[1];
    const verified = text.match(/^[\w-]+, use Codex ([\w./:-]+) on ([\w.-]+) for this ticket\.\s+Verify the active model before production\.\s+If unavailable or different, report the exact blocker without substituting or changing shared defaults\.(?=\s|$)/i);
    return verified && verified[2] === card.contract.runOn ? verified[1] : undefined;
  }
  for (let i = corrections.length - 1; i >= 0; i--) {
    const model = legacy(corrections[i]!.body);
    if (model) return model;
  }
  return legacy(card.body ?? '');
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Called under the card lock on both claim and finish. Lease timestamps and
// unrelated discussion must not invalidate the instruction revision.
async function handoff(db: PoolClient, id: string) {
  const { rows: [card] } = await db.query(`SELECT id,title,body,assignee,board_slug,area_slug,project_slug,repo,contract
    FROM cards WHERE id=$1`, [id]);
  const contract = instructions.safeParse(card.contract ?? {});
  const { rows: dependencies } = await db.query(`SELECT p.id,p.status,
    encode(sha256(convert_to(p.result,'UTF8')),'hex') AS result_revision
    FROM card_deps d JOIN cards p ON p.id=d.depends_on WHERE d.card_id=$1 ORDER BY p.id`, [id]);
  const { rows } = await db.query(`SELECT id,author,body,created_at,total FROM (
    SELECT id,author,body,created_at,count(*) OVER ()::int AS total,
      row_number() OVER (PARTITION BY author=$2 ORDER BY id DESC) AS position
    FROM card_comments WHERE card_id=$1
  ) ranked WHERE author=$2 OR position<=32 ORDER BY id DESC`, [id,config.orgOwner]);
  const ownerCorrections = [];
  const comments = [];
  for (const { total: _, ...entry } of rows) {
    if (entry.author === config.orgOwner) ownerCorrections.unshift(entry);
    else if (bytes([entry, ...comments]) <= 8192) comments.unshift(entry);
  }
  const required = requirement(card, ownerCorrections);
  if (contract.success && required) contract.data.requiredModel = required;
  const core = { ...card, contract: contract.data, dependencies, ownerCorrections };
  const revision = digest(core);
  if (!contract.success || bytes(core) > 32768) {
    return { required, ticket: { id, assignee: card.assignee, revision, refreshRequired: true } };
  }
  return { required, ticket: { ...core, revision, comments, omitted: (rows[0]?.total ?? 0) - comments.length - ownerCorrections.length } };
}

// The machine comes only from the authenticated pairing. A ticket supplies text, never an executable.
export async function pairedBoard(db: PoolClient, machine: string, input: {
  capability?: { card: string; assignee: string; model: string };
  skip?: string[];
  id?: string; run?: string; done?: boolean; result?: string; revision?: string; proof?: unknown }) {
  if (!input.id) {
    const { rows: [card] } = await db.query(`SELECT k.id,k.assignee,k.board_slug FROM cards k
      JOIN org_agents_effective a ON a.name=k.assignee
      WHERE k.status='ready' AND NOT (k.id=ANY($2::text[])) AND k.contract->>'runOn'=$1 AND board_dispatch_enabled(k.board_slug)
        AND a.retired_at IS NULL AND NOT a.paused AND a.runtime NOT IN ('human','session')
        AND NOT EXISTS (SELECT FROM hc_task_contracts WHERE card_id=k.id)
        AND NOT EXISTS (SELECT FROM card_runs WHERE card_id=k.id AND finished_at IS NULL)
      ORDER BY k.priority,k.created_at FOR UPDATE OF k SKIP LOCKED LIMIT 1`, [machine, input.skip ?? []]);
    if (!card) return null;
    const { required, ticket } = await handoff(db, card.id);
    const cap = input.capability;
    if (required !== undefined && (!required || !cap || cap.card !== card.id || cap.assignee !== card.assignee || cap.model !== required)) {
      return { unsupported: { card: card.id, assignee: card.assignee,
        reason: required ? `Unsupported required model ${required}: no matching launch capability` : 'Invalid required model' } };
    }
    await db.query("SELECT set_config('board.claim_machine',$1,true)", [machine]);
    const claimed = await db.query('SELECT id FROM board_card_claim(NULL,NULL,$1,5,$2,NULL,$3)', [card.assignee,card.board_slug,card.id]);
    if (!claimed.rows[0]?.id) return null;
    const run = await db.query('SELECT id::text FROM card_runs WHERE card_id=$1 AND finished_at IS NULL', [card.id]);
    return { ...ticket, run: run.rows[0].id };
  }
  const { rows: [lease] } = await db.query(`SELECT k.id,k.assignee,k.repo,k.contract ? 'evidence' AS gated,
    k.contract->'evidence' AS evidence FROM cards k JOIN card_runs r ON k.id=r.card_id
    WHERE k.id=$1 AND k.contract->>'runOn'=$2 AND r.id::text=$3 AND k.status='running'
    AND r.finished_at IS NULL AND r.lease_until>now() FOR UPDATE OF k,r`, [input.id,machine,input.run]);
  if (!lease) return null;
  if (input.done === undefined) {
    await db.query('SELECT board_card_heartbeat($1,$2,NULL,NULL,5)', [lease.assignee,input.id]);
  } else {
    const { ticket: current } = await handoff(db, input.id);
    const changed = !!input.revision && current.revision !== input.revision;
    const delivery = lease.gated ? await checkDelivery(db, lease, input.run!, current.revision, input.result ?? '', input.proof,
      !input.done ? input.result || 'Worker blocked' : !input.revision || changed || current.refreshRequired
        ? 'Missing or stale instruction revision' : '') : null;
    const missing = delivery?.missing;
    const done = input.done && !missing;
    const result = changed
      ? (`Reconcile changed instructions or dependency results with zovo board show ${input.id} --json before using this output.\n` + (input.result ?? '')).slice(0,4000)
      : input.result;
    await db.query('SELECT board_card_finish($1,$2,$3,$4,$5,$6,NULL,NULL,NULL)', [
      lease.assignee,input.id,done ? 'done' : 'blocked',missing || result,done ? null : 'tool-error',
      delivery ? JSON.stringify(delivery.verification) : null,
    ]);
    return { active: true, changed };
  }
  return { active: true };
}
