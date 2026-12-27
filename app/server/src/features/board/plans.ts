import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { withTransaction, type TxClient } from '../../db.js';
import { HttpError } from '../../routes/http.js';

const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
const line = z.string().trim().min(1).max(200).regex(/^[^\r\n\0]+$/);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const Grant = z.object({
  objective: line, metric: line, target: line, scope: line,
  sourceRevision: z.string().regex(/^[a-f0-9]{64}$/),
  planner: key, personas: z.array(key).min(1).max(32), machine: key,
  budget: z.number().int().min(1).max(32),
}).strict();
const Child = z.object({
  key, owner: key, deliverable: line, verification: line, deps: z.array(key).max(31),
}).strict();
export const Proposal = z.object({
  planKey: z.string().regex(/^[a-f0-9]{32}$/), children: z.array(Child).min(1).max(32),
  dryRun: z.boolean().default(false),
}).strict();
type Authority = z.infer<typeof Grant>;
type Task = z.infer<typeof Child>;
type Plan = { plan_key: string; authority: Authority; proof_hash: string; proposal: Task[] | null };

async function lockParent(tx: TxClient, id: string, owner: string) {
  const parent = (await tx.query(`SELECT board_slug, area_slug, project_slug, created_by, assignee,
    contract, status, to_jsonb(cards)::text AS snapshot FROM cards WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!parent) throw new HttpError(404, 'Unknown parent');
  if (parent.created_by !== owner || parent.assignee || parent.contract.planKey)
    throw new HttpError(403, 'Use an unassigned owner-created objective');
  const plan = (await tx.query<Plan>('SELECT * FROM board_plans WHERE parent=$1', [id])).rows[0];
  return { parent, plan, sourceRevision: hash(parent.snapshot) };
}

export function grantPlan(id: string, owner: string, grant: Authority) {
  return withTransaction(async tx => {
    const { parent, plan, sourceRevision } = await lockParent(tx, id, owner);
    if (plan?.proposal || sourceRevision !== grant.sourceRevision || parent.status !== 'ready')
      throw new HttpError(409, 'Parent already planned, stale or inactive');
    const names = new Set([...grant.personas, grant.planner]);
    const roster = await tx.query("SELECT name FROM org_agents WHERE name=ANY($1) AND retired_at IS NULL AND runtime NOT IN ('human','session')", [[...names]]);
    if (roster.rowCount !== names.size) throw new HttpError(400, 'Expected active bot personas');
    const planKey = plan?.plan_key ?? randomBytes(16).toString('hex');
    const capability = randomBytes(32).toString('hex');
    await tx.query(`INSERT INTO board_plans(parent,plan_key,authority,proof_hash) VALUES ($1,$2,$3,$4)
      ON CONFLICT(parent) DO UPDATE SET authority=excluded.authority, proof_hash=excluded.proof_hash`,
      [id, planKey, grant, hash(capability)]);
    return { planKey, capability };
  });
}

function ordered(tasks: Task[], grant: Authority) {
  const pending = new Map(tasks.map(t => [t.key, t]));
  if (tasks.length > grant.budget || pending.size !== tasks.length)
    throw new HttpError(400, 'Excess budget or duplicate key');
  const result: Task[] = [];
  for (const t of tasks) {
    if (!grant.personas.includes(t.owner) || new Set(t.deps).size !== t.deps.length || t.deps.some(d => !pending.has(d)))
      throw new HttpError(400, 'Invalid persona or non-local dependency');
  }
  while (pending.size) {
    const next = [...pending.values()].find(t => t.deps.every(d => !pending.has(d)));
    if (!next) throw new HttpError(400, 'Dependency cycle');
    pending.delete(next.key);
    result.push(next);
  }
  return result;
}

const cardId = (plan: string, name: string) => 't_' + hash(plan + '/' + name).slice(0,32);

async function progress(tx: TxClient, plan: Plan) {
  const tasks = plan.proposal ? ordered(plan.proposal, plan.authority) : [];
  const ids = tasks.map(t => cardId(plan.plan_key, t.key));
  const rows = await tx.query('SELECT id,status FROM cards WHERE id=ANY($1)', [ids]);
  const statuses = new Map(rows.rows.map(c => [c.id,c.status]));
  const children = tasks.map((task,i) => ({ ...task, id: ids[i], status: statuses.get(ids[i]) ?? 'missing' }));
  return { planKey: plan.plan_key, children, total: children.length, done: children.filter(c => c.status === 'done').length };
}

export function readPlan(id: string, owner: string) {
  return withTransaction(async tx => {
    const { plan, sourceRevision } = await lockParent(tx, id, owner);
    return { sourceRevision, ...(plan && { grant: plan.authority, ...await progress(tx, plan) }) };
  });
}

export async function materialize(id: string, owner: string, actor: string, proof: string, input: z.infer<typeof Proposal>) {
  return withTransaction(async tx => {
    const { parent, plan, sourceRevision } = await lockParent(tx, id, owner);
    if (!plan || plan.plan_key !== input.planKey || plan.authority.planner !== actor || plan.proof_hash !== hash(proof))
      throw new HttpError(403, 'Invalid planner grant');
    const g = plan.authority;
    if (sourceRevision !== g.sourceRevision) throw new HttpError(409, 'Stale objective');
    if (plan.proposal) {
      const same = await tx.query('SELECT proposal=$2::jsonb AS same FROM board_plans WHERE parent=$1', [id, JSON.stringify(input.children)]);
      if (!same.rows[0]?.same) throw new HttpError(409, 'Plan already committed with different children');
      return { created: 0, ...await progress(tx, plan) };
    }
    const tasks = ordered(input.children, g);
    const actors = [...new Set([actor, ...tasks.map(t => t.owner)])];
    const locked = await tx.query("SELECT name FROM org_agents WHERE name=ANY($1) AND retired_at IS NULL AND runtime NOT IN ('human','session') FOR SHARE", [actors]);
    if (locked.rowCount !== actors.length) throw new HttpError(403, 'Inactive persona');
    if (input.dryRun) await tx.query('SAVEPOINT preview');
    for (const t of tasks) {
      const body = [g.objective, g.metric + ' → ' + g.target, 'Scope: ' + g.scope, 'Deliver: ' + t.deliverable,
        'Verify: ' + t.verification, 'Parent: ' + id, 'Do not delegate or dispatch further work.'].join('\n');
      const contract = { runOn: g.machine, parent: id, planKey: input.planKey, sourceRevision, verification: t.verification };
      await tx.query(`SELECT id FROM board_card_create($1,$2,$3,$4,$5,$6,$7,$8,'work','coding',NULL,NULL,NULL,$9,$10,$11,NULL,false,$12,NULL)`,
        [actor, parent.board_slug, t.deliverable, body, contract, t.owner, parent.area_slug, parent.project_slug,
          t.deps.map(d => cardId(input.planKey,d)), input.planKey, t.key, cardId(input.planKey,t.key)]);
    }
    const result = await progress(tx, { ...plan, proposal: input.children });
    if (input.dryRun) await tx.query('ROLLBACK TO SAVEPOINT preview');
    else await tx.query('UPDATE board_plans SET proposal=$2 WHERE parent=$1', [id, JSON.stringify(input.children)]);
    return { created: input.dryRun ? 0 : tasks.length, ...result };
  }).catch((err: unknown) => {
    if ((err as { code?: string }).code === 'P0001') throw new HttpError(400, 'Board rejected the assignment or links');
    throw err;
  });
}
