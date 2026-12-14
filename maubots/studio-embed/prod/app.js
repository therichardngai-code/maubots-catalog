// Reelcrew Studio page. No framework, no build: what runs is this file. Every error in the page goes to the studio
// log (POST /api/client-log), and the page pings the server so it stops when the window closes.
// Host mode: the Studio bundle's page (it carries <meta name="reelcrew-embed">) runs inside a host app's panel with no
// HTTP server. It then talks to `window.reelcrewStudioHost` through host-transport.js: no ping, bye or client log (page
// errors go to console.error), the video plays through MediaSource (embed-player.js), files arrive as blob URLs.
const $ = (id) => document.getElementById(id);
const HOST_MODE = Boolean(document.querySelector('meta[name="reelcrew-embed"]'));
let HOST = null;   // window.reelcrewStudioHost, once the host is there (boot)
let HT = null;     // the host transport over it (host-transport.js)
let PICK = null;   // the order of the folder dialog's answer and its `picked` event (host mode)
// the session key from sign-in: kept in the URL so a reload stays signed in where cookies are not kept (Claude Desktop)
const KEY = new URLSearchParams(location.search).get('k');
const withKey = (path) => (KEY ? `${path}${path.includes('?') ? '&' : '?'}k=${encodeURIComponent(KEY)}` : path);
// the studio's own window (development builds): Claude, its sessions and the project picker live there. Beta and prod
// have the studio inside Claude only: the page as Claude Desktop's Browser pane shows it.
let WINDOW_UI = false;
// shown in Claude Desktop's Browser pane (signed in with a one-time link): full screen is the app's to allow, so the
// player fills the pane instead
const IN_PANE = !WINDOW_UI || new URLSearchParams(location.search).get('in') === 'pane';
// a value kept in this window (volume, the chat's choices)
const remembered = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v); } catch { /* storage blocked */ } return v ?? ''; };
const JSON_HEADERS = { 'content-type': 'application/json', ...(KEY ? { 'x-studio-key': KEY } : {}) };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clockExact = (t) => { t = Math.round(Math.max(0, t || 0) * 10) / 10; return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; };
const clock = (t) => { t = Math.max(0, t || 0); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };

// ---- errors and heartbeat (debuggability first) ----
function report(level, message, extra = {}) {
  // host mode: the panel's own log keeps the page's console errors (Orca: the plugin's log), there is no studio log to post to
  if (HOST_MODE) { (level === 'error' ? console.error : console.info)(`[studio] ${message}`, extra); return; }
  const body = JSON.stringify({ level, message: String(message), ...extra });
  fetch('/api/client-log', { method: 'POST', headers: JSON_HEADERS, body }).catch(() => {});
}
addEventListener('error', (e) => report('error', e.message, { source: `${e.filename}:${e.lineno}:${e.colno}`, stack: e.error?.stack }));
addEventListener('unhandledrejection', (e) => report('error', e.reason?.message ?? e.reason, { stack: e.reason?.stack }));
// this page's id: the studio keeps running while any of its windows is open
const PAGE = Math.random().toString(36).slice(2, 12);
const ping = (ready = false) => (HOST_MODE ? Promise.resolve() : fetch('/api/ping', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ready, page: PAGE }) }).catch(() => {}));
if (!HOST_MODE) {
  setInterval(ping, 10000);
  addEventListener('pagehide', () => navigator.sendBeacon(withKey(`/api/bye?page=${PAGE}`)));
}

async function api(path, init = {}) {
  if (HOST_MODE) return HT.api(path, init);
  const r = await fetch(path, { ...init, headers: { ...JSON_HEADERS, ...(init.headers ?? {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const err = new Error(data.error?.message ?? `HTTP ${r.status}`); err.code = data.error?.code; throw err; }
  return data;
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), Math.min(7000, 1600 + text.length * 40));
}

// ---- state ----
const S = { projects: [], project: null, videos: [], video: null, comments: [], scenes: [], filter: 'open', pin: null, events: null };
const vid = $('vid');

async function fillProjects() {
  const st = await api('/api/state');
  S.projects = st.projects; S.waitingAll = st.waiting ?? [];
  S.debug = st.debug === true;
}

async function loadState() {
  await fillProjects();
  // the window opens on the project it was asked for; without one, on the project picker (Claude Desktop's pane: the
  // first). A host's panel starts on what the host names (HOST.start), without one on the project home: no address to read
  const q = new URLSearchParams(HOST_MODE ? '' : location.search);
  const start = HOST_MODE ? (HT.startOf(HOST) ?? {}) : { project: q.get('project'), video: q.get('video'), at: q.get('at') === null ? null : Number(q.get('at')), view: q.get('view'), scene: q.get('scene') };
  const pick = S.projects.find((p) => p.id === start.project) ?? (IN_PANE && !HOST_MODE ? S.projects[0] : null);
  if (!pick) {
    showNoVideo(true); listen('');
    if (HOST_MODE || WINDOW_UI) showHome();
    return;
  }
  await openProject(pick.id);
  if (start.view === 'regions') await showRegions(start.scene);
  else if (start.video || Number.isFinite(start.at)) await showAt(pick.id, start.video, start.at ?? null);
}

// ---- an app, not a web page: no browser menu or inspector keys (a development build's `studio --debug` keeps them) ----
addEventListener('contextmenu', (e) => {
  if (S.debug) return;
  // text you can edit or have selected keeps its menu (copy, paste, spelling)
  if (e.target.closest('input, textarea, [contenteditable="true"], .xterm') || String(getSelection()).trim()) return;
  e.preventDefault();
});
addEventListener('keydown', (e) => {
  if (S.debug) return;
  // by key position (Option changes the letter on a Mac): Cmd+Opt / Ctrl+Shift + I, J, C; view source Cmd+Opt+U / Ctrl+U
  const c = e.code;
  const inspectorKey = c === 'F12' || (((e.metaKey && e.altKey) || (e.ctrlKey && e.shiftKey)) && ['KeyI', 'KeyJ', 'KeyC'].includes(c)) || (e.metaKey && e.altKey && c === 'KeyU') || (e.ctrlKey && !e.shiftKey && c === 'KeyU');
  if (inspectorKey) { e.preventDefault(); e.stopPropagation(); }
}, true);

// ---- the home screen: open a project (a folder), like opening a folder in Claude Code ----
// The studio's own window (development builds) and a host's panel (host mode) show it; Studio in Claude's pane has no picker.
const ago = (iso) => { const s = (Date.now() - Date.parse(iso)) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
function homeNote(text) { $('homeNote').textContent = text; $('homeNote').hidden = !text; }
async function showHome() {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === 'review')));
  for (const id of ['review', 'regions', 'library', 'setup', 'diag']) $(id).hidden = true;
  $('home').hidden = false;
  for (const id of ['videoField', 'reviewBtn', 'sideToggle']) { if ($(id)) $(id).hidden = true; } // no project: nothing to review yet
  // the recent list is read again each time the home opens (a project the embed added, one the registry dropped)
  if (HOST_MODE) { await fillProjects().catch((err) => report('error', `projects: ${err.message}`)); if ($('home').hidden) return; }
  $('recent').innerHTML = S.projects.length
    ? S.projects.map((p) => `<li><button type="button" data-open="${esc(p.id)}"><b>${esc(p.name)}</b><span class="mono">${esc(p.path)}</span></button></li>`).join('')
    : '<li class="mute">No project yet: open the folder of a video you are making, or an empty one for a new video.</li>';
  $('pickFolder').focus();
}
async function openFolder(req, since) {
  try {
    const r = await req;
    // a host's folder dialog may wait for minutes: the answer is `picking`, and the `picked` event ends it (onPicked); when
    // that event came before this answer (a dialog that failed at once) there is nothing left to wait for
    if (r.picking) { if (!PICK || PICK.waiting(since)) { $('pickFolder').disabled = true; homeNote('Choose a folder in the dialog'); } return; }
    if (r.cancelled) return;
    await fillProjects();
    await openProject(r.project.id);
  } catch (err) { toast(`Not opened: ${err.message}`); }
}
/** The embed's `picked` event: the folder became a project, the dialog was cancelled, or it failed (no dialog on Linux: the path field). */
async function onPicked(d) {
  PICK?.picked();
  $('pickFolder').disabled = false;
  homeNote('');
  if (d?.project) { await fillProjects(); await openProject(d.project.id); return; }
  if (d?.error?.code === 'studio.folder_pick_unavailable') { $('pathForm').hidden = false; homeNote('This computer has no folder dialog: paste the folder path.'); $('pathInput').focus(); return; }
  if (d?.error) toast(`Not opened: ${d.error.message}`);
}
$('recent').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openProject(b.dataset.open); });
$('pickFolder').addEventListener('click', () => openFolder(api('/api/pick-folder', { method: 'POST', body: '{}' }), PICK?.begin()));
$('pathForm').addEventListener('submit', (e) => { e.preventDefault(); const path = $('pathInput').value.trim(); if (path) openFolder(api('/api/projects', { method: 'POST', body: JSON.stringify({ path }) })); });
$('projectBtn').addEventListener('click', () => { if (HOST_MODE || !IN_PANE) showHome(); });
if (HOST_MODE) $('pathForm').hidden = true; // shown only when the dialog says it cannot open (onPicked)

// ---- the review area (player, scenes, comments): open when there is a video to look at, else the chat has the room ----
function setReview(open) {
  S.reviewOpen = IN_PANE || open;
  $('review').classList.toggle('review-open', S.reviewOpen);
  document.querySelector('.stage').hidden = !S.reviewOpen;
  document.querySelector('.side').hidden = !S.reviewOpen;
  $('videoField').hidden = !S.reviewOpen;
  if (!S.reviewOpen) vid.pause();
}

/**
 * Ask whether to leave unsaved edits. A browser asks with `confirm()`; a host's panel has dialogs switched off (Orca's
 * guest frames: `alert`/`confirm`/`prompt` do nothing), so host mode asks with a bar of the page itself (Open / Stay).
 */
let leaveAsk = null;
function askLeave(text) {
  if (!HOST_MODE) return Promise.resolve(confirm(text));
  leaveAsk?.(false);
  return new Promise((resolve) => {
    const done = (answer) => { leaveAsk = null; $('confirmBar').hidden = true; $('confirmYes').onclick = null; $('confirmNo').onclick = null; resolve(answer); };
    leaveAsk = done;
    $('confirmText').textContent = text;
    $('confirmBar').hidden = false;
    $('confirmYes').onclick = () => done(true);
    $('confirmNo').onclick = () => done(false);
    $('confirmNo').focus();
  });
}

/** Show a project, video and time: asked by Claude (the `show` event) or by the link the window opened with. */
/**
 * Go to an exact moment: switch video if needed, wait until it has loaded (a seek before that is lost), then seek and
 * pause there; `focus` a comment: its pin pulses on the frame and its card lights up in the list.
 */
