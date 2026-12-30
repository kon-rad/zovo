import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { Library, Reader } from "./index.js";
const pairs = [
  ["A blue lamp lights the pier.", "What illuminates the dock?"],
  ["A surgeon repaired the broken wrist.", "Who treated the arm injury?"],
  [
    "The train reached the station at noon.",
    "When did the railway journey end?",
  ],
  ["Cooks baked bread in an oven.", "How were the loaves prepared?"],
  [
    "Wild horses galloped over the plain.",
    "Which animals ran across the grassland?",
  ],
  [
    "The musician played a violin.",
    "Which instrument was used in the concert?",
  ],
  [
    "A ship sank during a storm.",
    "What happened to the vessel in bad weather?",
  ],
  ["The librarian lent novels.", "Who loans books?"],
  ["Children built a snowman.", "What did the kids make in winter?"],
  ["A telescope revealed Saturn.", "What planet was observed?"],
];
const adapter = process.env.BOOK_TEST_ADAPTER;
test(
  "local model ranks known paraphrases against distractors",
  { skip: !adapter },
  async (t) => {
    const { embed } = await import(adapter!);
    const pool = new Pool(),
      lib = new Library(pool, randomUUID(), randomBytes(32));
    t.after(() => pool.end());
    const ids: string[] = [];
    for (const [text] of pairs)
      ids.push(
        await lib.import(
          {
            work: text,
            id: "v1",
            format: "txt",
            source: "private",
            authorized: true,
            receipt: "fixture",
          },
          Buffer.from(text),
        ),
      );
    const reader = new Reader(
      lib,
      { revisions: ids, allow: () => true, expires: Date.now() + 180000 },
      { embed },
    );
    const times: number[] = [];
    let top = 0,
      found = 0;
    for (const [i, [text, q]] of pairs.entries()) {
      const start = performance.now(),
        { hits, mode } = await reader.search(q);
      times.push(performance.now() - start);
      assert.equal(mode, "hybrid");
      const rank = hits.findIndex((h) => h.revision === ids[i]);
      if (rank === 0) top++;
      if (rank >= 0) {
        found++;
        assert.equal(hits[rank].text, text);
      }
    }
    console.log({ top, found, maxMs: Math.max(...times) });
    assert.ok(found >= 9);
  },
);
