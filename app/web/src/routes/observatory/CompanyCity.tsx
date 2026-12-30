import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { EvidenceEvent } from '@secondbrain/contracts/observatory';
import { request } from '../../lib/http.js';
import { useAppTimezone } from '../../lib/useTimezone.js';
import { zoned } from '../../lib/time.js';
import { demoWindow } from './demo.js';
import { loadDetail, loadSnapshot, type Snapshot } from './api.js';
import { cityAt, type CityAsset, type CityTicket } from './cityModel.js';
import { eventLink, originStyle, readState, replayHref, stepCursor, writeState, type ViewState } from './model.js';
import './company-city.css';

const CityCanvas = lazy(() => import('./CityCanvas.js'));
const control = 'city-control';
type DetailState = { error?: string; data?: { availability?: string; content?: string; thinking?: { availability: 'authorized-summary' | 'hidden' | 'unavailable'; summary?: string } } };

function unique(values: Array<string | null | undefined>) { return [...new Set(values.filter((value): value is string => !!value))].sort((a, b) => a.localeCompare(b)); }
function displayTime(value: number, tz: string) { return zoned(new Date(value).toISOString(), tz); }
function localInput(value: number) { const date = new Date(value); return new Date(value - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }
function assetGlyph(asset: CityAsset) {
  if (asset.kind === 'agent') return '⌂';
  if (asset.kind === 'machine') return '▦';
  if (asset.kind === 'session') return asset.active ? '●' : '◌';
  if (asset.kind === 'ticket') return '▤';
  if (asset.kind === 'file') return '▧';
  if (asset.kind === 'folder') return '▰';
  return asset.origin === 'human' ? '◆' : '·';
}

export default function CompanyCity() {
  const [params, setParams] = useSearchParams();
  const [initialNow] = useState(Date.now), state = readState(params, initialNow), stateKey = params.toString();
  const [snapshot, setSnapshot] = useState<Snapshot>(), [coverage, setCoverage] = useState<Record<string, unknown>>();
  const [kanban, setKanban] = useState<CityTicket[]>(), [boardStatus, setBoardStatus] = useState('loading');
  const [error, setError] = useState(''), [selected, setSelected] = useState<DetailState>(), [play, setPlay] = useState<0 | 1 | -1>(0);
  const detailRequest = useRef<AbortController | null>(null);
  const { tz } = useAppTimezone();
  const requestKey = JSON.stringify([state.from, state.to, state.host, state.session, state.demo]);
  const update = (patch: Partial<ViewState>, replace = false) => setParams(writeState({ ...state, ...patch }), { replace });

  useEffect(() => {
    const abort = new AbortController(); setSnapshot(undefined); setError(''); setCoverage(undefined); setSelected(undefined); setKanban(undefined); setBoardStatus('loading');
    if (state.demo === '1') {
      setSnapshot({ window: demoWindow, export: 'synthetic', diagnostics: { synthetic: true, historicalCompleteness: 'unknown', liveExecutions: 'unsupported' } });
      setCoverage({ synthetic: true, sources: [{ source: 'fixture', status: 'synthetic demo' }] });
      setKanban([{ id: 't_demo0001', title: 'Build the sample archive', status: 'running', priority: 2, assignee: 'forge', updated_at: new Date(state.from + 1000).toISOString() },
        { id: 't_demo0002', title: 'Review the sample city', status: 'review', priority: 3, assignee: 'atlas', updated_at: new Date(state.from + 2000).toISOString() }]);
      setBoardStatus('synthetic fixture');
      return () => abort.abort();
    }
    void loadSnapshot(state, abort.signal).then(setSnapshot).catch(reason => { if (!abort.signal.aborted) setError(String(reason.message)); });
    void request<{ sources?: unknown[]; [key: string]: unknown }>('/observatory/coverage', {
      from: new Date(state.from).toISOString(), to: new Date(state.to).toISOString(), host: state.host, session: state.session,
    }, { signal: abort.signal }).then(setCoverage).catch(reason => { if (!abort.signal.aborted) setCoverage({ error: String(reason.message) }); });
    void request<{ cards?: CityTicket[] }>('/board/cards', { activity: 'all', limit: 2000 }, { signal: abort.signal })
      .then(result => { if (!abort.signal.aborted) {
        const cards = result.cards ?? []; setKanban(cards);
        setBoardStatus(`current snapshot · ${cards.length}${cards.length === 2000 ? ' (API cap)' : ''} loaded`);
      } })
      .catch(reason => { if (!abort.signal.aborted) setBoardStatus(`unavailable · ${String(reason.message)}`); });
    return () => abort.abort();
  }, [requestKey]);

  const cursor = snapshot ? Math.max(snapshot.window.from, Math.min(snapshot.window.to - 1, state.cursor)) : state.cursor;
  const city = useMemo(() => snapshot ? cityAt(snapshot.window, cursor, state, kanban) : undefined, [snapshot, cursor, stateKey, kanban]);
  useEffect(() => {
    if (!play || !snapshot) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const next = cursor + play * 250;
      if (next < snapshot.window.from || next >= snapshot.window.to) { setPlay(0); return; }
      update({ cursor: next }, true);
    }, 250);
    return () => clearInterval(timer);
  }, [play, cursor, snapshot, stateKey]);
  useEffect(() => { setSelected(undefined); detailRequest.current?.abort(); return () => detailRequest.current?.abort(); }, [state.event, snapshot]);

  const selectedAsset = city?.assets.find(asset => asset.id === state.event);
  const selectedEvent: EvidenceEvent | undefined = city?.events.find(event => event.id === state.event);
  const activeSessions = city?.assets.filter(asset => asset.kind === 'session' && asset.active) ?? [];
  const observedRuns = snapshot?.window.intervals.filter(run => run.start <= cursor) ?? [];
  const observedEvents = snapshot?.window.events.filter(event => event.at !== null && event.at <= cursor) ?? [];
  const hosts = unique(observedRuns.map(run => run.host));
  const personas = unique(observedRuns.map(run => run.persona));
  const runtimes = unique(observedRuns.map(run => run.runtime));
  const tickets = unique([...observedRuns.map(run => run.ticket), ...observedEvents.map(event => event.ticket)]);
  const models = unique(observedEvents.map(event => event.usage?.model));
  const seek = (next: number) => { setPlay(0); update({ cursor: next, event: undefined }, true); };
  const chooseDemo = () => { setPlay(0); update({ from: demoWindow.from, to: demoWindow.to, cursor: demoWindow.from + 2000, demo: '1', event: undefined, host: undefined, session: undefined, ticket: undefined, runtime: undefined, persona: undefined, model: undefined, origin: undefined, note: undefined }); };
  const openDetail = async () => {
    if (!selectedEvent || !snapshot) return;
    if (state.demo === '1') { setSelected({ data: { availability: 'synthetic fixture; no recorded source exists' } }); return; }
    detailRequest.current?.abort(); const abort = new AbortController(); detailRequest.current = abort;
    try { const data = await loadDetail(selectedEvent.id, snapshot.export, abort.signal); if (!abort.signal.aborted) setSelected({ data: data.detail }); }
    catch (reason) { if (!abort.signal.aborted) setSelected({ error: String((reason as Error).message) }); }
  };
  const sources = Array.isArray(coverage?.sources) ? coverage.sources as Array<Record<string, unknown>> : [];

  return <main className="company-city">
    <header className="city-topbar">
      <div className="city-brand"><span className="city-door" aria-hidden="true">⌑</span><div><h1>Company City</h1><p>Recorded agent activity, replayed from source evidence</p></div></div>
      <div className="city-top-actions">
        <span className="city-live-state"><i /> REPLAY</span>
        <button className={control} onClick={() => { const to = Date.now(); setPlay(0); update({ from: to - 3600000, to, cursor: to - 1, demo: undefined, event: undefined }); }}>Last hour</button>
        <button className={control} onClick={() => { const to = Date.now(); setPlay(0); update({ from: to - 86400000, to, cursor: to - 1, demo: undefined, event: undefined }); }}>24 hours</button>
        <button className={`${control} city-demo-button`} onClick={chooseDemo}>Play demo</button>
        <details className="city-range"><summary className={control}>Custom range</summary><form onSubmit={event => {
          event.preventDefault(); const data = new FormData(event.currentTarget), from = new Date(String(data.get('from'))).getTime(), to = new Date(String(data.get('to'))).getTime();
          if (Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to > from && to - from <= 86_400_000) { setPlay(0); update({ from, to, cursor: from, demo: undefined, event: undefined }); }
          else setError('Choose a valid local-time range of at most 24 hours.');
        }}><label>From local<input key={`range-from-${state.from}`} aria-label="Range start" type="datetime-local" name="from" defaultValue={localInput(state.from)} /></label><label>To local<input key={`range-to-${state.to}`} aria-label="Range end" type="datetime-local" name="to" defaultValue={localInput(state.to)} /></label><button className={control}>Load range</button></form></details>
      </div>
    </header>
    {state.demo === '1' && <div className="city-demo-banner" role="status">SYNTHETIC CITY · fixture events only · no production coverage claim</div>}

    <section className="city-body" aria-label="Company activity city">
      <aside className="city-rail city-filters" aria-label="Activity filters">
        <div className="city-section-head"><span>VIEW</span><button className="city-quiet" onClick={() => update({ host: undefined, persona: undefined, runtime: undefined, ticket: undefined, model: undefined, origin: undefined })}>Reset</button></div>
        <label>Machine<select className={control} value={state.host ?? ''} onChange={event => update({ host: event.target.value || undefined })}><option value="">All machines</option>{hosts.map(host => <option key={host}>{host}</option>)}</select></label>
        <label>Agent<select className={control} value={state.persona ?? ''} onChange={event => update({ persona: event.target.value || undefined })}><option value="">All agents</option>{personas.map(persona => <option key={persona}>{persona}</option>)}</select></label>
        <label>Runtime<select className={control} value={state.runtime ?? ''} onChange={event => update({ runtime: event.target.value || undefined })}><option value="">All runtimes</option>{runtimes.map(runtime => <option key={runtime}>{runtime}</option>)}</select></label>
        <label>Ticket<select className={control} value={state.ticket ?? ''} onChange={event => update({ ticket: event.target.value || undefined })}><option value="">All tickets</option>{tickets.map(ticket => <option key={ticket}>{ticket}</option>)}</select></label>
        <label>Model<select className={control} value={state.model ?? ''} onChange={event => update({ model: event.target.value || undefined })}><option value="">All models</option>{models.map(model => <option key={model}>{model}</option>)}</select></label>
        <label>Origin<select className={control} value={state.origin ?? ''} onChange={event => update({ origin: event.target.value || undefined })}><option value="">All origins</option>{(['agent', 'human', 'automation', 'unknown'] as const).map(origin => <option key={origin} value={origin}>{origin}</option>)}</select></label>
        <div className="city-section-head city-margin-top"><span>REPLAY + BOARD</span></div>
        <div className="city-stat-grid">
          <div><strong>{city?.active ?? '—'}</strong><small>active runs</small></div>
          <div><strong>{city?.sessions ?? '—'}</strong><small>seen runs</small></div>
          <div><strong>{city?.machines ?? '—'}</strong><small>machines</small></div>
          <div><strong>{city?.tickets ?? '—'}</strong><small>Kanban cards</small></div>
        </div>
        <div className="city-section-head city-margin-top"><span>SOURCES</span></div>
        {coverage ? <div className="city-source-list">
          {coverage.error ? <p className="city-alert" role="status">Coverage unavailable: {String(coverage.error)}</p> : sources.length ? sources.map((source, index) => <div className="city-source" key={`${String(source.source)}-${index}`}><span className={`city-source-dot ${String(source.status).includes('authorized') ? 'is-ok' : ''}`} /><span>{String(source.source ?? 'source')}</span><small>{String(source.status ?? 'unknown')}</small></div>) : <div className="city-source"><span className="city-source-dot" /><span>{coverage.synthetic ? 'fixture' : 'coverage'}</span><small>{coverage.synthetic ? 'demo' : 'unknown'}</small></div>}
        </div> : <p className="city-muted">Checking source coverage…</p>}
        <div className="city-source"><span className={`city-source-dot ${boardStatus.startsWith('current') ? 'is-ok' : ''}`} /><span>Kanban board</span><small>{boardStatus}</small></div>
        {boardStatus.startsWith('current') && <Link className="city-source-link" to="/board">Open Kanban board ↗</Link>}
        <p className="city-footnote">The scene shows recorded runs. It does not infer a process is live from a historical interval.</p>
      </aside>

      <section className="city-main" aria-label="3D company city">
        <div className="city-stage-head"><div><span className="city-eyebrow">ACTIVITY WORLD</span><h2>{state.host || 'All machines'} <span>·</span> {displayTime(cursor, tz)}</h2></div><div className="city-stage-nav"><Link to={replayHref('map', state)}>Brain Map activity ↗</Link><button className={control} onClick={() => setParams(previous => { const next = new URLSearchParams(previous); next.set('event', ''); next.delete('event'); return next; })}>Clear selection</button></div></div>
        {error && <p className="city-alert" role="alert">Activity unavailable: {error}. Narrow the time range or check the source module.</p>}
        {!snapshot && !error && <div className="city-loading" role="status">Reading the selected evidence window…</div>}
        {snapshot && city && <>
          <div className="city-canvas-panel">
            <Suspense fallback={<div className="city-loading">Loading 3D city renderer…</div>}><CityCanvas assets={city.assets} connections={city.connections} selected={state.event} onSelect={id => update({ event: id })} /></Suspense>
            {!city.assets.length && <div className="city-empty"><b>No agent activity at this cursor</b><span>Choose a time with recorded runs, or open the synthetic demo.</span></div>}
            <div className="city-map-legend"><span><i className="legend-agent" />Agent</span><span><i className="legend-machine" />Machine</span><span><i className="legend-session" />Session</span><span><i className="legend-ticket" />Kanban</span><span><i className="legend-folder" />Folder</span><span><i className="legend-event" />Event</span></div>
          </div>
          <div className="city-timeline" aria-label="Replay controls">
            <div className="city-play-controls">
              <button aria-label="Previous event" className="city-icon-button" onClick={() => seek(stepCursor(snapshot.window, cursor, -1))}>|‹</button>
              <button aria-label={play === -1 ? 'Pause reverse replay' : 'Reverse replay'} className="city-icon-button" onClick={() => setPlay(play === -1 ? 0 : -1)}>{play === -1 ? '❚❚' : '◂'}</button>
              <button aria-label={play === 1 ? 'Pause replay' : 'Play replay'} className="city-play-button" onClick={() => setPlay(play === 1 ? 0 : 1)}>{play === 1 ? 'Ⅱ' : '▶'}</button>
              <button aria-label="Next event" className="city-icon-button" onClick={() => seek(stepCursor(snapshot.window, cursor, 1))}>›|</button>
            </div>
            <label className="city-scrubber"><span>{displayTime(snapshot.window.from, tz)}</span><input aria-label="Replay cursor" type="range" min={snapshot.window.from} max={snapshot.window.to - 1} step="1" value={cursor} onChange={event => seek(Number(event.target.value))} /><span>{displayTime(snapshot.window.to, tz)}</span></label>
            <div className="city-time-readout"><b>{displayTime(cursor, tz)}</b><span>{city.events.length} events · {activeSessions.length} active runs</span></div>
          </div>
          {(city.omittedRuns > 0 || city.omittedEvents > 0 || city.omittedTickets > 0) && <p className="city-omission">Scene detail capped for browser performance: {city.omittedRuns ? `${city.omittedRuns} sessions` : ''}{city.omittedRuns && city.omittedEvents ? ' · ' : ''}{city.omittedEvents ? `${city.omittedEvents} event markers` : ''}{city.omittedTickets ? ` · ${city.omittedTickets} Kanban cards` : ''} remain available in their source views.</p>}
        </>}
      </section>

      <aside className="city-rail city-inspector" aria-label="Activity inspector">
        <div className="city-section-head"><span>INSPECTOR</span><span className="city-inspector-mark">◫</span></div>
        {selectedAsset || selectedEvent ? <>
          <div className={`city-inspector-icon kind-${selectedAsset?.kind ?? 'event'}`}>{selectedAsset ? assetGlyph(selectedAsset) : '·'}</div>
          <div className="city-inspector-kicker">{(selectedAsset?.kind ?? 'event').toUpperCase()}</div>
          <h2 className="city-inspector-title">{selectedAsset?.label ?? selectedEvent?.tool ?? selectedEvent?.kind}</h2>
          {selectedAsset?.status && <p className="city-status-pill">{selectedAsset.status}</p>}
          {selectedAsset?.persona && <dl className="city-details"><dt>Agent</dt><dd>{selectedAsset.persona}</dd></dl>}
          {selectedAsset?.host && <dl className="city-details"><dt>Machine</dt><dd>{selectedAsset.host}</dd></dl>}
          {selectedAsset?.runtime && <dl className="city-details"><dt>Runtime</dt><dd>{selectedAsset.runtime}</dd></dl>}
          {selectedAsset?.model && <dl className="city-details"><dt>Model</dt><dd>{selectedAsset.model}</dd></dl>}
          {selectedAsset?.kind === 'session' && <dl className="city-details"><dt>Provider</dt><dd>Not recorded in this replay source</dd></dl>}
          {selectedAsset?.kind === 'ticket' && <Link className="city-source-link" to={`/board/${encodeURIComponent(selectedAsset.id.slice('ticket:'.length))}`}>Open Kanban card ↗</Link>}
          {selectedAsset?.startedAt && <dl className="city-details"><dt>Started</dt><dd>{displayTime(selectedAsset.startedAt, tz)}</dd></dl>}
          {selectedAsset?.endedAt && <dl className="city-details"><dt>Ended</dt><dd>{displayTime(selectedAsset.endedAt, tz)}</dd></dl>}
          {selectedEvent && city && <EventInspector event={selectedEvent} state={city.state} onVerify={() => void openDetail()} detail={selected} demo={state.demo === '1'} />}
          {!selectedEvent && selectedAsset?.kind === 'ticket' && <p className="city-muted">This is a current Kanban snapshot. Its lane does not change when you move the historical replay cursor.</p>}
          {!selectedEvent && (selectedAsset?.kind === 'folder' || selectedAsset?.kind === 'file') && <p className="city-muted">This path comes from a structured recorded file operation. It shows an attempt, not confirmed changed bytes or a complete filesystem snapshot.</p>}
          {!selectedEvent && selectedAsset && !['ticket', 'folder', 'file'].includes(selectedAsset.kind) && <p className="city-muted">This landmark groups recorded activity. Select an event marker or activity row to inspect its source evidence.</p>}
        </> : <div className="city-inspector-empty"><span>⌖</span><b>Select an asset</b><p>Pick a building, session, ticket or activity marker in the city to see its recorded identity and source.</p></div>}
      </aside>
    </section>

    <section className="city-lower" aria-label="Activity and assets">
      <div className="city-lower-head"><div><span className="city-eyebrow">RECORDED ACTIVITY</span><h2>At this point in the workday</h2></div><span>{city?.events.length ?? 0} events before cursor</span></div>
      <div className="city-activity-strip">
        {city?.events.slice(-12).reverse().map(event => <button key={event.id} className={`city-activity-card ${state.event === event.id ? 'is-selected' : ''}`} onClick={() => update({ event: event.id })}>
          <span className="city-activity-glyph" style={{ color: originStyle(event.actor.kind).color }}>{event.kind === 'tool_call' ? '↗' : event.kind === 'tool_result' ? '✓' : event.actor.kind === 'human' ? '◆' : '·'}</span>
          <span className="city-activity-copy"><b>{event.tool ?? event.kind}</b><small>{event.actor.sender ?? event.actor.kind}{event.context?.host ? ` · ${event.context.host}` : ''}</small></span>
          <time>{event.at === null ? 'untimed' : displayTime(event.at, tz).split(' ').at(-1)}</time>
        </button>)}
        {!city?.events.length && <p className="city-muted city-no-activity">No timestamped events have reached this cursor.</p>}
      </div>
      {city && <details className="city-asset-index"><summary>Accessible asset index <span>{city.assets.length} assets</span></summary><div className="city-asset-list">
        {city.assets.map(asset => <button key={asset.id} onClick={() => update({ event: asset.id })} aria-pressed={state.event === asset.id}><span>{assetGlyph(asset)}</span><b>{asset.label}</b><small>{asset.kind}{asset.active ? ' · active' : ''}</small></button>)}
      </div></details>}
    </section>
    <footer className="city-footer"><span>Evidence window: {new Date(state.from).toISOString()} → {new Date(state.to).toISOString()}</span><span>{state.demo === '1' ? 'Synthetic fixture' : 'Owner-authorized source snapshot'} · historical completeness may be unknown</span></footer>
  </main>;
}

