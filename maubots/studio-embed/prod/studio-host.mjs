// The relay a host app's Node worker imports to run Reelcrew Studio's embed: it starts the installed
// `reelcrew studio embed`, matches the answers to the requests (JSON-RPC 2.0, one message per line), tells the host
// what state the embed is in and forwards its events. It needs no package: only Node's own modules.
//
//   import { start } from './studio-host.mjs'
//   const studio = start({ cli, node, env })        // all optional
//   studio.onEvent((event) => panel.post(`studio.event`, event))
//   const answer = await studio.call(`video.read`, { id, from: 0, length: 655360 })
//   const state = await studio.api('GET', '/api/state')          // { status, body }: the release routes of Studio
//   const piece = await studio.media('/library/thumb/img_1')     // { type, size, from, bytes (base64), done }
//   const sub = await studio.subscribe(projectId); …; await sub.close()   // `changed` arrives through onEvent
//   await studio.reveal(projectId, 'renders/final.mp4')          // shows the file in Finder or Explorer
// An `event` the embed posts is { project, event: 'changed' | 'show' | 'picked', data }.
//
// `state` is one of: starting, ready, mismatch (the CLI's embedApi is not this relay's, or it never said hello),
// cli_missing (no reelcrew to start), refused (the license gate or another error said no: `detail`), exited.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The embed protocol version this relay speaks; `studio embed`'s hello must say the same. */
export const EMBED_API = 1;

const isWindows = process.platform === 'win32';

/** The CLI to start: the installed one under the reelcrew home with its own Node, else `reelcrew` on the PATH. */
export function findCli(env = {}) {
  const home = env.REELCREW_HOME ?? process.env.REELCREW_HOME ?? join(homedir(), '.reelcrew');
  const entry = join(home, 'app', 'current', 'apps', 'cli', 'bin', 'reelcrew.js');
  if (!existsSync(entry)) return { command: 'reelcrew', args: [], shell: isWindows };
  const managed = join(home, 'runtime', 'node', ...(isWindows ? ['node.exe'] : ['bin', 'node']));
  // never process.execPath: a host's worker may be the host's own binary running as Node
  return { command: existsSync(managed) ? managed : 'node', args: [entry], shell: false };
}

/**
 * @param o.cli   path of the CLI entry (reelcrew.js) to run with `o.node`; default: findCli()
 * @param o.node  the Node to run it with (default: reelcrew's own runtime when installed, else `node` on the PATH)
 * @param o.env   variables added to the worker's own for the child (REELCREW_HOME, REELCREW_SKILLS_DIR, …)
 */
