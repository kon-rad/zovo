# Company City visual system

Company City is the default browser experience for the optional Observatory module at `/observatory`. Its scene is a replay view over authorized evidence. The browser does not invent actors, relationships, event success, historical file contents or current process state.

## Current slice

| Asset | Meaning | Shape and color | Required source evidence |
|---|---|---|---|
| Machine | Host where a recorded execution ran; dispatch landmark for unscoped org messages | Low hexagonal pad with a tower; slate for a host, violet for dispatch | Recorded `usage_runs.host`, or org event without a proved execution association |
| Agent | Persona identity associated with a run on a host/runtime | Small workshop with periwinkle body and light roof | `usage_runs.agent_name`; null remains “unknown persona” |
| Session | One recorded usage execution interval | Small sphere on a ring; mint while the replay cursor is inside the interval, muted after it ends | Recorded `usage_runs` start and end; no open-ended interval is shown as active |
| Ticket | Current board cards plus tickets explicitly linked by replay events | Amber work block, arranged in stable status lanes | Authenticated `/api/board/cards` snapshot for current title/status; replay-linked tickets retain replay state when no current card is loaded |
| Folder/file | Folder path segments and leaf targets from explicit structured file-operation attempts | Periwinkle folder block; blue document marker | Recorded structured path and operation; this is an observed-path tree, not a complete filesystem snapshot or proof of changed bytes |
| Event | Recorded archive or org event | Small origin-colored marker | Source pointer and recorded timestamp |

The current replay contract records runtime and some model names but has no provider field. Company City labels provider as “Not recorded in this replay source”; it does not infer provider from runtime.

## Spatial rules

- A machine has a deterministic location derived from its stable ID. It must not move when filters or the cursor change.
- An agent workshop is placed near its machine and is keyed by host, runtime and persona. A workshop represents recorded identity, not live availability.
- A session marker belongs to the run ID and links to its agent, machine and explicitly associated ticket. It appears only once its recorded start is at or before the cursor.
- The Kanban layer is an explicitly current snapshot and stays current when replay time moves. It must be labelled separately from historical ticket state. At most 120 card assets are rendered; the UI names the omitted count and links to the board.
- Event markers belong to their execution when that link is recorded. Events without an execution link appear near dispatch and do not claim that an agent started.
- File/path targets and their parent folder segments are linked only when explicit structured tool evidence supplies the path. Relative paths remain repository/path labels when vault scope is not proved.
- Current district positions are navigational context. They do not reconstruct historical repository or team topology.

## Time and state

- The slider cursor is the current instant. It includes events with `at <= cursor` and excludes untimed events from temporal position.
- A run is active only when `start <= cursor < end`. Unknown, missing, inverted and open interval ends are not drawn as active.
- Future runs and future events stay hidden while replaying an earlier cursor.
- The city can retain completed run landmarks after their start is reached, but uses a muted session marker after the recorded end.
- An event's result is displayed only after its recorded result event reaches the cursor. An attempt is not rendered as a successful write.
- “Last hour” and “24 hours” request recorded history. They do not enable process polling or turn an open interval into a live state.

## Color and shape

| Meaning | Color |
|---|---|
| Agent workshop | Smoky periwinkle `#7779BD` |
| Active recorded run | Mint `#72D6BB` |
| Ended run | Slate `#646D7B` |
| Host machine | Slate blue `#68738B` |
| Folder | Smoky periwinkle `#9D8BD4` |
| Dispatch landmark | Violet `#9B83EE` |
| Ticket | Amber `#E4B56B` |
| File/path target | Sky blue `#71B8E5` |
| Agent event | Cyan `#22D3EE` |
| Human-attributed event | Amber `#FBBF24` |
| Automation or unknown event | Grey `#9CA3AF` |

Color is backed by asset shape, text labels in the inspector and an HTML asset index. Unknown origin is not assigned to an agent or human. Selection uses a pale highlight independent of source origin.

## Scene interaction

- Left drag orbits; scroll zooms. The canvas does not animate while idle.
- Click a landmark to open the inspector. The inspector shows only fields supported by its evidence.
- The bottom timeline supports event stepping, playback, reverse playback and direct cursor seeking. URL state retains the time and selected item.
- The recent activity strip and accessible asset index provide non-canvas selection targets.
- The HTML inspector is the source of truth for labels, provenance and detail. No untrusted text is passed into renderer-generated HTML tooltips.
- If WebGL initialization or the context fails, keep the timeline, activity strip, asset index and inspector available.

## Privacy and source handling

- Never include raw prompts, transcripts, command output, secrets, hidden reasoning or private file contents in the city overview.
- Keep source IDs and paths as text data. Escape them through React's normal text rendering.
- “Verify source detail” is lazy and uses the existing authorized event-detail endpoint. A failed or denied read remains visible as a denial.
- The synthetic demo uses fixed fake data and is labelled synthetic. It cannot be linked as a real recorded session.
- Source availability, coverage and freshness are distinct from event counts. A missing source is not equivalent to zero events.

## Performance and lifecycle

- The current scene caps visible run landmarks at 50 and recent event markers at 80. It reports omitted runs/events while keeping event stepping available.
- Do not add one mesh for every source record. Add aggregation, instancing and distance-based detail before expanding these caps materially.
- The board API result is capped at 2,000 records and the scene at 120 ticket meshes. A full multi-page board projection is a later scaling step.
- Keep pixel ratio at or below 1.5. Render on initial layout, scene changes and orbit-control changes; do not run a perpetual render loop while idle.
- Dispose created geometry, material, controls, renderer and observers on unmount. Handle WebGL context loss without removing HTML evidence.
- Any new asset family needs a synthetic scene fixture, a source/evidence explanation, an accessible HTML equivalent and a repeat-mount/disposal check.

## Extension checklist

When adding a module, define its event kinds and evidence contract first, then its stable spatial key, visual form, cursor behavior, uncertainty states, inspector fields, HTML equivalent, privacy rules and asset budget. Keep the module guide beside this guide and add a row to the asset table. A purely visual change should not alter source normalization or replay semantics.
