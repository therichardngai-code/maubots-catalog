// The host side of the embedded page (Studio embed, STU-12): what `app.js` runs on when a host app's panel gives the page
// `window.reelcrewStudioHost` instead of an HTTP server. It has no DOM of its own: the page and the tests hand it the host.
//
//   const host = await waitForHost(window)           // the ready signal: already set, or the event, or 10 s
//   const problem = hostProblem(host)                // null, or the full-panel state to show
//   const t = createHostTransport(host)
//   await t.api('/api/projects/<id>', { method: 'GET' })      // the release routes of Studio, as the page calls them
//   const url = await t.mediaUrl('/thumb/<id>?video=…&t=1', 'stills'); t.revoke('stills')
//   const sub = t.listen(projectId, (event) => …); sub.close()
//
// The host object, `window.reelcrewStudioHost` (plugins/studio/embed/README.md):
//   { hello, api({ method, path, query, body }), media({ path, from, length }), video: { open, read },
//     events: { subscribe(projectId, fn) → { close() } }, reveal({ project, path }), start?, state?, detail? }

/**
 * The embed protocol version this page speaks. The release build writes it here from `plugins/studio/src/embed.js`, the
 * one source (the build also checks the relay's own copy against it); the number below is not a version.
 */
export const EMBED_API = 1;

/** The code of "no host came within the time": the page shows "The panel could not reach reelcrew". */
export const HOST_UNREACHABLE = 'studio.host_unreachable';
/** The code of a piece of media a project switch or a list reload made stale before it arrived: nothing to show. */
export const MEDIA_STALE = 'studio.media_stale';

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function decode(base64) {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The ready signal: `win.reelcrewStudioHost` once it is there. The host sets it before the page runs, or later and then
 * dispatches `reelcrew-studio-host` on `win`; neither within `timeoutMs` (10 s) rejects with `studio.host_unreachable`.
 */
export function waitForHost(win = globalThis, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (win.reelcrewStudioHost) return resolve(win.reelcrewStudioHost);
    let timer = null;
    const settle = (fn, value) => { clearTimeout(timer); win.removeEventListener('reelcrew-studio-host', onHost); fn(value); };
    const onHost = () => { if (win.reelcrewStudioHost) settle(resolve, win.reelcrewStudioHost); };
    timer = setTimeout(() => settle(reject, Object.assign(new Error('The panel could not reach reelcrew.'), { code: HOST_UNREACHABLE })), timeoutMs);
    win.addEventListener('reelcrew-studio-host', onHost);
  });
}

/**
 * The full-panel state a host that is not ready gives, or null when the page can run: `{ kind, title, text, hint?, facts }`.
 * The host reports the relay's own verdict in `host.state` (`ready`, `mismatch`, `cli_missing`, `refused`, `exited`) with
 * its `detail`; a ready host whose hello speaks another embed version is a mismatch too.
 */
export function hostProblem(host, expected = EMBED_API) {
  const state = host.state ?? 'ready';
  const detail = host.detail ?? {};
  const hello = host.hello ?? null;
  if (state === 'cli_missing') {
    return { kind: 'cli_missing', title: 'Install reelcrew', text: 'This panel runs on reelcrew, and it is not installed on this computer. Install reelcrew, then open the panel again.', facts: [] };
  }
  if (state === 'refused') {
    return { kind: 'refused', title: 'reelcrew did not start', text: detail.message ?? 'reelcrew refused to start.', hint: detail.hint ?? '', facts: detail.code ? [`Code: ${detail.code}`] : [] };
  }
  if (state === 'exited') {
    return { kind: 'exited', title: 'reelcrew stopped', text: 'reelcrew ended on this computer. Close the panel and open it again.', facts: detail.exit !== undefined && detail.exit !== null ? [`Exit code: ${detail.exit}`] : [] };
  }
  const theirs = hello?.embedApi ?? detail.embedApi ?? null;
  if (state === 'mismatch' || (state === 'ready' && theirs !== expected)) {
    const cli = hello?.cli ?? detail.cli ?? null;
    return {
      kind: 'mismatch',
      title: 'Update reelcrew',
      text: `This panel needs reelcrew with embed version ${expected}; run reelcrew update.`,
      facts: [`This panel: embed version ${expected}`, `This computer: ${theirs === null ? 'embed version unknown' : `embed version ${theirs}`}${cli ? `, reelcrew ${cli}` : ''}`],
    };
  }
  if (state !== 'ready') return { kind: 'unreachable', title: 'The panel could not reach reelcrew', text: `reelcrew is not ready (${state}). Close the panel and open it again.`, facts: [] };
  return null;
}

