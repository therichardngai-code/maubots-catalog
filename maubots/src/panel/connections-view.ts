// Kết nối: the organization's connections as lists, entered once and shared by every bot. One list per kind (Pancake
// pages, Nhanh accounts). Each row shows a status chip, the last sync, "Kiểm tra" and "Đang dùng bởi: <bots>".
// Telegram is not here: it belongs to a bot and is set up on the bot's own page.
import type { ConnectionRow, PageKind } from '../protocol.ts'
import { h, icon, type Child } from './dom.ts'
import { callout, chip, field, input, pageHead, vnTime } from './parts.ts'
import { addConnection, checkConnection, openConnection, patch, removeConnection, saveConnection, ui } from './state.ts'

const PAGE_KIND_LABEL: Record<PageKind, string> = { zalo_personal: 'Zalo cá nhân', fanpage: 'Fanpage Facebook', zalo_oa: 'Zalo OA', marketplace: 'Sàn' }
const DATASET: Record<string, string> = { depot: 'Kho', shop: 'Gian hàng sàn', product: 'Sản phẩm', order: 'Đơn 31 ngày qua' }

function status(c: ConnectionRow): [string, string] {
  if (!c.hasToken) return ['Thiếu token', 'danger']
  if (c.health.authError) return ['Cần nối lại', 'danger']
  if (c.health.ok === false) return ['Lỗi', 'warning']
  if (c.health.ok === true) return ['Đã nối', 'success']
  return ['Chưa kiểm tra', 'neutral']
}

function summary(c: ConnectionRow): Child {
  if (c.kind === 'pancake') {
    const s = c.sync
    if (s) return `${s.syncing ? 'Đang đồng bộ…' : s.lastSyncAt ? `Đồng bộ lúc ${vnTime(s.lastSyncAt)}` : 'Chưa đồng bộ'} · ${s.counts ? `${s.counts.messages} tin, ${s.counts.conversations} hội thoại` : 'chưa có dữ liệu'}`
    return c.usedBy.length ? 'Đang chờ đồng bộ' : 'Chưa có bot nào dùng, nên chưa đồng bộ.'
  }
  const s = c.sync
  const line = s ? `${s.syncing ? (s.firstPass ? 'Đang đọc lịch sử đơn…' : 'Đang đọc đơn…') : s.lastSyncAt ? `Đồng bộ lúc ${vnTime(s.lastSyncAt)}` : 'Chưa đồng bộ'} · ${s.orders === null ? 'chưa có dữ liệu' : `${s.orders} đơn`}` : null
  if (line) return line
  return c.checks.length
    ? h('span', { class: 'check-line' }, c.checks.map((k) => chip(k.error ? `${DATASET[k.dataset]}: lỗi` : `${DATASET[k.dataset]}: ${k.rows}${k.rows >= 5 ? '+' : ''}`, k.error ? 'danger' : 'neutral')))
    : 'Chưa đọc thử.'
}

function row(c: ConnectionRow): HTMLElement {
  const open = ui.connOpen === c.id
  const [label, tone] = status(c)
  return h(
    'section',
    { class: `conn${open ? ' open' : ''}` },
    h(
      'div',
      { class: 'conn-head' },
      h('span', { class: 'conn-logo', style: { background: c.kind === 'pancake' ? '#16a34a' : '#0b63e5' } }, c.kind === 'pancake' ? 'P' : 'N'),
      h('div', { class: 'conn-name' }, h('strong', { class: 'truncate' }, c.label), h('span', { class: 'muted small truncate' }, c.kind === 'pancake' ? `${PAGE_KIND_LABEL[c.pageKind]} · ${c.pageId}` : `Business ${c.businessId} · chỉ đọc`)),
      chip(label, tone),
    ),
    h('div', { class: 'conn-summary small' }, summary(c)),
    c.health.error ? h('div', { class: 'conn-summary small' }, callout(c.health.authError ? 'danger' : 'warning', c.health.authError ? 'Từ chối token' : 'Đọc không được', c.health.error)) : null,
    h(
      'div',
      { class: 'conn-foot' },
      h('span', { class: 'muted small used-by' }, c.usedBy.length ? `Đang dùng bởi: ${c.usedBy.join(', ')}` : 'Chưa bot nào dùng'),
      h('span', { class: 'actions' },
        h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy || !c.hasToken, onclick: () => void checkConnection(c.id) }, icon('refresh', 13), 'Kiểm tra'),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openConnection(open ? null : c.id) }, open ? 'Đóng' : 'Sửa'),
      ),
    ),
    open ? h('div', { class: 'conn-form' }, form(c)) : null,
  )
}