function seekTo(video, t, focus = null) {
  if (video && video !== S.video && S.videos.some((v) => v.path === video)) selectVideo(video);
  vid.pause();
  S.focus = focus;
  const go = () => { vid.currentTime = Math.min(t, dur()); renderPins(); markFocus(); };
  if (vid.readyState >= 1) go(); else vid.addEventListener('loadedmetadata', go, { once: true });
}
function markFocus() {
  document.querySelectorAll('.comment').forEach((li) => li.classList.toggle('focus', li.dataset.id === S.focus));
  document.querySelector(`.comment[data-id="${CSS.escape(S.focus ?? '')}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function showAt(projectId, video, at, view = 'review', scene = null) {
  if (!S.projects.some((p) => p.id === projectId)) await fillProjects();
  if (S.project?.id !== projectId && (await openProject(projectId)) === false) return;
  if (view === 'regions') { await showRegions(scene); window.focus(); return; }
  document.querySelector('[data-tab="review"]').click();
  if (video || Number.isFinite(at)) setReview(true); // a video or a moment to show: the review opens
  if (Number.isFinite(at) && S.video) seekTo(video, at);
  else if (video && video !== S.video && S.videos.some((v) => v.path === video)) selectVideo(video);
  window.focus();
}

let OPEN_SEQ = 0;
async function openProject(id) {
  // another project: the Regions view's unsaved edits would be lost
  if (S.project && id !== S.project.id && rgDirty().length && !(await askLeave('The Regions view has unsaved changes. Open the other project anyway?'))) return false;
  const seq = ++OPEN_SEQ;
  const d = await api(`/api/projects/${id}`);
  if (seq !== OPEN_SEQ) return false; // a later open (a click, the embed's `show`) answered first or is on its way: the last one wins
  const switched = S.project?.id !== id;
  S.project = d.project; S.videos = d.videos; S.comments = d.comments; S.waiting = d.waiting; S.rendering = d.rendering ?? []; S.claude = d.claude;
  T.data = {};
  // another project: its stills and Regions images are new, the last one's blob URLs go (the scenes are read again below)
  if (HOST_MODE && switched) { HT.revoke('stills'); S.scenes = []; }
  $('home').hidden = true;
  if (!['regions', 'library', 'setup', 'diag'].some((t) => !$(t).hidden)) $('review').hidden = false;
  $('projectName').textContent = S.project.name;
  $('projectBtn').title = S.project.path;
  if (S.reviewOpen === undefined || IN_PANE) setReview(IN_PANE);
  if (!$('paneTranscript').hidden) { loadTranscript('source'); loadTranscript(); }
  if (!HOST_MODE) history.replaceState(null, '', withKey(`/?${IN_PANE ? 'in=pane&' : ''}project=${id}`)); // a host's panel has no address to keep
  $('video').innerHTML = S.videos.map((v) => `<option value="${esc(v.path)}">${esc(v.name)}${v.draft ? ' (draft)' : ''}</option>`).join('');
  selectVideo(S.videos[0]?.path ?? null);
  renderComments();
  listen(id);
  loadScenes(id);
  // the same project again (the home screen): its Regions view keeps its scenes and their unsaved edits
  if (RG.project !== id) RG.img = null;
  loadRegions(id).catch((err) => { toast(`The scenes for regions could not be read: ${err.message}`); report('error', `regions: ${err.message}`); });
}

function selectVideo(path) {
  S.video = path;
  showNoVideo(!path);
  if (!path) { if (HOST_MODE) closePlayer(); return; }
  $('video').value = path;
  if (HOST_MODE) hostVideo(path);
  else {
    const src = withKey(`/media/${S.project.id}/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (vid.getAttribute('src') !== src) vid.src = src;
    $('download').href = src;
    $('download').setAttribute('download', path.split('/').pop());
  }
  renderScenes(); renderTimeline(); renderPins();
}

// ---- host mode: the video plays through MediaSource from the pieces the embed serves (embed-player.js) ----
let PLAYER = null;
let PLAYER_GEN = 0;
function closePlayer() { PLAYER?.player.destroy(); PLAYER = null; PLAYER_GEN++; }
async function hostVideo(path) {
  const project = S.project.id;
  const key = `${project}\n${path}`;
  if (PLAYER?.key === key && vid.getAttribute('src')) return; // already the one playing (an event that removed `src` plays it again)
  closePlayer();
  const gen = PLAYER_GEN;
  try {
    const { createEmbedPlayer } = await import('./embed-player.js');
    if (gen !== PLAYER_GEN) return;
    const player = createEmbedPlayer({ video: vid, call: HT.videoCall, onError: (err) => report('error', `player: ${err?.code ?? ''} ${err?.message ?? err}`) });
    PLAYER = { key, player };
    await player.open({ project, path });
  } catch (err) {
    if (gen !== PLAYER_GEN) return;
    closePlayer();
    // a video MediaSource cannot take is not re-encoded: the file stays where it is, shown in the file manager
    const cannot = err.code === 'studio.video_type_unsupported';
    if (!cannot) report('error', `video: ${err.code ?? ''} ${err.message}`);
    showNoVideo(true, cannot ? 'This video cannot play in the panel.' : `The video could not be opened: ${err.message}`, true);
  }
}

const NO_VIDEO_TEXT = $('noVideo').querySelector('p').textContent;
function showNoVideo(none, text = NO_VIDEO_TEXT, reveal = false) {
  $('noVideo').hidden = !none;
  $('noVideo').querySelector('p').textContent = text;
  $('noVideoReveal').hidden = !(none && reveal && HOST_MODE);
  for (const id of ['play', 'pinBtn', 'download', 'full']) $(id).toggleAttribute('disabled', none);
}

async function loadScenes(id) {
  $('scenes').innerHTML = '<p class="mute">Reading the scenes…</p>';
  try {
    const s = await api(`/api/projects/${id}/scenes`);
    if (S.project?.id !== id) return;
    S.scenes = s.scenes;
    $('sceneSource').textContent = s.source ? `from ${s.source}` : '';
    renderScenes(); renderTimeline();
  } catch (err) {
    $('scenes').innerHTML = `<p class="mute">The scenes could not be read: ${esc(err.message)}</p>`;
    report('error', `scenes: ${err.message}`);
  }
}

// ---- live updates: a new render or Claude marking a comment shows at once ----
function listen(id) {
  S.events?.close();
  if (HOST_MODE) {
    // the host's events: `changed` of this project, and the `show` and `picked` the embed posts whatever the project
    S.events = HT.listen(id, (e) => {
      if (e.event === 'show') onShow(e.data);
      else if (e.event === 'picked') onPicked(e.data).catch((err) => { toast(`Not opened: ${err.message}`); report('error', `picked: ${err.message}`); });
      else if (e.event === 'changed' && id && e.project === id) onChanged(id, e.data?.what).catch((err) => report('error', `changed: ${err.message}`));
    }, (err) => { report('error', `events: ${err.message}`); $('pickFolder').disabled = false; homeNote(''); }); // a dialog waiting for `picked` must not stay waiting for an event that cannot come
    return;
  }
  S.events = new EventSource(withKey(`/api/events?project=${id}`));
  S.events.addEventListener('setup', () => loadSetup());
  S.events.addEventListener('show', (e) => onShow(JSON.parse(e.data)));
  S.events.addEventListener('changed', (e) => onChanged(id, JSON.parse(e.data).what));
}
/** `show`: Claude (open_studio) asks for a project, video, time and view, over HTTP or through the embed. */
function onShow(d) {
  showAt(d.project, d.video, d.at, d.view, d.scene).catch((err) => { toast(`Could not show that: ${err.message}`); report('error', `show: ${err.message}`); });
}
/** `changed`: a file of the project the page shows changed (a new render, Claude marking a comment). */
async function onChanged(id, what) {
  if (!id) return;
  const d = await api(`/api/projects/${id}`);
  if (S.project?.id !== id) return; // the page moved to another project while this answer was on its way
  const before = S.videos.map((v) => v.path + v.mtime).join();
  const wasRendering = (S.rendering ?? []).map((r) => r.path);
  S.videos = d.videos; S.comments = d.comments; S.waiting = d.waiting; S.rendering = d.rendering ?? []; S.claude = d.claude;
  const finished = wasRendering.find((p) => !S.rendering.some((r) => r.path === p) && S.videos.some((v) => v.path === p));
  renderActivity();
  if ((what === 'renders' || /\.mp4$/i.test(what) || finished) && before !== S.videos.map((v) => v.path + v.mtime).join()) {
    $('video').innerHTML = S.videos.map((v) => `<option value="${esc(v.path)}">${esc(v.name)}${v.draft ? ' (draft)' : ''}</option>`).join('');
    const keep = finished ?? (S.videos.find((v) => v.path === S.video) ? S.video : S.videos[0]?.path);
    vid.removeAttribute('src'); selectVideo(keep);
    toast(finished ? `New video ready: ${finished.split('/').pop()}` : 'New video');
  }
  if (['video', 'src', 'work', 'index.html', 'timeline.json'].includes(what)) loadScenes(id);
  if (what === 'video') loadRegions(id).catch((err) => report('error', `regions: ${err.message}`));
  if (['video', 'src', 'work', 'index.html', 'timeline.json', 'subtitles', 'transcript'].includes(what)) { T.data = {}; if (!$('paneTranscript').hidden) { loadTranscript('source'); loadTranscript(); } }
  renderComments(); renderPins(); renderTimeline();
}

// ---- scenes, timeline, pins ----
const dur = () => (Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : Math.max(1, ...S.scenes.map((s) => s.end)));
const sceneAt = (t) => S.scenes.find((s) => t >= s.start && t < s.end) ?? null;
const thumbPath = (t) => (S.video ? `/thumb/${S.project.id}?video=${encodeURIComponent(S.video)}&t=${t.toFixed(2)}` : '');

// ---- files the studio serves (stills, Regions images, library pictures and sounds) ----
// Over HTTP an address with the key is the file. A host's panel has no address: the file is read through the host into
// a blob URL, so a page builds the markup first (`mediaAttr`: no src, the path in data-media) and `fillMedia` sets each
// src once its URL is there; code that sets a src itself awaits `mediaSrc`. Blob URLs are kept per kind and revoked by
// kind: `stills` (scene stills, Regions images) when the project changes, `library` when the library list is reloaded.
const mediaAttr = (path, kind) => (HOST_MODE ? `data-media="${esc(path)}" data-kind="${kind}"` : `src="${withKey(path)}"`);
const mediaSrc = async (path, kind) => (HOST_MODE ? HT.mediaUrl(path, kind) : withKey(path));
function fillMedia(root) {
  if (!HOST_MODE) return;
  // each picture is read when it comes into view (a host allows a plugin a number of calls per 10 seconds)
  for (const img of root.querySelectorAll('img[data-media]:not([src])')) if (img.dataset.media) mediaSeen.observe(img);
}
const mediaSeen = new IntersectionObserver((items) => {
  for (const it of items) {
    if (!it.isIntersecting) continue;
    const img = it.target;
    mediaSeen.unobserve(img);
    if (!img.isConnected || img.getAttribute('src')) continue;
    HT.mediaUrl(img.dataset.media, img.dataset.kind).then((url) => { if (img.isConnected && !img.getAttribute('src')) img.src = url; })
      .catch((err) => { if (err.code !== 'studio.media_stale') report('error', `media ${img.dataset.media}: ${err.message}`); });
  }
}, { rootMargin: '300px' });

function renderScenes() {
  if (!S.scenes.length) { $('scenes').innerHTML = '<p class="mute">This video declares no scenes. Watch it and pin comments at any time.</p>'; return; }
  $('scenes').innerHTML = S.scenes.map((s, i) => `
    <div class="scene" data-i="${i}">
      <button class="pick" data-i="${i}" style="all:unset;cursor:pointer;display:block">
        ${Number.isFinite(vid.duration) && s.start >= vid.duration ? '<div class="past">after the end of this video</div>' : `<img loading="lazy" alt="" ${mediaAttr(thumbPath(Math.min(s.end - 0.05, s.start + Math.min(1.2, (s.end - s.start) / 2))), 'stills')}>`}
        <div class="meta"><div class="n">${String(s.n).padStart(2, '0')} · ${clock(s.start)}–${clock(s.end)}</div><div class="t">${esc(s.title)}</div></div>
      </button>
      <div class="acts"><button class="ghost ask" data-i="${i}" title="Comment on this scene">Comment <span class="count" data-scene="${s.n}"></span></button></div>
    </div>`).join('');
  fillMedia($('scenes'));
  sceneCounts();
}

/** Open comments per scene of the video shown, on the scene cards. */
function sceneCounts() {
  document.querySelectorAll('.ask .count').forEach((el) => {
    el.textContent = S.comments.filter((c) => c.video === S.video && c.status === 'open' && c.scene?.n === Number(el.dataset.scene)).length || '';
  });
}

const sceneTime = (s) => s.start + Math.min(1.2, (s.end - s.start) / 2);

