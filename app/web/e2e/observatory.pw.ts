import { test, expect } from '@playwright/test';
import { demoWindow } from '../src/routes/observatory/demo.js';

test('Company City renders agents, Kanban, observed paths and replay controls', async ({ page }) => {
  page.on('pageerror', error => console.error('Company City page error:', error.stack ?? error.message));
  page.on('console', message => { if (message.type() === 'error') console.error('Company City console error:', message.text()); });
  const from = demoWindow.from, to = demoWindow.to;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const json = path === '/api/auth/me' ? { required: false, authenticated: true }
      : path === '/api/meta' ? { modules: ['usage', 'observatory'], nav: [{ section: 'Work', label: 'Company City', path: '/observatory' }], timezone: 'UTC', owner: 'owner', version: 'test' }
      : path === '/api/sources' ? { sources: [] }
      : path === '/api/sync' ? { installed: false }
      : path.startsWith('/api/usage/agent-sessions/') ? { session: { ...agentSessions.sessions[0], id: 12, host: 'lab', source: 'codex', external_id: 'demo-session', title: 'Synthetic recorded detail', display_title: 'Synthetic recorded detail', persona: null }, runs: [], next: null, steps: [{ id: 2, key: '2:call', step: 'tool_call', ts: new Date(from + 2000).toISOString(), text: 'Synthetic recorded tool input', length: 29, truncated: false, toolName: 'read_file', toolCallId: 'call', isError: null, subagent: null, call: null }] }
      : path === '/api/observatory/window' ? { window: demoWindow, total: demoWindow.events.length, next: null, export: 'fixture-export', diagnostics: { synthetic: true } }
      : path === '/api/observatory/coverage' ? { synthetic: true, historicalCompleteness: 'unknown' }
      : path.includes('/api/observatory/events/') ? { event: demoWindow.events.find(e => e.id === 'call'), detail: { availability: 'source-pointer', content: 'not-included' } }
      : {};
    await route.fulfill({ json });
  });
  await page.goto(`/observatory?demo=1&from=${from}&to=${to}&cursor=${from + 2000}&event=call`);
  await expect(page.getByRole('heading', { name: 'Company City' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/SYNTHETIC CITY/)).toBeVisible();
  await expect(page.getByText('synthetic fixture', { exact: true })).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.getByText('Accessible asset index').click();
  await expect(page.getByRole('button', { name: /builder/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Build the sample archive/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /demo\.ts/ })).toBeVisible();
  await page.getByRole('button', { name: /Build the sample archive/ }).click();
  await expect(page.getByText(/current Kanban snapshot/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Kanban card' })).toHaveAttribute('href', '/board/t_demo0001');
  await page.getByRole('button', { name: /src folder/ }).click();
  await expect(page.getByText(/structured recorded file operation/)).toBeVisible();
  await page.getByRole('button', { name: /read_file/ }).first().click();
  await expect(page.locator('.city-details').filter({ hasText: 'Outcome at cursor' })).toContainText('pending');
  await page.getByRole('button', { name: 'Next event', exact: true }).click();
  await page.getByRole('button', { name: /read_file/ }).first().click();
  await expect(page.locator('.city-details').filter({ hasText: 'Outcome at cursor' })).toContainText('success');
  await page.getByLabel('Replay cursor', { exact: true }).fill(String(from + 5000));
  await expect(page.getByText('5 events · 1 active runs')).toBeVisible();
  await page.getByLabel('Replay cursor', { exact: true }).fill(String(from + 7000));
  await page.getByRole('button', { name: /codex · parallel/ }).click();
  await expect(page.getByText(/ended before cursor/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Replay cursor', { exact: true })).toHaveValue(String(from + 7000));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('region', { name: 'Company activity city' })).toBeVisible();
  await page.screenshot({ path: 'e2e/test-results/company-city-mobile.png', fullPage: true });
});

test('current board snapshot stays separate from a recorded replay and links to source detail', async ({ page }) => {
  const from = demoWindow.from, to = demoWindow.to;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = path === '/api/auth/me' ? { required: false, authenticated: true }
      : path === '/api/meta' ? { modules: ['usage', 'observatory', 'board'], nav: [], timezone: 'UTC', owner: 'owner', version: 'test' }
      : path === '/api/sources' ? { sources: [] } : path === '/api/sync' ? { installed: false }
      : path === '/api/board/cards' ? { cards: [{ id: 't_a1b2c3d4', title: 'Review the city build', status: 'review', priority: 2, assignee: 'atlas', updated_at: new Date(from).toISOString() }] }
      : path === '/api/observatory/window' ? { window: demoWindow, total: demoWindow.events.length, next: null, export: 'fixture-export', diagnostics: { synthetic: true } }
      : path === '/api/observatory/coverage' ? { sources: [] }
      : path.includes('/api/observatory/events/') ? { event: demoWindow.events.find(e => e.id === 'call'), detail: { availability: 'source-pointer', content: 'Synthetic recorded source detail' } }
      : {};
    await route.fulfill({ json });
  });
  await page.goto(`/observatory?from=${from}&to=${to}&cursor=${from + 2000}&event=call`);
  await expect(page.getByText('current snapshot · 1 loaded')).toBeVisible({ timeout: 15000 });
  await page.getByText('Accessible asset index').click();
  await page.getByRole('button', { name: /Review the city build/ }).click();
  await expect(page.getByText(/current Kanban snapshot/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Kanban card' })).toHaveAttribute('href', '/board/t_a1b2c3d4');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await page.getByRole('button', { name: /read_file/ }).first().click();
  await page.getByRole('button', { name: 'Verify source detail' }).click();
  await expect(page.getByText('Synthetic recorded source detail')).toBeVisible();
});

// Coordinator-only rendered scenario. API fixtures do not establish source permissions or production coverage.
test('Brain Map exact note overlay, unresolved evidence and shared replay navigation', async ({ page }) => {
  const { mapGraph, mapWindow } = await import('../test/fixtures/observatoryMap.js');
  const from = mapWindow.from, to = mapWindow.to;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    const json = path === '/api/auth/me' ? { required: false, authenticated: true }
      : path === '/api/meta' ? { modules: ['usage', 'map', 'observatory'], nav: [], timezone: 'UTC', owner: 'owner', version: 'test' }
      : path === '/api/sources' ? { sources: [] }
      : path === '/api/sync' ? { installed: false }
      : path === '/api/map/graph' ? mapGraph
      : path === '/api/observatory/window' ? { window: mapWindow, total: mapWindow.events.length, next: null, export: 'map-fixture', diagnostics: { synthetic: true, historicalCompleteness: 'unknown' } }
      : {};
    if (path === '/api/map/graph' && url.searchParams.has('version')) expect(url.searchParams.get('version')).toBe('7');
    await route.fulfill({ json });
  });
  await page.goto(`/map?activity=1&from=${from}&to=${to}&cursor=${from + 2000}&event=read`);
  await expect(page.getByText(/Current topology is context only/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/Unresolved: missing, moved, deleted/)).toBeVisible();
  await expect(page.getByText(/Repository\/path target/)).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page).toHaveURL(/layout=7/);
  await page.getByRole('button', { name: 'Focus note Projects/demo.md', exact: true }).first().click();
  await page.waitForTimeout(1800);
  await page.locator('canvas').first().screenshot({ path: 'e2e/test-results/observatory-map-scene.png' });
  // Inspect the rendered read/write glyphs with preserved origin colors at the existing note, then save evidence.
  await page.screenshot({ path: 'e2e/test-results/observatory-map-overlay.png', fullPage: true });
  await page.getByLabel('Active executions').getByRole('button', { name: /run:lab:parallel/ }).click();
  await expect(page.getByLabel('Note activity').getByRole('button', { name: /▲ W write attempt/ })).toBeVisible();
  await expect(page.getByLabel('Note activity').getByRole('button', { name: /○ R read attempt/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Filter note Projects/demo.md', exact: true }).click();
  await expect(page.getByText('Note activity filter: Projects/demo.md', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Workspace replay', exact: true }).click();
  await expect(page).toHaveURL(/observatory\?/);
  await expect(page.getByLabel('Replay cursor', { exact: true })).toHaveValue(String(from + 2000));
  await expect(page).toHaveURL(/event=run%3Alab%3Aparallel/);
  await expect(page).toHaveURL(/note=Projects%2Fdemo.md/);
  const mapHref = await page.getByRole('link', { name: 'Brain Map replay', exact: true }).getAttribute('href');
  await page.goto(mapHref!);
  await expect(page.getByText(/Current topology is context only/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Replay cursor', { exact: true })).toHaveValue(String(from + 2000));
  await page.getByLabel('Replay cursor', { exact: true }).fill(String(from + 7000));
  await expect(page.getByText('No evidenced active executions at this cursor.')).toBeVisible();
  // Lose the actual WebGL context: the canvas must leave the layout, while HTML evidence survives.
  await page.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const extension = gl?.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('Context-loss extension unavailable');
    extension.loseContext();
  });
  await expect(page.getByText(/3D map unavailable/)).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.getByLabel('Note activity').getByRole('button').first()).toBeVisible();
  // Historical operation evidence may remain on the map; ended executions must not remain active.
  await expect(page.getByText(/Current topology is context only/)).toBeVisible();
});

test('Company City survives WebGL context loss and renderer remount', async ({ page }) => {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({ json: path === '/api/auth/me' ? { required: false, authenticated: true }
      : path === '/api/meta' ? { modules: ['usage', 'observatory'], nav: [], timezone: 'UTC', owner: 'owner', version: 'test' }
      : path === '/api/sources' ? { sources: [] } : path === '/api/sync' ? { installed: false } : {} });
  });
  const from = demoWindow.from;
  await page.goto(`/observatory?demo=1&from=${from}&to=${demoWindow.to}&cursor=${from + 2000}`);
  await expect(page.locator('canvas')).toBeVisible({ timeout: 15000 });
  await page.locator('canvas').first().evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    const extension = gl?.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('Context-loss extension unavailable');
    extension.loseContext();
  });
  await expect(page.getByText(/3D graphics are unavailable here/)).toBeVisible();
  await page.getByText('Accessible asset index').click();
  await expect(page.getByRole('button', { name: /Build the sample archive/ })).toBeVisible();
  await page.reload();
  await expect(page.locator('canvas')).toHaveCount(1, { timeout: 15000 });
  await expect(page.getByText(/SYNTHETIC CITY/)).toBeVisible();
});
