import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { Library, discover, type Edition } from "./index.js";
import { Reader } from "./retrieval.js";
const pool = new Pool();
after(() => pool.end());
const owner = () => new Library(pool, randomUUID(), randomBytes(32));
const edition: Edition = {
  work: "pier",
  id: "first",
  title: "Harbour",
  source: "private",
  format: "txt",
  receipt: "private-proof",
  authorized: true,
};
const lamp = "A blue lamp lights the pier.";
const metadata = discover({ title: "Harbour guide", key: "/books/OL11M" });
const embed = (texts: string[]) =>
  Promise.resolve(
    texts.map((s) => (/illuminates|lamp/.test(s) ? [1, 0] : [0, 1])),
  );
async function fixture() {
  const lib = owner();
  const a = await lib.import(edition, Buffer.from(lamp));
  const b = await lib.import(
    { ...edition, id: "second" },
    Buffer.from("é\nblue lamp\r\nChapter II\nA red boat sails."),
  );
  const scope = {
    revisions: [a, b],
    allow: () => true,
    expires: Date.now() + 60000,
  };
  return {
    lib,
    a,
    b,
    scope,
    reader: new Reader(lib, scope, { embed, metadata: [metadata] }),
  };
}
test("catalog, ambiguity, literal bytes, range and pinned citation", async () => {
  const { reader, a, b } = await fixture();
  const rows = await reader.catalog("HARBOUR");
  assert.equal(rows.length, 3);
  assert.ok(!JSON.stringify(rows).includes("private-proof"));
  assert.equal((await reader.catalog("guide"))[0].kind, "metadata_only");
  await assert.rejects(reader.summarize({ work: "pier" }), /ambiguous/);
  for (const [revision, start] of [
    [a, 2],
    [b, 3],
  ] as const) {
    const [hit] = (await reader.search("blue lamp", { revision }, "literal"))
      .hits;
    assert.deepEqual(
      [hit.start, hit.end, hit.text],
      [start, start + 9, "blue lamp"],
    );
    assert.equal((await reader.resolveCitation(hit.citation)).text, hit.text);
    assert.equal(
      (await reader.search("Blue lamp", { revision }, "literal")).hits.length,
      0,
    );
  }
  await assert.rejects(reader.readRange(b, 1, 4), /range/);
  assert.equal((await reader.readRange(b, 0, 2)).text, "é");
});
test("semantic paraphrase, keyword fallback, missing evidence and latency", async () => {
  const { reader, a, b, lib, scope } = await fixture();
  const answer = await reader.answer("What illuminates the dock?", {
    revision: a,
  });
  assert.equal(answer.claims[0].text, lamp);
  assert.equal(answer.hits[0].revision, a);
  assert.equal(
    (await reader.search("boat", { work: "pier" })).hits[0].revision,
    b,
  );
  const offline = new Reader(lib, scope, {
    embed: async () => {
      throw Error("offline");
    },
  });
  assert.equal((await offline.search("boat")).mode, "lexical_only");
  assert.equal((await offline.answer("quasar")).claims.length, 0);
  const times = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    await reader.search("boat");
    times.push(performance.now() - t);
  }
  console.log("fixture hybrid p95 ms", times.sort((a, b) => a - b)[18]);
  assert.ok(times[18] < 800);
});
test("coverage enumerates all chunks and restricts chapter", async () => {
  const { reader, b, lib, scope } = await fixture();
  const summary = await reader.summarize({ revision: b });
  assert.deepEqual(summary.coverage, { total: 2, covered: 2, missing: [] });
  assert.equal(summary.claims.length, 2);
  const chapter = await reader.summarize({
    revision: b,
    section: summary.hits[1].section,
  });
  assert.equal(chapter.coverage.total, 1);
  assert.match(chapter.claims[0].text, /boat/);
  const long = await lib.import(
    edition,
    Buffer.from("Birds fly. ".repeat(1900)),
  );
  const all = await new Reader(lib, { ...scope, revisions: [long] }).summarize({
    revision: long,
  });
  assert.ok(all.coverage.total > 5);
  assert.equal(all.coverage.covered, all.coverage.total);
});
test("scope, model denial, revocation during embedding, deletion and replay", async () => {
  const { lib, reader, a, scope } = await fixture();
  const [hit] = (await reader.search("blue", { revision: a }, "literal")).hits;
  const other = new Reader(owner(), scope);
  assert.deepEqual(await other.catalog(""), []);
  await assert.rejects(other.resolveCitation(hit.citation));
  let calls = 0;
  const denied = new Reader(
    lib,
    { ...scope, allow: (_, op) => op !== "model" },
    {
      embed: async () => {
        calls++;
        return [];
      },
    },
  );
  assert.equal((await denied.search("lamp")).mode, "lexical_only");
  assert.equal(calls, 0);
  let valid = true;
  const revoked = new Reader(
    lib,
    { ...scope, allow: () => valid },
    {
      embed: async (texts) => {
        valid = false;
        return embed(texts);
      },
    },
  );
  await assert.rejects(revoked.search("lamp"), /unavailable/);
  await lib.remove(a);
  await assert.rejects(reader.resolveCitation(hit.citation), /unavailable/);
  assert.equal((await reader.search("lamp", { revision: a })).hits.length, 0);
});
test("partial coverage, cancellation, read denial and query bounds", async () => {
  const { lib, reader, scope } = await fixture();
  const revision = await lib.import(
    edition,
    Buffer.from("...\nChapter I\nA lighthouse flashes."),
  );
  const partial = await new Reader(lib, {
    ...scope,
    revisions: [revision],
  }).summarize({ revision });
  assert.deepEqual(partial.coverage, { total: 2, covered: 1, missing: ["0"] });
  const denied = new Reader(lib, { ...scope, allow: (_, op) => op !== "read" });
  assert.deepEqual((await denied.search("lamp")).hits, []);
  await assert.rejects(reader.search("é".repeat(257)), /query/);
  await assert.rejects(
    new Reader(lib, { ...scope, signal: AbortSignal.abort() }).catalog(""),
    /unavailable/,
  );
  await assert.rejects(
    new Reader(lib, { ...scope, expires: 0 }).search("lamp"),
    /unavailable/,
  );
});
test("semantic-only answer retains its evidence instead of guessing the first sentence", async () => {
  const lib = owner();
  const text = "The rain stopped. A blue lamp lights the pier.";
  const revision = await lib.import(edition, Buffer.from(text));
  const reader = new Reader(
    lib,
    { revisions: [revision], allow: () => true, expires: Date.now() + 60000 },
    { embed },
  );
  const answer = await reader.answer("What illuminates the dock?");
  assert.ok(answer.claims[0].text.includes(lamp));
  assert.equal(
    (await reader.resolveCitation(answer.claims[0].evidence[0])).text,
    answer.claims[0].text,
  );
});
