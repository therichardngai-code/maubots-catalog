# Reelcrew Studio for a host panel

This bundle is Reelcrew Studio's review page for a host app's sandboxed panel, and the Node relay that starts the
reelcrew CLI installed on the customer's machine. The page makes no network request: everything it needs reaches it
through a host object your frame gives it, and the work runs in `reelcrew studio embed` (JSON-RPC 2.0 over stdio).

## What is in the bundle

| File | What it is |
|---|---|
| `embed.json` | `embedApi` (the protocol version), the reelcrew CLI version it was built with, the channel, the sha256 of every other file |
| `index.html` | the page's body (not a whole document): starts with `<meta name="reelcrew-embed" content="1">`, which puts the page in host mode, and ends with the `<script type="module" src="app.js">` tag |
| `style.css` | the page's style with the brand fonts inlined as `data:` URLs |
| `app.js`, `host-transport.js`, `embed-player.js` | the page's modules; `app.js` loads the other two with `import()`, by relative URL, so serve the three side by side |
| `studio-host.mjs` | the relay for your worker: it starts `reelcrew studio embed` and matches requests to answers (only Node's own modules) |
| `licenses/` | the licences of the fonts in `style.css` (SIL OFL): keep them with the bundle |
| `README.md` | this contract |

Build the frame as a document with Orca's CSP: `<link rel="stylesheet" href="style.css">` in the head, the body of
`index.html` in the body. The page needs no other file: nothing in it names a host or a path outside the bundle, and the
build fails on any `http:` or `https:` resource reference. If you insert the body with `innerHTML`, add the `app.js`
script yourself (a script inserted that way does not run).

## The host object

Before `app.js` runs, or later, set `window.reelcrewStudioHost` and dispatch `reelcrew-studio-host` on `window`. The
page waits up to 10 seconds for it, then shows "The panel could not reach reelcrew".

```js
window.reelcrewStudioHost = {
  hello,   // the embed's hello: { embedApi, cli, platform }; platform is process.platform ('darwin', 'win32', 'linux')
  api,     // ({ method, path, query, body? }) → { status, body }   the routes of Studio, below
  media,   // ({ path, from?, length? }) → { type, size, from, bytes (base64), done }   a file in pieces of at most 640 KiB
  video,   // { open({ project, path }), read({ id, from, length, indexFrom? }) }   the pieces of a video, below
  events,  // { subscribe(projectId | null, fn) → { close() } }   events of the embed, below
  reveal,  // ({ project, path }) → …   shows the file in Finder / Explorer (Linux: its folder opens)
  start,   // optional { project, video?, at?, view?, scene? }   what the page opens first
  state,   // optional, 'ready' (the default), 'mismatch', 'cli_missing', 'refused', 'exited'   the relay's verdict
  detail,  // optional, the relay's `detail` for a state that is not ready
};
```

Every method is the relay's own (`studio-host.mjs`): `api`, `media`, `video.open`, `video.read`, `events.subscribe`,
`events.unsubscribe` and `reveal` take the parameters the page passes and answer what the relay answers. The page
calls `api` with the path and the query apart (`{ method: 'GET', path: '/api/library', query: { kind: 'image' } }`);
join them when you call the relay: `path`, then `?` and `new URLSearchParams(query).toString()` only when that string is not empty. `api` answers `{ status, body }` with the route's JSON:
the page reads a status outside 200 to 299 as the route's error (`body.error.code`, `body.error.message`).

### The routes

`GET /api/state` (the projects, `waiting`), `GET /api/projects/<id>`, `…/scenes`, `…/transcript?kind=`, `…/regions`,
`PUT …/regions/<scene>`, `POST …/comments`, `PATCH` and `DELETE …/comments/<id>`, `POST …/send`,
`GET …/comments.txt` (`{ text }`: what "Copy as text" copies), `GET /api/library`, `GET /api/library/peaks/<id>`,
`POST /api/pick-folder`, `POST /api/projects { path }`. Files for `media`: `/thumb/<id>?video=&t=`,
`/media/<id>/<file>`, `/library/<id>`, `/library/thumb/<id>`. Any other route answers `studio.route_unknown`. The
details of each are in Reelcrew's features map (STU-12).

### The video

The page plays a project's video with `MediaSource`: `video.open` starts a remux with no re-encode and answers the MIME
type, the duration and the fragment index; `video.read` answers pieces of at most 640 KiB, so each answer fits a host's
1 MiB limit. The page reads media four calls at a time and each picture only when it comes into view; a `rate_limited` answer (an error with
`code: 'rate_limited'` and `retryAfterMs`) is waited out and asked again, for media and for the video. A video the
browser cannot play (`MediaSource.isTypeSupported` false) shows "This video cannot play in the panel" with the reveal
button. Nothing is re-encoded.

### Events

`events.subscribe(projectId, fn)` is called with `null` on the project home. `fn` gets every `event` the relay
forwards, once, as `{ project, event, data }`, until `close()`; `close()` must end the embed's own subscription
(`events.unsubscribe`). The relay refuses a subscription with no project, so with `null` the host registers `fn` itself and
does not call the relay: the relay's `onEvent` already carries `show` and `picked`, which belong to no subscription. The
page keeps one subscription at a time and ignores a `changed` of another project.

| `event` | `data` | When |
|---|---|---|
| `changed` | `{ what }` | a file of a subscribed project changed (a new render, a comment marked) |
| `show` | `{ project, video, at, view?, scene? }` | an agent's `open_studio` asked for this project, video, time and view (`review`, or `regions` with its scene): the page opens it |
| `picked` | `{ project }`, `{ cancelled: true }` or `{ error: { code, message } }` | the folder dialog `POST /api/pick-folder` started ended |

### The project home

With no `start`, the page opens the home: the recent projects (`GET /api/state`), "Open folder…" and the project button
that opens the home again. "Open folder…" calls `POST /api/pick-folder`, which answers `{ picking: true }` at once (the
dialog may wait for minutes; a host's request cannot) and shows "Choose a folder in the dialog" until `picked` arrives.
Where the machine has no folder dialog (Linux) `picked` carries `studio.folder_pick_unavailable` and the page shows a
field for the folder's path (`POST /api/projects { path }`).

### States

When the relay is not ready the page shows a full-panel state and nothing else:

| What | The page says |
|---|---|
| no host object within 10 s | "The panel could not reach reelcrew" |
| `state: 'cli_missing'` | "Install reelcrew" |
| `state: 'mismatch'`, or `hello.embedApi` is not the page's | "This panel needs reelcrew with embed version N; run reelcrew update", with both versions |
| `state: 'refused'` | the gate's `detail.message` and `detail.hint` (a machine with no licence, for one) |
| `state: 'exited'` | "reelcrew stopped" |

Set the host object after the relay's `ready` has settled (`await studio.ready`), so `state` is final: the page reads
`state` once and a `starting` (or any state not listed above) shows "The panel could not reach reelcrew" with no way
forward, until the panel is opened again.

`embedApi` is 1 in `embed.json`, in `host-transport.js`, in `studio-host.mjs` and in the CLI's hello. The relay and the
page check it from their own copies; the build fails when they differ.

### Copy

Copy ("Copy as text") works with `document.execCommand('copy')` inside the click, as a host that refuses
`navigator.clipboard` needs. The page reads `comments.txt` ahead, each time the comments change, so the text is ready
when the click comes; give that click a user activation (Orca: a real click, not a posted event). If the text was not
ready, the click reads it and copies when it arrives; when the activation ran out by then, the text is ready and the next
press copies it at once.

### Dialogs

`confirm()` does nothing in a plugin frame, so the page asks "Open the other project anyway?" (unsaved Regions edits)
with a bar of its own.

## The relay

```js
import { start } from './studio-host.mjs';
const studio = start({ cli, node, env });   // all optional: the installed reelcrew is found by itself
studio.onEvent((event) => panel.post('studio.event', event));
await studio.ready;                          // studio.state: ready, mismatch, cli_missing, refused or exited
await studio.api('GET', '/api/state');
```

`studio.state` and `studio.detail` are what you put in `state` and `detail` of the host object; `studio.hello` is
`hello`. Stop it with `studio.stop()` when the panel closes: the remux processes end with it. The relay's header
comment lists every method.

## Limits

- One `studio embed` per panel; every answer must fit the host's request limit (1 MiB in Orca).
- Files are served up to the host's own limit; the page reads a file in pieces and keeps it as a blob URL until the
  project changes (stills) or the library list is reloaded (library files).
- No Setup tab, Diagnostics or Claude column: the page errors go to `console.error`.
