import type { EvidenceEvent, ReplayWindow } from '@secondbrain/contracts/observatory';
import { originStyle, sceneAt, type Filters, type Origin } from './model.js';

export type CityKind = 'machine' | 'agent' | 'session' | 'ticket' | 'event' | 'folder' | 'file';
export interface CityAsset {
  id: string;
  label: string;
  kind: CityKind;
  x: number;
  z: number;
  active?: boolean;
  origin?: Origin;
  event?: EvidenceEvent;
  host?: string;
  persona?: string | null;
  runtime?: string;
  model?: string;
  status?: string;
  count?: number;
  startedAt?: number;
  endedAt?: number;
}
export interface CityConnection { from: string; to: string; kind: 'runs-on' | 'works-on' | 'touches' | 'dispatch' | 'contains' }
export interface CityTicket { id: string; title: string; status: string; priority: number; assignee: string | null; updated_at: string }
export interface CityScene {
  assets: CityAsset[];
  connections: CityConnection[];
  events: EvidenceEvent[];
  active: number;
  sessions: number;
  machines: number;
  tickets: number;
  state: ReturnType<typeof sceneAt>;
  omittedRuns: number;
  omittedEvents: number;
  omittedTickets: number;
}

function hash(value: string): number {
  let n = 2166136261;
  for (const char of value) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  return n >>> 0;
}
function position(value: string, spread: number): { x: number; z: number } {
  const h = hash(value);
  return { x: (h % 11 - 5) * spread, z: (Math.floor(h / 11) % 11 - 5) * spread };
}