function EventInspector({ event, state, onVerify, detail, demo }: { event: EvidenceEvent; state: ReturnType<typeof cityAt>['state']; onVerify: () => void; detail?: DetailState; demo: boolean }) {
  const outcome = event.occurrence ? state.tools[event.occurrence] : event.parent ? state.tools[event.parent] : undefined;
  return <div className="city-event-evidence">
    <div className="city-detail-rule" />
    <div className="city-section-head"><span>EVENT EVIDENCE</span><span className="city-origin-chip">{originStyle(event.actor.kind).glyph}</span></div>
    <dl className="city-details"><dt>Time</dt><dd>{event.at === null ? 'Untimed' : new Date(event.at).toISOString()}</dd></dl>
    <dl className="city-details"><dt>Actor proof</dt><dd>{event.actor.evidence}</dd></dl>
    <dl className="city-details"><dt>Runtime</dt><dd>{event.context?.runtime ?? 'Unknown'}</dd></dl>
    {event.usage && <dl className="city-details"><dt>Model</dt><dd>{event.usage.model} · {event.usage.input + event.usage.output} tokens</dd></dl>}
    {event.target && <dl className="city-details"><dt>File evidence</dt><dd>{event.target.operation} attempt · {event.target.vaultPath ?? event.target.path}</dd></dl>}
    {outcome && <dl className="city-details"><dt>Outcome at cursor</dt><dd>{outcome}</dd></dl>}
    <dl className="city-details"><dt>Source</dt><dd>{event.source.table}:{event.source.id} · {event.source.part}</dd></dl>
    {event.thinking && <p className="city-muted">Reasoning content is not reconstructed. Source availability: {event.thinking}.</p>}
    {event.source.table === 'archive_messages' && event.context && <Link className="city-source-link" to={eventLink(event) ?? '#'}>Open recorded session part ↗</Link>}
    <button className="city-verify-button" onClick={onVerify}>Verify source detail</button>
    {demo && <p className="city-muted">Synthetic fixture only. No source record exists.</p>}
    {detail?.error && <p className="city-alert" role="alert">{detail.error}</p>}
    {detail?.data && <div className="city-verified"><b>Source check: {detail.data.availability ?? detail.data.thinking?.availability ?? 'visible'}</b>
      {detail.data.thinking?.summary && <p>{detail.data.thinking.summary}</p>}
      {detail.data.content && <pre>{detail.data.content}</pre>}
    </div>}
  </div>;
}
