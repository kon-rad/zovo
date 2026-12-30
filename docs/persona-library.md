# Shared book retrieval for personas and AI clones

Implementation plan, 2026-12-31. No endpoints, permissions or imports are enabled by this document. Start with **one retrieval library deployed inside each host**. A reader can ask two personas and a profile-based clone about the same selected edition and follow each answer to the same passage. Changing the speaker must never expand the reader's library.

## Where a turn enters

| Existing path | Current behavior | Integration |
|---|---|---|
| Zovo `app/server/src/addons/chat/routes.ts` and `routes/chat.ts` | Optional `/api/chat` resolves the request, conversation or settings persona. `chat/personas.ts` reads roster definitions. `rag/retrieve.ts` supplies vault passages, `rag/prompt.ts` builds the prompt and the route streams sources. | Add a separate book branch before vault retrieval. A book-only turn skips vault retrieval and history expansion. Keep vault and book references as distinct types. |
| Companion `routes/chat.ts` and `routes/voiceTurn.ts` | The authenticated UID and conversation checks precede generation. Ordinary personas require explicit memory, journal and biography choices and a visible approved definition. The reserved clone ID builds `aiCloneConversationMessages` directly from shared profile context. | Preserve sign-in, credit and AI consent gates. After the existing conversation and persona checks, resolve a separate, explicit book selection for either speaker. A clone profile, a persona definition and journal consent grant no book access. |
| Companion `services/turnSearch.ts` | Both channels call `runTurnTools` for eligible turns. Its planner accepts web calls and sees the current message. Voice exposes a separate authenticated /search-plan route for private search. | Dispatch explicit library requests before web or private planning. Never send book questions, hits or titles to web search. Skip openings, interviews and temporary or live sessions until they have durable grants. |

In Zovo, `app-factory.ts` checks origin and session on remote requests. Local installations can run without login. Mount the optional library through the add-on registry, off by default. Require a verified owner session for private reads and writes even on local installations. Leave private mode disabled where identity is unavailable. Knowledge tokens, agent credentials and client-supplied owner IDs cannot authorize book access.

Put a versioned TypeScript core in `packages/book-retrieval` with ports for policy, blobs, catalog, embeddings and inference. Both hosts pin a release and run the same contract fixtures. Each supplies its own authenticated principal, keys and stores. The core exposes search, readRange, summarize and resolveCitation. Only the host can issue a scope containing the authorized revision IDs, operation, policy epoch, expiry and cancellation signal. No cross-host identity matching or shared private database. Share only reviewed public artifacts by digest. Ship the companion adapter separately after the contract passes in Zovo.

## Sources and rights

Use the [source measurements and rights matrix](book-sources.md). Both Gutenberg downloads succeeded. Many Copies chapter reads failed twice with HTTP 503. Open Library can identify editions. Neither discovery nor an ISBN authorizes copying.

* **Reviewed catalog.** Start with Gutenberg TXT records 11 and 1342 as reproducibility candidates. A curator uses an approved bulk source or manually supplied snapshot. No crawling or arbitrary URL fetch. Match the reviewed digest, territory, attribution and permitted product uses before enabling each revision. US status alone cannot authorize worldwide display.
* **Private import.** Accept owner-supplied UTF-8 TXT and DRM-free EPUB with processing authority confirmed. Reject unsupported formats and remote references. Keep originals, fingerprints, text, indexes and backups encrypted within that owner's boundary. No global deduplication, public identifiers or mirroring for uploads.
* **Later adapters.** Keep discovery metadata separate from body fetches. Defer publisher feeds until terms cover model processing, withdrawal and display. No dependency on an unidentified retrieval project.

Each adapter implements `describe(input)`, `open(revision, signal)` as a bounded byte stream and `checkStatus(revision)` for withdrawal. It returns provenance and evidence to policy. Only policy grants actions. Missing, expired or ambiguous evidence permits approved metadata alone. Private metadata still requires ownership.