function renderTimeline() {
  const d = dur();
  $('segs').innerHTML = S.scenes.map((s, i) => `<div class="seg" data-i="${i}" style="left:${(s.start / d) * 100}%;width:${((s.end - s.start) / d) * 100}%" title="${esc(s.title)}"></div>`).join('');
  $('marks').innerHTML = S.comments.filter((c) => c.video === S.video && c.status !== 'dismissed').map((c) => `<div class="mark ${c.status}" style="left:${(c.t / d) * 100}%" title="${esc(c.text)}"></div>`).join('');
}

/** Where the video's picture is inside the player (letterboxed when its shape differs): pins are % of the picture. */
function frameRect() {
  const box = $('player').getBoundingClientRect();
  const vw = vid.videoWidth || 16, vh = vid.videoHeight || 9;
  const scale = Math.min(box.width / vw, box.height / vh);
  const w = vw * scale, h = vh * scale;
  return { box, w, h, offX: (box.width - w) / 2, offY: (box.height - h) / 2 };
}
const pinStyle = (pin) => { const r = frameRect(); return `left:${r.offX + (pin.x / 100) * r.w}px;top:${r.offY + (pin.y / 100) * r.h}px`; };

function renderPins() {
  // paused: the pins of this moment; playing: a wider window so a pin stays long enough to be seen
  const span = vid.paused ? 0.6 : 1.5;
  const near = S.comments.filter((c) => c.video === S.video && c.pin && c.status !== 'dismissed' && Math.abs(c.t - vid.currentTime) < span);
  $('pinLayer').innerHTML = near.map((c) => `<div class="pin ${c.status}${c.id === S.focus ? ' focus' : ''}" data-pin="${esc(c.id)}" style="${pinStyle(c.pin)}" title="${esc(c.text)}">${S.comments.indexOf(c) + 1}</div>`).join('');
}

function renderComments() {
  renderReview();
  copyAhead();
  sceneCounts();
  // Done shows what Claude applied and what it answered
  const list = S.comments.filter((c) => c.status !== 'dismissed' && (S.filter === 'all' || c.status === S.filter || (S.filter === 'applied' && c.status === 'answered')));
  $('openCount').textContent = S.comments.filter((c) => c.status === 'open').length;
  $('comments').innerHTML = list.length ? list.map((c) => `
    <li class="comment ${c.status}${c.id === S.focus ? ' focus' : ''}" data-id="${esc(c.id)}" data-seek="${c.t}" data-video="${esc(c.video)}">
      <div class="top-row"><span class="no">${S.comments.indexOf(c) + 1}</span>
        <button class="when" data-seek="${c.t}" data-video="${esc(c.video)}" title="Go to this moment">${clockExact(c.t)}</button>
        <span class="where">${esc(c.scene ? `Scene ${c.scene.n} · ${c.scene.title}` : c.video)}</span></div>
      <div class="spot">${c.pin ? `spot ${Math.round(c.pin.x)}%, ${Math.round(c.pin.y)}%${c.pin.px ? ` · ${c.pin.px.x}, ${c.pin.px.y} px` : ''}` : 'whole frame'}${c.video !== S.video ? ` · ${esc(c.video.split('/').pop())}` : ''}</div>
      ${c.line ? `<p class="quote">${c.line.kind === 'source' ? 'Source' : 'Transcript'} ${c.line.n}: “${esc(c.line.text)}”</p>` : ''}
      <p>${esc(c.text)}</p>
      <div class="acts"><span class="status ${c.status === 'open' && c.sent_at ? 'sent' : ''}">${c.status === 'applied' ? `done${c.applied_in ? ` · ${esc(c.applied_in)}` : ''}` : c.status === 'answered' ? 'answered in the chat' : c.sent_at ? 'sent · Claude is on it' : 'open'}</span>
        <span class="spacer"></span>
        ${c.status === 'open' ? '<button data-act="dismissed">Dismiss</button>' : '<button data-act="open">Reopen</button>'}
        <button data-act="delete">Delete</button></div>
    </li>`).join('') : `<li class="none">${S.filter === 'open' ? 'No open comments. Press “+ Pin a comment” or A while watching.' : 'Nothing here yet.'}</li>`;
}

