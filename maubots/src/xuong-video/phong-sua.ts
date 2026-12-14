// Phòng sửa: the screen where the customer edits a render's job directly (card text, caption words, photos, music) with undo and redo,
// sees the change on the base draft at once, and exports. It never touches a file: every read and write is a `video.*` request to the
// worker (video/video-service.ts). The player is the Studio bundle's own `createEmbedPlayer`, picked by the bundle channel the worker names.
import type { Block } from '../video/job-model.ts'
import type { EditEntry } from '../video/review-files.ts'
import type { VideoCurrent, VideoEditAnswer, VideoEditOp, VideoExportState, VideoJobView, VideoPreviewState } from '../protocol.ts'
import { mountBar } from './top-bar.ts'
import { requestInput, unwrap, type Wire } from './host-logic.ts'
import { ZOOMS, blockAt, clock, commentText, frameStep, keyAction, lockState, numberWarning, type NumberWarning } from './phong-sua-logic.ts'
import { ROW_LABEL, blockKey, drawTimeline, movePlayhead } from './phong-sua-timeline.ts'

type Player = { open(o: { project: string; path: string }): Promise<unknown>; seek(t: number): Promise<unknown>; destroy?(): void }
type Tab = 'chu' | 'hinh' | 'tieng'

const S = {
  bundle: 'beta',
  state: 'ready',
  current: null as VideoCurrent | null,
  name: null as string | null,
  view: null as VideoJobView | null,
  preview: null as VideoPreviewState | null,
  exporting: null as VideoExportState | null,
  exportOpen: false,
  selected: null as Block | null,
  tab: 'chu' as Tab,
  zoom: 1,
  time: 0,
  fps: 30,
  message: null as string | null,
  warning: null as NumberWarning | null,
  player: null as Player | null,
  playerFor: null as string | null,
  urls: new Map<string, string>(),
  comment: '',
}

const root = document.getElementById('ps') as HTMLElement
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  const { class: cls, ...rest } = props as Record<string, unknown>
  if (cls) node.className = String(cls)
  Object.assign(node, rest)
  for (const k of kids) if (k !== null) node.append(k)
  return node
}
const req = <T>(name: string, input?: unknown): Promise<T> => (orca.plugin.request as (n: string, i?: unknown) => Promise<T>)(name, requestInput(input))

function say(message: string | null): void {
  S.message = message
  draw()
}

// ---------------------------------------------------------------- files from the project, as blob URLs

/** A project file in pieces through the relay (`studio.media`), kept as a blob URL until the job changes. */
async function fileUrl(file: string): Promise<string | null> {
  const id = S.current?.project
  if (!id) return null
  const key = `${id}/${file}`
  const have = S.urls.get(key)
  if (have) return have
  try {
    const parts: Uint8Array[] = []
    let from = 0
    let type = 'application/octet-stream'
    for (let guard = 0; guard < 200; guard++) {
      const piece = await unwrap(req<Wire<{ type: string; from: number; bytes: string; done: boolean }>>('studio.media', { path: `/media/${id}/${file}`, from }))
      type = piece.type || type
      const bin = atob(piece.bytes)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      parts.push(bytes)
      from += bytes.length
      if (piece.done || bytes.length === 0) break
    }
    const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type }))
    S.urls.set(key, url)
    return url
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- loading

async function loadCurrent(): Promise<void> {
  S.current = await req<VideoCurrent>('video.current')
  const editable = S.current.renders.filter((r) => r.editable)
  const want = S.current.video ? S.current.renders.find((r) => r.path === S.current?.video) : undefined
  if (!S.name || !S.current.renders.some((r) => r.name === S.name)) S.name = (want ?? editable[0] ?? S.current.renders[0])?.name ?? null
}

async function loadJob(keepSelection = true): Promise<void> {
  const id = S.current?.project
  const row = S.current?.renders.find((r) => r.name === S.name)
  if (!id || !S.name || !row?.editable) {
    S.view = null
    S.preview = null
    return
  }
  const before = S.selected ? blockKey(S.selected) : null
  S.view = await req<VideoJobView>('video.job.get', { project: id, name: S.name })
  S.selected = keepSelection && before ? (S.view.blocks.find((b) => blockKey(b) === before) ?? null) : null
  S.fps = 30
}

