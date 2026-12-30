import { randomUUID } from "node:crypto";
import type { Library, discover } from "./index.js";

type Book = NonNullable<Awaited<ReturnType<Library["read"]>>>;
export type Grant = {
  read: boolean;
  quote: boolean;
  index: boolean;
  model: boolean;
};
type Scope = {
  revisions: readonly string[];
  expires: number;
  signal?: AbortSignal;
  authorize: (revision: string) => Grant | null;
};
type Options = {
  metadata?: ReturnType<typeof discover>[];
  embed?: (text: string) => Promise<number[]>;
};
type Filter = { revision?: string; work?: string; section?: string };
type Location = { revision: string; start: number; end: number };
type Candidate = Location & { lexical: number; semantic: number };
type Doc = { revision: string; book: Book; bytes: Buffer };
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const stopWords = new Set(
  "a an is the what who which where how does do did was in of and to at for".split(
    " ",
  ),
);
function queryTerms(query: string) {
  return new Set(words(query).filter((t) => !stopWords.has(t)));
}
function metadata({ edition: e }: Book) {
  return {
    work: e.work,
    edition: e.id,
    title: e.title,
    author: e.author,
    isbn: e.isbn,
    language: e.language,
    translator: e.translator,
    publisher: e.publisher,
    year: e.year,
    attribution: e.attribution,
    source: e.source,
    link:
      e.source === "gutenberg"
        ? "https://www.gutenberg.org/ebooks/" + e.id
        : null,
  };
}
function* sentences(text: string, start: number, heading: string | null) {
  let offset = start,
    previous = 0;
  for (const m of text.matchAll(/[^.!?\r\n]+[.!?]?/gu)) {
    const sentence = m[0].trim();
    if (!sentence || sentence === heading || sentence.length > 600) continue;
    const pos = m.index! + m[0].indexOf(sentence);
    offset += Buffer.byteLength(text.slice(previous, pos));
    previous = pos;
    yield {
      text: sentence,
      start: offset,
      end: offset + Buffer.byteLength(sentence),
    };
  }
}
function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) throw Error("embedding dimension");
  const norm = (v: number[]) => Math.sqrt(v.reduce((n, x) => n + x * x, 0));
  const score = a.reduce((n, x, i) => n + x * b[i], 0) / (norm(a) * norm(b));
  if (!Number.isFinite(score)) throw Error("embedding value");
  return score;
}
function fuse(candidates: Candidate[], semantic: boolean) {
  const scores = new Map<Candidate, number>();
  const tie = (a: Candidate, b: Candidate) =>
    a.revision.localeCompare(b.revision) || a.start - b.start;
  function add(key: "lexical" | "semantic", threshold: number) {
    candidates
      .filter((c) => c[key] > threshold)
      .sort((a, b) => b[key] - a[key] || tie(a, b))
      .slice(0, 30)
      .forEach((c, i) => scores.set(c, (scores.get(c) ?? 0) + 1 / (61 + i)));
  }
  add("lexical", 0);
  if (semantic) add("semantic", 0.3);
  const hits: Location[] = [];
  for (const c of [...scores.keys()].sort(
    (a, b) => scores.get(b)! - scores.get(a)! || tie(a, b),
  )) {
    if (
      !hits.some(
        (h) => h.revision === c.revision && h.start < c.end && c.start < h.end,
      )
    )
      hits.push(c);
    if (hits.length === 5) break;
  }
  return hits;
}
function slice(d: Doc, start: number, end: number) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end > d.bytes.length ||
    end - start > 65536
  )
    throw Error("invalid range");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    d.bytes.subarray(start, end),
  );
}
function passage(d: Doc, start: number, end: number, citation: string) {
  const section = d.book.sections.find((s) => s.start <= start && end <= s.end);
  if (!section) throw Error("outside section");
  return {
    ...metadata(d.book),
    revision: d.revision,
    digest: d.book.digest,
    section: section.anchor,
    heading: section.heading,
    start,
    end,
    text: slice(d, start, end),
    citation,
    locator: "library:" + citation,
  };
}
type Hit = ReturnType<typeof passage>;