// ---- transcript: what the video says (output) or what its input says (source), block by block ----
const T = { kind: 'output', data: {}, now: null, userScroll: 0 };
async function loadTranscript(kind = T.kind) {
  if (!S.project) return;
  try { T.data[kind] = await api(`/api/projects/${S.project.id}/transcript?kind=${kind}`); } catch (err) {
    $('transcript').innerHTML = `<li class="none">The transcript could not be read: ${esc(err.message)}</li>`; report('error', `transcript: ${err.message}`); return;
  }
  if (kind === T.kind) renderTranscript();
}
function renderTranscript() {
  const d = T.data[T.kind];
  if (!d) { $('transcript').innerHTML = '<li class="none">Reading…</li>'; return; }
  const sourceVideo = T.kind === 'source' ? d.video : null;
  $('trSource').textContent = d.source ? `from ${d.source}${T.kind === 'source' ? (sourceVideo ? ` · plays ${sourceVideo.split('/').pop()}` : ' · its video is not in this project') : ''}` : '';
  const counts = new Map();
  for (const c of S.comments) if (c.line?.kind === T.kind && c.status === 'open') counts.set(c.line.n, (counts.get(c.line.n) ?? 0) + 1);
  $('transcript').innerHTML = d.lines.length ? d.lines.map((l) => `
    <li class="tr-line" data-n="${l.n}" tabindex="0">
      <span class="t">${clock(l.start)}<button class="ghost c ${counts.get(l.n) ? 'has' : ''}" data-comment-line="${l.n}" title="Comment on this block">${counts.get(l.n) ? `${counts.get(l.n)} note${counts.get(l.n) > 1 ? 's' : ''}` : 'Comment'}</button></span><span class="x">${esc(l.text)}</span>
    </li>`).join('')
    : `<li class="none">${T.kind === 'source' ? 'No source transcript: transcribe the input video with reelcrew transcribe (its files go to transcript/).' : 'This video has no transcript: no voice-over timeline, subtitles or captions were found.'}</li>`;
  T.now = null;
  trackTranscript();
}
/** The video a block plays in: the source video for the source transcript, else the video shown (not the source). */
function lineVideo(kind) {
  const src = T.data.source?.video;
  if (kind === 'source') return src ?? null;
  return S.video !== src ? S.video : (S.videos.find((v) => v.path !== src)?.path ?? S.video);
}
function lineAt(n) { return T.data[T.kind]?.lines.find((l) => l.n === n); }
$('transcript').addEventListener('scroll', () => { T.userScroll = Date.now(); });
$('transcript').addEventListener('click', (e) => {
  const li = e.target.closest('.tr-line');
  if (!li) return;
  const line = lineAt(Number(li.dataset.n));
  const video = lineVideo(T.kind);
  if (!video) toast('The source video is not in this project: the comment still names the block');
  if (video) seekTo(video, line.start + 0.01);
  if (e.target.closest('[data-comment-line]')) {
    S.pin = { line: { kind: T.kind, ...line }, t: line.start, video: video ?? S.video };
    const open = () => compose(null, line.start);
    if (video && video !== S.video) vid.addEventListener('loadedmetadata', () => setTimeout(open, 50), { once: true }); else open();
  }
});
/** Light the block being played (in its own video) and keep it in view unless the list was just scrolled by hand. */
function trackTranscript() {
  if ($('paneTranscript').hidden) return;
  const d = T.data[T.kind];
  if (!d?.lines.length) return;
  const src = T.data.source?.video;
  const inIts = T.kind === 'source' ? S.video === src : S.video !== src;
  const cur = inIts ? d.lines.find((l) => vid.currentTime >= l.start && vid.currentTime < l.end) ?? null : null;
  if (cur?.n === T.now) return;
  T.now = cur?.n ?? null;
  document.querySelectorAll('.tr-line').forEach((li) => li.classList.toggle('now', Number(li.dataset.n) === T.now));
  if (cur && Date.now() - T.userScroll > 3000) document.querySelector(`.tr-line[data-n="${cur.n}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
document.querySelector('.side-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-side]');
  if (!b) return;
  document.querySelectorAll('.side-tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  $('paneComments').hidden = b.dataset.side !== 'comments';
  $('paneTranscript').hidden = b.dataset.side !== 'transcript';
  if (b.dataset.side === 'transcript') { if (!T.data.source) loadTranscript('source'); if (T.data[T.kind]) renderTranscript(); else loadTranscript(); }
});
$('trKinds').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  T.kind = b.dataset.kind;
  $('trKinds').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  if (T.data[T.kind]) renderTranscript(); else loadTranscript();
});


// ---- volume: a mute button and a slider, remembered in this window ----
function showVolume() {
  const off = vid.muted || vid.volume === 0;
  $('muteWaves').toggleAttribute('hidden', off); $('muteCross').toggleAttribute('hidden', !off);
  $('mute').title = off ? 'Sound on (M)' : 'Mute (M)';
  $('volume').value = vid.muted ? 0 : vid.volume;
  $('volume').style.setProperty('--level', `${(vid.muted ? 0 : vid.volume) * 100}%`);
}
{
  const v = Number(remembered('studio.volume'));
  if (remembered('studio.volume') !== '' && v >= 0 && v <= 1) vid.volume = v;
  vid.muted = remembered('studio.muted') === '1';
  showVolume();
}
$('volume').addEventListener('input', () => { vid.volume = Number($('volume').value); vid.muted = vid.volume === 0; remembered('studio.volume', String(vid.volume)); remembered('studio.muted', vid.muted ? '1' : '0'); showVolume(); });
$('mute').addEventListener('click', () => { if (vid.muted && vid.volume === 0) vid.volume = 0.5; vid.muted = !vid.muted; remembered('studio.muted', vid.muted ? '1' : '0'); showVolume(); });
vid.addEventListener('volumechange', showVolume);

// ---- pinning a comment on the frame ----
/** Pin mode: the next click on the picture is the spot; Enter comments on the whole frame. `scene` when started from a scene card. */
function startPin(scene = null) {
  if (!S.video) return;
  vid.pause();
  pinHint();
  $('pop').hidden = true;
  S.pin = { scene, t: vid.currentTime };
  $('pinMode').hidden = false;
}
function stopPin() { S.pin = null; $('pinMode').hidden = true; $('pop').hidden = true; $('pinDraft').hidden = true; }

/** The composer: what it points at on top (scene, time, spot), the text, save. Placed next to the spot, inside the player. */
function compose(spot, at = null) {
  const t = at ?? vid.currentTime;
  const sc = S.pin?.scene ?? (S.pin?.line?.kind === 'source' ? null : sceneAt(t));
  S.pin = { ...S.pin, t, spot };
  $('pinMode').hidden = true;
  const r = frameRect();
  const draft = $('pinDraft');
  draft.hidden = !spot;
  if (spot) draft.style.cssText = pinStyle(spot);
  const line = S.pin?.line;
  $('popWhere').innerHTML = [sc ? `<span class="chip lime">Scene ${sc.n}</span>` : '', line ? `<span class="chip lime">${line.kind === 'source' ? 'Source' : 'Transcript'} ${line.n}</span>` : '', `<span class="chip">${clockExact(t)}</span>`,
    line ? '' : `<span class="chip">${spot ? `spot ${Math.round(spot.x)}%, ${Math.round(spot.y)}%` : 'whole frame'}</span>`,
    line ? `<span class="chip quote">“${esc(line.text.length > 90 ? `${line.text.slice(0, 89)}…` : line.text)}”</span>` : ''].join('');
  const pop = $('pop');
  pop.hidden = false;
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  const ax = spot ? r.offX + (spot.x / 100) * r.w : r.box.width / 2;
  const ay = spot ? r.offY + (spot.y / 100) * r.h : r.box.height / 2 - ph / 2;
  pop.style.left = `${Math.min(r.box.width - pw - 10, Math.max(10, ax - pw / 2))}px`;
  pop.style.top = `${spot && ay + 24 + ph > r.box.height ? Math.max(10, ay - ph - 24) : Math.min(r.box.height - ph - 10, Math.max(10, ay + (spot ? 24 : 0)))}px`;
  $('popText').value = '';
  $('popText').focus();
}
// a pin on the frame lights its comment in the list
$('pinLayer').addEventListener('click', (e) => {
  const pin = e.target.closest('[data-pin]');
  if (!pin) return;
  S.focus = pin.dataset.pin;
  renderPins(); markFocus();
});
$('pinMode').addEventListener('click', (e) => {
  vid.pause(); // playing: this is the moment (currentTime stops here)
  const r = frameRect();
  const x = ((e.clientX - r.box.left - r.offX) / r.w) * 100;
  const y = ((e.clientY - r.box.top - r.offY) / r.h) * 100;
  if (x < 0 || x > 100 || y < 0 || y > 100) return; // outside the picture (the letterbox)
  compose({ x, y });
});
$('popText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('pop').requestSubmit(); }
});
$('pop').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('popText').value.trim();
  if (!text) return $('popText').focus();
  const line = S.pin.line ?? null;
  const sc = S.pin.scene ?? (line?.kind === 'source' ? null : sceneAt(S.pin.t));
  try {
    const c = await api(`/api/projects/${S.project.id}/comments`, { method: 'POST', body: JSON.stringify({ video: S.pin.video ?? S.video, t: S.pin.t, pin: S.pin.spot ? { x: +S.pin.spot.x.toFixed(1), y: +S.pin.spot.y.toFixed(1) } : null, scene: sc ? { n: sc.n, title: sc.title } : null, line, text }) });
    S.comments.push(c);
    stopPin(); renderComments(); renderTimeline(); renderPins();
    toast(c.line ? `Comment saved on ${c.line.kind === 'source' ? 'source' : 'transcript'} block ${c.line.n}` : c.pin ? 'Comment pinned on the spot' : 'Comment saved');
    if (c.line) renderTranscript();
  } catch (err) { toast(`Not saved: ${err.message}`); report('error', `comment: ${err.message}`); }
});
$('popCancel').addEventListener('click', stopPin);

// ---- controls ----
$('video').addEventListener('change', (e) => selectVideo(e.target.value));
$('play').addEventListener('click', () => (vid.paused ? vid.play() : vid.pause()));
$('pinBtn').addEventListener('click', () => startPin());
// Full screen: the browser's own when it allows it; inside an app's embedded browser (Claude Desktop's Browser pane is
// Electron, and the app decides about full screen) or when refused, the player fills the page instead.
const EMBEDDED = IN_PANE || /Electron\//.test(navigator.userAgent);
function fillPage(on) {
  $('player').classList.toggle('filled', on);
  vid.controls = on;
  vid.setAttribute('controlslist', 'nofullscreen'); // its own full screen button would hit the same refusal
  $('unfill').hidden = !on;
}
async function fullScreen() {
  if (document.fullscreenElement) return document.exitFullscreen();
  if ($('player').classList.contains('filled')) return fillPage(false);
  if (!EMBEDDED && document.fullscreenEnabled) {
    try { await $('player').requestFullscreen(); report('info', 'full screen: browser', { source: navigator.userAgent }); return; } catch (err) { report('info', `full screen refused: ${err.message}`, { source: navigator.userAgent }); }
  }
  fillPage(true);
  report('info', `full screen: fill the page${IN_PANE ? ' (Browser pane)' : ''}`, { source: navigator.userAgent });
}
$('full').addEventListener('click', fullScreen);
// host mode: the video is on this computer, so Download shows it in the file manager (HOST.reveal); the label is the platform's
function revealVideo() {
  if (!S.video || !S.project) return;
  HT.reveal(S.project.id, S.video).catch((err) => { toast(`Not opened: ${err.message}`); report('error', `reveal: ${err.code ?? ''} ${err.message}`); });
}
function hostReveal() {
  const dl = $('download');
  dl.removeAttribute('href'); dl.removeAttribute('download');
  dl.textContent = HT.revealLabel(HOST.hello?.platform);
  dl.setAttribute('role', 'button'); dl.tabIndex = 0;
  dl.addEventListener('click', (e) => { e.preventDefault(); if (!dl.hasAttribute('disabled')) revealVideo(); });
  dl.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !dl.hasAttribute('disabled')) { e.preventDefault(); e.stopPropagation(); revealVideo(); } });
  $('noVideoReveal').textContent = dl.textContent;
  $('noVideoReveal').addEventListener('click', revealVideo);
}
$('unfill').addEventListener('click', () => fillPage(false));
// playing closes nothing: a comment being written keeps its moment, and "click the spot" stays on so the moment can be
// found by playing: the click pauses there and takes that exact time
vid.addEventListener('play', () => { $('play').textContent = '❚❚'; pinHint(); });
vid.addEventListener('pause', () => { $('play').textContent = '▶'; pinHint(); });
function pinHint() {
  $('pinHint').innerHTML = vid.paused
    ? 'Click the spot to comment on · <kbd>Enter</kbd> whole frame · <kbd>Space</kbd> play to find the moment · <kbd>Esc</kbd> cancel'
    : 'Playing: click the spot when you see it (the video stops right there) · <kbd>Esc</kbd> cancel';
}
vid.addEventListener('loadedmetadata', () => { renderScenes(); renderTimeline(); tick(); });
vid.addEventListener('error', () => { if (vid.getAttribute('src')) report('error', `video: ${vid.error?.message ?? vid.error?.code}`, { source: vid.currentSrc }); });
function tick() {
  const d = dur();
  $('clock').textContent = `${clock(vid.currentTime)} / ${clock(d)}`;
  $('head').style.left = `${(vid.currentTime / d) * 100}%`;
  $('played').style.width = `${(vid.currentTime / d) * 100}%`;
  const cur = sceneAt(vid.currentTime);
  document.querySelectorAll('.scene, .seg').forEach((el) => el.classList.toggle('on', cur && Number(el.dataset.i) === S.scenes.indexOf(cur)));
  renderPins();
  trackTranscript();
}
vid.addEventListener('timeupdate', tick);
// while playing, the played bar and the head move every frame (timeupdate alone comes ~4 times a second)
vid.addEventListener('play', function frame() { tick(); if (!vid.paused) requestAnimationFrame(frame); });
vid.addEventListener('seeked', tick);
$('timeline').addEventListener('click', (e) => { const b = $('timeline').getBoundingClientRect(); vid.currentTime = ((e.clientX - b.left) / b.width) * dur(); });
$('scenes').addEventListener('click', (e) => {
  const i = Number(e.target.closest('[data-i]')?.dataset.i);
  if (!Number.isInteger(i)) return;
  const s = S.scenes[i];
  vid.currentTime = sceneTime(s);
  if (e.target.closest('.ask')) {
    $('player').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); // narrow screens scroll the page
    startPin(s); // the seek above lands before the spot is clicked
  }
});
$('comments').addEventListener('click', async (e) => {
  const li = e.target.closest('.comment');
  if (!li) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) { seekTo(li.dataset.video, Number(li.dataset.seek), li.dataset.id); return; } // the card (or its time) goes there
  try {
    if (act === 'delete') { await api(`/api/projects/${S.project.id}/comments/${li.dataset.id}`, { method: 'DELETE' }); S.comments = S.comments.filter((c) => c.id !== li.dataset.id); }
    else { const c = await api(`/api/projects/${S.project.id}/comments/${li.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ status: act }) }); S.comments = S.comments.map((x) => (x.id === c.id ? c : x)); }
    renderComments(); renderTimeline(); renderPins();
  } catch (err) { toast(err.message); }
});
document.querySelector('.filters').addEventListener('click', (e) => {
  const f = e.target.dataset.filter;
  if (!f) return;
  S.filter = f;
  document.querySelectorAll('.filters button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === f)));
  renderComments();
});
// ---- sending the review to Claude (a `studio wait` in Claude's background picks it up) ----
function renderReview() {
  const fresh = S.comments.filter((c) => c.status === 'open' && !c.sent_at).length;   // not sent yet
  const pending = S.comments.filter((c) => c.status === 'open' && c.sent_at).length;  // sent, Claude working on them
  $('send').textContent = fresh ? `Send to Claude (${fresh})` : pending ? 'Sent: Claude is on it' : 'Approve video';
  $('send').title = fresh ? 'Send the new comments (the ones sent before are not sent again)' : pending ? 'Claude marks each comment done when it is applied' : 'No changes: tell Claude the video is good';
  $('send').disabled = !S.project || (!fresh && pending > 0);
  // Claude's wait on this project, else on another listed project (then a button switches to it)
  const live = (w) => w && Date.parse(w.until) > Date.now();
  const own = live(S.waiting) ? S.waiting : null;
  const other = own ? null : (S.waitingAll ?? []).find((w) => w.id !== S.project?.id && live(w));
  const w = own ?? other;
  $('waiting').hidden = !w;
  if (w) {
    const left = Math.max(0, Math.round((Date.parse(w.until) - Date.now()) / 1000));
    const clockText = `<b class="countdown">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b>`;
    $('waiting').innerHTML = own
      ? `Claude is waiting for your review ${clockText}<span>left, then the video counts as approved</span>`
      : `Claude is waiting for your review of <b>${esc(other.name)}</b> ${clockText}<span><button class="linkish" data-open-project="${esc(other.id)}">Open ${esc(other.name)}</button> to review it and send your comments.</span>`;
  }
}
/** The activity bar: a render in progress (from the render itself), else what Claude says it is doing. */
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function renderActivity() {
  const r = S.rendering?.[0];
  const c = S.claude;
  $('activity').hidden = !r && !c;
  if (r) {
    const pct = r.total ? Math.min(100, Math.round((r.done / r.total) * 100)) : 0;
    $('activityText').textContent = r.phase === 'joining' ? `Rendering ${r.out} · putting the parts together` : `Rendering ${r.out} · ${pct}%`;
    $('activityTime').textContent = r.eta_s != null && r.phase === 'frames' ? `about ${mmss(r.eta_s)} left` : mmss((Date.now() - Date.parse(r.started_at)) / 1000);
    $('activityBar').hidden = false;
    $('activityFill').style.width = `${r.phase === 'joining' ? 100 : pct}%`;
  } else if (c) {
    $('activityText').textContent = `Claude: ${c.text}`;
    $('activityTime').textContent = mmss((Date.now() - Date.parse(c.at)) / 1000);
    $('activityBar').hidden = true;
  }
}
setInterval(() => { renderReview(); renderActivity(); }, 1000); // the countdown and the activity clock tick every second
// a wait may start on any project: the list of waits is read every few seconds
setInterval(() => { if (!HOST_MODE || HT?.api) api('/api/state').then((st) => { S.waitingAll = st.waiting ?? []; }).catch(() => {}); }, 4000);
$('waiting').addEventListener('click', (e) => {
  const b = e.target.closest('[data-open-project]');
  if (b) openProject(b.dataset.openProject);
});
addEventListener('resize', renderPins);
$('send').addEventListener('click', async () => {
  try {
    const r = await api(`/api/projects/${S.project.id}/send`, { method: 'POST', body: '{}' });
    for (const c of S.comments) if (r.ids.includes(c.id)) c.sent_at = r.at;
    renderComments();
    const what = r.verdict === 'changes' ? `${r.ids.length} comment${r.ids.length === 1 ? '' : 's'} sent` : 'Video approved';
    // Claude running in this window and no background wait to deliver it: type the review into Claude's prompt
    let typed = false;
    toast(r.waiting ? `${what}: Claude is on it` : typed ? `${what}: sent to Claude below` : `${what}. Claude is not waiting: tell Claude “check the studio” in the chat`);
  } catch (err) { toast(`Not sent: ${err.message}`); report('error', `send: ${err.message}`); }
});
// Copy in a host's panel: the clipboard API is refused there and `execCommand('copy')` works only while the click's
// activation lasts, so the text is read ahead (each time the comments change) and copied inside the click, with no wait.
// When it is not there yet the click reads it and copies when it arrives; if the activation ran out by then, the text is
// ready and the next press copies it at once.
const COPY = { text: null, fresh: false, seq: 0, timer: 0 };
function copyRefresh() {
  if (!S.project) return Promise.resolve(null);
  const seq = ++COPY.seq;
  const id = S.project.id;
  return api(`/api/projects/${id}/comments.txt`).then(({ text }) => {
    if (seq === COPY.seq && S.project?.id === id) { COPY.text = text; COPY.fresh = true; }
    return text;
  }).catch((err) => { report('error', `copy text: ${err.message}`); return null; });
}
function copyAhead() {
  if (!HOST_MODE) return;
  COPY.fresh = false;
  clearTimeout(COPY.timer);
  COPY.timer = setTimeout(copyRefresh, 250);
}
$('copy').addEventListener('click', async () => {
  try {
    let text;
    let waited = false;
    if (HOST_MODE && COPY.fresh && COPY.text !== null) text = COPY.text;
    else {
      waited = true;
      text = HOST_MODE ? await copyRefresh() : (await api(`/api/projects/${S.project.id}/comments.txt`)).text;
      if (text === null) throw new Error('the comments could not be read');
    }
    if (!(await copyText(text))) throw new Error(HOST_MODE && waited ? 'the text is ready: press Copy again' : 'the clipboard is not available here');
    toast('Copied: paste it into your chat with Claude');
  } catch (err) { toast(`Not copied: ${err.message}`); report('error', `copy: ${err.message}`); }
});
addEventListener('keydown', (e) => {
  if (!$('regions').hidden) return; // the Regions view has its own keys
  if (e.target.matches('textarea, input, select')) { if (e.key === 'Escape') stopPin(); return; }
  if (e.target === vid && vid.controls && e.key !== 'Escape') return; // the video's own controls have the keys
  if (e.key === ' ') { e.preventDefault(); vid.paused ? vid.play() : vid.pause(); }
  else if (e.key === 'Enter' && S.pin && !$('pinMode').hidden) { e.preventDefault(); vid.pause(); compose(null); }
  else if (e.key === 'a' || e.key === 'A') startPin();
  else if (e.key === 'Escape') { if (S.pin) stopPin(); else fillPage(false); }
  else if (e.key === 'f' || e.key === 'F') fullScreen();
  else if (e.key === 'm' || e.key === 'M') $('mute').click();
  else if (e.key === 'ArrowRight') vid.currentTime = Math.min(dur(), vid.currentTime + (e.shiftKey ? 5 : 1 / 30));
  else if (e.key === 'ArrowLeft') vid.currentTime = Math.max(0, vid.currentTime - (e.shiftKey ? 5 : 1 / 30));
});

// ---- the Regions view: a skill project's scenes (video/scenes/<scene>.png + .annotation.json). The user moves and
// resizes each region's box, orders and times the regions, links their subtitles, plays a rectangle preview of the
// reveal and saves the annotation back (PUT /api/projects/:id/regions/:name). An annotation the agent rewrites while
// the view is open reloads; a scene with unsaved edits asks first. ----
const RG = { scenes: [], idx: -1, sel: 0, time: 0, playing: false, last: 0, boxes: true, drag: null, dragRow: -1, img: null, paper: '#fdf0d0', project: null };
const rgCanvas = $('rgCanvas');
const rgCtx = rgCanvas.getContext('2d');
const rgMask = document.createElement('canvas');
const rgMaskCtx = rgMask.getContext('2d');
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const rgScene = () => RG.scenes[RG.idx] ?? null;
const rgCfg = () => rgScene()?.cfg ?? null;
const rgEls = () => rgCfg()?.elements ?? [];
const rgEnd = (e) => e.reveal.startMs + e.reveal.durationMs;
const rgLastEnd = (cfg) => (cfg.elements.length ? Math.max(...cfg.elements.map(rgEnd)) : 0);
/** The scene's length: its sceneDurationMs, else the last region's end and a 0.5 s hold, at least 1 s. */
const rgTotal = (cfg = rgCfg()) => (cfg ? Math.max(Number(cfg.sceneDurationMs) || 0, rgLastEnd(cfg) + 500, 1000) : 1000);
const rgDirty = () => RG.scenes.filter((s) => s.dirty);
const rgRegionsShown = () => !$('regions').hidden;

/** A scene as the view edits it: a copy of the file's annotation, the regions in `sequence` order. */
function rgEditable(entry) {
  if (!entry.annotation) return null;
  const cfg = structuredClone(entry.annotation);
  if (!Array.isArray(cfg.elements)) cfg.elements = [];
  cfg.elements.sort((a, b) => (Number(a.sequence) || 0) - (Number(b.sequence) || 0));
  return cfg;
}

async function loadRegions(id, { keepScene = null } = {}) {
  const d = await api(`/api/projects/${id}/regions`);
  if (S.project?.id !== id) return;
  const prev = new Map(RG.scenes.map((s) => [s.name, s]));
  const fresh = RG.project !== id;
  const shown = fresh ? null : rgScene()?.name;
  RG.project = id;
  RG.scenes = d.scenes.map((e) => {
    const old = fresh ? null : prev.get(e.name);
    if (old?.dirty) {
      // edits not saved: the file on disk changed under them, so the user chooses (Reload or Keep mine)
      if (e.mtime !== old.mtime) old.disk = e;
      return old;
    }
    if (old && old.mtime === e.mtime && !old.error === !e.error) return { ...old, entry: e, image: e.image };
    if (old && old.mtime !== e.mtime && old.cfg) toast(`${e.name} changed on disk: reloaded`);
    return { name: e.name, image: e.image, entry: e, mtime: e.mtime, cfg: rgEditable(e), error: e.error ?? null, note: e.note ?? null, dirty: false, disk: null };
  });
  $('regionsTab').hidden = !RG.scenes.length && $('regions').hidden;
  if (!rgRegionsShown()) return;
  // a scene asked for by name (open_studio) that the project does not have: say so, never show another one silently
  if (keepScene && RG.scenes.length && !RG.scenes.some((s) => s.name === keepScene)) toast(`No scene named ${keepScene} in video/scenes/: showing ${RG.scenes[0].name}`);
  const at = Math.max(0, RG.scenes.findIndex((s) => s.name === (keepScene ?? shown)));
  rgFillPicker();
  await rgOpen(RG.scenes.length ? at : -1, { keep: Boolean(shown) && shown === RG.scenes[at]?.name });
}

/** A scene's line in the picker: its number, name, the unsaved mark and what is missing. */
const rgOptionText = (s, i) => `${i + 1}. ${s.name}${s.dirty ? ' ●' : ''}${s.cfg ? '' : s.error ? ' (cannot be read)' : ' (no annotation yet)'}`;
function rgFillPicker() {
  $('rgScene').innerHTML = RG.scenes.map((s, i) => `<option value="${i}">${esc(rgOptionText(s, i))}</option>`).join('');
  $('rgCount').textContent = RG.scenes.length ? `${RG.scenes.length} scene${RG.scenes.length === 1 ? '' : 's'}, ${RG.scenes.filter((s) => s.cfg).length} annotated` : '';
  for (const b of ['rgPrev', 'rgNext', 'rgScene']) $(b).disabled = RG.scenes.length < 2 && b !== 'rgScene';
}

/** Show scene `i`: playback pauses; `keep` keeps the selection and time (the same scene, reloaded). */
async function rgOpen(i, { keep = false } = {}) {
  if (i >= RG.scenes.length || (i < 0 && RG.scenes.length)) return;
  rgPause();
  RG.idx = i;
  if (!keep) { RG.sel = 0; RG.time = 0; }
  const sc = rgScene();
  $('rgScene').value = String(i);
  if (!sc) {
    rgEmpty('No scenes yet: the skill puts each scene\'s image and its .annotation.json in video/scenes/ of the project.');
    rgSync();
    return;
  }
  if (!RG.img || RG.img.dataset.src !== sc.image) {
    const img = new Image();
    img.dataset.src = sc.image;
    const src = await mediaSrc(sc.image, 'stills').catch(() => '');
    await new Promise((ok) => { img.onload = ok; img.onerror = ok; img.src = src; });
    if (rgScene() !== sc) return;
    if (!img.naturalWidth) { rgEmpty(`The image of ${sc.name} could not be loaded.`); rgSync(); return; }
    RG.img = img;
    rgPaper();
  }
  // without an annotation the image shows with what is missing: the studio only rewrites a file the skill made
  $('rgEmpty').textContent = sc.cfg ? '' : sc.error ? `${sc.name}.annotation.json cannot be read: ${sc.error}. Fix the file (or ask Claude to); the view reloads it.` : `No annotation yet for ${sc.name}: ask Claude to write video/scenes/${sc.name}.annotation.json.`;
  $('rgEmpty').hidden = Boolean(sc.cfg);
  rgCanvas.hidden = false;
  RG.sel = clampN(RG.sel, 0, Math.max(0, rgEls().length - 1));
  rgSync();
  rgSetTime(Math.min(RG.time, rgTotal()));
}

function rgEmpty(text) { $('rgEmpty').textContent = text; $('rgEmpty').hidden = false; rgCanvas.hidden = true; }

/** The paper colour: the average of the image's four corners (the preview fills with it before a region shows). */
function rgPaper() {
  try {
    const t = document.createElement('canvas'); t.width = RG.img.naturalWidth; t.height = RG.img.naturalHeight;
    const c = t.getContext('2d'); c.drawImage(RG.img, 0, 0);
    const w = t.width, h = t.height; let r = 0, g = 0, b = 0;
    for (const [x, y] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) { const d = c.getImageData(x, y, 1, 1).data; r += d[0]; g += d[1]; b += d[2]; }
    RG.paper = `rgb(${Math.round(r / 4)},${Math.round(g / 4)},${Math.round(b / 4)})`;
  } catch { RG.paper = '#fdf0d0'; }
}

// the rectangle proxy of the reveal: each region uncovers along its direction; later regions and protected regions
// are cut out of what it shows (destination-out); the hand follows the region being drawn
const rgProgress = (t, e) => clampN((t - e.reveal.startMs) / e.reveal.durationMs, 0, 1);
const rgWobble = (a, s) => (Math.sin(a * Math.PI * 2 * 3 + s) * 1.8 + Math.sin(a * Math.PI * 2 * 7.3 + s * 1.7) * 0.7) * Math.sin(a * Math.PI);
function rgTip(e, p) {
  const hp = e.handPath ?? {};
  const s = hp.start ?? [e.region.x, e.region.y], end = hp.end ?? [e.region.x, e.region.y + e.region.height];
  const w = rgWobble(p, e.region.x * 0.13 + e.region.y * 0.27);
  const x = s[0] + (end[0] - s[0]) * p, y = s[1] + (end[1] - s[1]) * p;
  return ['top_to_bottom', 'bottom_to_top'].includes(e.reveal.direction) ? [x + w, y] : [x, y + w];
}
function rgRect(e, p) {
  const r = e.region;
  if (e.reveal.direction === 'left_to_right') return [r.x, r.y, r.x + r.width * p, r.y + r.height];
  if (e.reveal.direction === 'right_to_left') return [r.x + r.width * (1 - p), r.y, r.x + r.width, r.y + r.height];
  if (e.reveal.direction === 'bottom_to_top') return [r.x, r.y + r.height * (1 - p), r.x + r.width, r.y + r.height];
  return [r.x, r.y, r.x + r.width, r.y + r.height * p];
}
/** A hand holding a pen, its tip at (x, y), drawn at the canvas' scale (the source's hand image is not shipped). */
function rgHand(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s); ctx.rotate(-0.55);
  ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = '#1b1b1b';
  ctx.fillStyle = '#2b2b2b';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(10, -14); ctx.lineTo(-10, -14); ctx.closePath(); ctx.fill(); ctx.stroke(); // the nib
  ctx.fillStyle = '#f2f2f2';
  ctx.beginPath(); ctx.rect(-10, -150, 20, 136); ctx.fill(); ctx.stroke();                                                  // the pen
  ctx.fillStyle = '#ffe0c2';
  ctx.beginPath(); ctx.ellipse(-4, -112, 46, 38, 0.25, 0, Math.PI * 2); ctx.fill(); ctx.stroke();                         // the hand
  ctx.beginPath(); ctx.ellipse(-30, -78, 16, 26, -0.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();                         // the thumb
  ctx.restore();
}
function rgRender() {
  const cfg = rgCfg();
  if (!RG.img || rgCanvas.hidden) return;
  const w = cfg?.canvas?.width || RG.img.naturalWidth, h = cfg?.canvas?.height || RG.img.naturalHeight;
  if (rgCanvas.width !== w) rgCanvas.width = w;
  if (rgCanvas.height !== h) rgCanvas.height = h;
  rgCtx.fillStyle = RG.paper; rgCtx.fillRect(0, 0, w, h);
  const arr = rgEls();
  const done = cfg ? rgLastEnd(cfg) : 0;
  // the full image when not playing at 0, with no regions, or after the end
  if (!arr.length || (!RG.playing && RG.time <= 0) || RG.time >= done + 500) rgCtx.drawImage(RG.img, 0, 0, w, h);
  else {
    let active = null;
    const ordered = arr.slice().sort((a, b) => a.reveal.startMs - b.reveal.startMs);
    rgMask.width = w; rgMask.height = h; rgMaskCtx.clearRect(0, 0, w, h);
    ordered.forEach((e, k) => {
      const p = rgProgress(RG.time, e);
      if (!p) return;
      const [x, y, x2, y2] = rgRect(e, p);
      rgMaskCtx.save(); rgMaskCtx.beginPath(); rgMaskCtx.rect(x, y, x2 - x, y2 - y); rgMaskCtx.clip(); rgMaskCtx.drawImage(RG.img, 0, 0, w, h); rgMaskCtx.restore();
      rgMaskCtx.save(); rgMaskCtx.globalCompositeOperation = 'destination-out'; rgMaskCtx.fillStyle = '#000';
      for (const later of ordered.slice(k + 1)) rgMaskCtx.fillRect(later.region.x, later.region.y, later.region.width, later.region.height);
      for (const pr of e.reveal.protectedRegions ?? []) rgMaskCtx.fillRect(pr.x, pr.y, pr.width, pr.height);
      rgMaskCtx.restore();
      if (p > 0 && p < 1) active = [e, p];
    });
    rgCtx.drawImage(rgMask, 0, 0);
    if (active) { const [tx, ty] = rgTip(...active); rgHand(rgCtx, tx, ty, (w / 1672) * 0.9); }
  }
  if (RG.boxes && arr.length) rgOverlay();
}
const rgHandles = (r) => ({ tl: [r.x, r.y], t: [r.x + r.width / 2, r.y], tr: [r.x + r.width, r.y], r: [r.x + r.width, r.y + r.height / 2], br: [r.x + r.width, r.y + r.height], b: [r.x + r.width / 2, r.y + r.height], bl: [r.x, r.y + r.height], l: [r.x, r.y + r.height / 2] });
function rgOverlay() {
  rgEls().forEach((e, i) => {
    const r = e.region, on = i === RG.sel;
    const ctx = rgCtx;
    ctx.save();
    ctx.strokeStyle = on ? '#3b82f6' : '#e97036';
    ctx.fillStyle = on ? 'rgba(59,130,246,.12)' : 'rgba(233,112,54,.07)';
    ctx.lineWidth = on ? 5 : 3; ctx.setLineDash(on ? [] : [10, 7]);
    if (on) ctx.fillRect(r.x, r.y, r.width, r.height);
    ctx.strokeRect(r.x, r.y, r.width, r.height); ctx.setLineDash([]);
    ctx.fillStyle = on ? '#3b82f6' : '#e97036';
    ctx.beginPath(); ctx.arc(r.x + 18, r.y + 18, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px "Space Grotesk", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), r.x + 18, r.y + 18);
    if (on) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 3;
      for (const [x, y] of Object.values(rgHandles(r))) { ctx.fillRect(x - 10, y - 10, 20, 20); ctx.strokeRect(x - 10, y - 10, 20, 20); }
    }
    ctx.restore();
  });
}

