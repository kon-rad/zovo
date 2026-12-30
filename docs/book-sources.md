# Book sources for a persona library

Research snapshot, 2026-12-31 (UTC+08). All linked policies and records were checked on that date. This is a proposal. No connector or public mirror is enabled by this study.

**Start with reviewed Project Gutenberg texts and private imports.** Two of two texts downloaded and survived local storage round trips. Many Copies found a matching record but failed both chapter requests. The largest product constraint is permission to display passages in a paid application. A successful download, a library card or a content address alone establishes no such permission.

## Source decisions

| Source | What resolves | Access, cost and limits | Passage policy for this design |
|---|---|---|---|
| [Project Gutenberg](https://www.gutenberg.org/ebooks/11) | EBook number identifies a release. TXT, HTML, EPUB and Kindle variants can change independently. | Free individual downloads. Use the [designated harvest or mirrors](https://www.gutenberg.org/policy/robot_access.html) for automation, with the specified delay. Avoid crawling reader pages. | Check the exact edition, illustrations, translation and target country. For cleared US public-domain text, separate the underlying work from branding and license boilerplate. Follow [permission and trademark terms](https://www.gutenberg.org/policy/permission.html) when retaining the name or distributing branded files. Exclude permission-only works by default. |
| [Many Copies](https://manyarchives.org/) | Mixed library and archive search. A Gutenberg row carries kind `pg` and a numeric key. Other pools include papers and books. | Homepage and search accessible without payment. No verified API contract, quota, price schedule, operator identity or uptime commitment. | Hold. No blanket reuse permission established. A link to a site called Swarm provides no evidence of a Bee reference. Resolve cleared records at the original source. |
| [Open Library](https://openlibrary.org/developers/api) | Work OL…W groups editions OL…M. ISBN lookup returns JSON. Reading and borrowing are separate. | Free low-volume discovery, 1 request/s anonymous or 3/s identified. Use dumps for bulk metadata. Avoid a commercial dependency on interactive endpoints. | No borrowed-text ingestion. Link to the edition. |
| [Google Books](https://developers.google.com/books/docs/v1/reference/volumes) | Volume ID, ISBNs, country-specific viewability, preview links and sometimes EPUB/PDF access. | Use project credentials and check quota. Actual allowance and costs unknown. [Books terms](https://developers.google.com/books/terms) require permission or an agreement to charge users for the application. | Exclude from paid MVP. A snippet or viewer grant does not establish a right to cache chapters or republish quotations. |
| [Directory of Open Access Books](https://doabooks.org/en/doab/faq) | Harvest CC0 metadata via OAI-PMH. Keep record ID, DOI and edition ISBN when available. Resolve publisher file separately, often PDF or EPUB. | Free metadata and reading. Harvest quota unknown. | Verify each file’s license. Allow CC0 or [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with creator, source, license and changes recorded. Check third-party material separately. |
| [PMC Open Access Subset](https://pmc.ncbi.nlm.nih.gov/tools/textmining/) | Articles and preprints by PMCID, version and DOI. XML, text, PDF and supplements vary by record. | Use approved automated channels such as OAI-PMH or BioC. No subscription assumed for OA files. Service limits and transfer costs depend on channel. | Same license allowlist. Exclude noncommercial, no-derivatives, share-alike and custom terms pending review. |
| Negotiated publisher feeds | Require stable edition and revision IDs, ISBN, format and withdrawal feed. | Contract only. Price, volume, territories and retention unknown until quoted. | Require explicit indexing, model processing, excerpt length, attribution, commercial use and revocation terms before enabling. |
| User import | Owner-scoped random ID plus revision and file digest. Begin with UTF-8 TXT and DRM-free EPUB. | Proposed 10 MiB compressed, 50 MiB expanded per item. Storage, extraction and inference costs unmeasured. | Require authority for processing. Private answers only, no external publication, shared embeddings or public hashes. Reject DRM and unsupported files. |

There is no universal safe word count. Store separate permissions for retrieval, indexing, quotation and redistribution. If evidence is absent, show bibliographic data and a source link only.

## Retrieval measurements

One client, sequential retries only for the chapter error. Times are individual curl wall times including redirects, rounded to milliseconds. The two text requests ran concurrently. These observations do not estimate service reliability.

| Request | HTTP | Bytes | Seconds | Result |
|---|---:|---:|---:|---|
| [Record 11 text](https://www.gutenberg.org/cache/epub/11/pg11.txt) | 200 | 174311 | 2.267 | Alice’s Adventures in Wonderland |
| [Record 1342 text](https://www.gutenberg.org/cache/epub/1342/pg1342.txt) | 200 | 772479 | 3.634 | Pride and Prejudice |
| [Many Copies home](https://manyarchives.org/) | 200 | 149204 | 1.165 | Library UI |
| [Gutenberg pool search](https://manyarchives.org/find?group=gutenberg&q=alice%20in%20wonderland&offset=0) | 200 | 2665 | 1.713 | 10 rows, first key 11, distinct HTML edition 928 |
| [Chapter request](https://manyarchives.org/chapters/pg/11) | 503 twice | 57 each | 0.575, 0.669 | Temporary unavailability, no text |
| [Open Library ISBN](https://openlibrary.org/isbn/9780141439518.json) | 200 | 1591 | 2.468 | OL37076991M under OL66554W, a distinct edition of the second work |
| [Google ISBN search](https://www.googleapis.com/books/v1/volumes?q=isbn:9780141439518) | 429 | 1306 | 1.236 | Unkeyed request exhausted quota. No inference about a provisioned project. |

Both [11](https://www.gutenberg.org/ebooks/11) and [1342](https://www.gutenberg.org/ebooks/1342) listed US public-domain status. Hash the original response body before decoding or changing line endings. Preserve a separate digest and offset map for any normalized text.

| Record | SHA-256 of downloaded bytes | IPFS CIDv1 | Bee raw root |
|---|---|---|---|
| 11 | `01b38ea4c710a84bc18d0bd41271a5a1a92b94e97b2812f4dece97d4a694725e` | `bafkreiabwohkjryqvbf4ddil2qjhdjnbvevzj2l3fajpjxwos7kknfdsly` | `39064eeb5ec527e79c0f1aece2694d7cb477c8ecb484657b7c376d009b7378e5` |
| 1342 | `db9ada266958b1876bb95abedc2e9531813daafcb2ff9c6cf1218d1bfe856883` | `bafybeifj7xxlmetsgv7linyzdjewwbtmetj7ydx2aw2ivzpvfzg4niaqxe` | `0d423d74d585b5d8e476320e1492e912bbf6cda4bdc9b53ce3533936a017c688` |

## What the storage tests prove

Release binaries matched the published SHA-256 digests. No public upload, pinning subscription, postage purchase or private input was used.

- **[Kubo 0.43.2](https://github.com/ipfs/kubo/releases/tag/v0.43.2)**. Initialize an empty test repository. Run `ipfs --offline add --cid-version=1 -Q FILE`, then `ipfs --offline cat CID` in a second process and compare bytes. Both matched. After `pin rm CID` and `repo gc` in that disposable offline repository, both reads failed with a missing local block. Keep import settings with the CID. A multi-block UnixFS root differs from the file digest.
- **[Bee 2.8.5](https://github.com/ethersphere/bee/releases/tag/v2.8.5)**. Run `bee split chunks --input-file FILE --output-dir EMPTY_DIR --r-level 0`. The two unencrypted trees contained 44 and 192 chunks. A separate local reader followed each logged root by filename, decoded the first eight bytes as a little-endian span, returned the payload for spans up to 4096 bytes and otherwise recursively joined ordered 32-byte child references. Check each reconstructed length. Both outputs matched. Removing a leaf from each in-memory map stopped traversal. Flipping one leaf bit in each changed the final SHA-256. This tests the application digest check, not native Bee peer verification.
- **Network boundary**. Neither test established remote availability. [Bee’s bytes handler](https://github.com/ethersphere/bee/blob/v2.8.5/pkg/api/bytes.go) accepts raw bytes with a usable postage batch, stamps chunks and returns a reference for GET /bytes/{reference}. A collection manifest needs a separate path lookup. Budget for [postage](https://docs.ethswarm.org/docs/concepts/incentives/postage-stamps/), capacity, renewal and node operation. An expired batch can lose coverage. [IPFS pins](https://docs.ipfs.tech/concepts/persistence/) protect local blocks from collection. Remote reads still need a reachable provider. Replication, storage and egress cost money even when importing locally is free.
- **Privacy and failure**. Public references can disclose reading interests through gateway logs or [provider announcements](https://docs.ipfs.tech/concepts/privacy-and-encryption/). Unpinning cannot recall others’ copies. For cleared public mirrors only, verify the trusted edition digest after retrieval, cap response size and time, quarantine mismatches and fall back to the same verified revision. Treat 429/503 as retryable with bounded backoff. Do not silently substitute a different edition.

## Which systems actually store files?

**SkillRAG** is ambiguous. [One public implementation](https://github.com/weikai202/SkillRAG) diagnoses retrieval failures and routes queries to corrective strategies. No matching project was found in the engine or its GitHub organization search. The intended repository, deployment and any Bee/IPFS upload path remain unconfirmed. Request a canonical URL before depending on it.

**[SkillReg](https://github.com/kon-rad/skillreg/tree/fa33174e61d15b4c00170406cb532e3dd05eb067/src)** was inspected separately at the linked revision. Static trace, no wallet transaction or install:

1. `cli/commands.ts` packages files with `records.ts`, checks for a duplicate publisher and hash, then calls `arkiv.ts`. The JSON payload contains description and files inline, capped at 96 KiB. Arkiv creates a public entity with a 90-day term and extension support. Both sample files already exceed that cap.
2. `cli/context.ts` resolves an entity key directly, a name with publisher through lookup, or a bare name only with one trusted candidate. Fetch the full entity by key. A mutable name may select another release.
3. `records.ts` checks payload, paths, modes, sizes and duplicates. `hash.ts` hashes sorted path, mode and file-text SHA-256 entries with explicit separators. Reject a manifest mismatch. Local ratings and publisher trust gate installation, then the lockfile records creator, key, hash and version. Reuse the distinction between identity, integrity and trust. This path has no Bee or IPFS file indirection.

**Existing [uploads](uploads.md)** use presigned multipart transfers into a plain object-store inbox. The server lists parts and checks sizes, then the filing worker checks destination size and writes a vault pointer. Encryption at filing depends on configuration. See `app/server/src/routes/uploads.ts` and `app/server/src/uploads/service.ts`. Size and part ETags cannot establish a trusted edition digest. Do not route confidential books through this staging path by default.

## MVP and open questions

1. Keep a reviewed catalog keyed by source, edition, revision, language, format and SHA-256. Record rights evidence, territory, review date and permitted uses. Require a new review on changed bytes.
2. Parse private imports locally in a bounded sandbox with external resources disabled. Keep encrypted originals, chunks and indexes scoped to the owner. Filter by permission before [retrieval](rag.md), treat passages as data and cite chapter plus stable offsets. Check quoted text against the stored revision. Delete derived data and caches on withdrawal.
3. Before enabling any public mirror, retrieve both cleared samples from a second independent node after the publisher goes offline. Require two byte matches, rejection of corrupt data and a measured recovery after provider loss. Record latency, paid retention terms and renewal cost first.

**Confirmed** are the dated HTTP outcomes, offline byte comparisons and inspected source paths. **Unresolved** are non-US clearance, publisher contracts, production quotas, SkillRAG identity, remote persistence, gateway behavior and cost per retained book. The import limits and source allowlist are proposed product choices.

Next step: [Shared retrieval and AI clone implementation plan](persona-library.md).
