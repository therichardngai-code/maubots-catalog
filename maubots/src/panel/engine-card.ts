// The engine cards of a bot's Thiết lập, one per engine the bot's template names: one line per install step, what is wrong in
// words, the sign-in link and code while the customer confirms in the browser (the video engine), and "Thử lại". The worker
// pushes `engine.changed` and `imageEngine.changed`; nothing here is typed.
import type { EngineView, ImageEngineView } from '../protocol.ts'
import { h, icon } from './dom.ts'
import { callout, card, chip } from './parts.ts'
import { openExternal } from './store-actions.ts'
import { retryEngine, retryImageEngine, ui } from './state.ts'

const STEP_GLYPH: Record<string, string> = { done: 'check', running: 'refresh', failed: 'alert', skipped: 'check', todo: 'clock' }

/** What each problem means for the customer and what to do; the worker's own detail follows it. */
const PROBLEM: Record<string, string> = {
  python_missing: 'Chưa chuẩn bị được Python cho giọng đọc tiếng Việt. Kiểm tra mạng rồi bấm "Thử lại"; MauBots tự tải Python, bạn không cần cài.',
  engine_pending: 'Engine đang được chuẩn bị cho tài khoản của bạn. Trang này tự hỏi lại mỗi phút.',
  sign_in_waiting: 'Mở trang xác nhận và nhập mã bên dưới để đăng nhập engine.',
  sign_in_failed: 'Đăng nhập engine chưa xong.',
  license_missing: 'Tài khoản engine chưa có giấy phép video. Nếu vừa mua, đợi vài phút rồi bấm "Thử lại".',
  step_failed: 'Một bước cài engine chưa xong.',
  not_owned: 'Tài khoản này chưa sở hữu Trợ lý edit video.',
  frame_offline: 'Chưa nối được máy chủ MauBots. Kiểm tra mạng; trang này tự hỏi lại mỗi phút.',
}

/** The same for the image engine: what to do, in the customer's words. */
const IMAGE_PROBLEM: Record<string, string> = {
  python_missing: 'Chưa chuẩn bị được Python 3.10 trở lên. Làm theo hướng dẫn bên dưới rồi bấm "Thử lại".',
  packages_failed: 'Chưa cài được thư viện ảnh. Kiểm tra mạng và hệ điều hành (macOS 12 trở lên, Windows 64 bit) rồi bấm "Thử lại".',
  model_bad: 'Mô hình tách nền tải về bị sai. MauBots đã xoá file hỏng; bấm "Thử lại" để tải lại.',
  model_failed: 'Chưa tải xong mô hình tách nền (khoảng 1 GB). Kiểm tra mạng rồi bấm "Thử lại": phần đã tải được giữ lại.',
  check_failed: 'Engine ảnh đã cài nhưng chưa chạy được. Bấm "Thử lại"; nếu vẫn lỗi, gửi nội dung bên dưới cho người hỗ trợ.',
  step_failed: 'Một bước cài engine ảnh chưa xong.',
}

type CardView = { ready: boolean; running: boolean; problem: string | null; problemDetail: string | null; steps: { id: string; label: string; status: string; message: string | null }[] }
type CardSpec = {
  title: string
  idle: string
  ready: (view: never) => string
  problems: Record<string, string>
  /** Problems that are a wait and not a fault: shown as information. */
  waits: string[]
  retry: () => Promise<void>
}

function stateChip(e: CardView): HTMLElement {
  if (e.ready) return chip('Sẵn sàng', 'success', 'check')
  if (e.running) return chip('Đang cài', 'warning', 'refresh')
  return chip(e.problem ? 'Cần xem' : 'Chưa cài', e.problem ? 'danger' : 'neutral')
}

function renderCard<V extends CardView>(spec: CardSpec, e: V | null, extra: (view: V) => (HTMLElement | null)[]): HTMLElement {
  if (!e) return card('package', spec.title, 'Đang đọc trạng thái…', h('p', { class: 'muted small' }, 'Chờ một chút.'))
  return card(
    'package',
    spec.title,
    e.ready ? (spec.ready as (view: V) => string)(e) : spec.idle,
    stateChip(e),
    h('div', { class: 'stack' }, e.steps.map((s) => h('div', { class: 'row-item' }, icon(STEP_GLYPH[s.status] ?? 'clock', 14), h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, s.label), s.message ? h('span', { class: 'muted small' }, s.message) : null)))),
    ...extra(e),
    e.problem && !e.ready ? callout(spec.waits.includes(e.problem) ? 'info' : 'danger', spec.problems[e.problem] ?? 'Engine chưa sẵn sàng.', e.problemDetail && e.problem !== 'engine_pending' ? e.problemDetail : '') : null,
    e.ready ? null : h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || e.running, onclick: () => void spec.retry() }, 'Thử lại')),
  )
}

const VIDEO: CardSpec = {
  title: 'Engine làm video',
  idle: 'Cài một lần cho cả máy, gồm giọng đọc tiếng Việt chạy ngay trên máy. Có thể mất vài phút.',
  ready: (e: EngineView) => `reelcrew ${e.version ?? ''}${e.mode === 'machine' ? ' · dùng reelcrew có sẵn trên máy' : ''}`,
  problems: PROBLEM,
  waits: ['engine_pending', 'sign_in_waiting'],
  retry: retryEngine,
}

const IMAGE: CardSpec = {
  title: 'Engine làm ảnh',
  idle: 'Cài một lần cho cả máy: thư viện ảnh và mô hình tách nền chạy ngay trên máy (từ 0,8 đến 1,6 GB dung lượng, vài phút). Máy từ 16 GB RAM dùng mô hình đầy đủ; máy ít RAM hơn dùng mô hình nhẹ.',
  ready: (e: ImageEngineView) => `Python ${e.python ?? ''}${e.model ? ` · mô hình ${(e.model.bytes / 1_048_576).toFixed(0)} MB` : ''}`,
  problems: IMAGE_PROBLEM,
  waits: [],
  retry: retryImageEngine,
}

export function engineCard(): HTMLElement {
  return renderCard<EngineView>(VIDEO, ui.engine, (e) => [
    e.verify
      ? callout('info', `Mã xác nhận: ${e.verify.code}`, h('span', null, 'Mở trang xác nhận, nhập mã này rồi quay lại. ', h('button', { class: 'btn btn-brand btn-sm', onclick: () => e.verify && openExternal(e.verify.url) }, 'Mở trang xác nhận')))
      : null,
  ])
}

export function imageEngineCard(): HTMLElement {
  return renderCard<ImageEngineView>(IMAGE, ui.imageEngine, (e) => [e.ready && e.cutOut ? callout('info', e.cutOut.reason, '') : null])
}
