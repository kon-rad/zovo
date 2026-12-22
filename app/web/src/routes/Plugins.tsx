import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { request, type Snapshot } from './Config.js';
import { request as get } from '../lib/http.js';
import './plugins.css';

const catalog = {
  projects: { title: 'Projects & Areas', path: '/projects', summary: 'Track outcomes across teams and connect board cards to ongoing areas of work.',
    access: 'Reads vault notes and updates tracker records. Adds project reports, roadmap schedules and the projects and areas commands.' },
  ring: { title: 'Ring', path: '/ring', summary: 'Review wearable readings, sleep history and daily trends.',
    access: 'Reads stored wearable data. Adds the ring-pull command for machines with a configured source.' },
};
type Id = keyof typeof catalog;
type Status = { id: Id; active: boolean; installed: boolean; managed: boolean };

export function pluginSelection(text: string) {
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
    (data.addons !== undefined && (!Array.isArray(data.addons) || data.addons.some((v: unknown) => typeof v !== 'string'))))
    throw new Error('Check the addons list in Settings.');
  const ids = new Set<string>(data.addons ?? []);
  if (data.pluginFormat === undefined && data.projects) ids.add('projects');
  return { data, ids };
}

export default function Plugins() {
  const state = useQuery({ queryKey: ['official-plugins'], queryFn: () => get<Status[]>('/official-plugins'), retry: false });
  const file = useQuery({ queryKey: ['plugin-settings'], queryFn: async () => { const value = await request<Snapshot>('secondbrain.json'); pluginSelection(value.text); return value; }, retry: false, refetchOnWindowFocus: false });
  const [review, setReview] = useState<Id>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const selected = file.data && pluginSelection(file.data.text).ids;
  async function save(id: Id) {
    if (!file.data) return;
    setBusy(true);
    try {
      const { data, ids } = pluginSelection(file.data.text);
      if (ids.has(id)) ids.delete(id); else ids.add(id);
      const text = JSON.stringify({ ...data, pluginFormat: 1, addons: [...ids] }, null, 2) + '\n';
      await request('secondbrain.json', { text, revision: file.data.revision });
      await file.refetch();
      setReview(undefined);
      setNotice('Selection saved. Rebuild and restart Zovo to apply it.');
    } catch (err) { setNotice(err instanceof Error ? err.message : 'Save failed. Reload to try again.'); }
    finally { setBusy(false); }
  }
  return <section className="plugin-settings">
    <Link to="/settings">← Settings</Link>
    <h1 className="workspace-title">Plugins</h1>
    <p>Choose which tools to add to this workspace. Everyone sharing the vault uses the same selection.</p>
    {state.isPending && <p role="status">Checking installed plugins…</p>}
    {state.isError && <p role="alert">Unable to load plugin status. <button onClick={() => void state.refetch()}>Try again</button></p>}
    {file.isError && <p role="alert">Vault settings are unavailable. <Link to="/config">Check configuration</Link></p>}
    {notice && <p role="status">{notice}</p>}
    {state.data?.map(({ id, active, managed, installed }) => {
      const item = catalog[id];
      const wanted = selected?.has(id) ?? active;
      const pending = !managed && wanted !== active;
      return <article key={id}>
        <div><h2>{item.title}</h2><span>{managed ? 'Managed by host' : pending ? (wanted ? 'Enable pending' : 'Disable pending') : active ? 'Active' : installed ? 'Installed' : 'Available'}</span></div>
        <p>{item.summary}</p>
        <div>{active && <Link to={item.path}>Open {item.title}</Link>}
          {!managed && <button disabled={!selected || busy} aria-expanded={review === id}
            onClick={() => setReview(review === id ? undefined : id)}>{review === id ? 'Cancel' : pending ? 'Review change' : wanted ? 'Disable…' : 'Enable…'}</button>}</div>
        {review === id && <aside>
          <p>{item.access}</p>
          <p>{wanted ? 'Disabling keeps stored data.' : 'The build installs reviewed code from the Zovo plugins repository with server privileges.'} Changes take effect after a rebuild and restart.</p>
          <button className="apply" disabled={busy} onClick={() => void save(id)}>{wanted ? 'Save as disabled' : 'Save as enabled'}</button>
        </aside>}
      </article>;
    })}
    <details><summary>Apply changes</summary><p>On a managed server use the usual release process. For a local vault run this command from its root, then restart Zovo.</p>
      <code>npm --prefix .zovo/app run build</code>
      <p><a href="https://github.com/kon-rad/zovo-plugins">View plugin source</a> · <Link to="/config">Advanced configuration</Link></p>
    </details>
  </section>;
}
