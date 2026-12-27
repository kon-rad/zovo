import { createHash } from 'node:crypto';
import { EvidenceSchema, type Evidence } from '@secondbrain/contracts/board';
import { z } from 'zod';
import type { TxClient } from '../db.js';
import { HttpError } from '../routes/http.js';

const proof = z.strictObject({ sha: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/) });
type Delivery = Evidence['delivery'];
type Check = { missing: string; sha?: string; checks?: { name: string; id: number }[] };

async function verify(d: Delivery, repo: string | null, result: string, input: unknown): Promise<Check> {
  const parsed = proof.safeParse(input);
  if (!parsed.success) return { missing: 'Missing or invalid SHA proof' };
  const { sha } = parsed.data;
  if (d.kind === 'draft') {
    return sha === d.digest && result.trim() && createHash('sha256').update(result).digest('hex') === sha
      ? { sha, missing: '' } : { sha, missing: 'Draft does not match reviewed SHA-256' };
  }
  if (repo !== d.repo.split('/')[1]) return { sha, missing: 'Card repository differs from required repository' };
  // Only validated repository components and commit IDs reach the GitHub API.
  const slug = d.repo;
  const signal = AbortSignal.timeout(8000);
  let stage = 'merge';
  async function read(path: string) {
    const response = await fetch('https://api.github.com/repos/' + slug + path, {
      redirect: 'error', signal, headers: { Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) throw new Error('GitHub unavailable');
    return response.json();
  }
  const checks: NonNullable<Check['checks']> = [];
  try {
    const pr = z.object({
      number: z.number(), merged: z.boolean(), merge_commit_sha: z.string().nullable(),
      base: z.object({ repo: z.object({ full_name: z.string() }), ref: z.string() }),
      head: z.object({ sha: z.string() }),
    }).parse(await read('/pulls/' + d.pr));
    if (pr.number !== d.pr || pr.base?.repo?.full_name !== d.repo || pr.base.ref !== 'main' || pr.head?.sha !== d.head)
      return { sha, missing: 'PR repository, base or head revision mismatch' };
    if (pr.merged !== true || pr.merge_commit_sha !== sha || sha.length !== 40)
      return { sha, missing: 'Unverified merge SHA' };
    stage = 'CI and UI';
    const page = z.object({ total_count: z.number(), check_runs: z.unknown() })
      .parse(await read('/commits/' + sha + '/check-runs?filter=latest&per_page=100'));
    const runs = z.array(z.object({ name: z.string(), id: z.number().int(), head_sha: z.string(),
      app: z.object({ slug: z.string() }), status: z.string(), conclusion: z.string().nullable() })).parse(page.check_runs);
    if (runs.length !== page.total_count) return { sha, missing: 'Incomplete CI and UI receipts' };
    for (const name of [...d.ci,...d.ui]) {
      const matches = runs.filter(r => r.name === name && r.head_sha === sha && r.app.slug === 'github-actions');
      const r = matches[0];
      if (!r || matches.length !== 1 || r.status !== 'completed' || r.conclusion !== 'success')
        return { sha, checks, missing: 'Required check ' + name + ': ' +
          (matches.length > 1 ? 'ambiguous' : r?.conclusion ?? r?.status ?? 'missing') };
      checks.push({ name, id: r.id });
    }
    return { sha, checks, missing: '' };
  } catch { return { sha, missing: 'Cannot verify GitHub ' + stage + ' receipts' }; }
}

async function record(db: TxClient, id: string, actor: string, kind: string, payload: object) {
  await db.query('SELECT board_event($1,$2,$3,$4)', [id,'evidence-' + kind,actor,JSON.stringify(payload)]);
}

export async function checkDelivery(db: TxClient, card: { id:string; repo:string|null; assignee:string; evidence:unknown },
  run: string, revision: string, result: string, input: unknown, reason: string) {
  const spec = EvidenceSchema.safeParse(card.evidence);
  const receipt: Check = reason ? { missing: reason } : !spec.success ? { missing: 'Invalid evidence contract' }
    : await verify(spec.data.delivery,card.repo,result,input);
  const payload = { card: card.id, run, revision, ...receipt, required: spec.data?.delivery,
    status: receipt.missing ? 'held' : 'verified', outcome: spec.data?.metric ? 'pending' : 'unmeasured' };
  await db.query('UPDATE card_runs SET delivery=$2 WHERE id=$1',[run,JSON.stringify(payload)]);
  await record(db,card.id,card.assignee,'delivery',payload);
  return { missing: receipt.missing, verification: {
    kind: spec.data?.delivery.kind === 'code' ? 'test' : 'review',
    check: 'Paired delivery ' + card.id + ' run ' + run,
    result: receipt.missing ? 'fail' : 'pass', evidence: JSON.stringify(payload),
  } };
}

export const observation = z.strictObject({
  run: z.string().regex(/^[0-9]+$/), revision: z.string().regex(/^[a-f0-9]{64}$/),
  value: z.number(), sampleSize: z.number().int().positive(), source: z.string().min(1).max(200),
});

// Caller owns the transaction. Serialize against redo, finish and concurrent submissions.
export async function observe(db: TxClient, id: string, sample: z.infer<typeof observation>, actor: string) {
  const { rows: [card] } = await db.query(`SELECT title,contract,status,
    (SELECT delivery FROM card_runs WHERE card_id=c.id ORDER BY id DESC LIMIT 1) AS receipt
    FROM cards c WHERE id=$1 FOR UPDATE`,[id]);
  const receipt = card?.receipt;
  const metric = card?.contract.evidence?.metric;
  if (card?.status !== 'done' || receipt?.status !== 'verified' || sample.run !== receipt.run ||
      sample.revision !== receipt.revision || !metric || sample.source !== metric.source)
    throw new HttpError(409,'Observation does not match verified delivery and source');
  if (Date.now() < Date.parse(metric.end)) throw new HttpError(409,'Observation window is still open');
  const prior = await db.query(`SELECT payload FROM card_events WHERE card_id=$1 AND kind='evidence-outcome'
    AND payload->>'run'=$2`,[id,sample.run]);
  if (prior.rows.length) {
    const old = prior.rows[0]!.payload;
    if (old.value !== sample.value || old.sampleSize !== sample.sampleSize) throw new HttpError(409,'Observation already recorded');
    return old;
  }
  const hit = metric.direction === 'atLeast' ? sample.value >= metric.target : sample.value <= metric.target;
  const data = { ...metric, ...sample, card:id, sha:receipt.sha, outcome:hit ? 'hit' : 'miss' };
  await record(db,id,actor,'outcome',data);
  if (!hit) await record(db,id,actor,'proposal',{ ...data, objective:card.contract.objective || card.title,
    scope:card.contract.scope ?? [], proposal:`Review ${metric.definition} (${sample.value} against ${metric.target}, n=${sample.sampleSize}). Propose one change within the original scope for owner approval.` });
  return data;
}
