import { randomUUID } from "node:crypto";
import type { Library, discover } from "./index.js";

export type Operation = "catalog" | "read" | "search" | "summary" | "model";
export interface Scope {
  revisions: readonly string[];
  expires: number;
  signal?: AbortSignal;
  // Host checks current grant, policy epoch, territory and turn.
  allow: (revision: string, operation: Operation) => boolean | Promise<boolean>;
}
type Filter = { revision?: string; work?: string; section?: string };
export type ReaderOptions = {
  metadata?: readonly ReturnType<typeof discover>[];
  embed?: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
};
type Book = NonNullable<Awaited<ReturnType<Library["read"]>>> & {
  revision: string;
  bytes: Buffer;
};
type Span = { book: Book; index: number; start: number; end: number };
const unavailable = () => Error("unavailable");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const content = (s: Span) =>
  decoder.decode(s.book.bytes.subarray(s.start, s.end));
function describe({ edition: e, revision }: Book) {
  return {
    kind: "readable" as const,
    revision,
    work: e.work,
    edition: e.id,
    title: e.title,
    author: e.author,
    isbn: e.isbn,
    translator: e.translator,
    publisher: e.publisher,
    year: e.year,
    language: e.language,
    attribution: e.attribution,
    link:
      e.source === "gutenberg"
        ? "https://www.gutenberg.org/ebooks/" + e.id
        : null,
  };
}
function terms(s: string) {
  return s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
const stop = new Set(
  "a an the what which is are of to how why when where who in on did does do and for was".split(
    " ",
  ),
);
function validate(q: string) {
  if (
    !q.trim() ||
    Buffer.byteLength(q) > 512 ||
    Buffer.from(q).toString() !== q
  )
    throw Error("invalid query");
}
function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) throw Error("invalid embedding");
  const dot = (x: number[], y: number[]) =>
    x.reduce((n, v, i) => n + v * y[i], 0);
  const score = dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
  if (!Number.isFinite(score)) throw Error("invalid embedding");
  return score;
}
function rank(spans: Span[], query: string, vectors?: number[][]) {
  const keys = new Set(terms(query).filter((w) => !stop.has(w)));
  const scores = new Map<Span, number>();
  function fuse(score: (s: Span, i: number) => number, threshold: number) {
    spans
      .map((s, i) => ({ s, value: score(s, i) }))
      .filter((x) => x.value > threshold)
      .sort((a, b) => b.value - a.value)
      .slice(0, 30)
      .forEach(({ s }, i) =>
        scores.set(s, (scores.get(s) ?? 0) + 1 / (61 + i)),
      );
  }
  fuse((s) => {
    const words = terms(content(s));
    const found = new Set(words.filter((w) => keys.has(w)));
    return found.size / Math.log2(2 + words.length);
  }, 0);
  if (vectors) fuse((_, i) => cosine(vectors[0], vectors[i + 1]), 0.3);
  const best: Span[] = [];
  for (const [s] of [...scores].sort(
    ([a, x], [b, y]) =>
      y - x ||
      a.book.revision.localeCompare(b.book.revision) ||
      a.start - b.start,
  )) {
    const overlap = best.find(
      (t) => t.book === s.book && s.start < t.end && t.start < s.end,
    );
    if (!overlap) best.push({ ...s });
    else if (
      Math.max(overlap.end, s.end) - Math.min(overlap.start, s.start) <=
      65536
    ) {
      overlap.start = Math.min(overlap.start, s.start);
      overlap.end = Math.max(overlap.end, s.end);
    }
    if (best.length === 5) break;
  }
  return best;
}

// Select a verbatim sentence central to the chunk, or relevant to the question.
function sentence(s: Span, query?: string) {
  const text = content(s);
  const weights = new Map<string, number>();
  for (const w of terms(query ?? text))
    if (!stop.has(w)) weights.set(w, 1 + (weights.get(w) ?? 0));
  let best = s,
    score = query ? 0 : -1;
  for (const m of text.matchAll(/[^.!?\r\n]+[.!?]*/gu)) {
    const part = m[0].trim(),
      words = terms(part);
    if (!words.length) continue;
    const value =
      [...new Set(words)].reduce((n, w) => n + (weights.get(w) ?? 0), 0) /
      Math.sqrt(words.length);
    if (value <= score) continue;
    score = value;
    const start =
      s.start + Buffer.byteLength(text.slice(0, m.index! + m[0].indexOf(part)));
    best = { ...s, start, end: start + Buffer.byteLength(part) };
  }
  // With only semantic evidence, keep the ranked passage intact.
  return best;
}