/** The label of the button that shows a file in the computer's file manager, from the embed's hello platform. */
export function revealLabel(platform) {
  return platform === 'darwin' ? 'Open in Finder' : platform === 'win32' ? 'Open in Explorer' : 'Open folder';
}

/**
 * The order of a folder dialog's two messages. The embed answers `{ picking: true }` and posts `picked` when the dialog
 * ends; a dialog that fails at once (no dialog on Linux) posts `picked` before the answer reaches the page. A `picking`
 * answer applies only when no `picked` came since its request began: `since = begin()` before the request,
 * `waiting(since)` when the answer arrives, `picked()` for each event.
 */
export function createPickOrder() {
  let events = 0;
  return { begin: () => events, picked: () => { events++; }, waiting: (since) => events === since };
}

/** The project, video, time and view the host asks the page to start on: null when it names no project. */
export function startOf(host) {
  const s = host.start;
  if (!s || typeof s !== 'object' || typeof s.project !== 'string' || !s.project) return null;
  const at = s.at === null || s.at === undefined || s.at === '' ? NaN : Number(s.at);
  return { project: s.project, video: typeof s.video === 'string' ? s.video : null, at: Number.isFinite(at) ? at : null, view: s.view === 'regions' ? 'regions' : 'review', scene: typeof s.scene === 'string' ? s.scene : null };
}

/**
 * The page's calls over a host. `concurrency` reads of media at once (a panel has a budget of calls: Orca refuses more
 * than 120 a plugin in 10 s), a `rate_limited` answer waits and asks again.
 */