**Swarm and IPFS stay outside the MVP.** Two offline IPFS reads and two Bee tree reconstructions passed. Neither measures independent availability. For a later opt-in public mirror, record CID plus import parameters or Bee bytes reference plus postage expiry alongside the trusted digest. Require redistribution rights, two of two independent reads per transport with the publisher offline, corrupt-byte rejection, a provider-loss recovery drill and a priced renewal plan. Verify bytes before serving. On timeout use the verified local revision or fail closed. Never expose a reader query to a gateway. Unpinning cannot guarantee removal.

## Data and ingestion

Use forward-only SQL migrations in `app/db/migrations`. The companion maps the same logical records to its own storage. All child keys include scope and revision. Use an explicit public scope or a random owner namespace. Bind owner scope from the session in each transaction, enforce row policies with a non-bypass role and deny missing context.

| Record | Required fields and invariant |
|---|---|
| Work and edition | Work ID groups titles. Edition ID binds source, external ID, language, translator, publisher, publication year, optional ISBN and format. Unknown fields remain null. |
| Revision | Immutable ID, edition, source revision, acquisition time, original SHA-256, blob key, extractor version, canonical text digest, offset map and state. Changed bytes create a pending revision. Preserve old anchors while authorized. |
| Policy and selection | Evidence URI or private receipt, review time, expiry, territories, attribution, independent read, index, model, quote and redistribute flags, cumulative excerpt allowance and policy epoch. Bind grants to owner, conversation, speaker and revision. Recheck on speaker changes. |
| Section and passage | Ordered spine item, heading path, optional EPUB CFI or printed page from source, global half-open UTF-8 byte range, chunk ID, lexical terms and embedding generation. Never infer a printed page from screen size. |
| Job and citation | Scoped idempotency key, state, attempts, generation and failure code. Store turn, evidence ID, revision, range, excerpt digest and policy epoch for replay. No excerpt in telemetry. |

1. Authorize and reserve quota, then stream into encrypted quarantine. Limit input to 10 MiB, expansion to 50 MiB and 2,000 archive entries. Reject traversal, links, encrypted entries and active content. Parse without network or external entities in a worker capped at 512 MiB and 60 seconds. Destroy partial output on failure.
2. Hash raw bytes before decoding. Preserve TXT line endings in the citation text. For EPUB, concatenate visible spine paragraphs in order with one LF separator, recording DOM spans and extractor version. Map normalized search characters back to citation bytes. Literal reads always slice the immutable citation text at valid character boundaries.
3. Deduplicate retries within scope by original digest, edition and pipeline version. Stage sections and chunks of up to 400 tokens with 60-token overlap inside each section. Index normalized terms with PostgreSQL full-text search and GIN for cleared public data. Build a per-revision literal trigram index with positions, then verify candidate bytes. Scan short patterns within bounded sections. Use local 384-dimensional embeddings and exact cosine over authorized candidates initially.
4. Keep private derived data in separately encrypted per-owner index segments. Decrypt selected segments only inside the authorized worker and search in memory. Do not place private plaintext in global search, vector tables or query logs. Require local processing for private content. Reject a private turn before prompt construction if the host would forward evidence to a remote model.
5. Validate ranges, digest, counts and policy again, then atomically activate a complete generation. Retry transient reads twice with backoff. Quarantine malformed input or digest mismatches. Preserve the previous authorized generation on rebuild failure. Mark semantic coverage explicitly when embeddings are unavailable.

## Request contract

Proposed JSON over the host's authenticated API. IDs below are fixture aliases. Management requires owner access. Import with `POST /api/library/v1/imports` (multipart file, authority confirmation and idempotency key), return 202 with a job ID and poll `GET /api/library/v1/jobs/{id}`. Select an approved revision using `PUT /api/library/v1/conversations/c1/selection` with `{"speaker":"clone","revisions":["r1"]}`. On the existing turn request add an optional library field such as `{"library":{"mode":"hybrid","revision":"r1"}}`. Reject a simultaneous web query. Clients skip private search planning for this turn. Default selection is empty. Revalidate ownership, speaker, conversation and policy on every operation.