/** Everything around the canvas from the state: picker, list, subtitles, fields, buttons, the dirty mark. */
function rgSync() { rgFields(); rgList(); rgSubs(); rgButtons(); rgRender(); }

function rgList() {
  const arr = rgEls();
  $('rgElemCount').textContent = rgCfg() ? `(${arr.length})` : '';
  $('rgList').innerHTML = arr.map((e, i) => `<li draggable="true" data-i="${i}" class="${i === RG.sel ? 'sel' : ''}"><span class="grip" aria-hidden="true">⋮⋮</span><span class="o">#${i + 1}</span><span class="t">${(e.reveal.startMs / 1000).toFixed(1)}s</span><span class="nm">${esc(e.label ?? e.id ?? '')}</span></li>`).join('');
  // the renderer draws by startMs: a list order (sequence) that differs from it is not what the video shows
  const byStart = arr.map((e, i) => [e.reveal.startMs, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
  $('rgOrderWarn').hidden = byStart.every((i, k) => i === k);
}
function rgSubs() {
  $('rgSubs').innerHTML = rgEls().map((e, i) => {
    const txt = String(e.subtitle ?? '').trim();
    return `<li data-i="${i}" class="${i === RG.sel ? 'sel' : ''}${txt ? '' : ' blank'}"><span class="o">#${i + 1}</span><span class="s">${txt ? esc(txt) : '(no subtitle)'}</span></li>`;
  }).join('');
}
const RG_FIELDS = ['rgLabel', 'rgX', 'rgY', 'rgW', 'rgH', 'rgDir', 'rgStart', 'rgEnd', 'rgDur', 'rgSub'];
function rgFields() {
  const e = rgEls()[RG.sel];
  for (const id of RG_FIELDS) $(id).disabled = !e || id === 'rgDur';
  $('rgDel').disabled = !e;
  $('rgAdd').disabled = !rgCfg();
  if (!e) { for (const id of RG_FIELDS) $(id).value = ''; return; }
  $('rgLabel').value = e.label ?? '';
  $('rgX').value = Math.round(e.region.x); $('rgY').value = Math.round(e.region.y);
  $('rgW').value = Math.round(e.region.width); $('rgH').value = Math.round(e.region.height);
  $('rgDir').value = e.reveal.direction;
  $('rgStart').value = e.reveal.startMs; $('rgEnd').value = rgEnd(e); $('rgDur').value = e.reveal.durationMs;
  if (document.activeElement !== $('rgSub')) $('rgSub').value = e.subtitle ?? '';
}
function rgButtons() {
  const sc = rgScene();
  $('rgSave').disabled = !sc?.dirty;
  $('rgSaveAll').disabled = !rgDirty().length;
  $('rgDirty').textContent = sc?.dirty ? '● Unsaved' : rgDirty().length ? `● ${rgDirty().length} unsaved` : '';
  $('rgDisk').hidden = !sc?.disk;
  $('rgPlay').disabled = $('rgTime').disabled = !sc?.cfg;
  const opt = $('rgScene').options[RG.idx];
  if (opt && sc) opt.textContent = rgOptionText(sc, RG.idx);
}

function rgSelect(i) { RG.sel = i; rgSync(); }
function rgMarkDirty() { const sc = rgScene(); if (sc) sc.dirty = true; rgButtons(); }

/** The hand's path from the box and the direction: from the centre to the edge the reveal moves towards. */
function rgHandPath(e) {
  const r = e.region, d = e.reveal.direction;
  e.handPath = e.handPath ?? {};
  e.handPath.start = [r.x + r.width / 2, r.y + r.height / 2];
  e.handPath.end = d === 'left_to_right' ? [r.x + r.width, r.y + r.height / 2]
    : d === 'right_to_left' ? [r.x, r.y + r.height / 2]
      : d === 'bottom_to_top' ? [r.x + r.width / 2, r.y] : [r.x + r.width / 2, r.y + r.height];
  e.handPath.easing = e.handPath.easing ?? 'easeInOut';
}

function rgApplyFields() {
  const e = rgEls()[RG.sel], cfg = rgCfg();
  if (!e) return;
  const W = cfg.canvas.width, H = cfg.canvas.height;
  e.label = $('rgLabel').value;
  e.region.width = clampN(Math.round(+$('rgW').value || 1), 1, W);
  e.region.height = clampN(Math.round(+$('rgH').value || 1), 1, H);
  e.region.x = clampN(Math.round(+$('rgX').value || 0), 0, W - e.region.width);
  e.region.y = clampN(Math.round(+$('rgY').value || 0), 0, H - e.region.height);
  e.reveal.direction = $('rgDir').value;
  const start = Math.max(0, Math.round(+$('rgStart').value || 0));
  const end = Math.max(start + 100, Math.round(+$('rgEnd').value || 0));
  e.reveal.startMs = start; e.reveal.durationMs = end - start;
  rgHandPath(e);
  rgMarkDirty();
  $('rgDur').value = e.reveal.durationMs;
  rgList(); rgSubs(); rgSetTime(Math.min(RG.time, rgTotal()));
}
// numbers are applied when typed; the end is kept at least 100 ms after the start once the field is left
for (const id of ['rgLabel', 'rgX', 'rgY', 'rgW', 'rgH', 'rgDir', 'rgStart', 'rgEnd']) {
  $(id).addEventListener('input', rgApplyFields);
  $(id).addEventListener('change', () => { rgApplyFields(); rgFields(); });
}
$('rgSub').addEventListener('input', () => { const e = rgEls()[RG.sel]; if (!e) return; e.subtitle = $('rgSub').value; rgMarkDirty(); rgSubs(); });

// the region list: click selects, drag reorders (sequence = position)
const rgSelectRow = (ev) => { const li = ev.target.closest('li[data-i]'); if (li) rgSelect(Number(li.dataset.i)); };
$('rgList').addEventListener('click', rgSelectRow);
$('rgList').addEventListener('dragstart', (ev) => { const li = ev.target.closest('li[data-i]'); if (!li) return; RG.dragRow = Number(li.dataset.i); li.classList.add('dragging'); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', li.dataset.i); });
$('rgList').addEventListener('dragend', () => { for (const li of $('rgList').children) li.classList.remove('dragging', 'over'); });
$('rgList').addEventListener('dragover', (ev) => { const li = ev.target.closest('li[data-i]'); if (!li) return; ev.preventDefault(); for (const x of $('rgList').children) x.classList.toggle('over', x === li); });
$('rgList').addEventListener('drop', (ev) => { const li = ev.target.closest('li[data-i]'); if (!li) return; ev.preventDefault(); rgReorder(RG.dragRow, Number(li.dataset.i)); });
function rgReorder(from, to) {
  const arr = rgEls();
  if (from < 0 || to < 0 || from === to || from >= arr.length || to >= arr.length) return;
  const [m] = arr.splice(from, 1); arr.splice(to, 0, m);
  arr.forEach((e, i) => { e.sequence = i + 1; });
  RG.sel = to; rgMarkDirty(); rgSync();
}
$('rgSubs').addEventListener('click', rgSelectRow);

// add and delete: sequence is renumbered either way
$('rgAdd').addEventListener('click', () => {
  const cfg = rgCfg();
  if (!cfg) return;
  const arr = cfg.elements, W = cfg.canvas.width, H = cfg.canvas.height, seq = arr.length + 1;
  const lastEnd = arr.length ? Math.max(...arr.map(rgEnd)) : 300;
  let id = `region_${seq}`;
  for (let k = seq; arr.some((e) => e.id === id); k += 1) id = `region_${k + 1}`;
  const e = { id, label: 'New region', sequence: seq, narrativeRole: '', type: 'object', subtitle: '',
    region: { x: Math.round(W * 0.1), y: Math.round(H * 0.1), width: Math.round(W * 0.25), height: Math.round(H * 0.3) },
    reveal: { direction: 'top_to_bottom', startMs: lastEnd + 200, durationMs: 2000, maskPaddingPx: 22, protectedRegions: [] }, handPath: {} };
  rgHandPath(e); arr.push(e); RG.sel = arr.length - 1; rgMarkDirty(); rgSync();
});
$('rgDel').addEventListener('click', () => {
  const arr = rgEls();
  if (RG.sel < 0 || RG.sel >= arr.length) return;
  arr.splice(RG.sel, 1); arr.forEach((e, i) => { e.sequence = i + 1; });
  RG.sel = Math.max(0, RG.sel - 1); rgMarkDirty(); rgSync();
});

// the canvas: drag inside a box moves it, a handle resizes it (20 px at least, inside the canvas, whole pixels);
// a 16 px slop around each box, and the topmost box first
function rgPoint(ev) { const b = rgCanvas.getBoundingClientRect(); return { x: ((ev.clientX - b.left) * rgCanvas.width) / b.width, y: ((ev.clientY - b.top) * rgCanvas.height) / b.height }; }
function rgHandleAt(p, r) { for (const [name, [x, y]] of Object.entries(rgHandles(r))) if (Math.abs(p.x - x) <= 16 && Math.abs(p.y - y) <= 16) return name; return null; }
rgCanvas.addEventListener('pointerdown', (ev) => {
  const arr = rgEls(), p = rgPoint(ev);
  for (let i = arr.length - 1; i >= 0; i--) {
    const r = arr[i].region;
    if (p.x >= r.x - 16 && p.x <= r.x + r.width + 16 && p.y >= r.y - 16 && p.y <= r.y + r.height + 16) {
      RG.sel = i;
      RG.drag = { handle: rgHandleAt(p, r) ?? 'move', point: p, rect: { ...r } };
      rgCanvas.setPointerCapture(ev.pointerId);
      rgSync();
      return;
    }
  }
});
rgCanvas.addEventListener('pointermove', (ev) => {
  if (!RG.drag) return;
  const e = rgEls()[RG.sel];
  if (!e) return;
  const p = rgPoint(ev), r = e.region, base = RG.drag.rect, dx = p.x - RG.drag.point.x, dy = p.y - RG.drag.point.y;
  const W = rgCfg().canvas.width, H = rgCfg().canvas.height, min = 20, h = RG.drag.handle;
  if (h === 'move') { r.x = Math.round(clampN(base.x + dx, 0, W - base.width)); r.y = Math.round(clampN(base.y + dy, 0, H - base.height)); }
  else {
    let left = base.x, right = base.x + base.width, top = base.y, bottom = base.y + base.height;
    if (h.includes('l')) left = clampN(base.x + dx, 0, right - min);
    if (h.includes('r')) right = clampN(base.x + base.width + dx, left + min, W);
    if (h.includes('t')) top = clampN(base.y + dy, 0, bottom - min);
    if (h.includes('b')) bottom = clampN(base.y + base.height + dy, top + min, H);
    r.x = Math.round(left); r.y = Math.round(top); r.width = Math.round(right - left); r.height = Math.round(bottom - top);
  }
  rgHandPath(e); rgMarkDirty(); rgFields(); rgRender();
});
const rgDrop = () => { if (RG.drag) { RG.drag = null; rgList(); } };
rgCanvas.addEventListener('pointerup', rgDrop);
rgCanvas.addEventListener('pointercancel', rgDrop);
$('rgBoxes').addEventListener('change', (ev) => { RG.boxes = ev.target.checked; rgRender(); });

// the timeline and playback (restarts at the end)
function rgSetTime(ms) {
  const total = rgTotal();
  RG.time = clampN(ms, 0, total);
  $('rgTime').value = String(Math.round((RG.time / total) * 1000));
  $('rgClock').textContent = `${(RG.time / 1000).toFixed(2)} s / ${(total / 1000).toFixed(2)} s`;
  rgRender();
}
$('rgTime').addEventListener('input', (ev) => { rgPause(); rgSetTime((Number(ev.target.value) / 1000) * rgTotal()); });
$('rgPlay').addEventListener('click', () => (RG.playing ? rgPause() : rgPlay()));
function rgPlay() {
  if (!rgCfg()) return;
  if (RG.time >= rgTotal()) RG.time = 0;
  RG.playing = true; $('rgPlay').textContent = '⏸'; RG.last = performance.now();
  requestAnimationFrame(rgTick);
}
function rgPause() { RG.playing = false; $('rgPlay').textContent = '▶'; }
function rgTick(ts) {
  if (!RG.playing) return;
  rgSetTime(RG.time + (ts - RG.last)); RG.last = ts;
  if (RG.time >= rgTotal()) { rgPause(); rgRender(); return; }
  requestAnimationFrame(rgTick);
}

// saving: each saved scene's sceneDurationMs is aligned to its regions (the last end and a 0.5 s hold, 1 s at least)
async function rgSave(sc) {
  const cfg = sc.cfg;
  cfg.elements.forEach((e, i) => { e.sequence = i + 1; }); // the list order, as the view shows it
  cfg.sceneDurationMs = rgTotal(cfg);
  try {
    const r = await api(`/api/projects/${RG.project}/regions/${encodeURIComponent(sc.name)}`, { method: 'PUT', body: JSON.stringify(cfg) });
    sc.mtime = r.mtime; sc.dirty = false; sc.disk = null;
    toast(`Saved ${r.saved}`);
    return true;
  } catch (err) {
    toast(`${sc.name} not saved: ${err.message}`);
    report('info', `regions save: ${err.code ?? ''} ${err.message}`);
    return false;
  } finally { if (sc === rgScene()) rgSetTime(Math.min(RG.time, rgTotal())); rgButtons(); }
}
$('rgSave').addEventListener('click', () => { const sc = rgScene(); if (sc?.dirty) rgSave(sc); });
$('rgSaveAll').addEventListener('click', async () => { for (const sc of rgDirty()) await rgSave(sc); rgFillPicker(); $('rgScene').value = String(RG.idx); });

// a scene changed on disk while it has unsaved edits: take the file, or keep the edits (a save then overwrites it)
$('rgReload').addEventListener('click', () => {
  const sc = rgScene();
  if (!sc?.disk) return;
  Object.assign(sc, { entry: sc.disk, image: sc.disk.image, mtime: sc.disk.mtime, cfg: rgEditable(sc.disk), error: sc.disk.error ?? null, note: sc.disk.note ?? null, dirty: false, disk: null });
  RG.img = null;
  rgOpen(RG.idx, { keep: true });
  toast(`${sc.name} reloaded from disk`);
});
$('rgKeep').addEventListener('click', () => { const sc = rgScene(); if (!sc?.disk) return; sc.mtime = sc.disk.mtime; sc.disk = null; rgButtons(); });

// scenes
$('rgScene').addEventListener('change', (ev) => rgOpen(Number(ev.target.value)));
$('rgPrev').addEventListener('click', () => rgOpen(RG.idx - 1));
$('rgNext').addEventListener('click', () => rgOpen(RG.idx + 1));

// keys (off while typing in a field): Space plays, ← → change scene, Delete removes the selected region
addEventListener('keydown', (e) => {
  if (!rgRegionsShown() || e.target.matches('textarea, input, select')) return;
  if (e.key === ' ') { e.preventDefault(); RG.playing ? rgPause() : rgPlay(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); rgOpen(RG.idx + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); rgOpen(RG.idx - 1); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && rgEls()[RG.sel]) { e.preventDefault(); $('rgDel').click(); }
});
addEventListener('beforeunload', (e) => { if (rgDirty().length) { e.preventDefault(); e.returnValue = ''; } });

/** Open the Regions view (on `scene` when given). */
async function showRegions(scene = null) {
  $('regionsTab').hidden = false;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === 'regions')));
  for (const id of ['review', 'library', 'setup', 'diag']) $(id).hidden = true;
  $('regions').hidden = false;
  vid.pause();
  if (!S.project) { rgEmpty('Open a project first.'); return; }
  await loadRegions(S.project.id, { keepScene: scene });
}

// ---- tabs and diagnostics ----
document.querySelector('.tabs').addEventListener('click', async (e) => {
  const tab = e.target.dataset.tab;
  if (!tab) return;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  if (tab === 'regions') { showRegions().catch((err) => toast(`The scenes could not be read: ${err.message}`)); return; }
  rgPause();
  $('regions').hidden = true;
  $('review').hidden = tab !== 'review' || !S.project;
  $('home').hidden = tab !== 'review' || Boolean(S.project) || !(HOST_MODE || WINDOW_UI); // Studio in Claude's pane has no picker
  $('setup').hidden = tab !== 'setup';
  $('library').hidden = tab !== 'library';
  if (tab === 'setup') $('setupHint').hidden = true;
  if (tab === 'library' && !L.loaded) loadLibrary();
  $('diag').hidden = tab !== 'diag';
  if (tab === 'diag') showDiagnostics();
  if (tab === 'setup') loadSetup();
});
// ---- copying: the clipboard API, else a selected text area (an embedded browser may refuse the clipboard) ----
async function copyText(text) {
  // a host's panel refuses the clipboard API: the selected text area is copied inside the click, with no await before it
  if (!HOST_MODE) { try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ } }
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
  document.body.append(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

// ---- library: every sound, music clip and image reelcrew generated; copy an id to reuse it in the chat ----
const L = { kind: '', search: '', limit: 60, loaded: false, playing: null };
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
function libFacts(e) {
  const m = e.media ?? {};
  return [m.duration !== undefined && mmss(m.duration), m.lufs !== undefined && `${m.lufs.toFixed(1)} LUFS`, m.width && `${m.width}×${m.height}`, m.aspect, e.bytes && size(e.bytes)].filter(Boolean).join(' · ');
}
async function loadLibrary() {
  L.loaded = true;
  if (HOST_MODE) { $('libAudio').pause(); $('libAudio').removeAttribute('src'); HT.revoke('library'); } // the list is read again: its files' blob URLs go
  let d;
  try { d = await api(withKey(`/api/library?${new URLSearchParams({ ...(L.kind ? { kind: L.kind } : {}), ...(L.search ? { search: L.search } : {}), limit: String(L.limit) })}`)); } catch (err) {
    $('libGrid').innerHTML = `<p class="mute">The library could not be read: ${esc(err.message)}</p>`; report('error', `library: ${err.message}`); return;
  }
  if (!d.available) { $('libGrid').innerHTML = '<p class="mute">The library plugin is disabled (reelcrew plugins enable library).</p>'; $('libCount').textContent = ''; return; }
  $('libCount').textContent = `${d.total} item${d.total === 1 ? '' : 's'}`;
  $('libMore').hidden = d.entries.length >= d.total;
  $('libGrid').innerHTML = d.entries.length ? d.entries.map((e) => `
    <article class="lib-card" data-id="${esc(e.id)}" data-kind="${esc(e.kind)}">
      <div class="media">${e.kind === 'image'
        ? `<img loading="lazy" alt="" ${mediaAttr(`/library/thumb/${encodeURIComponent(e.id)}`, 'library')}>`
        : `<canvas class="wave" data-peaks="${esc(e.id)}"></canvas><div class="wave-done"></div><button class="play" data-play="${esc(e.id)}" title="Listen">▶</button>`}</div>
      <div class="body">
        <span class="kind">${esc({ sfx: 'Sound effect', music: 'Music', image: 'Image' }[e.kind] ?? e.kind)} · ${esc(e.adapter ?? '')}</span>
        <p class="prompt" title="${esc(e.prompt)}">${esc(e.prompt)}</p>
        <span class="facts">${esc(libFacts(e))}${e.created ? ` · ${esc(e.created.slice(0, 10))}` : ''}</span>
        <div class="row"><span class="id">${esc(e.id)}</span><button class="primary" data-copy-id="${esc(e.id)}" data-copy-kind="${esc(e.kind)}" title="Copies the id and how to use it, to paste in the chat">Copy id</button></div>
      </div>
    </article>`).join('') : `<p class="mute">${L.search || L.kind ? 'Nothing matches.' : 'Nothing generated yet: sounds, music and images Claude makes with reelcrew land here.'}</p>`;
  fillMedia($('libGrid'));
}
/** Thick rounded bars, centred on a line: the still waveform (levels from the server) and the live one share this. */
function drawBars(cv, levels, color, alpha = 1) {
  const w = (cv.width = cv.clientWidth * devicePixelRatio), h = (cv.height = cv.clientHeight * devicePixelRatio);
  const g = cv.getContext('2d');
  const gap = w / levels.length, bw = Math.max(2, gap * 0.62), r = Math.min(bw / 2, 6 * devicePixelRatio);
  g.clearRect(0, 0, w, h);
  g.globalAlpha = alpha;
  g.fillStyle = color;
  levels.forEach((v, i) => {
    const bh = Math.max(bw, v * h * 0.82);
    g.beginPath();
    g.roundRect(i * gap + (gap - bw) / 2, (h - bh) / 2, bw, bh, r);
    g.fill();
  });
}
const waveColor = (kind) => (kind === 'music' ? '#B8FF3B' : '#D4FF85');
// the still waveforms load as their cards come into view
const peaksSeen = new IntersectionObserver((items) => {
  for (const it of items) {
    if (!it.isIntersecting) continue;
    peaksSeen.unobserve(it.target);
    const cv = it.target;
    api(`/api/library/peaks/${encodeURIComponent(cv.dataset.peaks)}`).then(({ peaks }) => {
      cv.dataset.levels = JSON.stringify(peaks);
      drawBars(cv, peaks, waveColor(cv.closest('.lib-card').dataset.kind), 0.55);
    }).catch(() => {});
  }
}, { rootMargin: '200px' });
new MutationObserver(() => document.querySelectorAll('canvas.wave[data-peaks]:not([data-watched])').forEach((cv) => { cv.dataset.watched = '1'; peaksSeen.observe(cv); }))
  .observe($('libGrid'), { childList: true });

$('libKinds').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  L.kind = b.dataset.kind; L.limit = 60;
  $('libKinds').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  loadLibrary();
});
let libTimer = null;
$('libSearch').addEventListener('input', () => { clearTimeout(libTimer); libTimer = setTimeout(() => { L.search = $('libSearch').value.trim(); L.limit = 60; loadLibrary(); }, 250); });
$('libMore').addEventListener('click', () => { L.limit += 60; loadLibrary(); });
$('libGrid').addEventListener('click', async (e) => {
  const copy = e.target.closest('[data-copy-id]');
  if (copy) {
    // the id with how to use it, so Claude knows what it is when it is pasted in the chat
    const id = copy.dataset.copyId;
    const ok = await copyText(`reelcrew library ${copy.dataset.copyKind} ${id} (use it: reelcrew library get ${id} --out <file>)`);
    toast(ok ? 'Copied: paste it in the chat and say what to use it for' : 'Could not copy: select the id and copy it');
    return;
  }
  const play = e.target.closest('[data-play]');
  if (!play) return;
  const audio = $('libAudio');
  const card = play.closest('.lib-card');
  if (L.playing === play.dataset.play && !audio.paused) { audio.pause(); return; }
  document.querySelectorAll('.lib-card.playing').forEach((c) => { c.classList.remove('playing'); c.querySelector('.play').textContent = '▶'; });
  L.playing = play.dataset.play;
  card.classList.add('playing'); play.textContent = '❚❚';
  const want = play.dataset.play;
  try { const src = await mediaSrc(`/library/${encodeURIComponent(want)}`, 'library'); if (L.playing !== want) return; audio.src = src; } catch (err) { if (err.code !== 'studio.media_stale') toast(`Cannot play: ${err.message}`); return; }
  audio.play().then(() => liveWave(card)).catch((err) => toast(`Cannot play: ${err.message}`));
});
// While a sound plays, its card shows bars that move with how loud it is right now (Web Audio analyser); stopped,
// the still waveform is back. One audio graph for the page (an audio element can be connected only once).
const V = { ctx: null, analyser: null, raf: 0 };
function liveWave(card) {
  try {
    if (!V.ctx) {
      V.ctx = new AudioContext();
      V.analyser = V.ctx.createAnalyser();
      V.analyser.fftSize = 128;
      V.analyser.smoothingTimeConstant = 0.7;
      V.ctx.createMediaElementSource($('libAudio')).connect(V.analyser);
      V.analyser.connect(V.ctx.destination);
    }
    V.ctx.resume();
  } catch (err) { report('info', `live waveform unavailable: ${err.message}`); return; }
  cancelAnimationFrame(V.raf);
  const media = card.querySelector('.media');
  let cv = media.querySelector('canvas.live');
  if (!cv) { cv = document.createElement('canvas'); cv.className = 'live'; media.prepend(cv); }
  const data = new Uint8Array(V.analyser.frequencyBinCount);
  const draw = () => {
    V.analyser.getByteFrequencyData(data);
    // 24 bars on a log scale of frequency (as the ear hears), so the energy spreads across them instead of piling on the left
    const n = data.length * 0.75;
    drawBars(cv, Array.from({ length: 24 }, (_, i) => data[Math.min(data.length - 1, Math.floor(Math.pow(n, i / 23)))] / 255), waveColor(card.dataset.kind));
    if (!$('libAudio').paused && card.classList.contains('playing')) V.raf = requestAnimationFrame(draw);
    else cv.remove();
  };
  V.raf = requestAnimationFrame(draw);
}

