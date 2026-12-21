import { it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configEditor } from '../src/config-editor.js';

it('limits the editor to known files and rejects invalid and stale writes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'config-editor-'));
  try {
    const app = express().use(express.json()).use(configEditor(root));
    const api = request(app);
    const file = '/secondbrain.json';
    writeFileSync(join(root, file), '{}');
    symlinkSync(join(root, file), join(root, 'zen.json'));
    await api.get(file).expect(403);
    const get = (path: string) => api.get(path).set('X-Zovo-Editor', '1');
    await get('/.env').expect(404);
    await get('/zen.json').expect(403);
    const { revision } = (await get(file).expect(200)).body;
    const put = (text: string) => api.put(file).set('X-Zovo-Editor', '1').send({ text, revision });
    await put('[]').expect(400);
    await put('{"addons":false}').expect(400);
    await put('{"timezone":"UTC"}').expect(200);
    await put('{}').expect(409);
    expect((await get(file)).body.text).toContain('UTC');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