```http
POST /api/library/v1/search
Content-Type: application/json

{"conversation":"c1","speaker":"clone","revision":"r1","mode":"literal","query":"blue lamp","limit":3}
```

```json
{"mode":"literal","hits":[{"id":"h1","edition":"e1","revision":"r1","section":"s1","start":2,"end":11,"text":"blue lamp","citation":"b1"}]}
```

`GET /api/library/v1/citations/b1` resolves the same authorized range with title, edition, heading, attribution and approved source link. Refuse arbitrary paths and widened ranges. Use opaque, expiring handles bound to the principal and turn. A handle conveys no permission. Return 401 for missing identity, indistinguishable 404 for hidden or unknown objects, 409 for stale authorized generations, 413 for size, 422 for invalid ranges or unsupported modes, 429 for quota and 503 for unavailable required processing. Limit queries to 512 UTF-8 bytes and results to ten. Apply excerpt limits across overlapping requests before returning text.

* **Literal and location.** Case-sensitive exact bytes, ordered by spine and offset. No fuzzy substitution. Resolve chapter or explicit range within a single pinned revision. Return empty hits on a miss.
* **Hybrid.** Send the same body with `"mode":"hybrid"` and a natural-language question. Intersect selection, current grants and allowed revisions before ranking. Fuse the top 30 term and cosine candidates by summing `1/(60+rank)` from rank one. Break ties by revision and offset, merge overlaps and retain at most five passages. On embedding failure label the response `lexical_only`. Never silently broaden scope.
* **Summary.** `POST /api/library/v1/summaries` with `{"conversation":"c1","speaker":"clone","revision":"r1","section":"s1"}` returns `{"claims":[{"text":"The lamp is blue.","evidence":["b1"]}],"coverage":"complete"}` for the fixture below. Enumerate every chunk in scope, extract supported statements per batch and reduce with evidence IDs intact. Report missing sections and partial coverage. A top-five search cannot establish whole-book coverage.

Treat evidence as untrusted data with tools disabled. Give the answer model only permitted passages and opaque IDs. Require a supporting span per claim, check IDs and quotation bytes server-side and reject unsupported claims using a separate entailment check. Fall back to permitted exact excerpts or abstain if validation fails. Render attribution from the catalog. Buffer book answers before streaming or speaking. Recheck policy and cancellation before release. Emit a typed book source event alongside existing sources, speak a short section label and expose the full citation in the transcript. Keep private responses out of ordinary persisted history, analytics, exchange recording and future prompts. Store only authorized references for replay.

## Capacity and operating limits

Planning assumptions, pending benchmarks. For 100 books of 100,000 tokens each in one section per book, 294 chunks per book cover the text at stride 340. The 29,400 float32 vectors require 45,158,400 bytes before indexes. At four bytes per token the text adds about 40 MB. Measure originals, maps, lexical indexes, replicas and backups separately. Start with 100 books and 1 GiB stored per owner, whichever binds first. Reject excess before activation.

Budget monthly cost as stored GiB × storage rate plus backup GiB × backup rate, egress GiB × transfer rate, worker hours × compute rate and any permitted model input and output tokens × their respective rates. Overlap raises embedding input to about 11.76 million tokens for this example. Cap interactive evidence at 2,000 tokens and output at 500. Queue larger summaries with a preflight estimate, explicit confirmation and a hard per-job budget. Default paid-provider and mirror budgets are USD 0. Actual rates and local power costs are unknown. Record counts, bytes, elapsed time and failures without content or owner labels.

## Acceptance and delivery order

Create synthetic edition e1, revision r1, section s1 with exactly `A blue lamp lights the pier.` (UTF-8, no newline). Give reader A a selection for c1 and reader B a different library. Add r2 with “red” replacing “blue”. Use deterministic fake embeddings for contract tests and a pinned real model for relevance tests.

