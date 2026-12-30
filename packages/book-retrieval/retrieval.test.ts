import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { Library, discover } from "./index.js";
import { Reader, type Grant } from "./retrieval.js";

const pool = new Pool();
test.after(() => pool.end());
const owner = () => new Library(pool, randomUUID(), randomBytes(32));
const source = {
  work: "Harbor",
  title: "Night",
  id: "first",
  source: "private",
  format: "txt",
  authorized: true,
  receipt: "hidden",
} as const;
const grant: Grant = { read: true, quote: true, index: true, model: true };
const scope = (ids: string[]) => ({
  revisions: ids,
  expires: Date.now() + 60000,
  authorize: (id: string) => (ids.includes(id) ? grant : null),
});
const embed = async (text: string) =>
  /dock|pier/i.test(text) ? [1, 0] : [0, 1];
test("exact UTF-8 citations, scope and revocation", async () => {
  const db = owner(),
    id = await db.import(source, Buffer.from("é\nblue lamp\r\nblue lamp"));
  const r = new Reader(db, scope([id]));
  const result = await r.search("blue lamp", { mode: "literal" });
  assert.deepEqual(
    result.hits.map((h) => [h.start, h.end]),
    [
      [3, 12],
      [14, 23],
    ],
  );
  const hit = result.hits[0];
  assert.equal((await r.resolveCitation(hit.citation))?.text, "blue lamp");
  assert.equal(
    await new Reader(db, scope([id])).resolveCitation(hit.citation),
    null,
  );
  assert.equal(
    (await r.search("Blue lamp", { mode: "literal" })).hits.length,
    0,
  );
  await assert.rejects(r.readRange(id, 1, 7));
  assert.equal((await r.readRange(id, 0, 2))?.text, "é");
  assert.equal(
    (await new Reader(owner(), scope([id])).catalog("Night")).length,
    0,
  );
  assert.equal(await new Reader(db, scope([])).readRange(id, 0, 2), null);
  await db.remove(id);
  assert.equal(await r.resolveCitation(hit.citation), null);
});
test("catalog ambiguity, semantic recall, lexical fallback and abstention", async (t) => {
  const db = owner(),
    a = await db.import(source, Buffer.from("A blue lamp lights the pier.")),
    b = await db.import(
      { ...source, id: "second", work: "Forest" },
      Buffer.from("A red fox."),
    );
  const s = scope([a, b]),
    r = new Reader(db, s, {
      embed,
      metadata: [discover({ title: "Night", key: "/books/OL1M" })],
    });
  const catalog = await r.catalog("Night");
  assert.equal(catalog.length, 3);
  assert.equal(JSON.stringify(catalog).includes("hidden"), false);
  assert.equal((await r.answer("lamp")).status, "ambiguous");
  const start = performance.now();
  const answer = await r.answer("What illuminates the dock?", {
    work: "Harbor",
  });
  t.diagnostic(
    "two-edition question ms " + (performance.now() - start).toFixed(2),
  );
  assert.equal(answer.claims[0].text, "A blue lamp lights the pier.");
  assert.equal((await r.search("dock")).hits[0].revision, a);
  assert.equal(
    (await r.search("blue lamp", { mode: "literal", revision: b })).hits.length,
    0,
  );
  const fallback = new Reader(db, s, {
    embed: async () => {
      throw Error();
    },
  });
  assert.equal((await fallback.search("fox")).coverage, "lexical_only");
  assert.equal(
    (await fallback.answer("volcano", { revision: a })).status,
    "missing",
  );
});
test("summary visits every chunk, filters chapters and checks grants after inference", async () => {
  const db = owner(),
    id = await db.import(
      source,
      Buffer.from(
        "Chapter I\nA light shines. " +
          "wave ".repeat(600) +
          "\nChapter II\nA boat docks.",
      ),
    );
  const s = scope([id]),
    r = new Reader(db, s);
  const all = await r.summarize(id);
  assert.equal(all.coverage, "complete");
  assert.equal(all.visited, 3);
  assert.equal(all.claims.length, 2);
  assert.equal(
    (await r.summarize(id, all.claims[1].evidence.section)).visited,
    1,
  );
  assert.equal((await r.summarize(id, "missing")).coverage, "missing");
  let valid = true;
  const restricted = new Reader(
    db,
    { ...s, authorize: () => (valid ? grant : null) },
    {
      embed: async () => {
        valid = false;
        return [1];
      },
    },
  );
  await assert.rejects(restricted.search("light"));
  assert.equal(
    (
      await new Reader(db, {
        ...s,
        authorize: () => ({ ...grant, quote: false }),
      }).search("light")
    ).hits.length,
    0,
  );
});
test("answers select a sentence, distinguish incomplete coverage and deny model access", async () => {
  const db = owner(),
    id = await db.import(
      source,
      Buffer.from(
        "Chapter I\nFog rose. A blue lamp lights the pier.\nChapter II\n",
      ),
    );
  let calls = 0;
  const r = new Reader(
    db,
    { ...scope([id]), authorize: () => ({ ...grant, model: false }) },
    {
      embed: async () => {
        calls++;
        return [1];
      },
    },
  );
  const a = await r.answer("Which lamp?");
  assert.equal(a.claims[0].text, "A blue lamp lights the pier.");
  assert.equal(
    (await r.resolveCitation(a.claims[0].evidence.citation))?.text,
    a.claims[0].text,
  );
  assert.equal(calls, 0);
  const summary = await r.summarize(id);
  assert.equal(summary.coverage, "partial");
  assert.equal(summary.missing.length, 1);
});

test(
  "local MiniLM paraphrases and negative controls",
  { skip: !process.env.BOOK_MODEL_DIR },
  async (t) => {
    const moduleName = "@huggingface/transformers";
    const { pipeline, env } = await import(moduleName);
    env.allowRemoteModels = false;
    const run = await pipeline(
      "feature-extraction",
      process.env.BOOK_MODEL_DIR,
      { dtype: "q8" },
    );
    const embed = async (text: string) =>
      Array.from<number>(
        (await run(text, { pooling: "mean", normalize: true })).data,
      );
    const db = owner(),
      ids: string[] = [];
    for (const text of [
      "A blue lamp lights the pier.",
      "A physician treats sick patients.",
      "The train stopped at a railway station.",
      "An oak grew beside the forest trail.",
      "The baker kneaded dough for bread.",
    ]) {
      ids.push(
        await db.import(
          { ...source, work: String(ids.length) },
          Buffer.from(text),
        ),
      );
    }
    const reader = new Reader(db, scope(ids), { embed });
    const times: number[] = [];
    for (const [i, q] of [
      "What illuminates the dock?",
      "Who provides medical care?",
      "Where did the locomotive halt?",
      "Which tree was near a woodland path?",
      "Who prepared the loaf?",
    ].entries()) {
      const start = performance.now();
      const result = await reader.search(q);
      times.push(Math.round(performance.now() - start));
      assert.equal(result.coverage, "hybrid");
      assert.equal(result.hits[0]?.revision, ids[i]);
    }
    t.diagnostic("hybrid query ms " + times.join(", "));
    for (const q of ["volcano", "What is the capital of Greece?"])
      assert.equal((await reader.search(q)).hits.length, 0);
    assert.equal(
      (await reader.answer("What illuminates the dock?", { revision: ids[0] }))
        .claims[0].text,
      "A blue lamp lights the pier.",
    );
  },
);