// One instance per authenticated turn. Only trusted host code supplies scope and local inference.
export class Reader {
  private citations = new Map<string, Location & { quote: boolean }>();
  private ids: string[];
  constructor(
    private db: Library,
    private scope: Scope,
    private options: Options = {},
  ) {
    this.ids = [...new Set(scope.revisions)].sort();
  }
  private check() {
    this.scope.signal?.throwIfAborted();
    if (!(this.scope.expires > Date.now())) throw Error("expired scope");
  }
  private can(id: string, rights: (keyof Grant)[]) {
    this.check();
    if (!this.ids.includes(id)) return false;
    const g = this.scope.authorize(id);
    return g?.read === true && rights.every((k) => g[k] === true);
  }
  private async load(revision: string, rights: (keyof Grant)[]) {
    if (!this.can(revision, rights)) return null;
    const book = await this.db.read(revision);
    return book && this.can(revision, rights)
      ? { revision, book, bytes: Buffer.from(book.text) }
      : null;
  }
  private async verify(docs: Doc[], rights: (keyof Grant)[]) {
    for (const d of docs) {
      const current = await this.load(d.revision, rights);
      if (current?.book.digest !== d.book.digest)
        throw Error("source unavailable");
    }
    this.check();
    for (const d of docs)
      if (
        !this.can(d.revision, rights) ||
        (d.book.edition.expires ?? Infinity) <= Date.now()
      )
        throw Error("source unavailable");
  }
  private cite(d: Doc, start: number, end: number, quote = true) {
    const id = randomUUID();
    const hit = passage(d, start, end, id);
    this.citations.set(id, { revision: d.revision, start, end, quote });
    return hit;
  }
  async readRange(revision: string, start: number, end: number) {
    const d = await this.load(revision, []);
    return d ? this.cite(d, start, end, false) : null;
  }
  async resolveCitation(id: string) {
    const loc = this.citations.get(id);
    if (!loc) return null;
    const d = await this.load(loc.revision, loc.quote ? ["quote"] : []);
    return d ? passage(d, loc.start, loc.end, id) : null;
  }
  async catalog(query: string) {
    this.check();
    const terms = words(query);
    const matches = (row: object) => {
      const values = Object.values(row).join(" ").toLowerCase();
      return terms.every((t) => values.includes(t));
    };
    const docs: Doc[] = [];
    for (const id of this.ids) {
      const d = await this.load(id, []);
      if (d && matches(metadata(d.book))) docs.push(d);
    }
    await this.verify(docs, []);
    return [
      ...docs.map((d) => ({
        ...metadata(d.book),
        revision: d.revision,
        availability: "readable" as const,
        sections: d.book.sections,
      })),
      ...(this.options.metadata ?? [])
        .filter(matches)
        .map((m) => ({ ...m, availability: "metadata_only" as const })),
    ];
  }
  async search(
    query: string,
    filter: Filter & { mode?: "literal" | "hybrid" } = {},
  ) {
    this.check();
    if (
      !query.trim() ||
      Buffer.byteLength(query) > 4096 ||
      (filter.mode !== undefined &&
        !["literal", "hybrid"].includes(filter.mode))
    )
      throw Error("invalid query");
    const literal = filter.mode === "literal";
    const docs: Doc[] = [];
    for (const id of this.ids) {
      if (filter.revision !== undefined && filter.revision !== id) continue;
      const d = await this.load(id, ["quote", "index"]);
      if (
        d &&
        (filter.work === undefined || d.book.edition.work === filter.work)
      )
        docs.push(d);
    }
    const locations: Location[] = [],
      candidates: Candidate[] = [];
    const pattern = Buffer.from(query);
    const terms = queryTerms(query);
    const get = (id: string) => docs.find((d) => d.revision === id)!;
    for (const d of docs) {
      const { revision, book, bytes } = d;
      if (literal) {
        for (const s of book.sections) {
          if (filter.section !== undefined && s.anchor !== filter.section)
            continue;
          const body = bytes.subarray(s.start, s.end);
          for (
            let i = body.indexOf(pattern);
            i >= 0 && locations.length < 5;
            i = body.indexOf(pattern, i + 1)
          ) {
            locations.push({
              revision,
              start: s.start + i,
              end: s.start + i + pattern.length,
            });
          }
        }
      } else
        for (const [i, start, end] of book.chunks) {
          if (
            filter.section !== undefined &&
            book.sections[i].anchor !== filter.section
          )
            continue;
          const tokens = new Set(words(slice(d, start, end)));
          const lexical = [...terms].filter((t) => tokens.has(t)).length;
          candidates.push({ revision, start, end, lexical, semantic: 0 });
        }
    }
    const embed = this.options.embed;
    let semantic = false;
    if (
      embed &&
      candidates.length &&
      docs.every((d) => this.can(d.revision, ["model"]))
    ) {
      try {
        const vector = await embed(query);
        for (const c of candidates) {
          if (!this.can(c.revision, ["model", "quote", "index"]))
            throw Error("permission changed");
          c.semantic = cosine(
            vector,
            await embed(slice(get(c.revision), c.start, c.end)),
          );
        }
        semantic = true;
      } catch {
        this.check();
      }
    }
    if (!literal) locations.push(...fuse(candidates, semantic));
    await this.verify(
      docs,
      semantic ? ["quote", "index", "model"] : ["quote", "index"],
    );
    return {
      coverage: literal ? "literal" : semantic ? "hybrid" : "lexical_only",
      hits: locations.map((l) => this.cite(get(l.revision), l.start, l.end)),
      revisions: docs.map((d) => d.revision),
    };
  }
  async answer(question: string, filter: Filter = {}) {
    const result = await this.search(question, { ...filter, mode: "hybrid" });
    const ambiguous = result.revisions.length > 1;
    let coverage = result.coverage;
    const claims: { text: string; evidence: Hit }[] = [];
    if (!ambiguous && result.hits.length) {
      const d = await this.load(result.hits[0].revision, ["quote", "index"]);
      if (!d) throw Error("source unavailable");
      const terms = queryTerms(question);
      const embed =
        result.coverage === "hybrid" ? this.options.embed : undefined;
      let best: { start: number; end: number; score: number } | undefined;
      let vector: number[] | undefined;
      if (embed && this.can(d.revision, ["model"]))
        try {
          vector = await embed(question);
        } catch {
          this.check();
          coverage = "lexical_only";
        }
      for (const hit of result.hits) {
        for (const part of sentences(hit.text, hit.start, hit.heading)) {
          let score = [...new Set(words(part.text))].filter((t) =>
            terms.has(t),
          ).length;
          if (vector && embed) {
            if (!this.can(d.revision, ["model", "quote", "index"]))
              throw Error("source unavailable");
            try {
              const similarity = cosine(vector, await embed(part.text));
              if (similarity > 0.3) score += similarity;
            } catch {
              this.check();
              vector = undefined;
              coverage = "lexical_only";
              best = undefined;
            }
          }
          if (score > (best?.score ?? 0))
            best = { start: part.start, end: part.end, score };
        }
      }
      await this.verify(
        [d],
        embed ? ["model", "quote", "index"] : ["quote", "index"],
      );
      if (best) {
        const evidence = this.cite(d, best.start, best.end);
        claims.push({ text: evidence.text, evidence });
      }
    }
    return {
      status: ambiguous ? "ambiguous" : claims.length ? "supported" : "missing",
      claims,
      coverage,
      revisions: result.revisions,
    };
  }
  async summarize(revision: string, section?: string) {
    const d = await this.load(revision, ["quote", "index"]);
    const claims: { text: string; evidence: Hit }[] = [];
    const missing: string[] = [];
    let visited = 0;
    if (d) {
      const best = new Map<
        number,
        { start: number; end: number; score: number }
      >();
      for (const [i, start, end] of d.book.chunks) {
        const s = d.book.sections[i];
        if (section !== undefined && section !== s.anchor) continue;
        this.check();
        visited++;
        const text = slice(d, start, end);
        for (const part of sentences(text, start, s.heading)) {
          const score = new Set(words(part.text)).size;
          if (score > (best.get(i)?.score ?? 0))
            best.set(i, { start: part.start, end: part.end, score });
        }
      }
      await this.verify([d], ["quote", "index"]);
      d.book.sections.forEach((s, i) => {
        if (section !== undefined && section !== s.anchor) return;
        const span = best.get(i);
        if (!span) {
          missing.push(s.anchor);
          return;
        }
        const evidence = this.cite(d, span.start, span.end);
        claims.push({ text: evidence.text, evidence });
      });
    }
    return {
      claims,
      visited,
      missing,
      coverage: !claims.length
        ? "missing"
        : missing.length
          ? "partial"
          : "complete",
    };
  }
}
