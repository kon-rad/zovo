/** Compile reviewed first-party sources only. No package script runs during acquisition. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config } from '../server/src/config.js';
import pins from './official-plugins.json' with { type: 'json' };

const app = resolve(import.meta.dirname, '..');
const cache = join(app, '.plugin-cache');
const all = process.argv.includes('--all');
const enabled = Object.keys(pins.packages).filter(id => all || config.modules.has(id as 'projects' | 'ring'));
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function git(...args: string[]) {
  return execFileSync('git', ['--git-dir', cache, ...args], { timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
}
function acquire() {
  if (!existsSync(join(cache, 'HEAD'))) git('init', '--bare', '--quiet');
  if (!git('rev-parse', '--quiet', '--verify', pins.commit + '^{commit}').length) throw new Error('Missing plugin revision');
}
function write(path: string, content: Buffer | string) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + '.' + process.pid;
  writeFileSync(temp, content, { flag: 'wx' });
  renameSync(temp, path);
}
const updates = new Map<string, Buffer>();
const obsolete: string[] = [];
for (const [id, pkg] of Object.entries(pins.packages)) {
  for (const [file, hash] of Object.entries(pkg.files)) {
    const target = join(app, file);
    const exists = existsSync(target);
    if (exists && digest(readFileSync(target)) !== hash) {
      throw new Error('Source differs from the reviewed plugin. Preserve edits and remove before rebuilding: ' + file);
    }
    if (!enabled.includes(id)) {
      if (exists) obsolete.push(target);
      continue;
    }
    if (exists) continue;
    if (!updates.size) {
      try { acquire(); } catch {
        git('fetch', '--quiet', '--depth=1', '--no-tags', 'https://github.com/kon-rad/zovo-plugins.git', pins.commit);
      }
    }
    const data = git('show', pins.commit + ':' + id + '/' + file);
    if (digest(data) !== hash) throw new Error('Plugin checksum mismatch for ' + file);
    updates.set(target, data);
  }
}
for (const [path, content] of updates) write(path, content);
for (const path of obsolete) unlinkSync(path);
const server = ["import type { FeatureRoutes } from './features/types.js';",
  "export const installed: string[] = " + JSON.stringify(enabled) + ";"];
const pages = [];
for (const [id, route] of [['ring', 'addons/ring'], ['projects', 'features/projects']]) {
  server.push(enabled.includes(id)
    ? "export { routes as " + id + " } from './" + route + "/routes.js';"
    : "export const " + id + ": FeatureRoutes = () => { throw new Error('Rebuild with " + id + " enabled'); };");
  if (enabled.includes(id)) pages.push("import " + id + " from './" + id + "-routes.js';");
}
server.push(enabled.includes('projects')
  ? "export { recordFrontmatterChange } from './features/projects/service/history.js';"
  : "export const recordFrontmatterChange = async (..._args: unknown[]) => 0;");
pages.push("export const officialPages = { " + enabled.join(', ') + " };");
write(join(app, 'server/src/official.ts'), server.join('\n') + '\n');
write(join(app, 'web/src/official.tsx'), pages.join('\n') + '\n');
write(join(app, 'web/tsconfig.build.json'), JSON.stringify({
  extends: './tsconfig.json',
  exclude: enabled.includes('projects') ? [] : ['test/areas.test.tsx', 'test/projects.test.tsx'],
}));
console.log('First-party plugins:', enabled.join(', ') || 'none');
