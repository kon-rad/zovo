import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { ApiError } from '../lib/http.js';

type Source = { path: string; mtime: string };

export default function NoteAssignment({ path, mtime }: Source) {
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: 60_000 });
  const [source, setSource] = useState<Source>();
  const opener = useRef<HTMLButtonElement>(null);
  if (!meta.data?.modules?.includes('board') || !meta.data.modules.includes('org')) return null;
  return (
    <div className="mt-3">
      <button type="button" className="workspace-control text-sm" aria-expanded={!!source}
        hidden={!!source} ref={opener} onClick={() => setSource({ path, mtime })}>Assign to agent</button>
      {source && <AssignmentForm source={source} close={() => {
        setSource(undefined);
        requestAnimationFrame(() => opener.current?.focus());
      }} />}
    </div>
  );
}

function AssignmentForm({ source, close }: { source: Source; close: () => void }) {
  const qc = useQueryClient();
  const chart = useQuery({ queryKey: ['org', 'chart'], queryFn: api.orgChart, staleTime: 60_000 });
  const agents = (chart.data?.agents ?? []).filter((a) => a.runtime !== 'human');
  const [requestKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, '0')).join(''));
  const [title, setTitle] = useState('');
  const [result, setResult] = useState('');
  const [assignee, setAssignee] = useState('');
  const valid = title.trim() && result.trim() && agents.some((agent) => agent.name === assignee);
  const create = useMutation({
    retry: false,
    mutationFn: async () => {
      const latest = await api.file(source.path);
      if (latest.file.mtime !== source.mtime) {
        qc.setQueryData(['file', source.path], latest);
        throw new Error('This note changed. Close the form and review the latest version before assigning.');
      }
      return api.boardCreate({
        requestKey, title: title.trim(), assignee,
        body: 'Source note: [[' + source.path + ']]\n\nExpected result: ' + result.trim(),
      });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['board'] }); },
  });

  const retryable = create.isError && (create.error instanceof TypeError ||
    create.error instanceof ApiError && create.error.status >= 500);
  if (create.isSuccess) return (
    <div role="status" className="note-assignment flex flex-wrap items-center gap-3">
      Assigned to {assignee}
      <Link className="text-[var(--accent)] underline" to={'/board/' + create.data.card.id}>Open card</Link>
      <button className="workspace-control ml-auto" type="button" onClick={close}>Done</button>
    </div>
  );
  return (
    <form className="note-assignment" aria-label="Assign to agent" onSubmit={(event) => {
      event.preventDefault();
      if (valid && (create.isIdle || retryable)) create.mutate();
    }}>
      <fieldset disabled={create.isPending} className="grid min-w-0 gap-3">
        <legend className="mb-1 text-base font-semibold">Assign to agent</legend>
        <p className="text-[var(--ink-dim)]">The board card will include this link and the details below.</p>
        <p className="font-mono text-xs">{source.path}</p>
        <label>Task<input readOnly={retryable} autoFocus required className="workspace-field" value={title} maxLength={200}
          placeholder="What needs doing?" onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Expected result<textarea readOnly={retryable} maxLength={Math.max(0, 5950 - source.path.length)} required className="workspace-field" rows={2}
          placeholder="Describe the output and where to put it" value={result} onChange={(e) => setResult(e.target.value)} /></label>
        <label>Agent<select disabled={retryable} aria-label="Agent" required className="workspace-field" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">{chart.isPending ? 'Loading agents…' : 'Choose an agent'}</option>
          {agents.map((a) => <option key={a.name} value={a.name}>{a.name} · {a.role}</option>)}
        </select></label>
        {chart.isError && <p role="alert">Could not load agents. <button type="button" className="underline" onClick={() => void chart.refetch()}>Retry</button></p>}
        {chart.isSuccess && !agents.length && <Link to="/org/chart" className="underline">No agents available. View Org</Link>}
        {create.isError && <p role="alert" className="text-[var(--warn)]">{create.error.message} <Link className="underline" to="/board">Check Board</Link></p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="workspace-control" onClick={close}>{create.isError ? 'Close' : 'Cancel'}</button>
          <button type="submit" className="workspace-control workspace-primary" disabled={!valid || !(create.isIdle || retryable)}>
            {create.isPending ? 'Assigning…' : retryable ? 'Retry assignment' : 'Assign to ' + (assignee || 'agent')}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