$('libAudio').addEventListener('timeupdate', () => {
  const a = $('libAudio');
  const done = document.querySelector(`.lib-card[data-id="${CSS.escape(L.playing ?? '')}"] .wave-done`);
  if (done && a.duration) done.style.width = `${(a.currentTime / a.duration) * 100}%`;
});
$('libAudio').addEventListener('pause', () => document.querySelectorAll('.lib-card.playing .play').forEach((p) => { p.textContent = '▶'; p.closest('.lib-card').classList.remove('playing'); }));

// ---- setup: status only; keys and installs happen in the setup window (outside Claude's Browser pane) ----
async function loadSetup() {
  let st;
  try { st = await api('/api/setup/status'); } catch (err) { if (err.code !== 'studio.route_unknown') report('error', `setup status: ${err.message}`); return; }
  const todo = st.preset?.steps.filter((s) => !s.ready) ?? [];
  $('setupDot').hidden = !todo.length;
  const keysLeft = (st.preset?.keys ?? []).filter((k) => !k.set).length;
  $('setupHint').querySelector('span').textContent = WINDOW_UI ? `Finish setup: ${keysLeft ? `paste ${keysLeft} key${keysLeft === 1 ? '' : 's'} and ` : ''}press Install, nothing else to answer.` : 'Finish setup: ask Claude to set Reelcrew up, or run reelcrew setup in a terminal.';
  $('setupHint').hidden = !todo.length || !$('setup').hidden;
  $('setupTitle').textContent = todo.length ? 'Finish setup' : 'Reelcrew is ready';
  $('setupLead').textContent = !WINDOW_UI ? (todo.length ? `${todo.length} part${todo.length === 1 ? '' : 's'} to install: ask Claude to set Reelcrew up, or run reelcrew setup in a terminal.` : 'Every part of the setup is installed.')
    : todo.length ? `${todo.length} part${todo.length === 1 ? '' : 's'} to install. The setup window asks only for the keys, then installs everything with one button.` : 'Every part of the setup is installed. Open the setup window to replace a key or install again.';
  $('keysNote').textContent = WINDOW_UI ? 'Keys are typed in the setup window, a window of its own that Claude cannot see. They are never shown here.' : 'Keys never go through the chat: set one in your own terminal with reelcrew keys set <name> (typed hidden). They are never shown here.';
  const on = (ok, yes = 'ready', no = 'not set up') => `<span class="${ok ? 'on' : 'off'}">${ok ? '●' : '○'} ${ok ? yes : no}</span>`;
  $('setupSteps').innerHTML = (st.preset?.steps ?? []).map((s) => `<div class="line"><b>${esc(s.label)}</b><span class="mute">${esc(s.note)}</span><span class="spacer"></span>${on(s.ready)}</div>`).join('') || '<p class="mute">The setup plugin is disabled.</p>';
  $('setupKeys').innerHTML = st.keys.map((k) => `<div class="line"><b>${esc(k.label)}</b><span class="mute">${esc(k.use)}</span><span class="spacer"></span>${on(k.set, 'set', 'not set')}${WINDOW_UI ? `<button class="ghost" data-open-setup="key-${esc(k.name.replace(/_API_KEY$/, '').toLowerCase())}">${k.set ? 'Replace' : 'Set key'}</button>` : ''}</div>`).join('');
  $('setupAccount').innerHTML = st.account ? `<div class="line"><b>License</b><span class="spacer"></span><span class="${st.account.mode === 'none' ? 'off' : 'on'}">${esc(st.account.mode)}${st.account.packs ? ` · ${st.account.packs} pack${st.account.packs === 1 ? '' : 's'}` : ''}</span></div>` : '<p class="mute">No license information.</p>';
  return st;
}

