import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { AppMeta } from '../lib/api.js';
import { currentItem, itemKey, type NavItem } from './NavMenu.js';
import './shell.css';

type Sections = [string, NavItem[]][];

export function workspaceSections(
  modules: ReadonlySet<string>,
  meta: Pick<AppMeta, 'nav' | 'devLogPath' | 'docsPath'> | undefined,
  openChat: () => void,
): Sections {
  const company: NavItem[] = [];
  if (modules.has('board')) company.push({ to: '/board', label: 'Board' });
  if (modules.has('org')) company.push({ to: '/org', label: 'Org' });
  company.push({ to: '/', label: 'Knowledge Base', end: true, also: ['/file/*', '/search'] });
  if (modules.has('usage')) company.push({ to: '/usage', label: 'Usage & Sessions' });
  if (modules.has('map')) company.push({ to: '/map', label: 'Brain Map' });

  const knowledge: NavItem[] = [];
  const tools: NavItem[] = [];
  const manage: NavItem[] = [
    { to: '/settings/plugins', label: 'Plugins' },
    { to: '/settings', label: 'Settings', also: ['/config'] },
  ];
  const listed = new Set(company.map(i => i.to));
  for (const { path, label } of meta?.nav ?? []) {
    if (listed.has(path)) continue;
    listed.add(path);
    const group = path === '/memory' ? knowledge : path === '/hosts' ? manage : tools;
    group.push({ to: path, label });
  }
  if (modules.has('chat')) knowledge.push({ label: 'Ask your second brain', onSelect: openChat });
  knowledge.push({ to: '/vector-search', label: 'Vector Search' });
  if (meta?.docsPath) knowledge.push({ to: '/file/' + meta.docsPath, label: 'Docs' });
  if (meta?.devLogPath) knowledge.push({ to: '/file/' + meta.devLogPath, label: 'Devlog' });
  manage.push({ to: '/sources', label: 'Sources' }, { to: '/database', label: 'Database' });
  const groups: Sections = [['Workspace', company], ['Knowledge', knowledge], ['Tools', tools], ['Manage', manage]];
  return groups.filter(([, items]) => items.length);
}

const icons: Record<string, string> = {
  '/board': 'M3 4h18v16H3zM9 4v16M15 4v16M6 8v4M12 8v8M18 8v2',
  '/org': 'M12 9v4M5 15v-2h14v2M9 3h6v6H9zM2 15h6v6H2zM16 15h6v6h-6z',
  '/': 'M12 6C9 4 6 4 2 4v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2v15',
  '/usage': 'M4 3v17h17M9 15v-5m5 5V5m5 10v-3',
  '/map': 'M8 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0M13 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 7l8 2M6 9l3 7m3 1 5-6',
  '/settings/plugins': 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7M17.5 14v7',
  '/settings': 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  '/vector-search': 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  '/database': 'M3 6a9 3.5 0 1 1 18 0 9 3.5 0 1 1-18 0v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  '/sources': 'M3 5h7l2 3h9v12H3zM3 10h18',
  '/hosts': 'M3 4h18v13H3zM8 21h8m-4-4v4',
  '/projects': 'M3 6h18v15H3zM8 6V3h8v3M3 11h18m-9-1v3',
  '/areas': 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  '/agents': 'M3 5h18v13H8l-5 4zM7 10h10M7 14h6',
  '/cron': 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
  '/memory': 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
};

export function WorkspaceIcon({ path }: { path: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" aria-hidden="true">
    <path d={icons[path] ?? 'M5 12h14m-6-6 6 6-6 6'} />
  </svg>;
}

export function WorkspaceNav({ sections }: { sections: Sections }) {
  const { pathname } = useLocation();
  const current = currentItem(sections, pathname);
  const compact = '(max-width: 70rem)';
  const [collapsed, setCollapsed] = useState(() => window.matchMedia?.(compact)?.matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(compact);
    const resize = () => setCollapsed(query.matches);
    query?.addEventListener?.('change', resize);
    return () => query?.removeEventListener?.('change', resize);
  }, []);
  const toggle = collapsed ? 'Expand navigation' : 'Collapse navigation';
  return (
    <nav aria-label="Workspace navigation" className="workspace-rail" data-collapsed={collapsed}>
      {sections.map(([label, items], index) => {
        if (collapsed && index > 0) return null;
        return <section key={label}>
          <div className="rail-heading">
            {!collapsed && <h2>{label}</h2>}
            {index === 0 && <button type="button" title={toggle} aria-label={toggle} aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>
              </svg>
            </button>}
          </div>
          {items.map(i => {
            if (i.onSelect) return null; // Chat is already in the desktop header.
            const content = <><WorkspaceIcon path={i.to ?? ''} />{!collapsed && <span>{i.label}</span>}</>;
            return <Link key={itemKey(i)} className="rail-link" to={i.to} aria-label={i.label} title={collapsed ? i.label : undefined}
                aria-current={i === current ? 'page' : undefined}>{content}</Link>;
          })}
        </section>;
      })}
      {collapsed && <button type="button" className="rail-link" title="Show all tools" aria-label="Show all tools"
        onClick={() => setCollapsed(false)}><span aria-hidden="true">•••</span></button>}
    </nav>
  );
}