export class Reader {
  private citations = new Map<
    string,
    { revision: string; start: number; end: number }
  >();
  private readonly ids: string[];
  constructor(
    private library: Library,
    private scope: Scope,
    private options: ReaderOptions = {},
  ) {
    this.ids = [...new Set(scope.revisions)].sort();
  }
  private check() {
    if (this.scope.signal?.aborted || !(this.scope.expires > Date.now()))
      throw unavailable();
  }
  private async allowed(id: string, op: Operation) {
    this.check();
    const ok =
      this.ids.includes(id) &&
      (await this.scope.allow(id, op)) &&
      (op === "catalog" ||
        op === "read" ||
        (await this.scope.allow(id, "read")));
    this.check();
    return ok === true;
  }
  private async books(filter: Filter, op: Operation) {
    this.check();
    const books: Book[] = [];
    for (const revision of this.ids) {
      if (filter.revision !== undefined && revision !== filter.revision)
        continue;
      if (!(await this.allowed(revision, op))) continue;
      const g = await this.library.read(revision);
      if (g && (filter.work === undefined || g.edition.work === filter.work))
        books.push({ ...g, revision, bytes: Buffer.from(g.text) });
    }
    return books;
  }
  private async verify(books: Book[], op: Operation) {
    for (const b of books) {
      if (!(await this.allowed(b.revision, op))) throw unavailable();
    }
    if (
      books.length &&
      !(await this.library.active(books.map((b) => b.revision)))
    )
      throw unavailable();
    this.check();
    if (
      books.some(
        (b) =>
          b.edition.expires !== undefined && b.edition.expires <= Date.now(),
      )
    )
      throw unavailable();
  }
  async catalog(query: string) {
    if (query) validate(query);
    const books = await this.books({}, "catalog");
    const keywords = terms(query);
    const rows = [
      ...books.map(describe),
      ...(this.options.metadata ?? []).map(
        ({ title, link, isbn, publisher }) => ({
          kind: "metadata_only" as const,
          title,
          link,
          isbn,
          publisher,
        }),
      ),
    ];
    await this.verify(books, "catalog");
    return rows.filter((row) =>
      keywords.every((t) =>
        Object.values(row).join(" ").toLowerCase().includes(t),
      ),
    );
  }
  private hit(s: Span) {
    const { book, index, start, end } = s;
    const { anchor: section, heading } = book.sections[index];
    if (end - start > 65536) throw Error("excerpt too large");
    const text = content(s);
    const citation = randomUUID();
    this.citations.set(citation, { revision: book.revision, start, end });
    return {
      ...describe(book),
      section,
      heading,
      start,
      end,
      text,
      citation,
      href: "#book-" + citation,
    };
  }
  async readRange(revision: string, start: number, end: number) {
    const [book] = await this.books({ revision }, "read");
    if (!book) throw unavailable();
    const index = book.sections.findIndex(
      (s) => s.start <= start && end <= s.end,
    );
    if (
      index < 0 ||
      ![start, end].every(Number.isSafeInteger) ||
      end <= start ||
      end - start > 65536 ||
      [start, end].some((i) => (book.bytes[i] & 192) === 128)
    )
      throw Error("invalid range");
    await this.verify([book], "read");
    return this.hit({ book, index, start, end });
  }
  async resolveCitation(id: string) {
    const ref = this.citations.get(id);
    if (!ref) throw unavailable();
    return this.readRange(ref.revision, ref.start, ref.end);
  }
  private chunks(books: Book[], section?: string) {
    return books.flatMap((book) =>
      book.chunks
        .filter(
          ([i]) => section === undefined || book.sections[i].anchor === section,
        )
        .map(([index, start, end]) => ({ book, index, start, end })),
    );
  }
  private async retrieve(query: string, filter: Filter, literal: boolean) {
    validate(query);
    const books = await this.books(filter, "search");
    if (filter.section !== undefined && books.length > 1)
      throw Error("ambiguous edition");
    if (literal) {
      const needle = Buffer.from(query),
        spans: Span[] = [];
      outer: for (const book of books)
        for (const [index, s] of book.sections.entries()) {
          if (filter.section !== undefined && filter.section !== s.anchor)
            continue;
          const bytes = book.bytes.subarray(s.start, s.end);
          for (
            let i = bytes.indexOf(needle);
            i >= 0;
            i = bytes.indexOf(needle, i + 1)
          ) {
            spans.push({
              book,
              index,
              start: s.start + i,
              end: s.start + i + needle.length,
            });
            if (spans.length === 10) break outer;
          }
        }
      return { books, spans, mode: "literal" };
    }
    const chunks = this.chunks(books, filter.section).filter(
      (s) => s.end - s.start <= 65536,
    );
    const embed = this.options.embed;
    if (
      embed &&
      chunks.length &&
      (
        await Promise.all(books.map((b) => this.allowed(b.revision, "model")))
      ).every(Boolean)
    ) {
      const vectors: number[][] = [];
      const inputs = [query, ...chunks.map(content)];
      for (let i = 0; i < inputs.length; i += 32) {
        await this.verify(books, "search");
        await this.verify(books, "model");
        try {
          const batch = inputs.slice(i, i + 32);
          const result = await embed(batch, this.scope.signal);
          if (result.length !== batch.length) break;
          vectors.push(...result);
        } catch {
          break;
        }
      }
      await this.verify(books, "model");
      if (vectors.length === inputs.length) {
        try {
          return { books, spans: rank(chunks, query, vectors), mode: "hybrid" };
        } catch {
          /* Invalid model output falls back to local terms. */
        }
      }
    }
    return { books, spans: rank(chunks, query), mode: "lexical_only" };
  }
  async search(
    query: string,
    filter: Filter = {},
    mode: "literal" | "hybrid" = "hybrid",
  ) {
    if (mode !== "literal" && mode !== "hybrid") throw Error("invalid mode");
    const result = await this.retrieve(query, filter, mode === "literal");
    await this.verify(result.books, "search");
    return {
      mode: result.mode,
      hits: result.spans.map((s) => this.hit(s)),
      coverage: {
        searched: result.books.length,
        matched: new Set(result.spans.map((s) => s.book.revision)).size,
      },
    };
  }
  private extract(spans: Span[]) {
    const seen = new Set<string>();
    const hits = spans
      .filter((s) => {
        const key = s.book.revision + ":" + s.start + ":" + s.end;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((s) => this.hit(s));
    return {
      hits,
      claims: hits.map((h) => ({ text: h.text, evidence: [h.citation] })),
    };
  }
  async answer(query: string, filter: Filter = {}) {
    const { books, spans, mode } = await this.retrieve(query, filter, false);
    const selected = spans.map((s) => sentence(s, query));
    await this.verify(books, "search");
    return {
      mode,
      ...this.extract(selected),
      coverage: {
        searched: books.length,
        matched: new Set(spans.map((s) => s.book.revision)).size,
      },
    };
  }
  async summarize(filter: Filter & { chapter?: string }) {
    const books = await this.books(filter, "summary");
    if (books.length > 1) throw Error("ambiguous edition");
    if (!books.length) throw unavailable();
    const [book] = books;
    let sections = book.sections.filter(
      (s) => filter.section === undefined || s.anchor === filter.section,
    );
    if (filter.chapter !== undefined) {
      if (filter.section !== undefined) throw Error("ambiguous location");
      const i = book.sections.findIndex((s) => s.anchor === filter.chapter);
      if (i < 0) throw unavailable();
      const anchor = book.sections[i];
      // EPUB extraction emits one section per block, carrying its current heading.
      const sameChapter = (s: Book["sections"][number]) =>
        book.edition.format === "epub" &&
        s.anchor.split("#")[0] === anchor.anchor.split("#")[0] &&
        s.heading === anchor.heading;
      let first = i,
        last = i;
      while (first > 0 && sameChapter(book.sections[first - 1])) first--;
      while (
        last + 1 < book.sections.length &&
        sameChapter(book.sections[last + 1])
      )
        last++;
      sections = book.sections.slice(first, last + 1);
    }
    if (!sections.length) throw unavailable();
    const included = new Set(sections);
    const chunks = this.chunks(books).filter((s) =>
      included.has(book.sections[s.index]),
    );
    const skipped = new Set<string>();
    const selected: Span[] = [];
    for (const s of chunks) {
      if (s.end - s.start > 65536 || !terms(content(s)).length)
        skipped.add(book.sections[s.index].anchor);
      else selected.push(sentence(s));
    }
    const coveredSections = new Set(
      selected.map((s) => book.sections[s.index].anchor),
    );
    const missing = sections
      .filter((s) => skipped.has(s.anchor) || !coveredSections.has(s.anchor))
      .map((s) => s.anchor);
    await this.verify(books, "summary");
    return {
      ...this.extract(selected),
      coverage: { total: chunks.length, covered: selected.length, missing },
    };
  }
}
