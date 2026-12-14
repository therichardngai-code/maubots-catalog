// The video player of a host panel (Studio embed): a MediaSource over the pieces `studio embed` serves, with no HTTP.
// The page and the Orca probe import it; it needs only a `call(method, params)` that reaches `video.open` and
// `video.read` (the host's transport), and a <video> element.
//
//   const player = createEmbedPlayer({ video, call })
//   await player.open({ project, path })      // rejects with code 'studio.video_type_unsupported' when the browser cannot play it
//   video.play(); await player.seek(42)
//   player.stats()                            // { waiting, stalled, requests, bytes, readMs, firstFrameMs, ... }
//
// It reads pieces ahead of the play head (30 s), drops what is older than 60 s behind it, and when the play head is
// somewhere the sequential reads will not reach (a seek of ours, the video's own controls, a time already dropped) it
// finds the fragment of that time in `index` and reads from its byte.
//
// A host counts the calls a panel makes: Orca refuses more than 120 a plugin in 10 s with `rate_limited`, and a piece
// is one call. Refilling 30 s ahead takes about 50 pieces, so a few seeks in a few seconds used the whole budget and
// the next read waited for the window to slide (6 s). The player keeps its own calls under `budget` (100 in 10 s by
// default): while the play head has less than `startup` seconds buffered a read may use all of it, a read that only
// tops the buffer up half, so a seek always has calls left to start playing.

