import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspaceNav, workspaceSections } from '../src/components/WorkspaceNav.js';
import { currentItem } from '../src/components/NavMenu.js';

afterEach(cleanup);

describe('company workspace', () => {
  const sections = workspaceSections(new Set(['org', 'usage', 'board', 'map']), {
    nav: [
      { section: 'Work', label: 'Board', path: '/board' },
      { section: 'Work', label: 'Digest', path: '/addons/digest' },
      { section: 'Vault', label: 'Brain map', path: '/map' },
    ], docsPath: 'docs', devLogPath: null,
  }, () => {});

  it('keeps the five core links in order and preserves extensions without duplicates', () => {
    expect(sections[0]?.[1].map(i => i.label)).toEqual(['Board', 'Org', 'Knowledge Base', 'Usage & Sessions', 'Brain Map']);
    const links = sections.flatMap(([, items]) => items.map(i => i.to));
    expect(links).toContain('/addons/digest');
    expect(links).toContain('/settings/plugins');
    expect(links).not.toContain('/projects');
    expect(new Set(links).size).toBe(links.length);
    expect(currentItem(sections, '/file/docs/intro')?.label).toBe('Docs');
    expect(currentItem(sections, '/file/intro')?.label).toBe('Knowledge Base');
  });

  it('keeps the active session accessible when collapsed', () => {
    render(<MemoryRouter initialEntries={['/usage/session/host/id']}><WorkspaceNav sections={sections} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }));
    expect(screen.getByRole('link', { name: 'Usage & Sessions' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'Expand navigation' }));
    expect(screen.getByRole('link', { name: 'Digest' }).getAttribute('href')).toBe('/addons/digest');
  });
});