async function ensurePreview(again = false): Promise<void> {
  const id = S.current?.project
  if (!id || !S.name || !S.view) return
  S.preview = await req<VideoPreviewState>('video.preview', { project: id, name: S.name, ...(again ? { again: true } : {}) })
  await syncPlayer()
}

/** The player shows the base draft (and the render itself for a render with no job). */
async function syncPlayer(): Promise<void> {
  const id = S.current?.project
  const video = document.getElementById('psVideo') as HTMLVideoElement | null
  if (!id || !video || !S.name) return
  const path = S.view ? (S.preview?.status === 'ready' ? S.preview.base : null) : `renders/${S.name}.mp4`
  if (!path || S.playerFor === `${id}:${path}`) return
  S.playerFor = `${id}:${path}`
  try {
    const mod = (await import(`../../studio-embed/${S.bundle}/embed-player.js`)) as { createEmbedPlayer(o: unknown): Player }
    S.player?.destroy?.()
    S.player = mod.createEmbedPlayer({ video, call: (method: string, params: unknown) => unwrap(req<Wire>(method === 'video.open' ? 'studio.video.open' : 'studio.video.read', params)), onError: (e: unknown) => say(`Không phát được: ${e instanceof Error ? e.message : String(e)}`) })
    await S.player.open({ project: id, path })
    await S.player.seek(S.time)
  } catch (error) {
    S.playerFor = null
    say(`Không phát được video: ${error instanceof Error ? error.message : String(error)}`)
  }
}

// ---------------------------------------------------------------- edits

const field = (view: VideoJobView, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], view.job)

async function applyOp(op: VideoEditOp, after?: () => void): Promise<void> {
  const id = S.current?.project
  if (!id || !S.name || !S.view) return
  const answer = await req<VideoEditAnswer>('video.edit.apply', { project: id, name: S.name, sha256: S.view.sha256, op })
  if (!answer.ok) {
    await loadJob()
    say(answer.message)
    return
  }
  S.message = null
  await loadJob()
  after?.()
  if (op.kind === 'card-text' || op.kind === 'card-accent' || op.kind === 'hide' || op.kind === 'show') void ensurePreview(true)
  draw()
}

async function walk(direction: 'undo' | 'redo'): Promise<void> {
  const id = S.current?.project
  if (!id || !S.name) return
  const answer = await req<VideoEditAnswer>(direction === 'undo' ? 'video.edit.undo' : 'video.edit.redo', { project: id, name: S.name })
  S.warning = null
  if (!answer.ok) say(answer.message)
  await loadJob()
  void ensurePreview(true)
  draw()
}

async function addComment(text: string, at: number): Promise<void> {
  const id = S.current?.project
  if (!id || !S.name) return
  const answer = await req<Wire<{ status: number; body: unknown }>>('studio.api', { method: 'POST', path: `/api/projects/${id}/comments`, body: { video: `renders/${S.name}.mp4`, t: Number(at.toFixed(2)), pin: null, scene: null, line: null, text } })
  if (!answer.ok || answer.result.status < 200 || answer.result.status >= 300) return say(answer.ok ? 'Chưa ghim được bình luận.' : answer.message)
  S.comment = ''
  say('Đã ghim bình luận. Gửi cho trợ lý ở Duyệt video.')
}

// ---------------------------------------------------------------- the screen

const videoEl = el('video', { id: 'psVideo', controls: true, playsInline: true })
const capEl = el('div', { class: 'ps-cap' })
const overEl = el('div', { class: 'ps-over' })
const timeEl = el('div', { class: 'ps-time' })

const seek = (t: number): void => {
  S.time = Math.max(0, t)
  void (S.player ? S.player.seek(S.time) : Promise.resolve((videoEl.currentTime = S.time)))
  paintOverlay()
  if (S.view) movePlayhead(timeEl, { duration: S.view.duration, zoom: S.zoom, time: S.time })
}

/** The caption line, the cards and the photos of the job at the play head, laid over the base draft. */
function paintOverlay(): void {
  const v = S.view
  capEl.textContent = ''
  overEl.textContent = ''
  if (!v) return
  const line = v.lines.find((l) => S.time >= l.start - 0.02 && S.time <= l.end + 0.02)
  if (line && (v.job.captions?.mode ?? 'karaoke') !== 'none') capEl.textContent = line.text
  const id = S.current?.project
  for (const b of v.blocks.filter((x) => (x.row === 'cards' || x.row === 'broll') && S.time >= x.start && S.time < x.end)) {
    const file = b.row === 'broll' ? b.text : S.preview?.cards.find((c) => c.index === b.index)?.file
    const url = id && file ? S.urls.get(`${id}/${file}`) : null
    if (!url) {
      if (file) void fileUrl(file).then((u) => u && paintOverlay())
      continue
    }
    const img = el('img', { src: url, alt: b.name })
    img.style.cssText = b.row === 'broll' ? 'inset:0;width:100%;height:100%;max-width:none;object-fit:contain;background:#000' : 'left:20%;top:55%;'
    overEl.append(img)
  }
}