// the embed's method names (template literals: a quoted `video.…` reads as an error code of the video pack to the code-index check)
const OPEN = `video.open`;
const READ = `video.read`;

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function decode(base64) {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The index entry a seek to `t` starts from: the last fragment that starts at or before it (the first, when none). */
export function fragmentAt(index, t) {
  let found = index[0] ?? null;
  for (const entry of index) { if (entry.t <= t + 0.001) found = entry; else break; }
  return found;
}

/** The start time of the fragment byte `byte` is in (a read may end in the middle of one): the last entry at or before it. */
export function fragmentStartAt(index, byte) {
  let found = index[0] ?? null;
  for (const entry of index) { if (entry.byte <= byte) found = entry; else break; }
  return found ? found.t : 0;
}

/** The time the data after byte `byte` starts at: the first fragment that begins at or after it (the end when none). */
export function timeAtByte(index, byte, duration) {
  const entry = index.find((e) => e.byte >= byte);
  return entry ? entry.t : duration;
}

/**
 * @param o.video   the <video> element · o.call (method, params) → Promise: the transport to `studio embed`
 * @param o.ahead   seconds to keep buffered ahead of the play head (30) · o.behind seconds kept behind it (60)
 * @param o.piece   bytes asked per read (640 KiB, the most the embed answers)
 * @param o.budget  calls the player may make in `perMs`: { messages: 100, perMs: 10000 } · o.startup seconds ahead below which a read is urgent (5)
 */
export function createEmbedPlayer({ video, call: transport, ahead = 30, behind = 60, piece = 640 * 1024, budget = { messages: 100, perMs: 10000 }, startup = 5, onError = () => {} }) {
  let ms = null; let sb = null; let url = null; let info = null;
  let index = []; let size = 0; let done = false; let duration = Infinity;
  let next = 0; let eof = false; let destroyed = false; let generation = 0; let target = null; let wake = null;
  const stats = { waiting: 0, stalled: 0, requests: 0, pending: 0, bytes: 0, readMs: [], firstFrameMs: null, seeks: [], errors: [], rateLimited: 0, budgetWaitMs: 0 };
  const sentAt = [];                       // when each call of this player was made, over the last `budget.perMs`

  /** Every call goes through here so it is counted. */
  const call = (method, params) => { sentAt.push(Date.now()); return transport(method, params); };

  /**
   * Wait until the budget has room for one more call: all of it for an urgent read (the play head has less than
   * `startup` seconds ahead of it), half of it for one that only tops the buffer up. False when a seek made the wait stale.
   */
  async function room(gen) {
    const waited = Date.now();
    for (;;) {
      const now = Date.now();
      while (sentAt.length && sentAt[0] <= now - budget.perMs) sentAt.shift();
      const urgent = !sb || bufferedAhead() < startup;
      if (sentAt.length < (urgent ? budget.messages : Math.floor(budget.messages / 2))) { stats.budgetWaitMs += Date.now() - waited; return true; }
      if (stale(gen)) return false;
      await sleep(Math.min(250, Math.max(20, (sentAt[0] ?? now) + budget.perMs - now)));
    }
  }
  let openedAt = 0;

  const note = (err) => { stats.errors.push(String(err?.message ?? err)); onError(err); };

  const bufferedAround = (t) => {
    for (let i = 0; i < sb.buffered.length; i++) if (sb.buffered.start(i) <= t + 0.1 && sb.buffered.end(i) > t) return { start: sb.buffered.start(i), end: sb.buffered.end(i) };
    return null;
  };
  const bufferedAhead = () => { const r = sb && bufferedAround(video.currentTime); return r ? r.end - video.currentTime : 0; };
  const inBuffer = (t) => { const r = bufferedAround(t); return Boolean(r) && (r.end - t > 0.5 || r.end >= duration - 0.1); };

  const updated = () => new Promise((ok) => {
    const finish = () => { sb.removeEventListener('updateend', finish); sb.removeEventListener('abort', finish); sb.removeEventListener('error', finish); ok(); };
    sb.addEventListener('updateend', finish); sb.addEventListener('abort', finish); sb.addEventListener('error', finish);
  });
  async function whenIdle() { while (sb.updating && !destroyed) await updated(); }
  const stale = (gen) => destroyed || gen !== generation;

  /** Drop what is older than `keep` seconds behind the play head. */
  async function evict(gen, keep = behind) {
    await whenIdle();
    if (stale(gen) || ms.readyState === 'closed') return;
    const end = video.currentTime - keep;
    if (sb.buffered.length && sb.buffered.start(0) < end - 1) { try { sb.remove(0, end); await updated(); } catch (err) { note(err); } }
  }

  /** Append a piece; false when a seek made it stale first (nothing was appended after the reset). */
  async function append(bytes, gen) {
    await whenIdle();
    if (stale(gen)) return false;
    try { sb.appendBuffer(bytes); } catch (err) {
      if (err.name !== 'QuotaExceededError') throw err;
      await evict(gen, 10);
      if (stale(gen)) return false;
      sb.appendBuffer(bytes);
    }
    await updated();
    return true;
  }

  function merge(entries, from) {
    if (Array.isArray(entries) && from === index.length) index = index.concat(entries);
  }

  /** One read from `next`; appends it. */
  async function readOne(gen) {
    if (!(await room(gen))) return;
    const started = performance.now();
    const at = next;
    stats.requests++;
    const r = await call(READ, { id: info.id, from: at, length: piece, indexFrom: index.length });
    stats.readMs.push(Math.round(performance.now() - started));
    if (stale(gen) || next !== at) return;   // a jump moved the read position meanwhile: this answer is for the old one
    merge(r.index, r.indexFrom);
    size = r.size; done = r.done;
    if (r.pending) { stats.pending++; await sleep(200); return; }
    const bytes = decode(r.bytes);
    stats.bytes += bytes.length;
    if (bytes.length) { if (!(await append(bytes, gen)) || next !== at) return; next += bytes.length; }
    if (done && next >= size) eof = true;
  }

  /**
   * After endOfStream() the MediaSource is 'ended' and abort() throws; a seek of the video puts it back to 'open' (a
   * queued task fires `sourceopen`). Wait for that, for at most a second: a stream that ended did so on a box boundary
   * (it ends only once the whole file is in), so its parser is idle and the next append may start at a fragment.
   */
  async function reopened() {
    if (ms.readyState !== 'ended') return;
    await new Promise((ok) => {
      const done = () => { clearTimeout(timer); ms.removeEventListener('sourceopen', done); ok(); };
      const timer = setTimeout(done, 1000);
      ms.addEventListener('sourceopen', done);
    });
  }

  /**
   * Read from the fragment that holds `t` from now on. Everything in flight is dropped: the generation changes, the
   * SourceBuffer is idle and the MediaSource open before its parser is reset (abort() throws while a removal runs and
   * while the stream is ended), and what is appended next starts at a fragment.
   */
  async function reposition(t, entry) {
    generation++;
    const gen = generation;
    eof = false;
    next = entry ? entry.byte : 0;
    await whenIdle();
    await reopened();
    await whenIdle();
    if (stale(gen)) return;
    if (ms.readyState === 'open') { try { sb.abort(); } catch (err) { note(err); } }
    pump(gen);
  }

  /**
   * Where the sequential reads are against where the play head is: when they will not reach it (it is not buffered and
   * the reads are past it or far before it, or it is buffered but a gap lies between that range and the reads), start
   * again from its fragment. True when it did.
   */
  function realign(gen) {
    if (!index.length) return false;
    const t = video.currentTime;
    const started = fragmentStartAt(index, next); // where the fragment the reads are in begins (they may be inside it)
    const r = bufferedAround(t);
    let from = null;
    if (!r) { if (started > t + 0.3 || t - timeAtByte(index, next, duration) > ahead) from = t; } else if (started > r.end + 1.5 && r.end < duration - 0.1) from = r.end;
    if (from === null || stale(gen)) return false;
    fragmentFor(from).then((entry) => { if (!stale(gen)) return reposition(from, entry); }).catch((err) => { note(err); if (!stale(gen)) pump(gen); });
    return true;
  }

  async function pump(gen) {
    while (!stale(gen)) {
      try {
        if (realign(gen)) return;
        if (eof) {
          await whenIdle();
          if (ms.readyState === 'open' && !sb.updating) ms.endOfStream();
          await sleep(250);
          continue;
        }
        if (bufferedAhead() >= ahead) { await evict(gen); await sleep(200); continue; }
        await readOne(gen);
      } catch (err) {
        if (stale(gen)) return;
        // the host's own budget said no (other calls of the page count too): not a failure of the video, try again
        if (err?.code === 'rate_limited') { stats.rateLimited++; await sleep(Math.max(250, Number(err.retryAfterMs) || 1000)); continue; }
        note(err);
        await sleep(500);
      }
    }
  }

  /** The index entry of `t`, waiting for the remux when it has not reached `t` yet. */
  async function fragmentFor(t) {
    for (let i = 0; i < 100 && !done && (index.at(-1)?.t ?? -1) < t; i++) {
      const r = await call(READ, { id: info.id, from: 0, length: 1, indexFrom: index.length });
      merge(r.index, r.indexFrom); size = r.size; done = r.done;
      if (!done && (index.at(-1)?.t ?? -1) < t) await sleep(200);
    }
    return fragmentAt(index, t);
  }

  const onWaiting = () => {
    stats.waiting++;
    // a gap of a frame or two between buffered ranges: step over it
    if (!sb) return;
    for (let i = 0; i < sb.buffered.length; i++) {
      const start = sb.buffered.start(i);
      if (start > video.currentTime && start - video.currentTime < 1) { video.currentTime = start + 0.01; break; }
    }
  };
  const onStalled = () => { stats.stalled++; };
  const onPlaying = () => { if (stats.firstFrameMs === null) stats.firstFrameMs = Math.round(performance.now() - openedAt); };
  // the video's own controls: a seek that did not come from seek() lands on a time nothing may be reading toward
  const onSeeking = () => {
    if (!sb || destroyed || (target !== null && Math.abs(video.currentTime - target) < 0.05)) return;
    if (!inBuffer(video.currentTime)) { const t = video.currentTime; fragmentFor(t).then((entry) => { if (!destroyed && !inBuffer(video.currentTime)) return reposition(t, entry); }).catch(note); }
  };

  return {
    info: () => info,
    stats: () => ({ ...stats, readMs: stats.readMs.slice(), seeks: stats.seeks.slice(), errors: stats.errors.slice() }),
    index: () => index.slice(),

    /** Open a project's video: asks the embed to remux it, then starts reading pieces. */
    async open({ project, path }) {
      openedAt = performance.now();
      for (let attempt = 0; ; attempt++) {
        try { info = await call(OPEN, { project, path }); break; } catch (err) {
          // the host's budget said no (the page's other calls count too): wait and ask again, as the reads do
          if (err?.code !== 'rate_limited' || attempt >= 4 || destroyed) throw err;
          stats.rateLimited++;
          await sleep(Math.max(250, Number(err.retryAfterMs) || 1000));
        }
      }
      // closed while the host was remuxing: a later player owns the video element now
      if (destroyed) throw Object.assign(new Error('The player was closed.'), { code: 'studio.player_closed' });
      index = info.index; size = info.size; done = info.done; next = 0; eof = false;
      duration = info.duration || Infinity;
      if (typeof MediaSource === 'undefined' || !MediaSource.isTypeSupported(info.mime)) {
        throw Object.assign(new Error(`This video cannot play in the panel (${info.mime}).`), { code: 'studio.video_type_unsupported', mime: info.mime });
      }
      ms = new MediaSource();
      url = URL.createObjectURL(ms);
      video.addEventListener('waiting', onWaiting);
      video.addEventListener('stalled', onStalled);
      video.addEventListener('playing', onPlaying);
      video.addEventListener('seeking', onSeeking);
      video.src = url;
      await new Promise((ok) => { wake = ok; ms.addEventListener('sourceopen', ok, { once: true }); });   // `destroy` ends the wait too: a closed element never opens its source
      if (destroyed) throw Object.assign(new Error('The player was closed.'), { code: 'studio.player_closed' });
      if (info.duration) ms.duration = info.duration;
      sb = ms.addSourceBuffer(info.mime);
      sb.mode = 'segments';
      // the remux starts `offset` seconds late (B-frames, no edit list): times stay those of the original video
      sb.timestampOffset = -(info.offset || 0);
      pump(generation);
      return { mime: info.mime, duration: info.duration };
    },

    /** Go to `t` seconds. A buffered time is a plain seek; another one reads from the fragment that holds it. */
    async seek(t) {
      const goal = Math.max(0, Math.min(t, duration - 0.05));
      const started = performance.now();
      target = goal;
      if (!inBuffer(goal)) {
        // an ended stream is opened again by a seek, and only then can the parser be reset
        if (ms.readyState === 'ended') video.currentTime = goal;
        await reposition(goal, await fragmentFor(goal));
      }
      video.currentTime = goal;
      stats.seeks.push({ target: goal, callMs: Math.round(performance.now() - started) });
    },

    destroy() {
      destroyed = true; generation++; wake?.();
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('stalled', onStalled);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('seeking', onSeeking);
      if (url) URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
    },
  };
}