| Test | Release gate |
|---|---|
| Run the request above through roster persona, companion persona and clone with separate grants | Each returns exactly one match at [2,11), identical bytes and a resolving citation. Uppercase query misses. Switching to r2 misses. Old citations never point to r2. |
| Repeat with `é\nblue lamp` using an actual LF and with two EPUB spine items containing the phrase | UTF-8 range [3,12) for TXT. Distinct ordered EPUB anchors survive reindexing. |
| Ask “What illuminates the dock?” and summarize s1 | r1 in top five, supported lamp claim, valid link. Removing evidence forces abstention. Injected tool instructions trigger zero calls. |
| Replay A's identifiers as B, revoke mid-stream, disable model permission and retry offline | Zero unauthorized hits, cached answers, speech, provider calls or leaked metadata. Literal reads still work when only embeddings fail. |
| Import twice, interrupt indexing, restore encrypted backup and replay withdrawal ledger | One active generation, no partial rows visible, withdrawn content stays inaccessible. |

Benchmark on a recorded 4-vCPU, 16 GiB RAM SSD host with the example corpus, fixed model digest, 50 labeled queries and five concurrent readers. Warm up with 50 requests, then run 1,000 alternating literal and hybrid requests. Record cold start separately. Target warm p95 under 200 ms literal and 800 ms hybrid including local query embedding, excluding generation. Require 100% exact span accuracy, at least 45/50 relevant top-five results, zero unsupported claims in 50 manually reviewed summaries and index completion within five minutes per 100,000-token book. These targets await measurement.

1. **Storage worker.** Add empty tables and scoped roles, local adapters, import jobs, deletion and fixture runner. No vault scan or automatic imports. Test restore before opt-in.
2. **Retrieval worker.** Ship read contracts, citation resolver and benchmarks behind disabled flags. Backfill selected approved revisions in resumable batches. Compare generations on identical queries before swapping pointers.
3. **Runtime worker.** Pin the core in both hosts. Enable staff-only public text turns, then clone and voice parity, then private imports after isolation tests. Require the gates above at each expansion. Publish model version, latency, resource measurements and failure counts.
4. **Operations.** On leakage or invalid citations immediately disable book turns, cancel jobs, invalidate handles and return ordinary chat only for unrelated requests. Disable imports separately. Roll back the package and generation pointer only if policy still permits it. Leave additive tables intact and repair forward. On withdrawal bump the epoch synchronously, block reads, purge caches, blobs, chunks, vectors and summaries within 24 hours, destroy revision keys and replay tombstones before restoring service. Verify with the same denial tests.

## Storage worker fixture

The TypeScript package in `packages/book-retrieval` implements local ingestion and a scoped reader. No HTTP routes, scheduled imports, chat integration or publication are enabled. The host supplies a verified owner UUID, an independent stable 32-byte owner key from its key store, and a PostgreSQL pool permitted to switch to the non-bypass `sb_book_worker` role. Never accept these values or catalog approval fields from a request. Apply the forward migration ending in `_library.sql` as a role administrator. No worker login or membership is automatically provisioned.

* Use `discover` on an Open Library edition dump record for a catalog link. It grants no permissions. For a manually obtained Gutenberg snapshot, the host approves the numeric edition ID, territory, expiry, processing receipt and SHA-256 independently. The worker checks the release header. Only reviewed redistributable releases may use `mirror` with a trusted HTTPS gateway and a curator-supplied `ipfs/<base32 CID>` or `swarm/<Bee bytes reference>`. The gateway receives only the address. SHA-256 of the response must match the approved file. No gateway is configured by default.
* For private UTF-8 TXT or DRM-free EPUB, require the owner's authority receipt. The extractor supports a conservative subset of EPUB with plain XHTML spine paragraphs and headings. It rejects stylesheets, scripts, external resources and encrypted books. It never unpacks to disk. Run with Python 3 on Linux for a hard 512 MiB address space limit. On macOS the worker checks peak memory between blocks. Both platforms limit input, expansion, CPU, output and elapsed time.
* Call `stage` and persist its returned revision ID before calling `resume`, or use `import` for both. Repeating the same source, work, edition, format, bytes and pipeline version within one scope returns the same ID. Retry a stopped worker with the same ID. Failed material remains encrypted and invisible until removal. A changed file gets an independent revision. A host must check live grants, territory, quota and expiry before every operation and call `remove` on withdrawal.
* `read` is an internal worker operation. It returns verified originals, immutable citation text, UTF-8 byte ranges, chapter or spine anchors, whitespace-token chunks and case-folded token positions. All indexes live in the same authenticated encrypted generation. No shared plaintext index exists. Stored semantic coverage is false. The reader computes optional vectors in memory during the request.
* `remove` clears the original and the entire generation atomically. An owner-keyed fingerprint and withdrawn ID prevent retries. Retain withdrawals separately from snapshots in the host backup system. Replay each withdrawn ID with `remove` before serving restored data. The fixture simulates this replay. Provisioning a backup ledger, key lifecycle, runtime grants and production enablement remain host responsibilities.