export function createHostTransport(host, { BlobImpl = globalThis.Blob, UrlImpl = globalThis.URL, concurrency = 4, retries = 4, wait = sleep } = {}) {
  /** One host call, asked again (up to `retries` times) when the host's budget says `rate_limited`. */
  async function retried(fn) {
    for (let attempt = 0; ; attempt++) {
      try { return await fn(); } catch (err) {
        if (err?.code !== 'rate_limited' || attempt >= retries) throw err;
        await wait(Math.max(100, Number(err.retryAfterMs) || 1000));
      }
    }
  }

  /** The `fetch`-shaped call of the page: the route's JSON, or an Error with the route's `code`. */
  async function api(path, init = {}) {
    const at = path.indexOf('?');
    const route = at < 0 ? path : path.slice(0, at);
    const query = at < 0 ? {} : Object.fromEntries(new URLSearchParams(path.slice(at + 1)));
    let body;
    if (init.body !== undefined && init.body !== null && init.body !== '') body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const answer = await retried(() => host.api({ method: String(init.method ?? 'GET').toUpperCase(), path: route, query, ...(body === undefined ? {} : { body }) }));
    const data = answer?.body ?? {};
    if (!(answer?.status >= 200 && answer?.status < 300)) {
      const err = new Error(data.error?.message ?? `HTTP ${answer?.status}`);
      err.code = data.error?.code;
      throw err;
    }
    return data;
  }

  // ---- media: a file in pieces, kept as a blob URL, revoked by kind -------------------------------------------------
  let active = 0;
  const waiting = [];
  /** Runs `fn` when fewer than `concurrency` reads are running. */
  const queued = (fn) => new Promise((resolve, reject) => {
    const run = async () => {
      active++;
      try { resolve(await fn()); } catch (err) { reject(err); } finally { active--; waiting.shift()?.(); }
    };
    if (active < concurrency) run(); else waiting.push(run);
  });

  async function readAll(path) {
    const parts = [];
    let from = 0;
    let type = 'application/octet-stream';
    for (;;) {
      const piece = await retried(() => host.media({ path, from }));
      type = piece.type ?? type;
      const bytes = decode(piece.bytes ?? '');
      if (bytes.length) parts.push(bytes);
      from += bytes.length;
      if (piece.done || !bytes.length) break;
    }
    return new BlobImpl(parts, { type });
  }

  const buckets = new Map();      // kind → { gen, urls: Map(path → Promise<url>), live: Set<url> }
  const bucket = (kind) => { if (!buckets.has(kind)) buckets.set(kind, { gen: 0, urls: new Map(), live: new Set() }); return buckets.get(kind); };
  const stale = () => Object.assign(new Error('The file is not needed any more.'), { code: MEDIA_STALE });

  /**
   * The blob URL of a file Studio serves (`/thumb/…`, `/library/…`, `/media/…`), read through the host once per `kind`
   * until that kind is revoked. A read that a revoke overtook ends with `studio.media_stale` and leaves no URL behind.
   */
  function mediaUrl(path, kind = 'stills') {
    const b = bucket(kind);
    let found = b.urls.get(path);
    if (!found) {
      const gen = b.gen;
      found = queued(() => (gen !== b.gen ? Promise.reject(stale()) : readAll(path))).then((blob) => {
        const url = UrlImpl.createObjectURL(blob);
        if (gen !== b.gen) { UrlImpl.revokeObjectURL(url); throw stale(); }
        b.live.add(url);
        return url;
      });
      b.urls.set(path, found);
      // a read that failed is asked again the next time
      found.catch(() => { if (b.urls.get(path) === found) b.urls.delete(path); });
    }
    return found;
  }

  /** Every blob URL of `kind` is revoked: stills when the project changes, library files when the list is reloaded. */
  function revoke(kind) {
    const b = bucket(kind);
    b.gen++;
    for (const url of b.live) UrlImpl.revokeObjectURL(url);
    b.live.clear();
    b.urls.clear();
  }

  /** The number of blob URLs alive, by kind. */
  const live = () => Object.fromEntries([...buckets].map(([kind, b]) => [kind, b.live.size]));

  /**
   * Events of the embed as `{ project, event, data }` (`changed`, `show`, `picked`) until `close()`. `projectId` is the
   * project the page shows (null at the home screen); the embed's own subscription is closed with it. A `close()` that
   * comes before the host answered still closes what the host then hands over.
   */
  function listen(projectId, fn, onError = () => {}) {
    let closed = false;
    let sub = null;
    const started = Promise.resolve().then(() => host.events.subscribe(projectId || null, (event) => { if (!closed) fn(event); }))
      .then((s) => { sub = s; if (closed) return s?.close?.(); return undefined; })
      .catch((err) => { if (!closed) onError(err); });
    return {
      close() {
        if (closed) return Promise.resolve();
        closed = true;
        return sub ? Promise.resolve(sub.close?.()).catch(() => {}) : started.then(() => {});
      },
    };
  }

  /** The method names of the player (template literals: a quoted `video.…` reads as an error code of the video pack). */
  const OPEN = `video.open`;
  /** The `call(method, params)` the MediaSource player (embed-player.js) takes: its `video.open` and `video.read` go to the host. */
  const videoCall = (method, params) => (method === OPEN ? host.video.open(params) : host.video.read(params));

  const reveal = (project, path) => host.reveal({ project, path });

  return { api, mediaUrl, revoke, live, listen, videoCall, reveal };
}
