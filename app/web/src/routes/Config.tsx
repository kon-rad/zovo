import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

type FileItem = { id: string; path: string };
export type Snapshot = { text: string; revision: string };

export async function request<T>(id = '', body?: Snapshot): Promise<T> {
  const response = await fetch('/api/config-files/' + id, {
    method: body ? 'PUT' : 'GET',
    headers: { 'X-Zovo-Editor': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.ok) return response.json();
  throw new Error(response.status === 409 ? 'File changed on disk. Copy your edits before reloading.'
    : response.status === 404 ? 'This file is not installed in this vault.'
    : response.status === 403 ? 'Protected or unreadable file. Review it on disk.'
    : response.status === 400 ? 'Check the settings, file size and protected fields.'
    : 'Could not access the configuration. Check your connection and permissions.');
}

export default function Config() {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [id, setId] = useState('');
  const [saved, setSaved] = useState<Snapshot>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const dirty = !!saved && text !== saved.text;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    request<FileItem[]>().then(items => {
      setFiles(items);
      if (items[0]) void load(items[0].id);
    }).catch(error => setMessage(error.message));
  }, []);
  async function load(name: string) {
    if (dirty && !window.confirm('Discard unsaved changes?')) return;
    setBusy(true); setId(name); setSaved(undefined); setMessage(''); setText('');
    try {
      const data = await request<Snapshot>(name);
      setSaved(data); setText(data.text);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!saved) return;
    try { JSON.parse(text); } catch { setMessage('Fix the JSON syntax before saving.'); return; }
    setBusy(true);
    try {
      setSaved(await request<Snapshot>(id, { text, revision: saved.revision }));
      setMessage('Saved. Restart the affected service to load cached settings.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="zovo-settings">
    <Link to="/settings">← Settings</Link>
    <h1 className="workspace-title">Config</h1>
    <p>Edits apply to this vault. Keep secrets in the environment.</p>
    <label>Configuration file
      <select className="block w-full appearance-control" value={id} disabled={busy}
        onChange={event => void load(event.target.value)}>
        {files.map(file => <option key={file.id} value={file.id}>{file.path}</option>)}
      </select>
    </label>
    {saved && <textarea aria-label="JSON editor" className="w-full rounded border p-3 font-mono text-sm"
      rows={18} spellCheck={false} value={text} disabled={busy}
      onChange={event => { setText(event.target.value); setMessage(''); }} />}
    <div className="flex items-center gap-3">
      <button className="appearance-control appearance-primary" disabled={!dirty || busy} onClick={save}>Save changes</button>
      <button className="appearance-control" disabled={!id || busy} onClick={() => void load(id)}>Reload</button>
      {dirty && <span>Unsaved changes</span>}
    </div>
    <p role="status">{busy ? 'Working…' : message}</p>
  </div>;
}
