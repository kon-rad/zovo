import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import type { Pool, PoolClient } from "pg";

export type Edition = {
  work: string;
  id: string;
  format: "txt" | "epub";
  source: "private" | "gutenberg";
  authorized: boolean;
  receipt: string;
  digest?: string;
  expires?: number;
  territory?: string;
  redistribute?: boolean;
  author?: string;
  title?: string;
  language?: string;
  translator?: string;
  publisher?: string;
  year?: number;
  isbn?: string;
  attribution?: string;
};
type Generation = {
  text: string;
  sections: {
    anchor: string;
    heading: string | null;
    start: number;
    end: number;
  }[];
  chunks: number[][];
  postings: Record<string, number[]>;
  digest: string;
  semantic: false;
};
const limit = 10 * 1024 * 1024;
export const sha = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");

function allowed(e: Edition) {
  if (
    e.authorized !== true ||
    !e.receipt?.trim() ||
    !e.id ||
    !e.work ||
    !["txt", "epub"].includes(e.format) ||
    (e.expires !== undefined && !(e.expires > Date.now()))
  )
    throw Error("authority required");
  if (e.source === "private") return;
  if (
    e.source !== "gutenberg" ||
    e.format !== "txt" ||
    !/^\d+$/.test(e.id) ||
    !e.territory ||
    !e.expires ||
    !e.digest ||
    !/^[a-f0-9]{64}$/.test(e.digest)
  )
    throw Error("review required");
}

// Bind the reviewed catalog ID to the release header before staging.
function gutenberg(e: Edition, data: Buffer): Edition {
  const header = data.subarray(0, 16384).toString("utf8").split("*** START")[0];
  if (/\[ebook #(\d+)\]/i.exec(header)?.[1] !== e.id)
    throw Error("wrong release");
  return {
    ...e,
    title: e.title ?? /^Title: (.+)/im.exec(header)?.[1],
    author: e.author ?? /^Author: (.+)/im.exec(header)?.[1],
    language: e.language ?? /^Language: (.+)/im.exec(header)?.[1],
  };
}

// Open Library dump records are metadata only. Never follow returned URLs.
export function discover(record: {
  title: string;
  key: string;
  isbn_13?: string[];
  publishers?: string[];
}) {
  if (!/^\/books\/OL\d+M$/.test(record.key) || !record.title)
    throw Error("invalid edition");
  return {
    title: record.title,
    link: "https://openlibrary.org" + record.key,
    isbn: record.isbn_13?.[0] ?? null,
    publisher: record.publishers?.[0] ?? null,
  };
}

// Gateway and address are supplied by the curator, never by the reader.
export function mirror(gateway: URL, address: string) {
  if (
    gateway.protocol !== "https:" ||
    !/^(ipfs\/b[a-z2-7]{20,120}|swarm\/[a-f0-9]{64})$/.test(address)
  )
    throw Error("invalid mirror");
  const url = new URL(
    "/" + address.replace(/^swarm\//, "bytes/"),
    gateway.origin,
  );
  return async (e: Edition, get: typeof fetch = fetch) => {
    allowed(e);
    if (e.source !== "gutenberg" || e.redistribute !== true)
      throw Error("public only");
    for (let i = 0; i < 3; i++) {
      const signal = AbortSignal.timeout(10000);
      let bytes: Buffer;
      try {
        const res = await get(url, {
          signal,
          redirect: "error",
          credentials: "omit",
        });
        if (!res.ok || !res.body) {
          await res.body?.cancel();
          throw Error("unavailable");
        }
        const parts: Buffer[] = [];
        let size = 0;
        const reader = res.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > limit) {
            await reader.cancel();
            throw Error("oversize");
          }
          parts.push(Buffer.from(value));
        }
        bytes = Buffer.concat(parts);
      } catch {
        await delay(100 * (i + 1));
        continue;
      }
      if (sha(bytes) !== e.digest) throw Error("digest mismatch");
      allowed(e);
      return bytes;
    }
    throw Error("unavailable");
  };
}

function extract(data: Buffer, format: string): Promise<Generation> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python3",
      ["-I", fileURLToPath(new URL("./extract.py", import.meta.url)), format],
      {
        timeout: 60000,
        stdio: ["pipe", "pipe", "ignore"],
        env: { PATH: process.env.PATH },
      },
    );
    const parts: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (b: Buffer) => {
      if ((size += b.length) > 128 * 1024 ** 2) child.kill("SIGKILL");
      else parts.push(b);
    });
    child.stdin.on("error", () => {});
    child.on("error", () => reject(Error("extractor unavailable")));
    child.on("close", (code) => {
      try {
        if (code !== 0) throw Error();
        const g = JSON.parse(Buffer.concat(parts).toString());
        const bytes = Buffer.from(g.text);
        if (format === "txt" && !bytes.equals(data)) throw Error();
        resolve({ ...g, digest: sha(bytes), semantic: false });
      } catch {
        reject(Error("invalid book"));
      }
    });
    child.stdin.end(data);
  });
}

