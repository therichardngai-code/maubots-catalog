// Cửa hàng: the templates and bundles the account can have, each with its state (Đã mua, Gia hạn, Dùng thử, Chưa có), its
// price (the list price struck through, "-N%" and "đến <date>", the price after) and the buttons that make sense. The
// worker builds the list from the catalog and the lease; this file only draws it. The customer is an organization:
// "tổ chức", never "shop" (the route name /shop is the website's).
import type { StoreItemView } from '../protocol.ts'
import { iconOfTemplate } from './bot-tile.ts'
import { h, icon } from './dom.ts'
import { callout, card, chip, empty, pageHead } from './parts.ts'
import { sheetView } from './qr-sheet.ts'
import { pickSection, ui } from './state.ts'
import { approveFrame, downloadTemplate, loadStore, openCodeSheet, startTrial, updateFrame, vnDate, vnd } from './store-actions.ts'

export const AI_COST_NOTE = 'Chi phí AI chạy trên đăng nhập Claude Code hoặc Codex của chính tổ chức bạn; MauBots không bán AI và không tính thêm phí AI.'

function stateChip(item: StoreItemView): HTMLElement {
  switch (item.state) {
    case 'owned':
      return chip(item.updatesUntil ? `Đã mua · cập nhật đến ${vnDate(item.updatesUntil)}` : 'Đã mua', 'success', 'check')
    case 'renew':
      return chip(item.updatesUntil ? `Hết hạn cập nhật ${vnDate(item.updatesUntil)}` : 'Hết hạn cập nhật', 'warning', 'clock')
    case 'trial':
      return chip(`Dùng thử · còn ${item.trialDaysLeft ?? 1} ngày`, 'info', 'clock')
    default:
      return chip('Chưa có', 'neutral')
  }
}

function priceLine(item: StoreItemView): HTMLElement {
  const p = item.price
  if (p.free) return h('p', { class: 'price' }, h('strong', null, 'Miễn phí'))
  const off = p.discountPct !== null
  return h(
    'p',
    { class: 'price' },
    off ? h('s', { class: 'muted' }, vnd(p.list)) : null,
    off ? chip(`-${p.discountPct}%`, 'danger') : null,
    off && p.discountUntil ? h('span', { class: 'muted small' }, `đến ${vnDate(p.discountUntil)}`) : null,
    h('strong', null, vnd(p.after)),
  )
}

function itemCard(item: StoreItemView): HTMLElement {
  const downloaded = ui.downloaded.includes(item.id)
  const canDownload = item.kind === 'template' && (item.state === 'owned' || item.state === 'trial' || item.price.free)
  const signedOut = !ui.license?.open && ui.license?.status !== 'active' && ui.license?.status !== 'offline'
  return h(
    'div',
    { class: 'card store-item' },
    h('div', { class: 'card-head' }, icon(item.kind === 'bundle' ? 'package' : iconOfTemplate(item.id), 18), h('div', null, h('h3', null, item.title), h('p', { class: 'muted small' }, item.kind === 'bundle' ? `Gói ${item.items.length} template: ${item.items.join(', ')}` : item.version ? `Bản ${item.version}` : ''))),
    h('div', { class: 'chips' }, stateChip(item)),
    priceLine(item),
    h(
      'div',
      { class: 'actions' },
      item.canTrial ? h('button', { class: 'btn btn-ghost', disabled: ui.busy || signedOut, onclick: () => void startTrial(item.id) }, `Dùng thử ${item.trialDays} ngày`) : null,
      item.canBuy ? h('button', { class: 'btn btn-brand', disabled: ui.busy || signedOut, onclick: () => openCodeSheet(item) }, item.state === 'renew' ? 'Gia hạn' : 'Mua') : null,
      canDownload ? h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void downloadTemplate(item.id) }, icon('refresh', 14), downloaded ? 'Đã tải · tải lại' : 'Tải template') : null,
    ),
  )
}

export function storeView(): HTMLElement {
  const s = ui.store
  const license = ui.license
  const notice = ui.frameNotice
  const signedOut = license && !license.open && license.status !== 'active' && license.status !== 'offline'
  return h(
    'div',
    { class: 'scroll' },
    h(
      'div',
      { class: 'page' },
      pageHead('Cửa hàng', 'Chọn template cho tổ chức của bạn.', h('div', { class: 'actions' }, s?.offline ? chip('ngoại tuyến', 'warning', 'alert') : null, h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void loadStore() }, icon('refresh', 14), 'Tải lại'))),
      notice
        ? card('sparkles', 'Có bản mới MauBots', `Bản ${notice.version}${notice.required ? ' (cần cập nhật để tiếp tục dùng)' : ''}${notice.notes ? `: ${notice.notes}` : ''}`, h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void updateFrame() }, 'Cập nhật ngay')))
        : null,
      ui.frameApproval
        ? card('lock', 'Bản mới cần thêm quyền', `MauBots ${ui.frameApproval.version} xin thêm quyền trong Orca. Bản đang chạy chưa bị đổi.`, h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void approveFrame() }, 'Cho phép và cập nhật')))
        : null,
      signedOut ? callout('info', 'Đăng nhập để mua hoặc dùng thử', h('span', null, 'Mở Tài khoản và đăng nhập bằng email của tổ chức. ', h('button', { class: 'btn btn-ghost', onclick: () => pickSection('account') }, 'Mở Tài khoản'))) : null,
      s?.offline ? callout('warning', 'Đang ngoại tuyến', 'Danh sách là bản lưu lần cuối. Bot đã cài vẫn chạy; mua và tải template cần có mạng.') : null,
      s?.error ? callout('danger', 'Không đọc được cửa hàng', s.error) : null,
      callout('info', 'Chi phí AI', AI_COST_NOTE),
      !s ? empty('package', 'Đang tải…', 'Chờ một chút.') : s.items.length === 0 && !s.error ? empty('package', 'Chưa có template', 'Cửa hàng chưa đăng template nào.') : h('div', { class: 'store-grid' }, s.items.map(itemCard)),
    ),
    sheetView(),
  )
}
