import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import {
  Reader,
  Library,
  discover,
  mirror,
  sha,
  type Edition,
} from "./index.js";

const pool = new Pool();
test.after(() => pool.end());
const owner = () => new Library(pool, randomUUID(), randomBytes(32));
const edition: Edition = {
  work: "work",
  id: "edition",
  format: "txt",
  source: "private",
  receipt: "confirmed",
  authorized: true,
};
const raw = Buffer.from("é\nblue lamp\r\nChapter II\nred lamp");
test("retry, isolation, resume, immutable revisions and withdrawal", async () => {
  const a = owner(),
    b = owner();
  await assert.rejects(a.stage({ ...edition, authorized: false }, raw));
  const id = await a.stage(edition, raw);
  assert.equal(await a.read(id), null);
  assert.equal(await b.read(id), null);
  await assert.rejects(b.resume(id));
  assert.equal(await b.remove(id), false);
  await a.resume(id);
  const book = await a.read(id);
  assert.equal(book?.text, raw.toString());
  assert.equal(book?.sections.length, 2);
  assert.equal(book?.postings.blue[0], 3);
  assert.equal(await a.import(edition, raw), id);
  assert.notEqual(await b.import(edition, raw), id);
  assert.equal(await b.read(id), null);
  const id2 = await a.import(edition, Buffer.from("red"));
  assert.notEqual(id, id2);
  assert.equal((await a.read(id))?.text, raw.toString());
  assert.equal(await a.remove(id), true);
  assert.equal(await a.read(id), null);
  await assert.rejects(a.resume(id));
  await assert.rejects(a.import(edition, raw));
  assert.equal((await a.read(id2))?.text, "red");
  await assert.rejects(a.import(edition, Buffer.from([255])));
});
test("EPUB spine order, anchors and unsafe input", async () => {
  const zip = (extra: string) =>
    execFileSync("python3", [
      "-c",
      `
import io,sys,zipfile
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:
 z.writestr('mimetype','application/epub+zip')
 z.writestr('META-INF/container.xml','<container><rootfile full-path="b.opf"/></container>')
 z.writestr('b.opf','<package><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>')
 for i in 'ab': z.writestr(i+'.xhtml','<html><body><p>'+i+' lamp'+sys.argv[1]+'</p></body></html>')
sys.stdout.buffer.write(b.getvalue())`,
      extra,
    ]);
  const a = owner(),
    ep = { ...edition, format: "epub" as const };
  const revision = await a.import(ep, zip(""));
  const book = await a.read(revision);
  const reader = new Reader(a, {
    revisions: [revision],
    allow: () => true,
    expires: Date.now() + 60000,
  });
  const { hits } = await reader.search("lamp", { revision }, "literal");
  assert.deepEqual(
    hits.map((h) => h.start),
    [2, 9],
  );
  assert.deepEqual(
    hits.map((h) => h.section),
    book?.sections.map((s) => s.anchor),
  );
  assert.notEqual(hits[0].section, hits[1].section);
  const multi = await a.import(ep, zip("</p><p>second paragraph"));
  const multiReader = new Reader(a, {
    revisions: [multi],
    allow: () => true,
    expires: Date.now() + 60000,
  });
  const chapter = await multiReader.summarize({
    revision: multi,
    chapter: hits[0].section,
  });
  assert.deepEqual(
    chapter.claims.map((c) => c.text),
    ["b lamp", "second paragraph"],
  );
  assert.equal(book?.text, "b lamp\na lamp");
  assert.equal(book?.sections[1].start, 7);
  await assert.rejects(a.import(ep, zip("<script/>")));
  await assert.rejects(a.import(ep, zip('<img src="https://example.org"/>')));
});
const reviewed: Edition = {
  ...edition,
  source: "gutenberg",
  id: "11",
  digest: sha(raw),
  redistribute: true,
  territory: "US",
  expires: Date.now() + 60000,
};
test("verified read-only transports, corruption and outage", async () => {
  for (const address of [
    "ipfs/bafy" + "a".repeat(55),
    "swarm/" + "a".repeat(64),
  ]) {
    const read = mirror(new URL("https://example.org"), address);
    assert.deepEqual(await read(reviewed, async () => new Response(raw)), raw);
    await assert.rejects(
      read(reviewed, async () => new Response("bad")),
      /digest/,
    );
    let calls = 0;
    await assert.rejects(
      read(reviewed, async () => {
        calls++;
        return new Response(null, { status: 503 });
      }),
    );
    assert.equal(calls, 3);
    await assert.rejects(read(edition));
  }
  await assert.rejects(owner().import(reviewed, Buffer.from("bad")));
  assert.equal(
    discover({ title: "Fixture", key: "/books/OL123M" }).title,
    "Fixture",
  );
});
test("reviewed public snapshot", { skip: !process.env.PG11_FILE }, async () => {
  const data = readFileSync(process.env.PG11_FILE!);
  const a = owner(),
    e = { ...reviewed, digest: process.env.PG11_SHA! };
  const id = await a.import(e, data);
  assert.equal(await a.import(e, data), id);
  const book = await a.read(id);
  assert.equal(sha(Buffer.from(book!.text)), e.digest);
  assert.ok(book!.sections.length >= 12);
  assert.ok(book!.edition.title && book!.edition.language);
  assert.deepEqual(book!.original, data);
  await assert.rejects(a.import({ ...e, id: "12" }, data), /wrong release/);
  console.log(data.length, book!.sections.length, book!.digest);
});

test("database denies missing context and deletion wins over pending work", async () => {
  const a = owner();
  const id = await a.stage(edition, raw);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE sb_book_worker");
    assert.equal(
      (await c.query("SELECT revision FROM book_imports")).rowCount,
      0,
    );
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
  assert.equal(await a.remove(id), true);
  await assert.rejects(a.resume(id));
  assert.equal(await a.read(id), null);
});
test("concurrent retry activates a single revision", async () => {
  const a = owner();
  const ids = await Promise.all([
    a.import(edition, raw),
    a.import(edition, raw),
  ]);
  assert.equal(ids[0], ids[1]);
  assert.deepEqual((await a.read(ids[0]))?.original, raw);
});

test("encrypted backup restored under the same scope obeys replayed withdrawals", async () => {
  const scope = randomUUID(),
    key = randomBytes(32);
  const a = new Library(pool, scope, key);
  const id = await a.import(edition, raw);
  // Simulate restoring a previous snapshot within a disposable database.
  const {
    rows: [saved],
  } = await pool.query(
    "SELECT * FROM book_imports WHERE scope=$1 AND revision=$2",
    [scope, id],
  );
  for (const b of [saved.original, saved.generation])
    assert.equal(b.includes("blue lamp"), false);
  await assert.rejects(new Library(pool, scope, randomBytes(32)).read(id));
  assert.ok(await a.remove(id));
  await pool.query("DELETE FROM book_imports WHERE scope=$1 AND revision=$2", [
    scope,
    id,
  ]);
  await pool.query(
    "INSERT INTO book_imports(scope,revision,fingerprint,original,generation,state) VALUES($1,$2,$3,$4,$5,'active')",
    [scope, id, saved.fingerprint, saved.original, saved.generation],
  );
  assert.ok(await a.remove(id));
  assert.equal(await a.read(id), null);
  const {
    rows: [tombstone],
  } = await pool.query(
    "SELECT original,generation FROM book_imports WHERE scope=$1 AND revision=$2",
    [scope, id],
  );
  assert.deepEqual(tombstone, { original: null, generation: null });
});