function sideCards(v: VideoJobView, locked: boolean): HTMLElement[] {
  const b = S.selected
  const out: HTMLElement[] = []
  if (!b) return [el('p', { class: 'ps-note' }, 'Chọn một khối trên dòng thời gian để sửa.')]
  out.push(el('strong', {}, `${b.name}${b.row === 'cards' || b.row === 'broll' ? ` · ${b.path}` : ''}`))
  if (b.row === 'cards') {
    const card = (v.job.cards ?? [])[b.index] ?? {}
    for (const f of ['text', 'value', 'label'] as const) {
      if (typeof card[f] !== 'string') continue
      const input = el('input', { value: card[f], disabled: locked, type: 'text' })
      input.addEventListener('change', () => {
        const before = String(card[f])
        const text = input.value
        if (text === before) return
        void applyOp({ kind: 'card-text', index: b.index, field: f, text, expect: before }, () => {
          S.warning = numberWarning({ before, after: text, words: v.words, time: b.start })
        })
      })
      out.push(el('label', {}, f === 'text' ? 'Chữ trên thẻ' : f === 'value' ? 'Con số' : 'Nhãn', input))
    }
    const accent = el('input', { value: String(card.accent ?? ''), disabled: locked, type: 'text' })
    accent.addEventListener('change', () => void applyOp({ kind: 'card-accent', index: b.index, text: accent.value, expect: card.accent ?? null }))
    out.push(el('label', {}, 'Phần nhấn', accent))
  } else if (b.row === 'captions') {
    const line = v.lines[b.index]
    out.push(el('p', { class: 'ps-note' }, 'Đổi từng từ bằng đúng một từ: nhịp chạy chữ của dòng được giữ.'))
    for (const w of line?.words ?? []) {
      const input = el('input', { value: w.w, disabled: locked, type: 'text' })
      input.addEventListener('change', () => {
        if (input.value !== w.w) void applyOp({ kind: 'caption-word', word: w.raw, text: input.value.trim(), expect: w.w })
      })
      out.push(el('label', {}, clock(w.s), input))
    }
  } else if (b.row === 'scenes') out.push(el('p', { class: 'ps-note' }, 'Cảnh cắt sửa bằng bình luận cho trợ lý (ô bên dưới).'))
  return out
}

function sidePhotos(v: VideoJobView, locked: boolean): HTMLElement[] {
  const b = S.selected
  const out: HTMLElement[] = []
  if (!b || (b.row !== 'broll' && b.row !== 'cards')) return [el('p', { class: 'ps-note' }, 'Chọn một ảnh hoặc thẻ chữ trên dòng thời gian.')]
  if (b.row === 'broll') {
    const grid = el('div', { class: 'ps-photos' })
    for (const p of v.photos) {
      const btn = el('button', { type: 'button', class: p.file === b.text ? 'on' : '', disabled: locked, title: `${p.group === 'same' ? 'Đang dùng trong video' : 'Trong dự án'}: ${p.file}` })
      void fileUrl(p.file).then((u) => u && btn.append(el('img', { src: u, alt: p.file })))
      btn.addEventListener('click', () => p.file !== b.text && void applyOp({ kind: 'photo-swap', index: b.index, photo: p.file, expect: b.text }))
      grid.append(btn)
    }
    out.push(el('p', { class: 'ps-note' }, 'Ảnh đang dùng trong video, rồi ảnh trong dự án.'), grid)
  }
  const hide = el('button', { class: 'mb-btn', type: 'button', disabled: locked }, `Ẩn ${b.name}`)
  hide.addEventListener('click', () => void applyOp({ kind: 'hide', layer: b.row as 'cards' | 'broll', index: b.index }))
  out.push(hide)
  return out
}