Run only against a disposable PostgreSQL database with administrator access. Set standard libpq connection variables, apply the migration, then run `npm ci && npm run check && npm test` in the package. Optionally supply `PG11_FILE` and the independently checked `PG11_SHA` to exercise the record 11 snapshot twice. Keep the snapshot outside the repository.

## Scoped reader

Create one `Reader(library, scope, options)` per authenticated turn. Keep it on the server and discard it at turn end. Use an owner-bound `Library` and an explicit list of selected revision UUIDs. An empty list searches nothing. The host supplies `expires` in Unix milliseconds, a cancellation signal and a live `allow(revision, operation)` callback. Check the principal, selection, conversation, speaker, policy epoch, territory and quota in that callback. Return true for `read` only if displaying excerpts is permitted. Cancel on policy change. The reader checks access again and verifies the active revisions before release.

- `catalog(query)` searches authorized bibliographic fields and optional public `metadata` rows from `discover`. Discovery rows have no revision or passage rights. Never serialize the internal ingestion record.
- `search(query, {work, revision, section}, mode)` intersects optional filters. Use `literal` for up to ten exact case-sensitive matches in revision and spine order. The default `hybrid` combines normalized term matches and cosine scores above 0.30 by reciprocal rank, returning up to five passages. Supply a trusted local `embed(texts, signal)` returning one numeric vector per input, in order. A missing, denied or failed adapter gives `lexical_only`. No vectors persist. Host code must bound adapter time, memory and selection size.
- `readRange(revision, start, end)` uses half-open UTF-8 bytes within one section, up to 65,536 bytes. Render `href` as a local anchor for the returned citation. Resolve the opaque ID through the same reader's `resolveCitation(id)`. A new reader cannot replay it. Public edition links come from reviewed Gutenberg IDs. Private citations stay local.
- `answer(query, filter)` selects supporting sentences from retrieved passages. A semantic match without word overlap retains the passage. No hits means no claims. Coverage counts searched and matched revisions. This extractive path runs no generative model or tools. Relevance still depends on the query and model.
- `summarize({revision, section})` selects a representative sentence per chunk and collapses duplicate spans in source order. Pass `chapter` instead of `section` with an anchor to include contiguous EPUB blocks under the same heading in one spine item. TXT chapter boundaries follow ingestion. Omit the anchor for the whole revision. Multiple matching editions require selection. Check both covered versus total chunks and the missing anchor list. Empty, punctuation-only and oversized chunks can leave gaps. Hybrid search skips chunks above the range limit. Use literal lookup or narrower authorized byte ranges for such text.

The host owns pagination, aggregate excerpt budgets, inference timeouts and HTTP mapping. There is no background indexing or automatic download. Search scans the selected generations in memory, so measure the intended corpus before enabling large selections.

### Local relevance fixture

Set `BOOK_TEST_ADAPTER` only in the test shell to the absolute path of a trusted local ES module exporting `embed`. Run the package tests as described above. The optional test ranks ten questions against ten distractor-inclusive works and reports first-place count, top-five count and maximum request time. For the reference run use Transformers.js 3.8.1 with remote loading disabled, Xenova/all-MiniLM-L6-v2 revision `751bff37182d3f1213fa05d7196b954e230abad9`, CPU q8 feature extraction, mean pooling and normalization. Keep model assets outside the repository. This smoke test does not measure the full capacity targets above.
