import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import NoteAssignment from '../src/components/NoteAssignment.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function submit(mtime: string, lostResponse = false) {
  const posts: unknown[] = [];
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    switch (new URL(input, 'http://x').pathname) {
      case '/api/meta': return Response.json({ modules: ['board', 'org'] });
      case '/api/org/chart': return Response.json({ agents: [{ name: 'sam', runtime: 'runner', role: 'Editor' }] });
      case '/api/file': return Response.json({ file: { mtime } });
      case '/api/board/cards':
        posts.push(JSON.parse(String(init?.body)));
        if (lostResponse && posts.length === 1) throw new TypeError('Connection lost');
        return Response.json({ card: { id: 't_abc' } });
      default: throw new Error('Unexpected request');
    }
  });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <NoteAssignment path="Notes/First run.md" mtime="saved" />
  </MemoryRouter></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Assign to agent' }));
  await screen.findByRole('option', { name: /sam/ });
  fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'sam' } });
  fireEvent.change(screen.getByLabelText('Task'), { target: { value: 'Check the guide' } });
  fireEvent.change(screen.getByLabelText('Expected result'), { target: { value: 'List missing steps' } });
  fireEvent.click(screen.getByRole('button', { name: 'Assign to sam' }));
  return posts;
}

it('creates one card with the saved note reference and opens its permalink', async () => {
  const posts = await submit('saved');
  expect((await screen.findByRole('link', { name: 'Open card' })).getAttribute('href')).toBe('/board/t_abc');
  expect(posts).toEqual([{ requestKey: expect.stringMatching(/^[0-9a-f]{32}$/), title: 'Check the guide', assignee: 'sam', body: 'Source note: [[Notes/First run.md]]\n\nExpected result: List missing steps' }]);
});

it('does not assign a note that changed while the form was open', async () => {
  const posts = await submit('newer');
  expect((await screen.findByRole('alert')).textContent).toContain('changed');
  expect(posts).toEqual([]);
});

it('reuses the exact assignment when retrying after a lost response', async () => {
  const posts = await submit('saved', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry assignment' }));
  await screen.findByRole('link', { name: 'Open card' });
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(posts[1]);
});