// Construct only after host authentication with an independent, stable owner key.
export class Library {
  constructor(
    private db: Pool,
    private scope: string,
    private key: Buffer,
  ) {
    if (
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(scope) ||
      key.length !== 32
    )
      throw Error("missing scope or key");
  }
  private async scoped<T>(fn: (c: PoolClient) => Promise<T>) {
    const c = await this.db.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE sb_book_worker");
      if (
        !(
          await c.query(
            "SELECT row_security_active('book_imports') AS enforced",
          )
        ).rows[0].enforced
      )
        throw Error("scope unavailable");
      await c.query("SELECT set_config('library.scope',$1,true)", [this.scope]);
      const result = await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (err) {
      await c.query("ROLLBACK");
      throw err;
    } finally {
      c.release();
    }
  }
  private seal(label: string, value: unknown) {
    const nonce = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(this.scope + label));
    return Buffer.concat([
      nonce,
      cipher.update(JSON.stringify(value)),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
  }
  private open(label: string, b: Buffer) {
    const cipher = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    cipher.setAAD(Buffer.from(this.scope + label));
    cipher.setAuthTag(b.subarray(-16));
    return JSON.parse(
      Buffer.concat([
        cipher.update(b.subarray(12, -16)),
        cipher.final(),
      ]).toString(),
    );
  }
  async stage(edition: Edition, data: Buffer): Promise<string> {
    allowed(edition);
    if (!data.length || data.length > limit) throw Error("input size");
    const digest = sha(data);
    if (edition.digest && digest !== edition.digest)
      throw Error("digest mismatch");
    if (edition.source === "gutenberg") edition = gutenberg(edition, data);
    const fingerprint = createHmac("sha256", this.key)
      .update(
        JSON.stringify([
          edition.source,
          edition.work,
          edition.id,
          edition.format,
          digest,
          1,
        ]),
      )
      .digest();
    const id = randomUUID();
    const original = this.seal(id + "raw", {
      edition,
      digest,
      raw: data.toString("base64"),
      version: 1,
    });
    return this.scoped(async (c) => {
      await c.query(
        "INSERT INTO book_imports(scope,revision,fingerprint,original) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        [this.scope, id, fingerprint, original],
      );
      const {
        rows: [row],
      } = await c.query(
        "SELECT revision,state FROM book_imports WHERE scope=$1 AND fingerprint=$2",
        [this.scope, fingerprint],
      );
      if (!row || row.state === "withdrawn") throw Error("withdrawn");
      return row.revision;
    });
  }
  async import(e: Edition, data: Buffer) {
    const id = await this.stage(e, data);
    await this.resume(id);
    return id;
  }
  async resume(id: string) {
    const row = await this.scoped(async (c) => {
      const {
        rows: [r],
      } = await c.query(
        "SELECT original,state FROM book_imports WHERE revision=$1 AND state<>'withdrawn' FOR UPDATE",
        [id],
      );
      if (!r) throw Error("unavailable");
      if (r.state !== "active")
        await c.query(
          "UPDATE book_imports SET attempts=attempts+1 WHERE revision=$1",
          [id],
        );
      return r;
    });
    const { edition, digest, raw } = this.open(id + "raw", row.original);
    allowed(edition);
    if (row.state === "active") return;
    const data = Buffer.from(raw, "base64");
    if (sha(data) !== digest) throw Error("digest mismatch");
    let g: Generation;
    try {
      g = await extract(data, edition.format);
    } catch (err) {
      await this.scoped((c) =>
        c.query(
          "UPDATE book_imports SET state='failed' WHERE revision=$1 AND state='pending'",
          [id],
        ),
      );
      throw err;
    }
    const sealed = this.seal(id + "index", g);
    await this.scoped(async (c) => {
      allowed(edition);
      const result = await c.query(
        "UPDATE book_imports SET generation=$2,state='active' WHERE revision=$1 AND state IN ('pending','failed')",
        [id, sealed],
      );
      if (
        !result.rowCount &&
        !(
          await c.query(
            "SELECT 1 FROM book_imports WHERE revision=$1 AND state='active'",
            [id],
          )
        ).rowCount
      )
        throw Error("withdrawn");
    });
  }
  async read(
    id: string,
  ): Promise<(Generation & { edition: Edition; original: Buffer }) | null> {
    return this.scoped(async (c) => {
      const {
        rows: [row],
      } = await c.query(
        "SELECT original,generation FROM book_imports WHERE revision=$1 AND state='active' FOR SHARE",
        [id],
      );
      if (!row) return null;
      const { edition, raw, digest } = this.open(id + "raw", row.original);
      allowed(edition);
      const g = this.open(id + "index", row.generation);
      const original = Buffer.from(raw, "base64");
      if (sha(original) !== digest || sha(Buffer.from(g.text)) !== g.digest)
        throw Error("digest mismatch");
      return { ...g, edition, original };
    });
  }
  async active(ids: string[]) {
    return this.scoped(
      async (c) =>
        (
          await c.query(
            "SELECT 1 FROM book_imports WHERE revision=ANY($1::uuid[]) AND state='active'",
            [ids],
          )
        ).rowCount === ids.length,
    );
  }
  async remove(id: string) {
    return this.scoped(
      async (c) =>
        !!(
          await c.query(
            "UPDATE book_imports SET original=NULL,generation=NULL,state='withdrawn' WHERE revision=$1 AND state<>'withdrawn'",
            [id],
          )
        ).rowCount,
    );
  }
}

export {
  Reader,
  type Scope,
  type ReaderOptions,
  type Operation,
} from "./retrieval.js";