function sideVoice(v: VideoJobView, locked: boolean): HTMLElement[] {
  if (!v.job.music) return [el('p', { class: 'ps-note' }, 'Bản này không có nhạc nền.')]
  const gain = Number(v.job.music.gain_db ?? -20)
  const range = el('input', { type: 'range', min: '-40', max: '0', step: '1', value: String(gain), disabled: locked })
  const label = el('span', {}, `${gain} dB`)
  range.addEventListener('input', () => (label.textContent = `${range.value} dB`))
  range.addEventListener('change', () => void applyOp({ kind: 'music-gain', gainDb: Number(range.value), expect: gain }))
  return [el('label', {}, 'Âm lượng nhạc nền', range, label), el('p', { class: 'ps-note' }, 'Nhạc nghe ở bản Xuất; bản xem trước chỉ có tiếng nói.')]
}

function hiddenLayers(v: VideoJobView): EditEntry[] {
  const shown = new Set(v.history.filter((e) => e.kind === 'show' && e.state === 'applied').map((e) => e.of))
  return v.history.filter((e) => e.kind === 'hide' && e.state === 'applied' && !shown.has(e.id))
}

function side(v: VideoJobView | null, locked: boolean): HTMLElement {
  const tabs = el('div', { class: 'ps-tabs', role: 'tablist' })
  for (const [id, label] of [['chu', 'Chữ'], ['hinh', 'Hình'], ['tieng', 'Tiếng']] as [Tab, string][]) {
    const b = el('button', { type: 'button', class: S.tab === id ? 'on' : '', role: 'tab' }, label)
    b.addEventListener('click', () => ((S.tab = id), draw()))
    tabs.append(b)
  }
  const pane = el('div', { class: 'ps-pane' })
  if (v) {
    if (S.warning) {
      const w = S.warning
      const ask = el('button', { class: 'mb-btn primary', type: 'button' }, w.button)
      ask.addEventListener('click', () => ((S.warning = null), void addComment(w.comment, w.at)))
      pane.append(el('div', { class: 'ps-warn' }, el('span', {}, w.message), ask))
    }
    pane.append(...(S.tab === 'chu' ? sideCards(v, locked) : S.tab === 'hinh' ? sidePhotos(v, locked) : sideVoice(v, locked)))
    for (const h of hiddenLayers(v)) {
      const back = el('button', { class: 'mb-btn', type: 'button', disabled: locked }, `Hiện lại: ${h.label.replace(/: ẩn lớp$/, '')}`)
      back.addEventListener('click', () => void applyOp({ kind: 'show', of: h.id }))
      pane.append(back)
    }
  }
  const box = el('textarea', { placeholder: 'Nhờ trợ lý sửa phần này…', value: S.comment })
  box.addEventListener('input', () => (S.comment = box.value))
  const send = el('button', { class: 'mb-btn', type: 'button' }, 'Ghim bình luận')
  send.addEventListener('click', () => S.comment.trim() && void addComment(commentText(S.selected, S.comment), S.time))
  pane.append(el('div', { class: 'ps-comment' }, box, send))
  const hist = el('div', { class: 'ps-history' }, el('h4', {}, 'Lịch sử'))
  const list = el('ul')
  for (const e of [...(v?.history ?? [])].reverse()) list.append(el('li', { class: e.state === 'mismatch' ? 'mismatch' : e.state === 'undone' ? 'undone' : '' }, `${e.kind === 'bot' ? '🤖 ' : ''}${e.label}${e.state === 'mismatch' ? ' (không khớp)' : e.state === 'undone' ? ' (đã hoàn tác)' : ''}`))
  hist.append(v?.history.length ? list : el('p', { class: 'ps-note' }, 'Chưa có chỉnh sửa nào.'))
  const wrap = el('aside', { class: 'ps-side' }, tabs, pane, hist)
  return wrap
}