async function showDiagnostics() {
  const d = await api('/api/diagnostics');
  const facts = { Version: d.version, System: d.os, Node: d.node, Browser: navigator.userAgent, Log: d.log };
  $('facts').innerHTML = Object.entries(facts).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  const errs = [...d.recent_errors.map((e) => `${e.at} ${e.event}: ${e.message ?? ''}`), ...d.page_errors.map((e) => `page: ${e.message} ${e.source ?? ''}`)];
  $('errors').innerHTML = errs.length ? errs.map((e) => `<li>${esc(e)}</li>`).join('') : '<li class="mute" style="color:var(--mute)">No errors.</li>';
  $('copyDiag').onclick = async () => { await navigator.clipboard.writeText(JSON.stringify({ ...facts, errors: errs }, null, 2)); toast('Diagnostics copied'); };
}

/** A full-panel state: the page cannot run (no host, another embed version, no reelcrew, a refused start). */
function panelState(p) {
  document.querySelector('.top').hidden = true;
  $('setupHint').hidden = true;
  for (const id of ['review', 'regions', 'library', 'setup', 'diag', 'home']) $(id).hidden = true;
  $('panelStateTitle').textContent = p.title;
  $('panelStateText').textContent = p.text;
  $('panelStateHint').textContent = p.hint ?? '';
  $('panelStateHint').hidden = !p.hint;
  $('panelStateFacts').innerHTML = (p.facts ?? []).map((f) => `<li>${esc(f)}</li>`).join('');
  $('panelState').hidden = false;
}

