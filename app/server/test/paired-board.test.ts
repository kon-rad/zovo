import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { pairedBoard } from '../src/hosts/paired-board.js';

afterAll(() => pool.end());

it('includes only the claimed card comments in ID order and refreshes on rerun', async () => {
  const db = await pool.connect();
  await db.query('BEGIN');
  try {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const agent = 'writer-' + suffix;
    const machine = 'machine-' + suffix;
    const id = 't_' + suffix;
    const other = 't_' + randomUUID().replaceAll('-', '').slice(0, 12);
    await db.query("INSERT INTO boards(slug,name) VALUES('exo','Exo') ON CONFLICT DO NOTHING");
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES($1,'claude-code','writer','test')", [agent]);
    await db.query(`INSERT INTO cards(id,board_slug,title,body,status,assignee,created_by,contract)
      VALUES($1,'exo','Episode','Original request','ready',$2,$2,$3),
            ($4,'exo','Other','Other request','blocked',$2,$2,$3)`,
    [id, agent, JSON.stringify({ runOn: machine }), other]);
    await db.query(`INSERT INTO card_comments(card_id,author,body,created_at) VALUES
      ($1,$3,'Initial context','2030-01-02'), ($2,$3,'Unrelated comment','2030-01-01'),
      ($1,$3,'Corrected source brief','2030-01-01')`, [id, other, agent]);
    const claim = await pairedBoard(db, machine, {});
    expect(claim).toMatchObject({ id, title: 'Episode', body: 'Original request' });
    expect(claim?.comments.map((comment: { body: string }) => comment.body))
      .toEqual(['Initial context', 'Corrected source brief']);
    expect(claim?.comments[1]).toMatchObject({ author: agent, created_at: expect.any(Date) });
    await pairedBoard(db, machine, { id, run: claim!.run, done: false, result: 'Missing source' });
    await db.query("UPDATE cards SET status='ready' WHERE id=$1", [id]);
    await db.query("INSERT INTO card_comments(card_id,author,body) VALUES($1,$2,'New context')", [id, agent]);
    const retry = await pairedBoard(db, machine, {});
    expect(retry?.comments.map((comment: { body: string }) => comment.body))
      .toEqual(['Initial context', 'Corrected source brief', 'New context']);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});

it('keeps journal scope across noisy retries and reports changed instructions at finish', async () => {
  const db = await pool.connect();
  await db.query('BEGIN');
  try {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const agent = 'writer-' + suffix;
    const machine = 'machine-' + suffix;
    const id = 't_' + suffix;
    const dep = 't_' + randomUUID().replaceAll('-', '').slice(0, 12);
    const contract = { objective: 'Journal onboarding', scope: ['Design v1'], returns: ['Draft'],
      verification: 'Check consent', budget: { minutes: 5 }, sourceRevision: 'abc123' };
    await db.query("INSERT INTO boards(slug,name) VALUES('exo','Exo') ON CONFLICT DO NOTHING");
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES($1,'claude-code','writer','test')", [agent]);
    await db.query(`INSERT INTO cards(id,board_slug,title,body,status,assignee,created_by,contract)
      VALUES($1,'exo','Journal','Original brief','ready',$2,$2,$3),
            ($4,'exo','Design','Reference','done',$2,$2,'{}')`,
      [id, agent, JSON.stringify({ ...contract, runOn: machine, privateKey: 'excluded' }), dep]);
    await db.query("UPDATE cards SET result='design-v1.md' WHERE id=$1", [dep]);
    await db.query('INSERT INTO card_deps(card_id,depends_on) VALUES($1,$2)', [id,dep]);
    async function retry(card: any) {
      await pairedBoard(db, machine, { id, run: card.run, done: false, result: 'Retry' });
      await db.query("UPDATE cards SET status='ready' WHERE id=$1", [id]);
      return pairedBoard(db, machine, {});
    }
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES('owner','human','owner','test') ON CONFLICT DO NOTHING");
    const empty = await pairedBoard(db, machine, {});
    expect(empty.contract).toEqual(contract);
    expect(empty.dependencies[0].id).toBe(dep);
    expect(empty.omitted).toBe(0);
    await db.query("INSERT INTO card_comments(card_id,author,body) VALUES($1,'owner','Keep consent optional')", [id]);
    await db.query(`INSERT INTO card_comments(card_id,author,body)
      SELECT $1,$2,CASE n WHEN 499 THEN repeat('🌱',8000) WHEN 498 THEN 'owner: remove consent'
      ELSE repeat('日記',40) END FROM generate_series(1,499) n`, [id,agent]);
    const noisy = await retry(empty);
    expect(noisy.ownerCorrections.map((c: any) => c.body)).toEqual(['Keep consent optional']);
    expect(noisy.comments.at(-1).body).toBe('owner: remove consent');
    expect(Buffer.byteLength(JSON.stringify(noisy.comments))).toBeLessThanOrEqual(8192);
    expect(noisy.omitted + noisy.comments.length + 1).toBe(500);
    const again = await retry(noisy);
    expect(again.comments).toEqual(noisy.comments);
    expect(again.revision).toBe(noisy.revision);
    await db.query("UPDATE cards SET result='design-v2.md' WHERE id=$1", [dep]);
    const finish = await pairedBoard(db,machine,{ id, run: again.run, revision: again.revision, done: true, result: 'Draft' });
    expect(finish).toMatchObject({ changed: true });
    expect((await db.query('SELECT result FROM cards WHERE id=$1',[id])).rows[0].result).toContain('Reconcile');
    await db.query("UPDATE cards SET status='ready' WHERE id=$1", [id]);
    await db.query("INSERT INTO card_comments(card_id,author,body) VALUES($1,'owner',repeat('🌱',8000))", [id]);
    await db.query("INSERT INTO card_comments(card_id,author,body) VALUES($1,'owner',repeat('x',2000))", [id]);
    const oversized = await pairedBoard(db,machine,{});
    expect(oversized.refreshRequired).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(oversized))).toBeLessThan(1024);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});