function exportDialog(): HTMLElement | null {
  if (!S.exportOpen || !S.name) return null
  const st = S.exporting
  const steps = el('div', { class: 'ps-steps' })
  const ul = el('ul')
  const labels = [['render', 'Dựng lại hình và tiếng'], ['check', 'Kiểm hình và tiếng'], ['deliver', 'Chuẩn âm lượng −14 LUFS']]
  for (const [id, label] of labels) {
    const s = st?.steps.find((x) => x.id === id)
    ul.append(el('li', { class: s?.status ?? 'todo' }, `${s?.status === 'done' ? '✓' : s?.status === 'failed' ? '✗' : s?.status === 'running' ? '…' : '○'} ${label}${s?.message ? ` — ${s.message}` : ''}`))
  }
  steps.append(ul)
  const done = st?.status === 'done' && st.result?.ok ? st.result : null
  const close = el('button', { class: 'mb-btn', type: 'button' }, st?.status === 'running' ? 'Ẩn' : 'Đóng')
  close.addEventListener('click', () => ((S.exportOpen = false), draw()))
  const go = el('button', { class: 'mb-btn primary', type: 'button', disabled: st?.status === 'running' }, st && st.status !== 'idle' ? 'Xuất lại' : 'Bắt đầu xuất')
  go.addEventListener('click', async () => {
    const id = S.current?.project
    if (!id || !S.name) return
    try {
      S.exporting = await req<VideoExportState>('video.export', { project: id, name: S.name })
    } catch (error) {
      S.exporting = { status: 'failed', steps: [], result: { ok: false, steps: [], failed: 'render', error: error instanceof Error ? error.message : String(error) } }
    }
    draw()
  })
  const kids: (Node | null)[] = [el('h3', {}, `Xuất ${S.name}`), steps]
  if (st?.status === 'failed' && st.result && !st.result.ok) kids.push(el('p', { class: 'ps-note' }, `Không xuất được ở bước "${labels.find(([i]) => i === (st.result as { failed: string }).failed)?.[1]}": ${st.result.error}. Chưa có file mới; các bản đã xuất và chỉnh sửa vẫn giữ nguyên.`))
  if (done) kids.push(el('p', {}, `Đạt kiểm tra. Đã xuất ${done.file}`), el('ul', {}, ...done.checks.map((c) => el('li', {}, `✓ ${c}`))))
  kids.push(el('div', { class: 'mb-bar' }, go, close))
  return el('div', { class: 'ps-dialog' }, el('div', {}, ...kids))
}

function stage(v: VideoJobView | null, lock: ReturnType<typeof lockState>): HTMLElement {
  const c = S.current
  const pick = el('select', { 'aria-label': 'Bản dựng' } as never)
  for (const r of c?.renders ?? []) pick.append(el('option', { value: r.name, selected: r.name === S.name }, `${r.name}${r.editable ? '' : ' (chỉ còn MP4)'}`))
  pick.addEventListener('change', async () => {
    S.name = pick.value
    S.playerFor = null
    S.selected = null
    S.warning = null
    await loadJob(false)
    draw()
    void ensurePreview()
  })
  const exportBtn = el('button', { class: 'mb-btn primary', type: 'button', disabled: lock.exportDisabled || !v }, 'Xuất')
  exportBtn.addEventListener('click', () => ((S.exportOpen = true), draw()))
  const undo = el('button', { class: 'mb-btn', type: 'button', disabled: lock.rowsReadOnly || !v?.undoable, title: 'Ctrl/Cmd+Z' }, 'Hoàn tác')
  undo.addEventListener('click', () => void walk('undo'))
  const redo = el('button', { class: 'mb-btn', type: 'button', disabled: lock.rowsReadOnly || !v?.redoable, title: 'Ctrl/Cmd+Y' }, 'Làm lại')
  redo.addEventListener('click', () => void walk('redo'))
  const head = el('div', { class: 'ps-head' }, pick, undo, redo, exportBtn, lock.note ? el('span', { class: 'ps-note' }, lock.note) : null)
  const frame = el('div', { class: 'ps-frame' }, videoEl, overEl, capEl)
  if (v && S.preview?.status !== 'ready') frame.append(el('div', { class: 'ps-busy' }, S.preview?.status === 'failed' ? (S.preview.error ?? 'Không dựng được bản xem trước.') : 'Đang dựng bản xem trước…'))
  const zoom = el('div', { class: 'ps-zoom' })
  for (const z of ZOOMS) {
    const b = el('button', { class: `mb-btn${S.zoom === z ? ' on' : ''}`, type: 'button' }, `${z}×`)
    b.addEventListener('click', () => ((S.zoom = z), draw()))
    zoom.append(b)
  }
  const exported = (c?.renders.find((r) => r.name === S.name)?.exports ?? []).map((e) => {
    const open = el('button', { class: 'mb-btn', type: 'button' }, 'Mở thư mục')
    open.addEventListener('click', () => void req('studio.reveal', { project: c?.project, path: e.file }))
    return el('div', { class: 'ps-controls' }, `${e.file} · ${(e.bytes / 1e6).toFixed(1)} MB`, open)
  })
  return el('section', { class: 'ps-stage' }, head, frame, el('div', { class: 'ps-controls' }, zoom, el('span', {}, clock(S.time))), ...(exported.length ? [el('strong', {}, 'Bản đã xuất'), ...exported] : []))
}