/** Host mode starts here: the transport, the host (the ready signal), what the host says about the embed, then the page. */
async function bootHost() {
  HT = await import('./host-transport.js');
  PICK = HT.createPickOrder();
  try { HOST = await HT.waitForHost(window); } catch (err) {
    report('error', `host: ${err.code ?? ''} ${err.message}`);
    return panelState({ title: 'The panel could not reach reelcrew', text: 'The panel\'s connection to reelcrew did not start. Close the panel and open it again; if it still fails, run reelcrew doctor in a terminal.', facts: [] });
  }
  const problem = HT.hostProblem(HOST);
  if (problem) { report('error', `host: ${problem.kind}`); return panelState(problem); }
  HT = { ...HT, ...HT.createHostTransport(HOST) };
  // no Setup tab, Diagnostics or first-run Setup click: the host installs and checks reelcrew itself
  for (const tab of ['setup', 'diag']) document.querySelector(`[data-tab="${tab}"]`).hidden = true;
  $('setupHint').hidden = true;
  $('homeLead').textContent = 'A folder you make a video in. Its videos show here.';
  hostReveal();
  return start();
}

function start() {
  return loadState().then(async () => {
    ping(true);
    if (HOST_MODE) return;
    const st = await loadSetup();
    if (st && !S.projects.length && !st.ready) document.querySelector('[data-tab="setup"]').click(); // a first run starts with setup
  }).catch((err) => {
    // opened without signing in (the Browser pane of Claude Desktop starts at the bare address): Claude sends the link
    if (err.code === 'studio.token_missing') {
      showNoVideo(true);
      $('noVideo').querySelector('p').textContent = 'Waiting for Claude to open a project here. If nothing happens, ask Claude: “open the studio”.';
      return;
    }
    report('error', `start: ${err.message}`, { stack: err.stack }); toast(`The studio could not start: ${err.message}`); ping(true);
  });
}

if (HOST_MODE) bootHost().catch((err) => { report('error', `start: ${err.message}`, { stack: err.stack }); toast(`The studio could not start: ${err.message}`); });
else start();
