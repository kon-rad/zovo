import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dock = fileURLToPath(new URL('../../../../addons/agent-dock/bin/agent-dock', import.meta.url));

type Ticket = { contract?: { evidence?: { delivery: { kind: string } } }; revision?: string; refreshRequired?: boolean; id: string; run: string; assignee: string; title: string; body: string | null;
  comments?: { id: number; author: string; body: string; created_at: string }[] };

// Pairing selects the worker. Agent Dock selects the local persona, runtime and model exactly as for a chat.
export async function runBoardTicket(origin: string, token: string, vault: string, signal: AbortSignal) {
  const env = { ...process.env };
  delete env.SECONDBRAIN_HOST_TOKEN;
  type Unsupported = { card: string; assignee: string; reason: string };
  async function request(body: object) {
    const res = await fetch(new URL('/api/nodes/board', origin), {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Board returned ' + res.status);
    return await res.json() as { ticket: Ticket | null; unsupported?: Unsupported };
  }
  const post = async (body: object) => (await request(body))?.ticket;
  async function poll() {
    const skip: string[] = [];
    let capability: { card: string; assignee: string; model: string } | undefined;
    // A challenge holds no lease. Recheck under the card lock on the next poll.
    while (!signal.aborted && skip.length < 64) {
      const response = await request(skip.length || capability ? { skip, capability } : {});
      if (!response?.unsupported) return response?.ticket;
      const { card, assignee, reason } = response.unsupported;
      if (capability?.card !== card) {
        const model = await promisify(execFile)('python3', [dock, 'board-model', assignee],
          { cwd: vault, env, signal, timeout: 5000, maxBuffer: 4096 }).then(r => r.stdout.trim(), () => '');
        if (model && model.length <= 200) {
          capability = { card, assignee, model };
          continue;
        }
      }
      console.error(`Board ${card}: ${reason}`);
      skip.push(card);
      capability = undefined;
    }
    return null;
  }
  const card = await poll().catch(error => { console.error('Board poll failed', error.message); return null; });
  if (!card || signal.aborted) return false;
  const lease = { id: card.id, run: card.run };
  if (card.refreshRequired) {
    await post({ ...lease, revision: card.revision, done: false,
      result: `BLOCKED: Refresh essential scope with zovo board show ${card.id} --json and reconcile before retrying.` });
    return true;
  }
  const child = spawn('python3', [dock, 'board-run'],
    { cwd: vault, env, detached: true, stdio: 'pipe' });
  let output = '';
  let prefix = '';
  let length = 0;
  let lost = false;
  const stop = () => {
    lost = true;
    if (child.pid && child.exitCode === null) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already exited */ }
    }
  };
  signal.addEventListener('abort', stop, { once: true });
  const timer = setInterval(() => {
    void post(lease).then(active => { if (!active) stop(); }).catch(stop);
  }, 30000);
  child.stdout.setEncoding('utf8').on('data', chunk => {
    if (prefix.length < 512) prefix = (prefix + chunk).slice(0,512);
    length += chunk.length;
    output = (output + chunk).slice(-4096);
  });
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify(card));
  const code = await new Promise<number | null>(resolve => {
    child.once('error', () => resolve(null));
    child.once('close', resolve);
  });
  clearInterval(timer);
  signal.removeEventListener('abort', stop);
  if (!lost) {
    const header = !!card.contract?.evidence && /^EVIDENCE ([a-f0-9]{40}|[a-f0-9]{64})\r?\n/.exec(prefix);
    const proof = header ? { sha: header[1] } : undefined;
    const offset = header ? header[0].length : 0;
    const prose = output.slice(Math.max(0, offset - (length - output.length))).slice(-4000);
    const oversized = card.contract?.evidence?.delivery.kind === 'draft' && length - offset > 4000;
    const done = code === 0 && !!prose.trim() && !/^BLOCKED/i.test(prefix.slice(offset).trim()) && !oversized;
    const result = oversized ? 'Draft exceeds 4000 characters' : prose.trim() || 'Agent Dock returned no response (exit ' + code + ')';
    await post({ ...lease, revision: card.revision, done, proof, result });
  }
  return true;
}
