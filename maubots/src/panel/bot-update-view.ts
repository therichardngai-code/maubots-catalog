// Cập nhật: where an update of the template met something the customer changed. Each conflict shows both
// texts and three answers; the bot keeps the customer's text until one is chosen. A schedule cannot be merged
// into notes, so an automation offers two.
import type { BotDetail, ConflictRowView } from '../protocol.ts'
import { h } from './dom.ts'
import { callout, card, chip, empty } from './parts.ts'
import { pickSection, resolveConflict, ui } from './state.ts'
import { rollbackBot, updateBot } from './store-actions.ts'

const KIND: Record<ConflictRowView['kind'], string> = { soul: 'SOUL.md', skill: 'Kỹ năng', automation: 'Lịch tự động' }
const REASON: Record<ConflictRowView['reason'], string> = { edited: 'Bạn đã sửa', markers_damaged: 'Khối của template bị hỏng', customer_file: 'Trùng tên với file của bạn' }

function conflict(c: ConflictRowView): HTMLElement {
  const choice = (label: string, value: 'keep' | 'replace' | 'merge', brand = false) => h('button', { class: `btn ${brand ? 'btn-brand' : 'btn-ghost'}`, disabled: ui.busy, onclick: () => void resolveConflict(c.path, value) }, label)
  return card(
    'alert',
    c.path,
    `${KIND[c.kind]} · ${REASON[c.reason]} · bản ${c.version}`,
    c.detail ? h('p', { class: 'small' }, c.detail) : null,
    h('div', { class: 'diff' }, h('div', null, h('strong', { class: 'small' }, 'Của bạn'), h('pre', { class: 'diff-text' }, c.current || '(trống)')), h('div', null, h('strong', { class: 'small' }, 'Bản mới'), h('pre', { class: 'diff-text' }, c.next || '(trống)'))),
    h('div', { class: 'actions' }, choice('Giữ bản của tôi', 'keep'), choice('Dùng bản mới', 'replace', true), c.canMerge ? choice('Gộp vào ghi chú', 'merge') : null),
    h('p', { class: 'muted small' }, c.canMerge ? 'Dùng bản mới: bản của bạn được lưu thành file .edited-… bên cạnh. Gộp: bản mới được ghi, phần bạn đã thêm chuyển vào ghi chú của tổ chức.' : 'Dùng bản mới sẽ sửa lịch trong Orca theo bản mới.'),
  )
}

/** The template's own update: Cập nhật lên <version>, Gia hạn để cập nhật, or why nothing can be fetched; and Quay lại bản trước. */
function versionCard(d: BotDetail): HTMLElement {
  const u = d.update
  const id = d.bot.orcaBotId
  const rollback = u.previousVersion
    ? h('button', { class: 'btn btn-ghost', disabled: ui.busy, title: `Về bản ${u.previousVersion}`, onclick: () => void rollbackBot(id) }, 'Quay lại bản trước')
    : null
  if (u.state === 'available' && u.available) {
    const next = u.available
    return card(
      'refresh',
      `Có bản ${next}`,
      `Đang dùng bản ${u.installed}.`,
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void updateBot(id, next) }, `Cập nhật lên ${next}`), rollback),
      u.latest && u.latest !== next ? h('p', { class: 'small' }, `Bản ${u.latest} cần gia hạn.`, ' ', h('button', { class: 'btn btn-ghost', onclick: () => pickSection('store') }, 'Mở Cửa hàng')) : null,
      h('p', { class: 'muted small' }, 'Phần bạn đã sửa được giữ; chỗ nào trùng sẽ hiện ở dưới để bạn chọn.'),
    )
  }
  if (u.state === 'renew') {
    return card('lock', u.message ?? 'Gia hạn để cập nhật', `Bản ${u.latest} ra sau thời hạn cập nhật của tài khoản. Bot vẫn chạy bản ${u.installed}.`, h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', onclick: () => pickSection('store') }, 'Mở Cửa hàng'), rollback))
  }
  if (u.state === 'locked') return card('lock', 'Chưa thể cập nhật', u.message ?? '', h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', onclick: () => pickSection('store') }, 'Mở Cửa hàng'), rollback))
  const line = u.state === 'current' ? 'Đang là bản mới nhất.' : 'Chưa kiểm tra bản mới (cần đăng nhập và có mạng).'
  return card('check', `Bản ${u.installed}`, line, rollback ? h('div', { class: 'actions' }, rollback) : null)
}

export function botUpdateView(d: BotDetail): HTMLElement {
  return h(
    'div',
    { class: 'page' },
    h('div', { class: 'stats-line' }, chip(`Phiên bản ${d.bot.version}`, 'brand')),
    versionCard(d),
    d.conflicts.length === 0
      ? empty('check', 'Không có gì cần xem', 'Mọi phần của template đang là bản mới nhất, hoặc bạn đã trả lời hết.')
      : [callout('warning', `${d.conflicts.length} chỗ cần bạn chọn`, 'Bot vẫn dùng bản của bạn cho đến khi bạn chọn.'), d.conflicts.map(conflict)],
  )
}
