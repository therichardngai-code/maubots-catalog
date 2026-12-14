// The two sheets over Cửa hàng: the promo code, then the payment (the four amounts, the pay code, the bank fields and the
// VietQR image). The worker draws the QR as an SVG data URL; this file only shows it. A sheet is a plain card on top of the
// page (window.confirm and the like show nothing in Orca's sandboxed frame).
import type { OrderPanelView } from '../protocol.ts'
import { h, icon } from './dom.ts'
import { callout, field, input } from './parts.ts'
import { closeSheet, checkOrder, createOrder, vnd } from './store-actions.ts'
import { ui } from './state.ts'

const row = (label: string, value: string, strong = false) => h('div', { class: 'kv' }, h('span', { class: 'muted' }, label), h('span', { class: strong ? 'strong' : '' }, value))

function codeSheet(): HTMLElement {
  const sheet = ui.sheet
  if (sheet?.kind !== 'code') return h('div')
  const { item } = sheet
  return h(
    'div',
    { class: 'sheet-back' },
    h(
      'div',
      { class: 'sheet card', role: 'dialog', 'aria-label': `Mua ${item.title}` },
      h('div', { class: 'card-head' }, icon('package', 18), h('div', null, h('h3', null, `Mua ${item.title}`), h('p', { class: 'muted small' }, `Giá ${vnd(item.price.after)}. Có mã giảm giá thì nhập vào, không thì để trống.`))),
      field('Mã giảm giá', input('promo', sheet.promo, (v) => ((ui.sheet as typeof sheet).promo = v), { placeholder: 'Ví dụ TEST10', autocomplete: 'off' })),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void createOrder() }, 'Tạo mã thanh toán'), h('button', { class: 'btn btn-ghost', onclick: closeSheet }, 'Hủy')),
    ),
  )
}

function payment(order: OrderPanelView, paid: boolean): HTMLElement {
  return h(
    'div',
    { class: 'sheet-back' },
    h(
      'div',
      { class: 'sheet card', role: 'dialog', 'aria-label': 'Thanh toán' },
      h('div', { class: 'card-head' }, icon('package', 18), h('div', null, h('h3', null, 'Chuyển khoản để mua'), h('p', { class: 'muted small' }, 'Quét mã bằng ứng dụng ngân hàng. Chủ MauBots xác nhận khi tiền về.'))),
      paid ? callout('success', 'Đã thanh toán, bạn có thể cài template', 'Giấy phép của máy này đã được cập nhật.') : null,
      h(
        'div',
        { class: 'qr-body' },
        order.qr ? h('img', { class: 'qr-img', src: order.qr, alt: 'Mã VietQR', width: '220', height: '220' }) : h('div', { class: 'qr-img qr-missing muted small' }, 'Chưa tạo được mã QR: chuyển khoản theo thông tin bên cạnh.'),
        h(
          'div',
          { class: 'kv-list' },
          row('Giá niêm yết', vnd(order.listAmount)),
          row('Giảm của template', order.templateDiscount ? `-${vnd(order.templateDiscount)}` : '0 đ'),
          row(order.promoCode ? `Giảm theo mã ${order.promoCode}` : 'Giảm theo mã', order.codeDiscount ? `-${vnd(order.codeDiscount)}` : '0 đ'),
          row('Cần chuyển', vnd(order.amount), true),
          row('Mã thanh toán', order.payCode, true),
          row('Nội dung chuyển khoản', order.transferNote, true),
          row('Số tài khoản', order.bank.account),
          row('Ngân hàng (BIN)', order.bank.bin),
          order.bank.name ? row('Tên tài khoản', order.bank.name) : null,
        ),
      ),
      order.noteOutsideQr ? callout('info', 'Nhập nội dung chuyển khoản bằng tay', 'Mã QR không mang được nội dung này: gõ đúng nội dung ở trên khi chuyển.') : null,
      h('p', { class: 'muted small' }, `Mã hết hạn lúc ${new Date(order.expiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. Trang tự kiểm tra mỗi 30 giây.`),
      h('div', { class: 'actions' }, paid ? null : h('button', { class: 'btn btn-ghost', onclick: () => void checkOrder() }, icon('refresh', 14), 'Kiểm tra ngay'), h('button', { class: paid ? 'btn btn-brand' : 'btn btn-ghost', onclick: closeSheet }, paid ? 'Xong' : 'Đóng')),
    ),
  )
}

/** The open sheet, or null. */
export function sheetView(): HTMLElement | null {
  const sheet = ui.sheet
  if (!sheet) return null
  return sheet.kind === 'code' ? codeSheet() : payment(sheet.order, sheet.paid)
}