function draw(): void {
  root.textContent = ''
  mountBar(document.getElementById('mbBar'), { page: 'edit', state: S.state })
  if (S.state !== 'ready') return void root.append(el('div', { class: 'ps-state' }, 'Engine chưa sẵn sàng, nên chưa mở được Phòng sửa. Xem mục "Engine làm video" của bot trong MauBots.'))
  if (!S.current?.project) return void root.append(el('div', { class: 'ps-state' }, 'Chưa mở video nào. Mở một bản dựng ở Duyệt video, rồi quay lại Phòng sửa.'))
  const row = S.current.renders.find((r) => r.name === S.name)
  const v = S.view
  const lock = lockState({ botWorking: Boolean(v?.botWorking ?? S.current.botWorking), editable: Boolean(row?.editable) })
  root.append(stage(v, lock), side(v, lock.rowsReadOnly))
  if (S.message) root.querySelector('.ps-head')?.append(el('span', { class: 'ps-note' }, S.message))
  const dialog = exportDialog()
  if (dialog) root.append(dialog)
  if (v) {
    root.append(timeEl)
    drawTimeline(timeEl, { blocks: v.blocks, duration: v.duration, zoom: S.zoom, time: S.time, selected: S.selected ? blockKey(S.selected) : null, bot: new Set(v.history.filter((e) => e.kind === 'bot' && e.state === 'applied').map((e) => e.path)), onSelect: (b) => { S.selected = b; S.tab = b.row === 'broll' ? 'hinh' : 'chu'; seek(b.start); draw() }, onSeek: seek })
    paintOverlay()
  }
  void syncPlayer()
}

// ---------------------------------------------------------------- start

videoEl.addEventListener('timeupdate', () => {
  S.time = videoEl.currentTime
  paintOverlay()
  if (S.view) movePlayhead(timeEl, { duration: S.view.duration, zoom: S.zoom, time: S.time })
})
window.addEventListener('keydown', (e) => {
  const act = keyAction({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, target: e.target as HTMLElement | null })
  if (!act) return
  e.preventDefault()
  if (act === 'play') void (videoEl.paused ? videoEl.play() : videoEl.pause())
  else if (act === 'frame-back') seek(videoEl.currentTime - frameStep(S.fps))
  else if (act === 'frame-forward') seek(videoEl.currentTime + frameStep(S.fps))
  else if (!lockState({ botWorking: Boolean(S.view?.botWorking), editable: Boolean(S.view) }).rowsReadOnly) void walk(act)
})

let reload: ReturnType<typeof setTimeout> | null = null
orca.plugin.on('video.changed', ({ project }) => {
  if (project !== S.current?.project || reload) return
  reload = setTimeout(async () => {
    reload = null
    // a field being typed in is left alone: its own change event reads the job again
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return
    S.urls.clear()
    await loadCurrent()
    await loadJob()
    draw()
  }, 250)
})
orca.plugin.on('video.preview', ({ project, name, state }) => {
  if (project !== S.current?.project || name !== S.name) return
  S.preview = state
  for (const c of state.cards) void fileUrl(c.file)
  draw()
})
orca.plugin.on('video.export', ({ project, name, state }) => {
  if (project !== S.current?.project || name !== S.name) return
  S.exporting = state
  draw()
})
orca.plugin.on('video.show', async (show) => {
  S.name = show.video ? (show.video.split('/').pop() ?? '').replace(/\.mp4$/i, '') : S.name
  S.playerFor = null
  await loadCurrent()
  await loadJob(false)
  draw()
  void ensurePreview()
})

async function boot(): Promise<void> {
  try {
    const start = await req<{ state: string; bundle: string }>('studio.start', { peek: true })
    S.state = start.state
    S.bundle = start.bundle
    if (S.state === 'ready') {
      await loadCurrent()
      await loadJob(false)
    }
  } catch (error) {
    S.message = error instanceof Error ? error.message : String(error)
  }
  draw()
  void ensurePreview()
}
void boot()