export function start({ cli, node, env = {}, timeoutMs = 25000 } = {}) {
  const found = cli ? { command: node ?? 'node', args: [cli], shell: false } : findCli(env);
  if (cli === undefined && node && found.args.length) found.command = node;
  const events = new Set();
  const pending = new Map();
  let nextId = 1;
  let child = null;
  let buffer = '';
  let junk = '';
  const self = { state: 'starting', hello: null, detail: null };
  let settle;
  const ready = new Promise((ok) => { settle = ok; });

  // the first verdict stands; a ready embed may still end
  const become = (state, detail = null) => {
    const from = self.state;
    if (from === 'starting' || (from === 'ready' && state === 'exited')) { self.state = state; if (detail) self.detail = detail; }
    settle(self);
  };
  const failAll = (error) => { for (const [id, p] of pending) { clearTimeout(p.timer); p.reject(error); pending.delete(id); } };

  function onMessage(msg) {
    if (msg === null || typeof msg !== 'object') return;
    if (msg.id !== undefined && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(Object.assign(new Error(msg.error.message), { code: msg.error.data?.code ?? 'studio.embed_error', rpc: msg.error.code, data: msg.error.data }));
      else p.resolve(msg.result);
    } else if (msg.method === 'hello') {
      self.hello = msg.params;
      if (msg.params?.embedApi === EMBED_API) become('ready');
      else become('mismatch', { reason: 'embed_api', cli: msg.params?.cli ?? null, embedApi: msg.params?.embedApi ?? null, expected: EMBED_API });
    } else if (msg.method === 'error') {
      become('refused', msg.params ?? { message: 'The embed refused to start.' });
    } else if (msg.method === 'event') {
      for (const fn of events) { try { fn(msg.params); } catch { /* a listener's fault is its own */ } }
    }
  }

  function onData(chunk) {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, at).replace(/\r$/, '');
      buffer = buffer.slice(at + 1);
      if (!line.trim()) continue;
      try { onMessage(JSON.parse(line)); } catch { junk = `${junk}${line}\n`.slice(0, 2000); } // text from a CLI that is not an embed
    }
  }

  try {
    child = spawn(found.command, [...found.args, 'studio', 'embed'], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: found.shell });
  } catch (err) {
    become('cli_missing', { reason: 'spawn', message: err.message });
  }
  if (child) {
    // a CLI that neither says hello nor ends (a gate waiting on a network that never answers) is not waited on for ever
    const helloTimer = setTimeout(() => {
      if (self.state !== 'starting') return;
      become('mismatch', { reason: 'no_hello', output: (junk || '').trim().slice(0, 500), timeoutMs });
      failAll(Object.assign(new Error('The embed did not say hello in time.'), { code: 'studio.embed_closed' }));
      try { child.kill('SIGTERM'); } catch { /* gone */ }
    }, timeoutMs);
    helloTimer.unref?.();
    ready.then(() => clearTimeout(helloTimer));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', onData);
    let errText = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d) => { errText = `${errText}${d}`.slice(-2000); });
    child.stdin.on('error', () => { /* the child ended: its exit says why */ });
    child.on('error', (err) => {
      become(err.code === 'ENOENT' ? 'cli_missing' : 'exited', { reason: err.code ?? 'spawn', message: err.message });
      failAll(Object.assign(new Error(`The embed could not start: ${err.message}`), { code: 'studio.embed_closed' }));
    });
    child.on('close', (code) => {
      if (buffer.trim()) onData('\n');
      // gone before it said hello: a CLI that has no `studio embed`, or text where JSON should be
      if (self.state === 'starting') become(code === 127 || code === 9009 ? 'cli_missing' : 'mismatch', { reason: 'no_hello', exit: code, output: (junk || errText).trim().slice(0, 500) });
      else become('exited', { exit: code });
      failAll(Object.assign(new Error(`The embed ended (exit ${code}).`), { code: 'studio.embed_closed' }));
    });
  }

  return Object.assign(self, {
    ready,
    /** Send a request; resolves with the result, rejects with { code } (the studio's code when the embed gave one). */
    async call(method, params = {}, { timeout = timeoutMs } = {}) {
      if (self.state === 'starting') await ready;
      if (self.state !== 'ready') throw Object.assign(new Error(`The embed is ${self.state}.`), { code: 'studio.embed_not_ready', state: self.state, detail: self.detail });
      return new Promise((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => { pending.delete(id); reject(Object.assign(new Error(`${method} timed out.`), { code: 'studio.embed_timeout' })); }, timeout);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`, (err) => { if (err) { pending.delete(id); clearTimeout(timer); reject(Object.assign(err, { code: 'studio.embed_closed' })); } });
      });
    },
    /** `{ status, body }` of a release route of Studio (STU-12): `api('GET', '/api/projects/<id>')`; `body` is the route's JSON. */
    api: (method, path, body) => self.call('api', { method, path, ...(body === undefined ? {} : { body }) }),
    /** A piece (at most 640 KiB) of a file Studio serves: a still, a library file or picture, a project image. */
    media: (path, from, length) => self.call('media', { path, ...(from === undefined ? {} : { from }), ...(length === undefined ? {} : { length }) }),
    /** Tell the embed to send `changed` of a project through `onEvent`; resolves { id, project, close() }. */
    async subscribe(project) {
      const sub = await self.call('events.subscribe', { project });
      return { ...sub, close: () => self.call('events.unsubscribe', { id: sub.id }) };
    },
    /** Show a project file in Finder or Explorer (a Linux desktop opens its folder). */
    reveal: (project, path) => self.call('reveal', { project, path }),
    /** The embed's process id (null before it started), for a host or a test that checks it ended. */
    pid: () => child?.pid ?? null,
    /** Listen for the embed's events; returns a function that stops listening. */
    onEvent(fn) { events.add(fn); return () => events.delete(fn); },
    /** End the embed: its input closes (it ends its remux processes), a hard stop follows if it lingers. */
    stop() {
      if (!child) return;
      try { child.stdin.end(); } catch { /* closed */ }
      const hard = setTimeout(() => { try { child.kill('SIGTERM'); } catch { /* gone */ } }, 2000);
      hard.unref?.();
      child.once('close', () => clearTimeout(hard));
    },
  });
}
