import { createHash, randomUUID } from 'node:crypto';
import { afterAll, expect, it, vi, afterEach } from 'vitest';
import { pool } from '../src/db.js';
import { pairedBoard } from '../src/hosts/paired-board.js';
import { observe } from '../src/hosts/board-evidence.js';

afterAll(() => pool.end());
afterEach(() => { vi.unstubAllGlobals(); });
const head = 'a'.repeat(40), sha = 'b'.repeat(40);
const code = { kind: 'code', repo: 'sample/journal', pr: 12, head, ci: ['build'], ui: ['first entry'] };
const metric = { definition: 'First entries per new account', baseline: .2, target: .4, direction: 'atLeast',
  start: '2020-01-01T00:00:00Z', end: '2020-01-08T00:00:00Z', source: 'synthetic funnel' };

async function exercise(delivery: object, proof: unknown, missing: string, value = .3, stale = false) {
  const db = await pool.connect();
  await db.query('BEGIN');
  try {
    const key = randomUUID().slice(0,8), id = 't_' + key, agent = 'writer-' + key;
    const contract = { runOn: agent, objective: 'Improve first entry', evidence: { delivery, metric } };
    await db.query("INSERT INTO boards(slug,name) VALUES('exo','Exo') ON CONFLICT DO NOTHING");
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES($1,'claude-code','writer','test')", [agent]);
    await db.query(`INSERT INTO cards(id,board_slug,title,status,assignee,created_by,contract,repo)
      VALUES($1,'exo','Funnel','ready',$2,$2,$3,'journal'),($4,'exo','Next','todo',$2,$2,'{}',NULL)`,
      [id,agent,contract,id+'d']);
    await db.query('INSERT INTO card_deps(card_id,depends_on) VALUES($1,$2)',[id+'d',id]);
    const { run, revision } = await pairedBoard(db,agent,{});
    const finish = { id, run, revision: stale ? '0'.repeat(64) : revision, done: true, result: 'Draft: Try writing your first entry.', proof };
    expect(await pairedBoard(db,agent,{ ...finish, run: '0' })).toBeNull();
    await pairedBoard(db,agent,finish);
    expect(await pairedBoard(db,agent,finish)).toBeNull();
    const card = (await db.query('SELECT status,block_reason FROM cards WHERE id=$1',[id])).rows[0];
    const events = async () => (await db.query("SELECT kind,payload FROM card_events WHERE card_id=$1 AND kind LIKE 'evidence-%' ORDER BY id",[id])).rows;
    expect(await events()).toHaveLength(1);
    if (missing) {
      expect(card.status).toBe('blocked');
      expect(card.block_reason).toContain(missing);
      expect((await db.query('SELECT status FROM cards WHERE id=$1',[id+'d'])).rows[0].status).not.toBe('ready');
      return;
    }
    expect(card.status).toBe('done');
    expect((await db.query('SELECT status FROM cards WHERE id=$1',[id+'d'])).rows[0].status).toBe('ready');
    expect((await events())[0].payload).toMatchObject({ run,revision,outcome:'pending' });
    const sample = { run, revision, value, sampleSize: 100, source: metric.source };
    await expect(observe(db,id,{...sample,source:"wrong"},agent)).rejects.toThrow("source");
    const clock = vi.spyOn(Date,'now').mockReturnValue(Date.parse(metric.start));
    try { await expect(observe(db,id,sample,agent)).rejects.toThrow('still open'); }
    finally { clock.mockRestore(); }
    expect(await events()).toHaveLength(1);
    await observe(db,id,sample,agent);
    await observe(db,id,sample,agent);
    const rows = await events();
    expect(rows[1].payload).toMatchObject({ ...metric, ...sample, card:id });
    expect(rows[1].payload.outcome).toBe(value >= metric.target ? 'hit' : 'miss');
    if (value < metric.target) expect(rows[2].payload).toMatchObject({
      card:id, run, revision, objective:contract.objective, sha, source:metric.source,
    });
    expect(rows.filter(r => r.kind === 'evidence-proposal')).toHaveLength(value >= metric.target ? 0 : 1);
  } finally { await db.query('ROLLBACK'); db.release(); }
}

function github(ui = 'success') {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    expect(url.startsWith('https://api.github.com/repos/sample/journal/')).toBe(true);
    return Response.json(url.endsWith('/pulls/12') ? { number:12, merged:true, merge_commit_sha:sha,
      base:{repo:{full_name:code.repo},ref:'main'},head:{sha:head} } :
      { total_count:2, check_runs:['build','first entry'].map((name,i) => ({
        id:i+1, name, head_sha:sha, app:{slug:'github-actions'}, status:'completed', conclusion:i ? ui : 'success'
      })) });
  }));
}
it('holds prose only', () => exercise(code,undefined,'proof'));
it('holds wrong SHA', () => { github(); return exercise(code,{sha:head},'merge SHA'); });
it('holds failed UI', () => { github('failure'); return exercise(code,{sha},'first entry'); });
it('verifies delivery then proposes once on a miss', () => { github(); return exercise(code,{sha},''); });
it('records a hit for a reviewed campaign draft without publishing', () => {
  const result = 'Draft: Try writing your first entry.';
  const digest = createHash('sha256').update(result).digest('hex');
  return exercise({kind:'draft',digest},{sha:digest},'',.5);
});

it('holds stale instructions', () => exercise(code,{sha},'stale',.3,true));
it('holds wrong repo', () => exercise({...code,repo:'sample/other'},{sha},'repository'));
it('holds wrong pull head', () => { github(); return exercise({...code,head:sha},{sha},'head revision'); });
it('holds unavailable GitHub', () => {
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new Error('offline')));
  return exercise(code,{sha},'Cannot verify GitHub merge');
});

it('holds a missing named CI receipt', () => {
  github();
  return exercise({...code,ci:['required build']},{sha},'required build: missing');
});
it('holds a mismatched draft even with a copied digest', () => {
  const digest = 'c'.repeat(64);
  return exercise({kind:'draft',digest},{sha:digest},'reviewed SHA-256');
});