/** Build a stable city from evidence visible at the replay cursor. Future sessions stay hidden. */
export function cityAt(window: ReplayWindow, cursor: number, filters: Filters, kanban?: CityTicket[]): CityScene {
  const replay = sceneAt(window, cursor, filters);
  const candidateRuns = window.intervals.filter(run => run.start <= cursor &&
    (!filters.host || run.host === filters.host) && (!filters.session || run.session === `archive:${filters.session}`) &&
    (!filters.ticket || run.ticket === filters.ticket) && (!filters.runtime || run.runtime === filters.runtime) &&
    (!filters.persona || run.persona === filters.persona));
  const modelByRun = new Map<string, string>();
  for (const event of replay.events) if (event.execution && event.usage) modelByRun.set(event.execution, event.usage.model);
  const visibleRuns = candidateRuns.filter(run => !filters.model || modelByRun.get(run.id) === filters.model);
  const assets = new Map<string, CityAsset>(), connections = new Map<string, CityConnection>();
  const add = (asset: CityAsset) => { if (!assets.has(asset.id)) assets.set(asset.id, asset); return assets.get(asset.id)!; };
  const link = (from: string, to: string, kind: CityConnection['kind']) => {
    if (assets.has(from) && assets.has(to)) connections.set(`${from}|${to}|${kind}`, { from, to, kind });
  };
  const activeIds = new Set(replay.active.map(run => run.id));
  const prioritizedRuns = [...visibleRuns.filter(run => activeIds.has(run.id)), ...visibleRuns.filter(run => !activeIds.has(run.id)).sort((a, b) => b.start - a.start)];
  const shownRuns = prioritizedRuns.slice(0, 50);
  const runIds = new Set(shownRuns.map(run => run.id));

  // Current board state is a separately labelled context layer; it is not replayed as historical state.
  const ticketLimit = 120;
  const statusLane = new Map<string, number>();
  const boardCards = kanban?.filter(ticket => !filters.ticket || ticket.id === filters.ticket) ?? [];
  const shownTickets = boardCards.slice(0, ticketLimit);
  for (const ticket of shownTickets) {
    const lane = statusLane.get(ticket.status) ?? 0;
    statusLane.set(ticket.status, lane + 1);
    const id = `ticket:${ticket.id}`;
    const x = (hash(ticket.status) % 7 - 3) * 112;
    const z = (lane % 20 - 9.5) * 28;
    add({ id, label: ticket.title, kind: 'ticket', x, z, status: `current board: ${ticket.status}`, persona: ticket.assignee,
      count: ticket.priority, startedAt: Date.parse(ticket.updated_at) });
  }

  for (const run of shownRuns) {
    const machineId = `machine:${run.host}`;
    const machinePos = position(machineId, 175);
    add({ id: machineId, label: run.host, kind: 'machine', ...machinePos, host: run.host });
    const persona = run.persona ?? 'unknown persona';
    const agentId = `agent:${run.host}:${run.runtime}:${persona}`;
    const angle = hash(agentId) / 4294967296 * Math.PI * 2;
    const agentPos = { x: machinePos.x + Math.cos(angle) * 72, z: machinePos.z + Math.sin(angle) * 72 };
    add({ id: agentId, label: persona, kind: 'agent', ...agentPos, host: run.host, persona: run.persona, runtime: run.runtime });
    const active = activeIds.has(run.id);
    const executionId = run.id;
    const runModel = modelByRun.get(run.id);
    const executionAngle = hash(run.id) / 4294967296 * Math.PI * 2;
    const executionPos = { x: agentPos.x + Math.cos(executionAngle) * 24, z: agentPos.z + Math.sin(executionAngle) * 24 };
    add({ id: executionId, label: `${run.runtime} · ${run.id.slice(-8)}`, kind: 'session', ...executionPos, active, host: run.host, persona: run.persona, runtime: run.runtime, model: runModel,
      startedAt: run.start, endedAt: active ? undefined : run.end, status: active ? 'active at cursor' : 'ended before cursor' });
    link(agentId, machineId, 'runs-on');
    link(executionId, agentId, 'runs-on');
    if (run.ticket) {
      const ticketId = `ticket:${run.ticket}`;
      const ticketPos = { x: machinePos.x + 92, z: machinePos.z + 15 };
      add({ id: ticketId, label: run.ticket, kind: 'ticket', ...ticketPos, status: replay.tickets[run.ticket] ?? 'state unknown' });
      link(executionId, ticketId, 'works-on');
    }
  }

  // Show only events at or before the cursor. Recent event objects make agent work visible;
  // older evidence remains available in the timeline and inspector without filling the scene.
  const visibleEvents = replay.events.filter(event => event.at !== null && cursor - event.at <= 10 * 60_000);
  const shownEvents = visibleEvents.slice(-80);
  const dispatchId = 'district:dispatch';
  if (shownEvents.some(event => !event.execution || !runIds.has(event.execution))) {
    add({ id: dispatchId, label: 'Dispatch', kind: 'machine', x: 0, z: 0, host: 'org' });
  }
  for (const event of shownEvents) {
    if (event.execution && !runIds.has(event.execution)) continue;
    const base = event.execution && runIds.has(event.execution) ? assets.get(event.execution) : assets.get(dispatchId);
    if (!base) continue;
    const eventId = event.id;
    const bump = hash(event.id) % 48 - 24;
    add({ id: eventId, label: `${event.kind}${event.tool ? ` · ${event.tool}` : ''}`, kind: 'event', x: base.x + bump, z: base.z + 18 + (hash(event.id + 'z') % 16), origin: event.actor.kind, event });
    link(eventId, base.id, event.execution ? 'touches' : 'dispatch');
    const target = event.target ?? (event.parent ? replay.events.find(item => item.id === event.parent)?.target : undefined);
    if (target) {
      const fileKey = target.vaultPath ?? target.path;
      const fileId = `file:${fileKey}`;
      const filePos = { x: base.x + 62, z: base.z + 20 + hash(fileKey) % 27 };
      add({ id: fileId, label: fileKey, kind: 'file', ...filePos, status: `${target.operation} attempt`, origin: event.actor.kind });
      link(eventId, fileId, 'touches');
      const parts = fileKey.split('/').filter(Boolean);
      let parentId = base.id;
      let path = fileKey.startsWith('/') ? '/' : '';
      for (const part of parts.slice(0, -1)) {
        path = path ? `${path.replace(/\/$/, '')}/${part}` : part;
        const folderId = `folder:${path}`;
        const folderPos = { x: base.x + 28 + hash(path) % 72, z: base.z - 38 + hash(`${path}:z`) % 72 };
        add({ id: folderId, label: part, kind: 'folder', ...folderPos, status: `observed path: ${path}` });
        link(parentId, folderId, 'contains');
        parentId = folderId;
      }
      link(parentId, fileId, 'contains');
    }
    if (event.ticket) {
      const ticketId = `ticket:${event.ticket}`;
      const p = position(ticketId, 175);
      add({ id: ticketId, label: event.ticket, kind: 'ticket', x: p.x + 92, z: p.z + 15, status: replay.tickets[event.ticket] ?? 'state unknown' });
      link(eventId, ticketId, 'works-on');
    }
  }
  const all = [...assets.values()];
  const machineCount = all.filter(asset => asset.kind === 'machine' && asset.id !== dispatchId).length;
  const ticketCount = all.filter(asset => asset.kind === 'ticket').length;
  return { assets: all, connections: [...connections.values()], events: replay.events, active: activeIds.size, sessions: visibleRuns.length, machines: machineCount,
    tickets: kanban ? kanban.length : ticketCount, state: replay,
    omittedRuns: Math.max(0, visibleRuns.length - shownRuns.length), omittedEvents: Math.max(0, replay.events.filter(event => event.at !== null).length - shownEvents.length), omittedTickets: Math.max(0, boardCards.length - shownTickets.length) };
}

export function assetColor(asset: CityAsset): string {
  if (asset.kind === 'machine') return asset.id === 'district:dispatch' ? '#9b83ee' : '#68738b';
  if (asset.kind === 'agent') return '#7779bd';
  if (asset.kind === 'session') return asset.active ? '#72d6bb' : '#646d7b';
  if (asset.kind === 'ticket') return '#e4b56b';
  if (asset.kind === 'folder') return '#9d8bd4';
  if (asset.kind === 'file') return '#71b8e5';
  return originStyle(asset.origin ?? 'unknown').color;
}
