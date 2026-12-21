import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { settingsReport } from './settings.js';
import { settingsPath } from './settings-file.js';

const revision = (text: string) => createHash('sha256').update(text).digest('hex');
const limit = 256 * 1024;

function parse(text: string) {
  const value = JSON.parse(text, (key, v) => {
    if (/^(?:__proto__|constructor|prototype|authorization|headers|password|privateKey|apiKey|accessToken|refreshToken|secret|token)$/i.test(key.replace(/[-_]/g, '')))
      throw new Error('Protected field');
    return v;
  });
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
  return value;
}

export function configEditor(root: string) {
  const router = Router();
  const files = new Map([
    ['secondbrain.json', relative(root, settingsPath(root))],
    ['zen.json', 'zen.json'],
    ['org.json', '.agents/org.json'],
    ...['card-tier', 'run-outcome', 'wake-gate'].map(name =>
      [name + '.json', '.agents/classify/' + name + '.json'] as const),
  ]);
  // A settings override must never turn this into a general file reader.
  if (files.get('secondbrain.json') !== 'secondbrain.json') files.delete('secondbrain.json');
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('X-Zovo-Editor') !== '1' || (req.get('Sec-Fetch-Site') ?? 'same-origin') !== 'same-origin')
      return res.sendStatus(403);
    next();
  });
  router.get('/', (_req, res) => res.json([...files].map(([id, path]) => ({ id, path }))));
  router.all('/:id', (req, res) => {
    const path = files.get(req.params.id);
    if (!path) return res.sendStatus(404);
    if (req.method !== 'GET' && req.method !== 'PUT') return res.sendStatus(405);
    try {
      const file = resolve(realpathSync(root), path);
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || realpathSync(file) !== file)
        return res.sendStatus(403);
      const text = readFileSync(file, 'utf8');
      try { parse(text); } catch { return res.sendStatus(403); }
      if (req.method === 'GET') return res.json({ text, revision: revision(text) });
      const next = req.body?.text;
      if (typeof next !== 'string' || Buffer.byteLength(next) > limit) return res.sendStatus(400);
      if (req.body.revision !== revision(text)) return res.sendStatus(409);
      try {
        const data = parse(next);
        if (path === 'secondbrain.json' && settingsReport(data).errors.length) return res.sendStatus(400);
        if (path.startsWith('.agents/classify/') && data.decision + '.json' !== req.params.id)
          return res.sendStatus(400);
      } catch { return res.sendStatus(400); }
      const temp = join(realpathSync(root), path + '.' + randomUUID());
      try {
        writeFileSync(temp, next, { flag: 'wx', mode: stat.mode & 0o777 });
        renameSync(temp, file);
      } finally {
        try { unlinkSync(temp); } catch { /* already renamed */ }
      }
      return res.json({ text: next, revision: revision(next) });
    } catch (error) {
      return res.sendStatus((error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500);
    }
  });
  return router;
}