function pancakeFields(existing: ConnectionRow | null): Child[] {
  const d = ui.draft
  return [
    h('p', { class: 'muted small' }, 'Mở page trong Pancake. Page id nằm trên thanh địa chỉ (Zalo cá nhân dạng pzl_…). Token lấy ở Cài đặt → Công cụ → Public API access token của chính page đó; nếu đã có thì sao chép, đừng bấm tạo lại.'),
    field('Tên gọi', input('conn-label', d.label, (v) => (d.label = v), { placeholder: 'Ví dụ: Zalo cá nhân của tổ chức' })),
    existing ? null : field('Pancake page id', input('conn-page', d.pageId, (v) => (d.pageId = v), { placeholder: 'pzl_...' })),
    field('Loại page', h('select', { class: 'select', 'data-key': 'conn-kind', onchange: (e: Event) => patch({ draft: { ...d, pageKind: (e.target as HTMLSelectElement).value as PageKind } }) }, (Object.keys(PAGE_KIND_LABEL) as PageKind[]).map((k) => h('option', { value: k, selected: d.pageKind === k }, PAGE_KIND_LABEL[k])))),
    field('Access token của page', input('conn-token', d.token, (v) => (d.token = v), { type: 'password', placeholder: existing?.hasToken ? 'Đã lưu, để trống nếu không đổi' : 'Dán token' })),
    field('Chu kỳ đồng bộ (phút, 5–120)', input('conn-interval', d.interval, (v) => (d.interval = v), { class: 'input input-short', inputmode: 'numeric' })),
  ]
}

function nhanhFields(existing: ConnectionRow | null): Child[] {
  const d = ui.draft
  return [
    h('p', { class: 'muted small' }, 'Khung chỉ đọc kho, gian hàng sàn, sản phẩm và đơn hàng; không sửa gì trên Nhanh. Tên, địa chỉ và số điện thoại người mua không được lưu; đơn chỉ nối với chat qua mã băm của số điện thoại.'),
    field('Tên gọi', input('conn-label', d.label, (v) => (d.label = v), { placeholder: 'Ví dụ: Nhanh của tổ chức' })),
    h('div', { class: 'form-grid' }, field('App ID', input('conn-app', d.appId, (v) => (d.appId = v))), field('Business ID', input('conn-biz', d.businessId, (v) => (d.businessId = v)))),
    field('Access token', input('conn-token', d.token, (v) => (d.token = v), { type: 'password', placeholder: existing?.hasToken ? 'Đã lưu, để trống nếu không đổi' : 'Dán access token tổ chức đã cấp cho app' })),
    field('Chu kỳ đọc đơn mới (phút, 15–240)', input('conn-interval', d.interval, (v) => (d.interval = v), { class: 'input input-short', inputmode: 'numeric' })),
  ]
}

function form(c: ConnectionRow | null, kind: 'pancake' | 'nhanh' = c?.kind ?? 'pancake'): Child[] {
  return [
    ...(kind === 'pancake' ? pancakeFields(c) : nhanhFields(c)),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void (c ? saveConnection(c.id) : addConnection(kind)) }, c ? 'Lưu' : 'Lưu và kiểm tra'),
      c ? h('button', { class: 'btn btn-ghost', disabled: ui.busy || c.usedBy.length > 0, title: c.usedBy.length ? 'Gỡ khỏi bot trước' : undefined, onclick: () => void removeConnection(c.id) }, 'Xóa kết nối') : null,
    ),
    c && c.kind === 'nhanh' && c.checks.some((k) => k.error)
      ? h('ul', { class: 'check-errors small' }, c.checks.filter((k) => k.error).map((k) => h('li', null, h('strong', null, `${DATASET[k.dataset]}: `), k.error)))
      : null,
  ]
}

function list(kind: 'pancake' | 'nhanh', title: string, hint: string, add: string): HTMLElement {
  const rows = (ui.connections ?? []).filter((c) => c.kind === kind)
  const key = `new:${kind}`
  return h(
    'section',
    { class: 'conn-list' },
    h('div', { class: 'conn-list-head' }, h('div', null, h('h3', null, title), h('p', { class: 'muted small' }, hint)), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openConnection(ui.connOpen === key ? null : key) }, add)),
    ui.connOpen === key ? h('div', { class: 'conn conn-new open' }, h('div', { class: 'conn-form' }, form(null, kind))) : null,
    rows.length ? h('div', { class: 'conn-grid' }, rows.map(row)) : ui.connOpen === key ? null : h('p', { class: 'empty-line small' }, 'Chưa có.'),
  )
}

export function connectionsView(): HTMLElement {
  return h(
    'div',
    { class: 'scroll', 'data-key': 'connect' },
    h(
      'div',
      { class: 'page page-wide' },
      pageHead('Kết nối', 'Nhập một lần, mọi bot dùng chung. Token được mã hóa trong Orca, không hiện lại.'),
      list('pancake', 'Pancake', 'Tin nhắn Zalo, Facebook, sàn… gom một chỗ.', 'Thêm page'),
      list('nhanh', 'Nhanh.vn', 'Đơn hàng, sản phẩm, gian hàng sàn, chỉ đọc.', 'Thêm tài khoản'),
    ),
  )
}
