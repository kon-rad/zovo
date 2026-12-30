import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { pool } from '../src/db.js';
import { pairedBoard } from '../src/hosts/paired-board.js';

afterAll(() => pool.end());

it.each([
  ['exact match', 'model-a', true],
  ['different model', 'model-b', false],
  ['legacy worker', undefined, false],
  ['explicit override or blocker in brief', 'model-b', false],
] as const)('%s', async (scenario, model, supported) => {
  const db = await pool.connect();
  await db.query('BEGIN');
  try {
    const key = randomUUID().slice(0, 8);
    const agent = 'writer-' + key;
    const id = 't_' + key;
    const legacy = scenario.startsWith('explicit');
    await db.query("INSERT INTO boards(slug,name) VALUES('exo','Exo') ON CONFLICT DO NOTHING");
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES($1,'claude-code','writer','test')", [agent]);
    await db.query(`INSERT INTO cards(id,board_slug,title,body,status,assignee,created_by,contract)
      VALUES($1,'exo','Draft',$2,'ready',$3,$3,$4)`, [id,
      legacy ? 'Use model-a if a per-run override exists; otherwise report blocker.' : '',
      agent, JSON.stringify({ runOn: key, requiredModel: legacy ? undefined : 'model-a' })]);
    const input = model ? { capability: { card: id, assignee: agent, model } } : {};
    const result = await pairedBoard(db, key, input);
    expect(result).toMatchObject(supported ? { id, contract: { requiredModel: 'model-a' }, run: expect.any(String) }
      : { unsupported: { card: id, assignee: agent, reason: expect.stringContaining('model-a') } });
    expect((await db.query('SELECT id FROM card_runs WHERE card_id=$1', [id])).rowCount).toBe(supported ? 1 : 0);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});

const brief = (model: string, host: string) =>
  `Writer, use Codex ${model} on ${host} for this ticket. Verify the active model before production. If unavailable or different, report the exact blocker without substituting or changing shared defaults.`;

it.each([
  ['legacy mismatch', 'legacy', false],
  ['legacy match', 'match', true],
  ['structured precedence', 'structured', true],
  ['quoted instruction', 'quote', true],
  ['reported instruction', 'reported', true],
  ['Markdown quote', 'markdown', true],
  ['model mention', 'mention', true],
  ['partial instruction', 'partial', true],
  ['late owner correction', 'late', false],
] as const)('%s', async (_, scenario, supported) => {
  const db = await pool.connect();
  await db.query('BEGIN');
  try {
    const host = randomUUID().slice(0, 8);
    const agent = 'writer-' + host;
    const id = 't_' + host;
    const instruction = brief('model-b', host);
    const bodies: Record<string, string> = {
      match: brief('model-a', host), late: brief('model-a', host),
      quote: `"${instruction}"`, reported: `The author wrote: ${instruction}`,
      markdown: `> ${instruction}`, mention: 'Compare Codex model-b and model-a.',
      partial: `Writer, use Codex model-b on ${host} for this ticket.`,
    };
    await db.query("INSERT INTO boards(slug,name) VALUES('exo','Exo') ON CONFLICT DO NOTHING");
    await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES($1,'claude-code','writer','test')", [agent]);
    await db.query(`INSERT INTO cards(id,board_slug,title,body,status,assignee,created_by,contract)
      VALUES($1,'exo','Draft',$2,'ready',$3,$3,$4)`, [id, bodies[scenario] ?? instruction, agent,
      JSON.stringify({ runOn: host, requiredModel: scenario === 'structured' ? 'model-a' : undefined })]);
    if (scenario === 'late') {
      expect(await pairedBoard(db, host, {})).toMatchObject({ unsupported: { reason: expect.stringContaining('model-a') } });
      await db.query("INSERT INTO org_agents(name,runtime,role,org_version) VALUES('owner','human','owner','test') ON CONFLICT DO NOTHING");
      await db.query("INSERT INTO card_comments(card_id,author,body) VALUES($1,'owner',$2)", [id, instruction]);
    }
    const constrained = ['structured', 'match', 'late', 'legacy'].includes(scenario);
    const result = await pairedBoard(db, host, constrained ? { capability: { card: id, assignee: agent, model: 'model-a' } } : {});
    expect(result).toMatchObject(supported ? { id, run: expect.any(String), contract: constrained ? { requiredModel: 'model-a' } : {} }
      : { unsupported: { reason: expect.stringContaining('model-b') } });
    expect((await db.query('SELECT id FROM card_runs WHERE card_id=$1', [id])).rowCount).toBe(Number(supported));
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
});
